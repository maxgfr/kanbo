import {
  type Operation,
  type OperationBody,
  type Ports,
  type Project,
  appendLocal,
  defaultStatuses,
  mergeLogs,
  operationBuilder,
  reduceOperations,
} from '@kanbo/core'
import {
  type Tabs,
  browserClock,
  browserRandom,
  browserStorage,
  browserTabs,
  deviceId,
} from '@kanbo/adapters-web'

const LOG_KEY = 'log'

/**
 * How long a burst of edits waits before it becomes one write.
 *
 * Short enough to be over before anyone reaches for the tab close, long enough
 * that a sentence typed into a title is one serialisation of the log rather
 * than thirty.
 */
const WRITE_AFTER = 400

/** How long a write that did not land waits before it is tried again. */
const RETRY_AFTER = 5_000

const UNREADABLE = 'The stored project could not be read.'
const ERASED = 'The project was erased in another tab, so nothing here is being saved any more.'

function parseLog(stored: Uint8Array): readonly Operation[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(new TextDecoder().decode(stored))
  } catch {
    throw new Error(UNREADABLE)
  }
  if (!Array.isArray(parsed)) throw new Error(UNREADABLE)
  return parsed as readonly Operation[]
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((byte, at) => byte === b[at])
}

/** A store nobody shares: a test, or a browser that lets no tab speak to another. */
const ALONE: Tabs = { announce: () => {}, listen: () => {} }

/**
 * The whole application state, and the one place operations are written.
 *
 * There is no reducer here beyond the domain's own: the store holds a log,
 * folds it into a project, and hands both to React. Emitting an operation
 * appends, re-folds and persists — so the screen can only ever show something
 * the log can reproduce, which is the same guarantee another device gets when
 * it replays that log.
 */
export class Store {
  private log: readonly Operation[] = []
  private snapshot: Project = reduceOperations([])
  private listeners = new Set<() => void>()
  private ready = false
  private failure: Error | null = null
  /**
   * The last operation this device authored that nobody else has seen, and so
   * the only one a further edit is allowed to fold into. Cleared by anything
   * that puts the log in front of the outside world.
   */
  private supersedable: Operation | null = null

  /** Operations folded into a later one here, which the stored log may still hold. */
  private readonly folded = new Set<string>()
  /** The stored bytes whose every operation is already in `log`. */
  private seen: Uint8Array | null = null
  /** The log as it was last written: the very object, so that comparing is free. */
  private saved: readonly Operation[] = this.log
  /** The write under way. Each one waits for the one before it. */
  private writing: Promise<void> = Promise.resolve()
  /** Set once the stored project has been erased: nothing may bring it back. */
  private abandoned = false

  private readonly ports: Ports
  /** This device's identity — the name of the file it owns in a repository. */
  readonly device: string
  private readonly tabs: Tabs

  constructor(ports: Ports, device: string, tabs: Tabs = ALONE) {
    this.ports = ports
    this.device = device
    this.tabs = tabs
    tabs.listen((message) => {
      if (message === 'erased') this.erasedElsewhere()
      else void this.refresh()
    })
  }

  /** Exposed so the sync layer can hold the encrypted access token. */
  get storage() {
    return this.ports.storage
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** Stable across renders unless something actually changed. */
  getProject = (): Project => this.snapshot

  getLog = (): readonly Operation[] => this.log

  /**
   * Declare that the log has left the building.
   *
   * Called before the log is pushed to a repository or written to an export.
   * After that an operation may exist somewhere we do not control, so folding a
   * later edit into it would only mean the superseded copy comes home on the
   * next pull — which is the noise this is here to avoid, arriving late.
   */
  seal = (): void => {
    this.supersedable = null
    // Nothing may leave unwritten: a repository that holds an operation this
    // browser would lose on reload is the worst of both.
    void this.flush()
  }

  isReady = (): boolean => this.ready

  /**
   * The last write that did not land, or null.
   *
   * Kept as state rather than thrown, because every caller is a click handler
   * and a rejection there is a rejection nobody catches. Read through
   * `useSyncExternalStore` like the project itself, so the identity is stable
   * while nothing has changed.
   */
  getFailure = (): Error | null => this.failure

  /** Is there work on screen that a reload would lose? */
  isUnsaved = (): boolean => !this.abandoned && this.saved !== this.log

  async load(): Promise<void> {
    const stored = await this.ports.storage.get(LOG_KEY)
    // A log we cannot parse is a log we must not overwrite. Starting empty
    // would silently destroy it on the next write, so this refuses instead.
    if (stored) this.log = parseLog(stored)
    this.seen = stored
    this.saved = this.log
    this.snapshot = reduceOperations(this.log)
    this.ready = true
    this.emit()
  }

  /**
   * Apply a batch of changes as one gesture.
   *
   * Batching matters for undo and for ordering: dropping a card that also
   * closes it is one user action, and its operations must not interleave with
   * another device's between the two halves.
   */
  dispatch = async (...bodies: readonly OperationBody[]): Promise<void> => {
    if (bodies.length === 0) return

    const emit = operationBuilder(this.ports, { deviceId: this.device, authorId: null }, this.log)
    const fresh = bodies.map(emit)

    // A run of keystrokes in one field is one edit, and is appended as one.
    // Without this, typing a title writes an operation per character: a history
    // nobody can read, a log that only grows, and a fold over all of it on
    // every keypress.
    const appended = appendLocal(this.log, fresh, { supersedable: this.supersedable })
    if (this.supersedable && appended.log.length === this.log.length) {
      this.folded.add(this.supersedable.id)
    }
    this.log = appended.log
    this.supersedable = appended.supersedable
    this.snapshot = reduceOperations(this.log)
    this.emit()

    // Not awaited, and that is the change: the screen is already right, and the
    // write catches up. `dispatch` resolving means "applied", not "on disk" —
    // `flush` is what means on disk, and everything that hands the log to
    // anyone else calls it.
    this.schedulePersist()
  }

  /** Fold in operations that arrived from elsewhere — another device, an import. */
  async absorb(incoming: readonly Operation[]): Promise<void> {
    // Whatever we had pending has now been offered to a repository or an
    // export, and an operation someone else may hold cannot be taken back.
    this.supersedable = null

    const merged = mergeLogs(this.log, incoming)
    if (merged.length === this.log.length) return
    this.log = merged
    this.snapshot = reduceOperations(this.log)
    this.emit()
    // Immediately: work that arrived from elsewhere is work this device would
    // have no way to ask for again.
    await this.persist()
  }

  /**
   * Ask for a write, and let a run of them become one.
   *
   * The log lives in memory and is authoritative there — what is on screen is
   * always exactly what the log says, which is the guarantee this store exists
   * to keep. What is deferred is only the *write*: serialising the whole log to
   * JSON and handing it to IndexedDB on every keystroke is work proportional to
   * the project's entire history, paid per character, and it is the reason a
   * long-lived board gets slower to type in rather than staying the same.
   *
   * The window is short and it is closed on the way out — `pagehide` fires when
   * a tab is closed, navigated away from, or put in the back/forward cache, and
   * the flush is synchronous from React's point of view. Anything that hands
   * the log to someone else — a sync, an export — flushes first, so nothing can
   * be pushed that has not been saved.
   */
  private pending: ReturnType<typeof setTimeout> | undefined

  private schedulePersist(after = WRITE_AFTER): void {
    if (this.pending !== undefined || this.abandoned) return
    this.pending = globalThis.setTimeout(() => {
      this.pending = undefined
      void this.persist()
    }, after)
  }

  /**
   * Write now if anything is waiting, and wait for a write under way. Called
   * before the log leaves, and on the way out.
   */
  flush = async (): Promise<void> => {
    if (this.pending === undefined) return this.writing
    globalThis.clearTimeout(this.pending)
    this.pending = undefined
    await this.persist()
  }

  /** The stored bytes as they are, for a project that cannot be opened. */
  readStored = (): Promise<Uint8Array | null> => this.ports.storage.get(LOG_KEY)

  /**
   * Stop writing, for good, because the stored project is gone.
   *
   * A write that was still waiting would otherwise create the database again
   * a moment after someone was told that nothing is left of it.
   */
  private abandon(): void {
    this.abandoned = true
    globalThis.clearTimeout(this.pending)
    this.pending = undefined
  }

  /** The same, when it was erased from another tab and this one still shows it. */
  private erasedElsewhere(): void {
    if (this.abandoned) return
    this.abandon()
    this.failure = new Error(ERASED)
    this.emit()
  }

  /** Erase the stored project with `erase`, in every tab that shows it. */
  async wipe(erase: () => Promise<void>): Promise<void> {
    this.abandon()
    await this.writing
    this.tabs.announce('erased')
    await erase()
  }

  /**
   * This log together with what another tab has stored since we last looked.
   *
   * Every tab writes the whole log, so writing ours over theirs would erase
   * the work done there. Ours is returned as it is when there is nothing new.
   */
  private withStored(stored: Uint8Array | null): readonly Operation[] {
    if (stored === null || (this.seen !== null && sameBytes(this.seen, stored))) return this.log
    const elsewhere = parseLog(stored).filter((operation) => !this.folded.has(operation.id))
    const merged = mergeLogs(this.log, elsewhere)
    return merged.length === this.log.length ? this.log : merged
  }

  private adopt(log: readonly Operation[]): void {
    if (log === this.log) return
    this.log = log
    this.snapshot = reduceOperations(log)
    this.emit()
  }

  /** Show what another tab has just written. */
  private async refresh(): Promise<void> {
    if (!this.ready || this.abandoned) return
    try {
      const stored = await this.ports.storage.get(LOG_KEY)
      if (stored === null || this.abandoned) return
      const upToDate = this.saved === this.log
      const merged = this.withStored(stored)
      this.seen = stored
      if (upToDate) this.saved = merged
      this.adopt(merged)
    } catch {
      // The next write reads the same bytes, and reports what is wrong with them.
    }
  }

  /**
   * Write the log, and say so when it does not go.
   *
   * The screen updates before this runs, which is what makes the board feel
   * immediate — and what makes a failed write invisible. The log in memory
   * would be ahead of the log on disk, the user would keep working, and the
   * next reload would take everything since the first failure with it. That is
   * the same loss `load()` refuses to risk on the way in, so it is refused on
   * the way out too: the failure is held and reported, and it clears itself the
   * moment a write succeeds.
   */
  persist(): Promise<void> {
    this.writing = this.writing.then(() => this.write())
    return this.writing
  }

  private async write(): Promise<void> {
    if (this.abandoned) return
    const { storage } = this.ports
    let before = this.log
    let written = before
    let bytes: Uint8Array = new Uint8Array()
    const change = (stored: Uint8Array | null): Uint8Array => {
      if (stored === null && this.seen !== null) throw new Error(ERASED)
      before = this.log
      written = this.withStored(stored)
      bytes = new TextEncoder().encode(JSON.stringify(written))
      return bytes
    }

    try {
      if (storage.update) await storage.update(LOG_KEY, change)
      else await storage.set(LOG_KEY, change(await storage.get(LOG_KEY)))
      this.seen = bytes
      this.saved = written
      // Something may have been typed while the bytes were on their way. It is
      // not in them, so it stays marked as unsaved and has its own write due.
      this.adopt(this.log === before ? written : mergeLogs(this.log, written.filter(this.current)))
      if (this.log !== this.saved) this.schedulePersist()
      this.tabs.announce('changed')
      if (this.failure === null || this.abandoned) return
      this.failure = null
    } catch (error) {
      if (this.abandoned) return
      if (error instanceof Error && error.message === ERASED) return this.erasedElsewhere()
      this.schedulePersist(RETRY_AFTER)
      this.failure =
        error instanceof Error
          ? error
          : new Error('The project could not be saved to this browser.')
    }
    this.emit()
  }

  private readonly current = (operation: Operation): boolean => !this.folded.has(operation.id)

  private emit(): void {
    for (const listener of this.listeners) listener()
  }
}

export function createPorts(): Ports {
  return { clock: browserClock, random: browserRandom, storage: browserStorage() }
}

export function createStore(): Store {
  return new Store(createPorts(), deviceId(), browserTabs())
}

/**
 * The operations that turn an empty log into a usable project.
 *
 * A first run has to land on something a person can immediately drag a card
 * across — an empty board with no columns is a dead end, not a clean slate.
 */
export function seedOperations(ports: Ports, name: string, key: string): OperationBody[] {
  // Three saved views used to be written here and read by nothing: the sidebar
  // had its own list, and the layout is now a control rather than a stored
  // object. They travelled in every export and every sync for no one.
  return [
    { kind: 'project.set', patch: { name, key } },
    ...defaultStatuses(() => ports.random.id()).map((status) => ({
      kind: 'status.upsert' as const,
      status,
    })),
  ]
}

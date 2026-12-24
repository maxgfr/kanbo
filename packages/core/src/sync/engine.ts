/**
 * Keeping a repository and a browser in step.
 *
 * The design rests on one rule: **a device writes only its own file.** Its
 * operations live in `.kanbo/ops/<deviceId>.ndjson` and nowhere else, so two
 * people working at once touch two different paths and the class of git
 * conflict disappears by construction rather than being resolved after the
 * fact. Pulling is then just reading everyone's file and merging the union,
 * which is idempotent, commutative and associative — so every device that has
 * seen the same operations computes the same board.
 *
 * A conflict on a device's own file is still possible: the same person in two
 * tabs, or a push that half-landed. That case is handled the only honest way —
 * re-read, merge what is there with what we have, write again. Nothing is
 * discarded, because the merge is a union.
 *
 * Compaction keeps history from growing without bound. It is deliberately not
 * automatic on every push: rewriting the snapshot on each keystroke would make
 * the repository's history unreadable, which is half the point of using one.
 */
import type { Project } from '../model/types.ts'
import { isOperation } from '../ops/check.ts'
import { mergeLogs, operationsOf, sortOperations } from '../ops/log.ts'
import { reduceOperations } from '../ops/reduce.ts'
import type { Operation } from '../ops/types.ts'
import {
  ConflictError,
  type GitProvider,
  MANIFEST_PATH,
  OPS_DIR,
  SNAPSHOT_PATH,
  opsPathFor,
} from '../connectors/provider.ts'

export const SYNC_FORMAT = 1

export type Manifest = {
  readonly format: number
  readonly projectId: string
  readonly devices: readonly string[]
  /** Operations at or below this Lamport counter are folded into the snapshot. */
  readonly watermark: number
}

export type Snapshot = {
  readonly format: number
  readonly watermark: number
  readonly project: Project
}

/** Lines of one file of the repository that hold no operation we can read. */
export type Unread = {
  readonly path: string
  readonly lines: readonly string[]
}

export type PullResult = {
  readonly operations: readonly Operation[]
  readonly unread: readonly Unread[]
  readonly snapshot: Snapshot | null
  readonly manifest: Manifest | null
}

/** One NDJSON line per operation, so a device appends without rewriting. */
export function serialiseLog(operations: readonly Operation[]): string {
  return sortOperations(operations)
    .map((operation) => JSON.stringify(operation))
    .join('\n')
}

/**
 * Read a log file, setting aside the lines we cannot read.
 *
 * A single corrupt line — a half-written push, a bad merge someone resolved by
 * hand — must not cost the whole file. Doing without one operation is
 * recoverable; refusing to load the project is not. The line itself is kept,
 * word for word: it may be repaired by hand, or by a version that knows better.
 */
export function readLog(content: string): {
  readonly operations: readonly Operation[]
  readonly unread: readonly string[]
} {
  const operations: Operation[] = []
  const unread: string[] = []
  for (const line of content.split('\n')) {
    if (line.trim() === '') continue
    const parsed = parseLine(line)
    if (isOperation(parsed)) operations.push(parsed)
    else unread.push(line)
  }
  return { operations, unread }
}

export function parseLog(content: string): readonly Operation[] {
  return readLog(content).operations
}

function parseLine(line: string): unknown {
  try {
    return JSON.parse(line)
  } catch {
    return undefined
  }
}

/** The damaged lines that are the only trace of what they held. */
function withoutCopy(lines: readonly string[], log: readonly Operation[]): readonly string[] {
  if (lines.length === 0) return lines
  const readable = new Set<unknown>(log.map((operation) => operation.id))
  return lines.filter((line) => {
    const parsed = parseLine(line)
    if (typeof parsed !== 'object' || parsed === null || !('id' in parsed)) return true
    return !readable.has(parsed.id)
  })
}

export function parseManifest(content: string): Manifest | null {
  try {
    const parsed: unknown = JSON.parse(content)
    if (typeof parsed !== 'object' || parsed === null) return null
    const candidate = parsed as Record<string, unknown>
    if (typeof candidate['format'] !== 'number') return null
    return {
      format: candidate['format'],
      projectId: typeof candidate['projectId'] === 'string' ? candidate['projectId'] : '',
      devices: Array.isArray(candidate['devices'])
        ? candidate['devices'].filter((entry): entry is string => typeof entry === 'string')
        : [],
      watermark: typeof candidate['watermark'] === 'number' ? candidate['watermark'] : 0,
    }
  } catch {
    return null
  }
}

/**
 * Read everything the repository has.
 *
 * The snapshot stands in for operations already folded into it, so a long-lived
 * project does not replay its whole history to render a board.
 */
export async function pull(provider: GitProvider): Promise<PullResult> {
  const manifestFile = await provider.readFile(MANIFEST_PATH)
  const manifest = manifestFile ? parseManifest(manifestFile.content) : null

  // Devices come from the directory listing rather than the manifest: a device
  // that pushed before it could update the manifest must still be read, or its
  // work is invisible to everyone else.
  const paths = await provider.listFiles(OPS_DIR)
  const files = await Promise.all(
    paths.filter((path) => path.endsWith('.ndjson')).map((path) => provider.readFile(path)),
  )

  const logs = files
    .filter((file): file is NonNullable<typeof file> => file !== null)
    .map((file) => ({ path: file.path, ...readLog(file.content) }))
  const operations = mergeLogs(...logs.map((log) => log.operations))
  const unread = logs
    .map(({ path, unread: lines }) => ({ path, lines }))
    .filter(({ lines }) => lines.length > 0)

  const snapshotFile = await provider.readFile(SNAPSHOT_PATH)
  let snapshot: Snapshot | null = null
  if (snapshotFile) {
    try {
      const parsed: unknown = JSON.parse(snapshotFile.content)
      if (typeof parsed === 'object' && parsed !== null && 'project' in parsed) {
        snapshot = parsed as Snapshot
      }
    } catch {
      // A snapshot is an optimisation, never the only copy: the operations
      // above can always rebuild the project without it.
    }
  }

  return { operations, unread, snapshot, manifest }
}

/**
 * Rebuild the project from whatever the pull returned.
 *
 * Operations at or below the snapshot's watermark are dropped: they are
 * already folded in, and replaying a create over a snapshot that has since
 * seen the item deleted would resurrect it.
 */
export function projectFrom(result: Omit<PullResult, 'unread'>): Project {
  if (!result.snapshot) return reduceOperations(result.operations)
  const after = result.operations.filter(
    (operation) => operation.lamport > result.snapshot!.watermark,
  )
  return reduceOperations(after, result.snapshot.project)
}

export type PushResult = {
  readonly pushed: number
  /** Everything now in this device's file, including what was already there. */
  readonly log: readonly Operation[]
}

/**
 * Write this device's operations to its own file.
 *
 * The read-merge-write is not belt and braces: the same person in two tabs is
 * one device, and each tab holds part of the history. Merging before writing is
 * what stops the second tab from truncating the first tab's work.
 *
 * Lines nobody can read are written back as they were. Leaving them out would
 * turn a damaged change into a lost one, and nobody would ever know.
 *
 * `carried` is what other devices wrote and the repository does not hold. It
 * goes into this file too: every device reads every file and drops duplicates
 * by id, so it does not matter which one an operation is found in.
 */
export async function push(
  provider: GitProvider,
  deviceId: string,
  log: readonly Operation[],
  carried: readonly Operation[] = [],
  attempt = 0,
): Promise<PushResult> {
  const mine = mergeLogs(operationsOf(log, deviceId), carried)
  const path = opsPathFor(deviceId)

  const existing = await provider.readFile(path)
  const there = readLog(existing?.content ?? '')
  // Merged once by itself: a line the file holds twice is one operation, and
  // counting it as two would hide a new one below.
  const held = mergeLogs(there.operations)
  const merged = mergeLogs(held, mine)

  // Nothing new: writing anyway would add an empty commit to the history for
  // every poll, which makes the repository useless to read. A device that has
  // written nothing yet needs no file either.
  if (merged.length === held.length) {
    return { pushed: 0, log: merged }
  }

  try {
    await provider.writeFile({
      path,
      content: [serialiseLog(merged), ...withoutCopy(there.unread, merged)].join('\n'),
      ...(existing ? { sha: existing.sha } : {}),
      message: `kanbo: ${merged.length} operations from ${deviceId.slice(0, 8)}`,
    })
  } catch (error) {
    // Someone wrote between our read and our write. Re-reading and merging is
    // the whole recovery: the merge is a union, so nothing is lost either way.
    if (error instanceof ConflictError && attempt < 3) {
      return push(provider, deviceId, log, carried, attempt + 1)
    }
    throw error
  }

  return { pushed: merged.length - held.length, log: merged }
}

/** Record which devices exist, so a fresh clone knows where to look. */
export async function writeManifest(
  provider: GitProvider,
  projectId: string,
  devices: readonly string[],
  watermark: number,
): Promise<void> {
  const existing = await provider.readFile(MANIFEST_PATH)
  const previous = existing ? parseManifest(existing.content) : null

  const manifest: Manifest = {
    format: SYNC_FORMAT,
    projectId,
    devices: [...new Set([...(previous?.devices ?? []), ...devices])].toSorted(),
    watermark: Math.max(previous?.watermark ?? 0, watermark),
  }

  if (previous && JSON.stringify(previous) === JSON.stringify(manifest)) return

  await provider.writeFile({
    path: MANIFEST_PATH,
    content: `${JSON.stringify(manifest, null, 2)}\n`,
    ...(existing ? { sha: existing.sha } : {}),
    message: 'kanbo: update manifest',
  })
}

/**
 * What to say after a sync that could not read everything, or null.
 *
 * "Synced" would be untrue: someone's change is in the repository and not on
 * this board. The files are named because repairing them is done by hand.
 */
export function unreadNotice(unread: readonly Unread[]): string | null {
  const count = unread.reduce((total, file) => total + file.lines.length, 0)
  if (count === 0) return null
  const changes = count === 1 ? '1 damaged change' : `${count} damaged changes`
  const files = unread.map((file) => file.path).join(', ')
  return `Synced, except ${changes} that could not be read, left as found in ${files}.`
}

/**
 * A full cycle: read what everyone has, hand it back merged with ours, write
 * ours. Pull before push, so a push never overwrites work it has not seen.
 *
 * "Ours" includes the work of devices the repository has never met. A board
 * restored from an export was written elsewhere, by a browser that may be gone:
 * sending only what this device wrote would leave the repository empty.
 */
export async function synchronise(
  provider: GitProvider,
  deviceId: string,
  localLog: readonly Operation[],
): Promise<{
  readonly log: readonly Operation[]
  readonly project: Project
  /** History the repository holds and nobody here could read. */
  readonly unread: readonly Unread[]
}> {
  const remote = await pull(provider)
  const merged = mergeLogs(remote.operations, localLog)

  const held = new Set(remote.operations.map((operation) => operation.id))
  const carried = localLog.filter(
    (operation) => operation.deviceId !== deviceId && !held.has(operation.id),
  )
  await push(provider, deviceId, merged, carried)

  return {
    log: merged,
    project: projectFrom({ ...remote, operations: merged }),
    unread: remote.unread
      .map(({ path, lines }) => ({ path, lines: withoutCopy(lines, merged) }))
      .filter(({ lines }) => lines.length > 0),
  }
}

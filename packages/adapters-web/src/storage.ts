import type { Storage } from '@kanbo/core'

/**
 * The Storage port over IndexedDB.
 *
 * One object store of opaque byte arrays, keyed by string. The store never
 * learns what it is holding. The board is stored in clear; only the forge token
 * is sealed, by crypto.ts.
 */
const DATABASE = 'kanbo'
const STORE = 'vault'
const VERSION = 1

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, VERSION)
    request.addEventListener('upgradeneeded', () => {
      if (!request.result.objectStoreNames.contains(STORE)) {
        request.result.createObjectStore(STORE)
      }
    })
    request.addEventListener('success', () => resolve(request.result))
    request.addEventListener('error', () =>
      reject(request.error ?? new Error('IndexedDB refused to open.')),
    )
    request.addEventListener('blocked', () =>
      reject(new Error('Another Kanbo tab is holding the database open at an older version.')),
    )
  })
}

/**
 * One request, answered once its transaction has been committed.
 *
 * The success of a request only says that the work was accepted: a full disk
 * is reported later, when the transaction commits. Answering at the first of
 * the two would call a write saved that never landed.
 */
function run<T>(
  database: IDBDatabase,
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE, mode)
    const request = work(transaction.objectStore(STORE))
    transaction.addEventListener('complete', () => resolve(request.result))
    request.addEventListener('error', () =>
      reject(readable(request.error) ?? new Error('IndexedDB request failed.')),
    )
    transaction.addEventListener('abort', () =>
      reject(readable(transaction.error) ?? new Error('IndexedDB aborted.')),
    )
  })
}

/** The one failure a person can do something about, in words that say what. */
function readable(error: DOMException | null): Error | null {
  return error?.name === 'QuotaExceededError'
    ? new Error('There is no room left for it on this device.')
    : error
}

/**
 * Structured clone gives back an ArrayBuffer or a view depending on how it went
 * in; normalised so callers never have to care. Anything else is not ours, and
 * calling it "nothing stored" would invite the caller to overwrite it.
 */
function bytesOf(value: unknown): Uint8Array | null {
  if (value === undefined) return null
  if (value instanceof ArrayBuffer) return new Uint8Array(value)
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
  }
  throw new Error('The stored project could not be read.')
}

export function browserStorage(): Storage {
  // Opened once and reused: a handle per call would serialise every read behind
  // its own connection, and the board reads the whole log on load.
  let database: Promise<IDBDatabase> | null = null

  function connection(): Promise<IDBDatabase> {
    if (database) return database
    const opening = open()
    database = opening
    const forget = () => {
      if (database === opening) database = null
    }
    opening
      .then((opened) => {
        // Another tab is erasing everything. Holding on would keep the database
        // alive for as long as this tab stays open.
        opened.addEventListener('versionchange', () => {
          opened.close()
          forget()
        })
        opened.addEventListener('close', forget)
      })
      // A database that did not open once may open the next time.
      .catch(forget)
    return opening
  }

  return {
    async get(key) {
      return bytesOf(
        await run<unknown>(await connection(), 'readonly', (store) => store.get(key)),
      )
    },

    async set(key, value) {
      await run(await connection(), 'readwrite', (store) => store.put(value, key))
    },

    async update(key, change) {
      const opened = await connection()
      // One transaction for the reading and the writing: the browser runs those
      // of every tab one after the other, so nothing can come in between.
      await new Promise<void>((resolve, reject) => {
        const transaction = opened.transaction(STORE, 'readwrite')
        const store = transaction.objectStore(STORE)
        let refused: unknown = null
        transaction.addEventListener('complete', () => resolve())
        transaction.addEventListener('abort', () =>
          reject(refused ?? readable(transaction.error) ?? new Error('IndexedDB aborted.')),
        )
        const reading: IDBRequest<unknown> = store.get(key)
        reading.addEventListener('success', () => {
          try {
            store.put(change(bytesOf(reading.result)), key)
          } catch (error) {
            refused = error
            transaction.abort()
          }
        })
      })
    },

    async delete(key) {
      await run(await connection(), 'readwrite', (store) => store.delete(key))
    },

    async keys(prefix) {
      const all = await run<IDBValidKey[]>(await connection(), 'readonly', (store) =>
        store.getAllKeys(),
      )
      const strings = all.filter((key): key is string => typeof key === 'string')
      return prefix ? strings.filter((key) => key.startsWith(prefix)) : strings
    },

    async clear() {
      await run(await connection(), 'readwrite', (store) => store.clear())
    },
  }
}

/**
 * Erase everything Kanbo has ever written, including the database itself.
 *
 * `clear()` empties the store; this removes it. The difference matters for the
 * promise the settings screen makes — after this, a forensic look at the
 * profile finds no Kanbo database, not an empty one.
 *
 * Only Kanbo's own, though. GitHub Pages serves every project of the account
 * from one origin, so localStorage, sessionStorage, the caches and service
 * worker registrations are shared with dozens of unrelated apps: clearing them
 * wholesale would erase their data too. Everything here is picked by name —
 * our databases, the `kanbo.` keys, our own caches, and a worker only if
 * its scope is this app's own path.
 */
// `kanbo-sealed` holds the sealed token; `kanbo-keys` the key of the version before it.
export const KANBO_DATABASES = [DATABASE, 'kanbo-sealed', 'kanbo-keys'] as const
/**
 * Named one by one, like the databases: another app of the same origin may well
 * have a name that begins like ours. No version so far has opened a cache; one
 * that does adds its name here.
 */
const KANBO_CACHES: readonly string[] = ['kanbo-assets']
const KEY_PREFIX = 'kanbo.'

function deleteDatabase(name: string): Promise<void> {
  return new Promise<void>((resolve) => {
    const request = indexedDB.deleteDatabase(name)
    // Every outcome resolves: a database that refuses to delete must not leave
    // the user staring at a spinner on the one screen that promised finality.
    request.addEventListener('success', () => resolve())
    request.addEventListener('error', () => resolve())
    request.addEventListener('blocked', () => resolve())
  })
}

function removeOwnKeys(area: globalThis.Storage): void {
  const ours: string[] = []
  for (let index = 0; index < area.length; index++) {
    const key = area.key(index)
    if (key?.startsWith(KEY_PREFIX)) ours.push(key)
  }
  for (const key of ours) area.removeItem(key)
}

export async function wipeEverything(): Promise<void> {
  await Promise.all(KANBO_DATABASES.map(deleteDatabase))

  for (const area of ['localStorage', 'sessionStorage'] as const) {
    try {
      removeOwnKeys(globalThis[area])
    } catch {
      // Storage may be blocked entirely; nothing was written in that case either.
    }
  }

  if ('caches' in globalThis) {
    const names = await caches.keys()
    await Promise.all(
      names.filter((name) => KANBO_CACHES.includes(name)).map((name) => caches.delete(name)),
    )
  }

  if ('serviceWorker' in navigator) {
    const ownScope = new URL('./', document.baseURI).href
    const registrations = await navigator.serviceWorker.getRegistrations()
    await Promise.all(
      registrations
        .filter((registration) => registration.scope.startsWith(ownScope))
        .map((registration) => registration.unregister()),
    )
  }
}

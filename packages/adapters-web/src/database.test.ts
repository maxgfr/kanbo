import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { beforeEach, describe, expect, it } from 'vitest'

import { browserStorage } from './storage.ts'

/** The database itself, as another tab of the browser would see it. */
beforeEach(() => {
  globalThis.indexedDB = new IDBFactory()
})

const bytes = (text: string) => new TextEncoder().encode(text)
const text = (value: Uint8Array | null) => (value === null ? null : new TextDecoder().decode(value))

function putRaw(value: unknown): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('kanbo', 1)
    request.addEventListener('success', () => {
      const transaction = request.result.transaction('vault', 'readwrite')
      transaction.objectStore('vault').put(value, 'log')
      transaction.addEventListener('complete', () => {
        request.result.close()
        resolve()
      })
    })
    request.addEventListener('error', () => reject(request.error))
  })
}

describe('browserStorage', () => {
  it('gives back what was stored, and null for what was not', async () => {
    const storage = browserStorage()
    expect(await storage.get('log')).toBeNull()
    await storage.set('log', bytes('one'))
    expect(text(await browserStorage().get('log'))).toBe('one')
  })

  it('does not report a value it does not understand as nothing stored', async () => {
    // "Nothing stored" is what a first run looks like, and a first run writes.
    const storage = browserStorage()
    await storage.set('log', bytes('one'))
    await putRaw('a string')
    await expect(storage.get('log')).rejects.toThrow(/could not be read/)
  })

  it('lets another tab delete the database', async () => {
    const storage = browserStorage()
    await storage.set('log', bytes('one'))

    const outcome = await new Promise<string>((resolve) => {
      const request = indexedDB.deleteDatabase('kanbo')
      request.addEventListener('success', () => resolve('deleted'))
      request.addEventListener('blocked', () => resolve('blocked'))
    })
    expect(outcome).toBe('deleted')
    expect(await storage.get('log')).toBeNull()
  })

  it('opens again after a time when it could not', async () => {
    const working = globalThis.indexedDB
    globalThis.indexedDB = {
      open() {
        throw new Error('Not now.')
      },
    } as unknown as IDBFactory
    const storage = browserStorage()
    await expect(storage.get('log')).rejects.toThrow('Not now.')

    globalThis.indexedDB = working
    expect(await storage.get('log')).toBeNull()
  })
})

describe('update', () => {
  it('runs one after the other, whichever tab asks', async () => {
    const tabs = [browserStorage(), browserStorage()]
    await Promise.all(
      Array.from({ length: 10 }, (_, at) =>
        tabs[at % 2]!.update!('log', (current) => bytes(`${text(current) ?? ''}${at}`)),
      ),
    )
    expect(text(await tabs[0]!.get('log'))).toHaveLength(10)
  })

  it('leaves the stored value alone when the change is refused', async () => {
    const storage = browserStorage()
    await storage.set('log', bytes('one'))
    await expect(
      storage.update!('log', () => {
        throw new Error('No.')
      }),
    ).rejects.toThrow('No.')
    expect(text(await storage.get('log'))).toBe('one')
  })
})

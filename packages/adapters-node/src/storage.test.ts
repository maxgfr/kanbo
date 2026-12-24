import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { fileStorage } from './index.ts'

let root: string

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'kanbo-storage-'))
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

/**
 * The whole history is one value here.
 *
 * Written in place, it spent the time of the write truncated: another command
 * reading then met half a log, and one interrupted then left half a log for good.
 */
describe('replacing a value', () => {
  it('never shows a reader anything but a whole one', async () => {
    const storage = fileStorage(root)
    const size = 8_000_000
    await storage.set('log', new Uint8Array(size))

    let writing = true
    const seen = new Set<number>()
    const reader = (async () => {
      while (writing) seen.add((await storage.get('log'))?.length ?? -1)
    })()
    for (let round = 0; round < 10; round++) await storage.set('log', new Uint8Array(size))
    writing = false
    await reader

    expect([...seen]).toEqual([size])
  })

  it('leaves nothing beside it', async () => {
    const storage = fileStorage(root)
    await Promise.all(['a', 'b'].map((text) => storage.set('log', new TextEncoder().encode(text))))
    expect(await readdir(root)).toEqual(['log.bin'])
    expect(await storage.keys()).toEqual(['log'])
  })
})

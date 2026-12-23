import { exportJson } from '@kanbo/core'
import { describe, expect, it } from 'vitest'

import { readImport } from './importFile.ts'
import { Store, seedOperations } from './store.ts'
import { fakePorts } from './testing.tsx'

async function projectNamed(name: string, prefix: string) {
  const ports = fakePorts()
  const own = { ...ports, random: { id: () => `${prefix}-${ports.random.id()}` } }
  const store = new Store(own, prefix)
  await store.dispatch(...seedOperations(own, name, 'KAN'))
  return store
}

describe('readImport', () => {
  it('recognises a copy of the project that is open', async () => {
    const store = await projectNamed('Apollo', 'a')
    const file = exportJson(store.getLog(), 0)
    expect(readImport(file, store.getLog()).other).toBeNull()
  })

  it('takes any project when there is none yet', async () => {
    const store = await projectNamed('Apollo', 'a')
    expect(readImport(exportJson(store.getLog(), 0), []).other).toBeNull()
  })

  it('names the project when it is another one', async () => {
    const [mine, theirs] = await Promise.all([
      projectNamed('Apollo', 'a'),
      projectNamed('Gemini', 'b'),
    ])
    const incoming = readImport(exportJson(theirs.getLog(), 0), mine.getLog())
    expect(incoming.other).toEqual({ name: 'Gemini', items: 0 })
  })
})

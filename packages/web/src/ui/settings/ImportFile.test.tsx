/** @vitest-environment jsdom */
import { exportJson, newItem } from '@kanbo/core'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'

import { Store, seedOperations } from '../../state/store.ts'
import { Harness, fakePorts } from '../../state/testing.tsx'
import { ImportFile } from './ImportFile.tsx'

afterEach(cleanup)

async function project(name: string, prefix: string) {
  const ports = fakePorts()
  const own = { ...ports, random: { id: () => `${prefix}-${ports.random.id()}` } }
  const store = new Store(own, prefix)
  await store.dispatch(...seedOperations(own, name, 'KAN'))
  await store.dispatch({
    kind: 'item.create',
    item: newItem(store.getProject(), own, { title: `A card of ${name}` }),
  })
  return store
}

const fileOf = (store: Store) =>
  new File([exportJson(store.getLog(), 0)], 'kanbo.json', { type: 'application/json' })

async function pick(store: Store, file: File) {
  const user = userEvent.setup()
  render(
    <Harness store={store}>
      <ImportFile label="Import" />
    </Harness>,
  )
  await user.upload(screen.getByLabelText('Import a Kanbo export'), file)
  return user
}

describe('importing a file', () => {
  it('opens a project on a browser that has none', async () => {
    const store = new Store(fakePorts(), 'fresh')
    await pick(store, fileOf(await project('Apollo', 'a')))

    await screen.findByText(/Merged \d+ new operations/)
    expect(store.getProject()).toMatchObject({ name: 'Apollo' })
    expect(store.getProject().items).toHaveLength(1)
  })

  it('asks before it puts another project on this board', async () => {
    const mine = await project('Apollo', 'a')
    const columns = mine.getProject().statuses.length
    const user = await pick(mine, fileOf(await project('Gemini', 'b')))

    await screen.findByText(/holds another project, “Gemini”/)
    expect(mine.getProject().statuses).toHaveLength(columns)

    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(mine.getProject().name).toBe('Apollo')
  })

  it('changes nothing for a damaged file, and says so', async () => {
    const mine = await project('Apollo', 'a')
    const before = mine.getLog()
    const damaged = new File(['{"kanbo":1,"operations":[{"kind":"item.create"}]}'], 'k.json', {
      type: 'application/json',
    })
    await pick(mine, damaged)

    await screen.findByText(/Nothing was imported/)
    expect(mine.getLog()).toBe(before)
  })
})

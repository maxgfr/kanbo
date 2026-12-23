import { ISSUE_FIELD, type RemoteIssue, itemById, newItem } from '@kanbo/core'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { settleLink, syncIssues } from './issues.ts'
import { Store, seedOperations } from './store.ts'
import { fakePorts } from './testing.tsx'

/** A forge with one open issue. */
const forge = vi.hoisted(() => ({
  repository: 'https://api.github.com/repos/o/r',
  listIssues: vi.fn<() => Promise<unknown[]>>(),
  updateIssue: vi.fn<(number: number, patch: object) => Promise<unknown>>(),
}))
vi.mock('./sync.ts', () => ({ buildProvider: async () => ({ provider: forge }) }))

const open: RemoteIssue = {
  number: 1,
  title: 'Login throws',
  body: '',
  state: 'open',
  labels: [],
  assignees: [],
  url: '',
  updatedAt: 1000,
}

beforeEach(() => {
  forge.listIssues.mockReset().mockResolvedValue([open])
  forge.updateIssue.mockReset().mockResolvedValue(open)
})

/** A board with one finished card that carries the number 1 and nothing else. */
async function finishedCard() {
  const ports = fakePorts()
  const store = new Store(ports, 'test-device')
  await store.dispatch(...seedOperations(ports, 'Apollo', 'KAN'))
  const done = store.getProject().statuses.find((status) => status.category === 'done')!
  const item = newItem(store.getProject(), ports, { title: 'Pay the bill', statusId: done.id })
  await store.dispatch({ kind: 'item.create', item })
  await store.dispatch({ kind: 'item.setField', itemId: item.id, fieldId: ISSUE_FIELD, value: 1 })
  return { store, item: () => itemById(store.getProject(), item.id)! }
}

describe('a forge that refuses the update', () => {
  it('is what the report says, not that everything matches', async () => {
    const { store } = await finishedCard()
    const { unconfirmed, repository } = await syncIssues(store)
    await settleLink(store, unconfirmed![0]!, repository!, true)
    forge.updateIssue.mockRejectedValue(new Error('GitHub refused the request (403).'))

    const report = await syncIssues(store)
    expect(report.pushed).toBe(0)
    expect(report.message).toBe('Could not update #1: GitHub refused the request (403).')
  })
})

describe('a card linked before the repository was recorded', () => {
  it('closes nothing, is not imported again, and is asked about', async () => {
    const { store } = await finishedCard()
    const report = await syncIssues(store)

    expect(forge.updateIssue).not.toHaveBeenCalled()
    expect(store.getProject().items).toHaveLength(1)
    expect(report.message).toMatch(/1 card may mirror an issue of another repository/)
    expect(report.unconfirmed).toHaveLength(1)
  })

  it('closes the issue once somebody has said that it is the same', async () => {
    const { store } = await finishedCard()
    const { unconfirmed, repository } = await syncIssues(store)
    await settleLink(store, unconfirmed![0]!, repository!, true)
    await syncIssues(store)
    expect(forge.updateIssue).toHaveBeenCalledWith(1, { state: 'closed' })
  })

  it('makes room for the issue once somebody has said that it is another', async () => {
    const { store, item } = await finishedCard()
    const { unconfirmed, repository } = await syncIssues(store)
    await settleLink(store, unconfirmed![0]!, repository!, false)
    expect((await syncIssues(store)).imported).toBe(1)
    expect(item().fields[ISSUE_FIELD]).toBeNull()
    expect(forge.updateIssue).not.toHaveBeenCalled()
  })
})

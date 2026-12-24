import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { FIRST_KEY, byOrder, exportJson, newItem } from '@kanbo/core'

import { openWorkspace } from './session.ts'
import { columnReorder } from './write-more.ts'
import { claimMe, importOperations, init, itemAssign, itemCreate, itemMove } from './write.ts'

/**
 * The write actions, against a real store in a scratch directory.
 *
 * Nothing is mocked. The `Storage` port would let these run on a fake, but the
 * thing most likely to break is the boundary between the domain and a disk, and
 * a fake is exactly where that stops being tested.
 */
let root: string

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'kanbo-workspace-'))
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

describe('creating a project', () => {
  it('takes the key from the name when nobody gives one', async () => {
    const { result } = await init(await openWorkspace(root), 'Apollo', null)
    expect(result.key).toBe('APO')
  })

  it('refuses a second time', async () => {
    const { workspace } = await init(await openWorkspace(root), 'Apollo', 'APL')
    await expect(init(workspace, 'Gemini', 'GEM')).rejects.toThrow('already exists')
  })

  /**
   * The guard used to read "has columns", not "has a project".
   *
   * Deleting every column turns out to be impossible — the reducer drops a
   * `status.delete` whose `moveToId` is not a column, so the last one cannot
   * go. But a log with a project and no columns is still reachable the other
   * way: `kanbo import` merges whatever operations it is handed, and an export
   * carrying a `project.set` and no statuses is a perfectly well-formed one.
   * Under the old guard, `init` would then stack a second project onto it.
   */
  it('refuses on a log that names a project but has no columns', async () => {
    const opened = await openWorkspace(root)
    const named = await opened.commit({
      kind: 'project.set',
      patch: { name: 'Apollo', key: 'APL' },
    })

    expect(named.project.statuses).toHaveLength(0)
    expect(named.project.name).toBe('Apollo')
    await expect(init(named, 'Gemini', 'GEM')).rejects.toThrow('already exists')
  })
})

describe('what a terminal writes', () => {
  it('signs its changes with whoever claimed this machine', async () => {
    const opened = await init(await openWorkspace(root), 'Apollo', 'APL')
    const created = await itemCreate(opened.workspace, { title: 'Ship the departure board' })
    const assigned = await itemAssign(created.workspace, 'APL-1', 'Ada Lovelace')
    const claimed = await claimMe(assigned.workspace, 'Ada Lovelace')

    const after = await itemCreate(claimed.workspace, { title: 'Cut the release' })
    const last = after.workspace.log.at(-1)!

    // Every operation used to be authored by null, even with `me` two lines
    // away, so the history could never name a CLI user.
    expect(last.authorId).toBe(claimed.result!.id)
  })

  it('leaves the author null while nobody has claimed the machine', async () => {
    const opened = await init(await openWorkspace(root), 'Apollo', 'APL')
    const created = await itemCreate(opened.workspace, { title: 'Ship it' })

    expect(created.workspace.log.at(-1)!.authorId).toBeNull()
  })

  it('survives being reopened, because the log is the state', async () => {
    const opened = await init(await openWorkspace(root), 'Apollo', 'APL')
    await itemCreate(opened.workspace, { title: 'Ship the departure board' })

    const reopened = await openWorkspace(root)
    expect(reopened.project.items.map((item) => item.title)).toEqual(['Ship the departure board'])
  })
})

describe('moving a card', () => {
  it('names the columns rather than guessing when the name is wrong', async () => {
    const opened = await init(await openWorkspace(root), 'Apollo', 'APL')
    const created = await itemCreate(opened.workspace, { title: 'Ship it' })

    await expect(itemMove(created.workspace, 'APL-1', 'Shipped')).rejects.toThrow(
      'No column called "Shipped"',
    )
  })

  it('moves it, in one operation carrying both status and position', async () => {
    const opened = await init(await openWorkspace(root), 'Apollo', 'APL')
    const created = await itemCreate(opened.workspace, { title: 'Ship it' })
    const moved = await itemMove(created.workspace, 'APL-1', 'in progress')

    expect(moved.result.status.name).toBe('In Progress')
    expect(moved.workspace.log.at(-1)!.kind).toBe('item.move')
  })

  it('puts it between two cards that two devices added offline', async () => {
    const { workspace } = await init(await openWorkspace(root), 'Apollo', 'APL')
    const tied = ['One', 'Two', 'Three'].map((title, at) => ({
      ...newItem(workspace.project, workspace.ports, { title }),
      ref: `APL-${at + 1}`,
      order: FIRST_KEY,
    }))
    const before = await workspace.commit(
      ...tied.map((item) => ({ kind: 'item.create' as const, item })),
    )
    const [first, second, third] = before.project.items.toSorted(byOrder)

    const column = before.project.statuses.find((status) => status.id === third!.statusId)!
    const { workspace: after } = await itemMove(before, third!.ref, column.name, 1)
    expect(after.project.items.toSorted(byOrder).map((item) => item.id)).toEqual([
      first!.id,
      third!.id,
      second!.id,
    ])
  })

  it('does the same for a column between two that share a place', async () => {
    const { workspace } = await init(await openWorkspace(root), 'Apollo', 'APL')
    const before = await workspace.commit(
      ...workspace.project.statuses.map((status) => ({
        kind: 'status.upsert' as const,
        status: { ...status, order: FIRST_KEY },
      })),
    )
    const names = before.project.statuses.toSorted(byOrder).map((status) => status.name)

    const { workspace: after } = await columnReorder(before, names.at(-1)!, 1)
    const [first, ...others] = names.slice(0, -1)
    expect(after.project.statuses.toSorted(byOrder).map((status) => status.name)).toEqual([
      first,
      names.at(-1),
      ...others,
    ])
  })
})

/**
 * A command holds the project it opened while it waits: for a paste, for a
 * forge, for whoever drives the MCP server. The board moves on meanwhile.
 */
describe('two commands at once', () => {
  it('keeps the card another command added while this one was waiting', async () => {
    const { workspace } = await init(await openWorkspace(root), 'Apollo', 'APL')
    const waiting = await openWorkspace(root)
    const { result: card } = await itemCreate(workspace, { title: 'Added meanwhile' })

    const { workspace: after } = await itemCreate(waiting, { title: 'Added last' })
    const stored = await openWorkspace(root)
    expect(stored.project.items.map((item) => item.title).toSorted()).toEqual([
      'Added last',
      'Added meanwhile',
    ])
    expect(after.project.items).toContainEqual(expect.objectContaining({ id: card.id }))
  })

  it('keeps it through an import too', async () => {
    const { workspace } = await init(await openWorkspace(root), 'Apollo', 'APL')
    const waiting = await openWorkspace(root)
    const backup = exportJson(workspace.log, 0)
    await itemCreate(workspace, { title: 'Added meanwhile' })

    await importOperations(waiting, backup)
    expect((await openWorkspace(root)).project.items).toHaveLength(1)
  })
})

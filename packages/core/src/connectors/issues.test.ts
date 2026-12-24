import { describe, expect, it } from 'vitest'

import { itemById } from '../model/project.ts'
import { newItem } from '../ops/author.ts'
import { byOrder } from '../order/fractional.ts'
import { reduceOperations } from '../ops/reduce.ts'
import { anItem, op, statusOperations } from '../ops/testing.ts'
import type { Ports } from '../ports/index.ts'
import {
  ISSUE_FIELD,
  ISSUE_REPOSITORY_FIELD,
  type RemoteIssue,
  issueNumberOf,
  membersForHandles,
  operationsForImport,
  operationsForLink,
  operationsForSync,
  planIssueSync,
  pushStates,
  typeFromLabels,
} from './issues.ts'

function anIssue(number: number, overrides: Partial<RemoteIssue> = {}): RemoteIssue {
  return {
    number,
    title: `Issue ${number}`,
    body: '',
    state: 'open',
    labels: [],
    assignees: [],
    url: `https://github.com/o/r/issues/${number}`,
    updatedAt: 1000,
    ...overrides,
  }
}

const DONE = new Set(['done'])
const REPOSITORY = 'https://api.github.com/repos/o/r'
/** What a card that mirrors issue #1 of that repository carries. */
const HERE = { [ISSUE_FIELD]: 1, [ISSUE_REPOSITORY_FIELD]: REPOSITORY }
const NOTHING = {
  repository: REPOSITORY,
  toCreate: [],
  toUpdate: [],
  toPush: [],
  unconfirmed: [],
}

function projectWith(...bodies: Parameters<typeof op>[2][]) {
  return reduceOperations([
    ...statusOperations(),
    ...bodies.map((body, index) => op('a', 10 + index, body)),
  ])
}

describe('typeFromLabels', () => {
  it('recognises the one convention that is close to universal', () => {
    expect(typeFromLabels(['bug'])).toBe('bug')
    expect(typeFromLabels(['Regression'])).toBe('bug')
  })

  it('does not guess beyond it', () => {
    // Retyping someone's work from a label that meant something else to them
    // is worse than defaulting.
    expect(typeFromLabels(['enhancement', 'epic', 'chore'])).toBe('task')
  })
})

describe('planIssueSync', () => {
  it('imports an issue nothing on the board mirrors', () => {
    const plan = planIssueSync(projectWith(), [anIssue(1)], DONE, REPOSITORY)
    expect(plan.toCreate.map((issue) => issue.number)).toEqual([1])
  })

  it('does nothing when both sides agree', () => {
    const project = projectWith({
      kind: 'item.create',
      item: anItem('1', { title: 'Issue 1', fields: HERE, updatedAt: 1000 }),
    })
    const plan = planIssueSync(project, [anIssue(1)], DONE, REPOSITORY)
    expect(plan).toEqual(NOTHING)
  })

  it('closes the issue when the card was finished here more recently', () => {
    const project = projectWith({
      kind: 'item.create',
      item: anItem('1', {
        title: 'Issue 1',
        statusId: 'done',
        fields: HERE,
        updatedAt: 2000,
      }),
    })
    const plan = planIssueSync(project, [anIssue(1, { updatedAt: 1000 })], DONE, REPOSITORY)
    expect(plan.toPush).toEqual([{ item: expect.anything(), number: 1, state: 'closed' }])
  })

  it('pulls the closure in when the issue was closed more recently', () => {
    const project = projectWith({
      kind: 'item.create',
      item: anItem('1', { title: 'Issue 1', fields: HERE, updatedAt: 1000 }),
    })
    const closed = anIssue(1, { state: 'closed', updatedAt: 2000 })
    const plan = planIssueSync(project, [closed], DONE, REPOSITORY)
    expect(plan.toUpdate).toHaveLength(1)
    expect(plan.toPush).toHaveLength(0)
  })

  it('takes the newer text when only the wording differs', () => {
    const project = projectWith({
      kind: 'item.create',
      item: anItem('1', { title: 'Old title', fields: HERE, updatedAt: 1000 }),
    })
    const renamed = anIssue(1, { title: 'New title', updatedAt: 2000 })
    const plan = planIssueSync(project, [renamed], DONE, REPOSITORY)
    expect(plan.toUpdate[0]?.issue.title).toBe('New title')
  })

  it('leaves a simultaneous edit alone rather than picking a side', () => {
    // Identical timestamps from two systems carry no information about order.
    // Doing nothing is honest; guessing would silently overwrite someone.
    const project = projectWith({
      kind: 'item.create',
      item: anItem('1', { title: 'Here', fields: HERE, updatedAt: 1000 }),
    })
    const there = anIssue(1, { title: 'There', updatedAt: 1000 })
    const plan = planIssueSync(project, [there], DONE, REPOSITORY)
    expect(plan.toUpdate).toHaveLength(0)
    expect(plan.toPush).toHaveLength(0)
  })

  it('ignores cards that were never linked to an issue', () => {
    const project = projectWith({ kind: 'item.create', item: anItem('1') })
    const plan = planIssueSync(project, [], DONE, REPOSITORY)
    expect(plan).toEqual(NOTHING)
  })
})

describe('a card whose text was edited here', () => {
  const log = [
    ...statusOperations(),
    op('a', 10, {
      kind: 'item.create',
      item: anItem('1', { title: 'Issue 1', description: 'Before', fields: HERE }),
    }),
    op(
      'a',
      11,
      {
        kind: 'item.set',
        itemId: '1',
        patch: { title: 'Renamed here', description: 'After' },
      },
      2000,
    ),
  ]
  const sync = async (issue: RemoteIssue, operations = log) => {
    const plan = planIssueSync(reduceOperations(operations), [issue], DONE, REPOSITORY, operations)
    let written = issue
    await pushStates(
      {
        updateIssue: async (_, patch) => (written = { ...written, ...patch, updatedAt: 3000 }),
      },
      plan,
    )
    return { plan, issue: written }
  }

  it('sends it to the issue, and keeps it on the next sync', async () => {
    const first = await sync(anIssue(1, { body: 'Before', updatedAt: 1000 }))
    expect(first.issue).toMatchObject({ title: 'Renamed here', body: 'After', state: 'open' })
    // The forge is the newer side now: it must not hold the old text.
    expect((await sync(first.issue)).plan).toEqual(NOTHING)
  })

  it('sends it along with the state, which makes the issue the newer side too', async () => {
    const moved = [
      ...log,
      op('a', 12, { kind: 'item.move', itemId: '1', statusId: 'done', order: 'a' }, 2500),
    ]
    const first = await sync(anIssue(1, { body: 'Before', updatedAt: 1000 }), moved)
    expect(first.issue).toMatchObject({ title: 'Renamed here', body: 'After', state: 'closed' })
    expect((await sync(first.issue, moved)).plan).toEqual(NOTHING)
  })

  it('does not write over a text that nobody here has seen', async () => {
    const { plan, issue } = await sync(
      anIssue(1, { title: 'Renamed there', body: 'Before', updatedAt: 1000 }),
    )
    expect(plan.toPush).toEqual([
      { item: expect.anything(), number: 1, state: 'open', body: 'After' },
    ])
    expect(issue.title).toBe('Renamed there')
  })
})

describe('an issue number from another repository', () => {
  const OTHER = 'https://api.github.com/repos/o/other'
  const finished = (fields: Record<string, string | number>, title = 'Issue 1') =>
    projectWith({
      kind: 'item.create',
      item: anItem('1', { title, statusId: 'done', fields, updatedAt: 2000 }),
    })
  const open = anIssue(1, { updatedAt: 1000 })

  it('never closes the issue that has the same number here', () => {
    const project = finished(
      { [ISSUE_FIELD]: 1, [ISSUE_REPOSITORY_FIELD]: OTHER },
      'Something else',
    )
    const plan = planIssueSync(project, [open], DONE, REPOSITORY)
    // Two different issues, so this one becomes a card of its own.
    expect(plan).toEqual({ ...NOTHING, toCreate: [open] })
  })

  it('is asked about when the title matches too, as after a rename', () => {
    const project = finished({ [ISSUE_FIELD]: 1, [ISSUE_REPOSITORY_FIELD]: OTHER })
    const plan = planIssueSync(project, [open], DONE, REPOSITORY)
    expect(plan).toEqual({ ...NOTHING, unconfirmed: [{ item: project.items[0], issue: open }] })
  })

  it('is asked about when the card was linked before repositories were recorded', () => {
    const project = finished({ [ISSUE_FIELD]: 1 }, 'Something else')
    const plan = planIssueSync(project, [open], DONE, REPOSITORY)
    expect(plan).toEqual({ ...NOTHING, unconfirmed: [{ item: project.items[0], issue: open }] })
  })

  it('is not made newer than the issue by the confirmation', () => {
    // Open here and closed there since: the closure is the latest thing anybody
    // did. Saying "yes, the same issue" must not reopen it.
    const project = projectWith(
      { kind: 'item.create', item: anItem('1', { fields: { [ISSUE_FIELD]: 1 }, updatedAt: 1 }) },
      ...operationsForLink('1', 1, REPOSITORY),
    )
    const closed = anIssue(1, { state: 'closed', updatedAt: 5 })
    const plan = planIssueSync(project, [closed], DONE, REPOSITORY)
    expect(plan.toPush).toEqual([])
    expect(plan.toUpdate).toEqual([{ item: project.items[0], issue: closed }])
  })

  it('counts from the moment somebody confirms it', () => {
    const project = projectWith(
      {
        kind: 'item.create',
        item: anItem('1', { statusId: 'done', fields: { [ISSUE_FIELD]: 1 }, updatedAt: 2000 }),
      },
      ...operationsForLink('1', 1, REPOSITORY),
    )
    const plan = planIssueSync(project, [open], DONE, REPOSITORY)
    expect(plan.toPush).toEqual([{ item: project.items[0], number: 1, state: 'closed' }])
  })
})

describe('operationsForImport', () => {
  it('creates the item and tags it with the issue number', () => {
    let counter = 0
    const bodies = operationsForImport([anIssue(7)], REPOSITORY, (issue) =>
      anItem(`generated-${++counter}`, { title: issue.title }),
    )

    const project = reduceOperations([
      ...statusOperations(),
      ...bodies.map((body, index) => op('a', 20 + index, body)),
    ])

    // One item, and the tag reached it: calling the factory twice would create
    // one item and label a different, non-existent one.
    expect(project.items).toHaveLength(1)
    expect(issueNumberOf(project.items[0]!)).toBe(7)
    expect(project.items[0]!.fields[ISSUE_REPOSITORY_FIELD]).toBe(REPOSITORY)
    expect(itemById(project, 'generated-1')?.title).toBe('Issue 7')
  })
})

describe('operationsForSync', () => {
  /**
   * Ports that count, so two items made in one batch are distinguishable.
   */
  function ports(): Ports {
    let id = 0
    let now = 1_000_000
    return {
      clock: { now: () => (now += 1000) },
      random: { id: () => `id-${++id}` },
      storage: {
        get: async () => null,
        set: async () => {},
        delete: async () => {},
        keys: async () => [],
        clear: async () => {},
      },
    }
  }

  /** Import several issues at once, exactly as both callers do. */
  function importing(issues: readonly RemoteIssue[]) {
    const project = { ...projectWith(), key: 'SHR', nextRef: 3 }
    const runtime = ports()
    const plan = planIssueSync(project, issues, DONE, REPOSITORY)
    const bodies = operationsForSync(project, plan, (issue) =>
      newItem(project, runtime, { title: issue.title }),
    )
    return reduceOperations([
      ...statusOperations(),
      ...bodies.map((body, index) => op('a', 30 + index, body)),
    ])
  }

  it('gives each imported issue its own reference', () => {
    // `newItem` reads `nextRef` off the snapshot it is handed, and every call in
    // a batch is handed the same one. Left alone, importing a repository lands
    // every card on SHR-3: `kanbo show SHR-3` then refuses as ambiguous, and a
    // pull request naming SHR-3 attaches itself to all of them.
    const project = importing([anIssue(1), anIssue(2), anIssue(3)])

    const refs = project.items.map((item) => item.ref)
    expect(new Set(refs).size).toBe(3)
    expect(refs.toSorted()).toEqual(['SHR-3', 'SHR-4', 'SHR-5'])
  })

  it('gives each imported issue its own place, in the order of the list', () => {
    const items = importing([anIssue(1), anIssue(2), anIssue(3)]).items.toSorted(byOrder)
    expect(new Set(items.map((item) => item.order)).size).toBe(3)
    expect(items.map((item) => item.title)).toEqual(['Issue 1', 'Issue 2', 'Issue 3'])
  })

  it('leaves the counter where the next card can take it', () => {
    expect(importing([anIssue(1), anIssue(2)]).nextRef).toBe(5)
  })
})

/**
 * What the forge handle is for — and it was for nothing until now. Both
 * connectors have always read `assignees` off an issue and nothing looked at
 * them, which made the handle a field you could fill in and never spend.
 */
describe('membersForHandles', () => {
  const team = projectWith(
    { kind: 'member.upsert', member: { id: 'ada', name: 'Ada Lovelace', handle: 'ada' } },
    { kind: 'member.upsert', member: { id: 'alan', name: 'Alan Turing', handle: '@alan' } },
    { kind: 'member.upsert', member: { id: 'grace', name: 'Grace Hopper', handle: null } },
  )

  it('maps a login to the person who claims it', () => {
    expect(membersForHandles(team, ['ada'])).toEqual(['ada'])
  })

  it('ignores the @ on either side, since forges and people disagree about it', () => {
    expect(membersForHandles(team, ['@ada'])).toEqual(['ada'])
    expect(membersForHandles(team, ['alan'])).toEqual(['alan'])
  })

  it('matches regardless of case', () => {
    expect(membersForHandles(team, ['ADA'])).toEqual(['ada'])
  })

  it('drops a login nobody claims rather than inventing a member', () => {
    // Importing a repository would otherwise fill the team with every drive-by
    // contributor it ever had, and a person on this board is one somebody
    // agreed to.
    expect(membersForHandles(team, ['stranger'])).toEqual([])
  })

  it('ignores people who never gave a handle', () => {
    expect(membersForHandles(team, ['grace', 'Grace Hopper'])).toEqual([])
  })

  it('returns each person once, however many logins point at them', () => {
    expect(membersForHandles(team, ['ada', '@ada', 'ADA'])).toEqual(['ada'])
  })

  it('answers nothing for a project with no team', () => {
    expect(membersForHandles(projectWith(), ['ada'])).toEqual([])
  })
})

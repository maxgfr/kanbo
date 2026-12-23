import { describe, expect, it } from 'vitest'

import {
  EXPORT_FORMAT,
  ImportError,
  exportCsv,
  exportJson,
  importJson,
  mergeImport,
} from './portability.ts'
import { reduceOperations } from './ops/reduce.ts'
import { anItem, op, statusOperations } from './ops/testing.ts'

const log = [
  ...statusOperations(),
  op('a', 10, {
    kind: 'item.create',
    item: anItem('1', {
      ref: 'KAN-1',
      title: 'A title, with a comma',
      estimate: 5,
      completedAt: 1000,
    }),
  }),
  op('a', 11, { kind: 'item.set', itemId: '1', patch: { priority: 'p0' } }),
]

describe('exportJson', () => {
  it('carries the operations, not a snapshot of the board', () => {
    // The log is the thing of value; a rendering of the current state would
    // lose the history every metric is computed from.
    const parsed = JSON.parse(exportJson(log, 5000)) as { operations: unknown[] }
    expect(parsed.operations).toHaveLength(log.length)
  })

  it('round-trips exactly', () => {
    const back = importJson(exportJson(log, 5000))
    expect(reduceOperations(back)).toEqual(reduceOperations(log))
  })
})

describe('importJson', () => {
  it('refuses a file that is not JSON', () => {
    expect(() => importJson('nonsense')).toThrow(ImportError)
  })

  it('refuses JSON that is not an export', () => {
    expect(() => importJson('{"hello":"world"}')).toThrow(ImportError)
  })

  it('refuses a newer format outright rather than reading part of it', () => {
    // Importing three quarters of someone's project and calling it done is the
    // worst available outcome.
    const future = JSON.stringify({ kanbo: EXPORT_FORMAT + 1, operations: [] })
    expect(() => importJson(future)).toThrow(/newer version/)
  })

  it('accepts an export with no operations in it', () => {
    expect(importJson(JSON.stringify({ kanbo: EXPORT_FORMAT, operations: [] }))).toEqual([])
  })
})

describe('a damaged export', () => {
  const file = (...operations: unknown[]) =>
    JSON.stringify({ kanbo: EXPORT_FORMAT, schema: 1, exportedAt: 0, operations })
  const created = log.find((operation) => operation.kind === 'item.create')!

  it.each([
    ['an operation that is not an object', null],
    ['an operation without an id', { ...created, id: undefined }],
    ['a counter that is a word', { ...created, lamport: 'ten' }],
    // Every edit made afterwards would lose to this one, for good.
    ['a counter that nothing can come after', { ...created, lamport: 1e300 }],
    ['a date outside of any calendar', { ...created, at: 1e20 }],
    ['an item without a title', { ...created, item: { ...anItem('1'), title: undefined } }],
    ['labels that are not a list', { ...created, item: { ...anItem('1'), labels: 'red' } }],
    [
      'a patch that is missing',
      { ...op('a', 12, { kind: 'item.delete', itemId: '1' }), kind: 'item.set' },
    ],
    [
      'a project change that replaces every card',
      { ...op('a', 12, { kind: 'project.set', patch: {} }), patch: { name: 'New', items: [] } },
    ],
    [
      'a card change that replaces its links',
      {
        ...op('a', 12, { kind: 'item.set', itemId: '1', patch: {} }),
        patch: { title: 'New', links: null },
      },
    ],
    ['a column without a place', { ...log[0], status: { id: 's', name: 'S' } }],
  ])('is refused as a whole for %s', (_, damaged) => {
    expect(() => importJson(file(...log, damaged))).toThrow(ImportError)
  })

  it('says which operation it is', () => {
    expect(() => importJson(file(created, { ...created, id: '' }))).toThrow(/operation 2/)
  })

  it('is not one that holds a setting this version does not know', () => {
    const renamed = op('a', 12, { kind: 'project.set', patch: {} })
    const newer = { ...renamed, patch: { name: 'N', icon: 'x' } }
    expect(importJson(file(...log, newer))).toHaveLength(log.length + 1)
  })

  it('is not one that holds a kind this version does not know', () => {
    const retired = { ...op('a', 12, { kind: 'item.delete', itemId: '1' }), kind: 'view.upsert' }
    expect(importJson(file(...log, retired))).toHaveLength(log.length + 1)
  })
})

describe('mergeImport', () => {
  it('adds rather than replaces, and stays idempotent', () => {
    const incoming = importJson(exportJson(log, 5000))
    const once = mergeImport([], incoming)
    expect(mergeImport(once, incoming)).toHaveLength(once.length)
  })

  it('keeps local work that the import does not contain', () => {
    const local = [op('b', 20, { kind: 'item.create', item: anItem('local') })]
    const merged = mergeImport(local, importJson(exportJson(log, 5000)))
    expect(
      reduceOperations(merged)
        .items.map((item) => item.id)
        .toSorted(),
    ).toEqual(['1', 'local'])
  })
})

describe('exportCsv', () => {
  const csv = exportCsv(reduceOperations(log))

  it('starts with a header row', () => {
    expect(csv.split('\n')[0]).toContain('ref,title,type,status')
  })

  it('quotes a value containing a comma, so the file opens correctly', () => {
    expect(csv).toContain('"A title, with a comma"')
  })

  it('resolves ids to names, since a spreadsheet cannot look them up', () => {
    expect(csv).toContain('Backlog')
  })

  it('leaves an unset value blank rather than writing null', () => {
    const empty = exportCsv(
      reduceOperations([
        ...statusOperations(),
        op('a', 10, { kind: 'item.create', item: anItem('2') }),
      ]),
    )
    expect(empty).not.toContain('null')
  })

  it('quotes a title that holds a line break of any sort', () => {
    const csvOf = (title: string) =>
      exportCsv(
        reduceOperations([
          ...statusOperations(),
          op('a', 10, { kind: 'item.create', item: anItem('2', { title }) }),
        ]),
      )
    expect(csvOf('one\rtwo')).toContain('"one\rtwo"')
  })

  it('does not let a title run as a formula in a spreadsheet', () => {
    const csvWithFormula = exportCsv(
      reduceOperations([
        ...statusOperations(),
        op('a', 10, {
          kind: 'item.create',
          item: anItem('2', { title: '=HYPERLINK("https://example.org","Open")', estimate: -1 }),
        }),
      ]),
    )
    expect(csvWithFormula).toContain(`"'=HYPERLINK(`)
    // A number stays a number.
    expect(csvWithFormula).toContain(',-1,')
  })
})

/**
 * Writing operations, as opposed to reading them.
 *
 * Every operation needs an id, a device, a Lamport counter and a timestamp, and
 * getting any of the four wrong breaks the merge in a way that only shows up
 * once two devices disagree. So nothing constructs an operation by hand: the
 * builder below is the only way to make one, and it takes its id and clock from
 * the injected ports so tests stay deterministic.
 */
import { itemById } from '../model/project.ts'
import type { Item, LinkType, Project, Status } from '../model/types.ts'
import { FIRST_KEY, byOrder, keyBetween, keysBetween } from '../order/fractional.ts'
import type { Ports } from '../ports/index.ts'
import { nextLamport } from './log.ts'
import type { Operation, OperationBody } from './types.ts'

export type Author = {
  readonly deviceId: string
  readonly authorId: string | null
}

export type Emit = (body: OperationBody) => Operation

/**
 * A builder seeded from the log the device has already seen.
 *
 * The counter advances locally for each operation in a batch, so dragging a
 * card and renaming it in one gesture produces two operations that order
 * against each other correctly rather than tying.
 */
export function operationBuilder(ports: Ports, author: Author, log: readonly Operation[]): Emit {
  let lamport = nextLamport(log)
  return (body) => ({
    id: ports.random.id(),
    deviceId: author.deviceId,
    lamport: lamport++,
    at: ports.clock.now(),
    authorId: author.authorId,
    ...body,
  })
}

/**
 * The reference an item takes when it is the `offset`-th created against this
 * snapshot of the project.
 *
 * The counter only advances when an operation is reduced, so every item built
 * from one snapshot would otherwise claim the same number. That is fine for a
 * single card and wrong for a batch, which is why anything creating several at
 * once counts its own offset rather than calling `newItem` repeatedly and
 * hoping.
 */
export function refAt(project: Project, offset = 0): string {
  return `${project.key}-${project.nextRef + offset}`
}

/**
 * A new item, placed at the top of its column.
 *
 * The reference (`KAN-42`) is allocated from the project's counter. Two devices
 * offline at once can allocate the same number — the id stays unique, so
 * nothing breaks, and the merge keeps both items. A duplicated reference is a
 * cosmetic problem; a lost item would not be.
 */
export function newItem(
  project: Project,
  ports: Ports,
  patch: Partial<Item> & { readonly title: string },
): Item {
  const statusId = patch.statusId ?? project.statuses.toSorted(byOrder)[0]?.id ?? ''
  const first = project.items
    .filter((item) => item.statusId === statusId)
    .toSorted(byOrder)[0]?.order

  const now = ports.clock.now()
  return {
    id: ports.random.id(),
    ref: refAt(project),
    description: '',
    type: 'task',
    statusId,
    priority: 'p2',
    estimate: null,
    assignees: [],
    labels: [],
    milestoneId: null,
    iterationId: null,
    parentId: null,
    links: [],
    order: first ? keyBetween(null, first) : FIRST_KEY,
    fields: {},
    dueOn: null,
    createdAt: now,
    updatedAt: now,
    startedAt: null,
    completedAt: null,
    archived: false,
    ...patch,
  }
}

type Placed = { readonly id: string; readonly order: string }

/**
 * A key for position `index` among `others`, and new keys for whoever is in
 * the way.
 *
 * Two devices adding to the top of the same column offline both compute the
 * same key, and there is no key between two equal ones. The neighbour below
 * takes a new key then, along with every other one tied with it: the order on
 * screen stays the same, and the gap somebody dropped into exists.
 */
function makeRoom<T extends Placed>(
  others: readonly T[],
  index: number,
): { readonly order: string; readonly rekeyed: readonly { of: T; order: string }[] } {
  const clamped = Math.max(0, Math.min(index, others.length))
  const before = clamped > 0 ? (others[clamped - 1]?.order ?? null) : null
  const tied = others.slice(clamped).filter((other) => other.order === before)
  const after = others[clamped + tied.length]?.order ?? null

  const [order = FIRST_KEY, ...rest] = keysBetween(before, after, tied.length + 1)
  return { order, rekeyed: tied.map((of, at) => ({ of, order: rest[at] ?? of.order })) }
}

/**
 * What dropping a card into `statusId` at position `index` writes.
 *
 * The dragged card is removed from the column before the neighbours are read,
 * because otherwise dropping a card one place down would compute its new key
 * from itself and produce no movement at all.
 *
 * One move, nearly always. A neighbour that has to make room is given its key
 * with `item.set` rather than a move of its own: it did not go anywhere, and a
 * move would bring it back to this column if somebody else had just finished
 * it, or restart its clock.
 */
export function operationsForDrop(
  project: Project,
  itemId: string,
  statusId: string,
  index: number,
): readonly OperationBody[] {
  const column = project.items.filter((item) => item.statusId === statusId)
  return dropAmong(column, itemId, statusId, index)
}

/**
 * The same for the backlog, which is one list of every column's cards.
 *
 * Making room is the ordinary case there. Keys are only given out within a
 * column, so the first card of each one usually has the very same key.
 */
export function operationsForBacklogDrop(
  project: Project,
  itemId: string,
  index: number,
): readonly OperationBody[] {
  const item = itemById(project, itemId)
  return item ? dropAmong(project.items, itemId, item.statusId, index) : []
}

function dropAmong(
  items: readonly Item[],
  itemId: string,
  statusId: string,
  index: number,
): readonly OperationBody[] {
  const others = items.filter((item) => item.id !== itemId && !item.archived).toSorted(byOrder)

  const { order, rekeyed } = makeRoom(others, index)
  return [
    ...rekeyed.map(({ of, order: key }) => ({
      kind: 'item.set' as const,
      itemId: of.id,
      patch: { order: key },
    })),
    { kind: 'item.move', itemId, statusId, order },
  ]
}

/**
 * The columns to write when one is dragged to position `index`: that one, and
 * any that has to make room for it.
 *
 * The same removal trick as `operationsForDrop`, for the same reason: a column
 * read against a list that still contains it computes its new key from itself
 * and does not move.
 */
export function statusesForReorder(
  project: Project,
  status: Status,
  index: number,
): { readonly moved: Status; readonly rekeyed: readonly Status[] } {
  const others = project.statuses.filter((other) => other.id !== status.id).toSorted(byOrder)

  const { order, rekeyed } = makeRoom(others, index)
  return {
    moved: { ...status, order },
    rekeyed: rekeyed.map(({ of, order: key }) => ({ ...of, order: key })),
  }
}

/**
 * Would linking `fromId` → `toId` create a cycle?
 *
 * Checked before the operation is emitted, not after: a blocking cycle makes
 * the roadmap's critical path non-terminating, and once the operation is in the
 * log every device inherits the problem.
 */
export function wouldCycle(project: Project, fromId: string, toId: string): boolean {
  if (fromId === toId) return true

  const seen = new Set<string>()
  const stack = [toId]

  while (stack.length > 0) {
    const current = stack.pop()!
    if (current === fromId) return true
    if (seen.has(current)) continue
    seen.add(current)

    const item = itemById(project, current)
    if (!item) continue
    for (const link of item.links) {
      if (link.type === 'blocks') stack.push(link.itemId)
    }
  }
  return false
}

/**
 * The link written on the other item, so the pair reads the same from both ends.
 *
 * "A blocks B" and "B is blocked by A" are one fact, and a board that stored
 * only the half you happened to type would draw a roadmap arrow the other card
 * knew nothing about. The symmetric relations are their own inverse.
 */
export function mirrorLink(type: LinkType): LinkType {
  switch (type) {
    case 'blocks':
      return 'blocked-by'
    case 'blocked-by':
      return 'blocks'
    case 'relates-to':
      return 'relates-to'
    case 'duplicates':
      return 'duplicates'
  }
}

/**
 * Would linking these two, this way round, close a loop?
 *
 * Only the blocking pair can: an order of work that comes back to itself never
 * terminates, whereas a loop of "relates to" is not a loop at all — it is two
 * people saying the same true thing about each other.
 *
 * The direction matters and is easy to get backwards, which is the reason this
 * is a function rather than two lines at each call site. `blocked-by` on this
 * item means the *target* comes first, so the question is whether the target
 * already depends on it.
 */
export function linkClosesCycle(
  project: Project,
  itemId: string,
  targetId: string,
  type: LinkType,
): boolean {
  if (type === 'relates-to' || type === 'duplicates') return false
  return type === 'blocked-by'
    ? wouldCycle(project, targetId, itemId)
    : wouldCycle(project, itemId, targetId)
}

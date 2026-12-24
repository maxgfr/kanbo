/**
 * Issues and pull requests, on the same boundary as everything else.
 *
 * Optional by design: a provider that cannot do issues is still a perfectly
 * good backend for the operation log, so this is a separate interface a
 * provider may or may not implement. The domain asks whether it can before it
 * offers the feature.
 *
 * The mapping between an item and an issue is deliberately shallow. Kanbo owns
 * sprints, points, dependencies and order — none of which a forge has a place
 * for — while the forge owns the conversation. Trying to round-trip everything
 * would mean inventing labels to smuggle Kanbo's model into a system that does
 * not have it, and those labels become someone else's mess.
 */
import type { Item, ItemType, Project, Status } from '../model/types.ts'
import { byOrder, keysBetween } from '../order/fractional.ts'
import { refAt } from '../ops/author.ts'
import type { Operation, OperationBody } from '../ops/types.ts'

export type RemoteIssue = {
  readonly number: number
  readonly title: string
  readonly body: string
  readonly state: 'open' | 'closed'
  readonly labels: readonly string[]
  readonly assignees: readonly string[]
  readonly url: string
  readonly updatedAt: number
}

export type RemotePullRequest = {
  readonly number: number
  readonly title: string
  /** Needed to spot "closes #12" and the item reference people paste in. */
  readonly body: string
  readonly state: 'open' | 'closed' | 'merged'
  readonly draft: boolean
  readonly url: string
  readonly branch: string
  /** Null when no checks have reported yet — which is not the same as passing. */
  readonly checks: 'passing' | 'failing' | 'pending' | null
}

export interface IssueConnector {
  /** Which repository the numbers belong to: its address in the forge's API. */
  readonly repository: string
  listIssues(options: { readonly since?: number }): Promise<readonly RemoteIssue[]>
  createIssue(input: {
    readonly title: string
    readonly body: string
    readonly labels: readonly string[]
  }): Promise<RemoteIssue>
  updateIssue(
    number: number,
    patch: {
      readonly title?: string
      readonly body?: string
      readonly state?: 'open' | 'closed'
    },
  ): Promise<RemoteIssue>
  listPullRequests(): Promise<readonly RemotePullRequest[]>
}

export function hasIssues(provider: unknown): provider is IssueConnector {
  return (
    typeof provider === 'object' &&
    provider !== null &&
    typeof (provider as IssueConnector).listIssues === 'function'
  )
}

/** The custom field Kanbo uses to remember which issue an item mirrors. */
export const ISSUE_FIELD = 'github.issue'
/**
 * And which repository that issue is in, as `IssueConnector.repository`.
 *
 * A number alone says nothing: every repository has an issue #1. Beside the
 * number rather than in it, so that versions which only know the number go on
 * reading it.
 */
export const ISSUE_REPOSITORY_FIELD = 'github.issue.repository'
export const BRANCH_FIELD = 'github.branch'

export function issueNumberOf(item: Item): number | null {
  const value = item.fields[ISSUE_FIELD]
  return typeof value === 'number' ? value : null
}

/** The operations that make a card mirror an issue. */
export function operationsForLink(
  itemId: string,
  number: number,
  repository: string,
): readonly OperationBody[] {
  return [
    { kind: 'item.setField', itemId, fieldId: ISSUE_REPOSITORY_FIELD, value: repository },
    { kind: 'item.setField', itemId, fieldId: ISSUE_FIELD, value: number },
  ]
}

/** And the one that makes it stop. */
export function operationsForUnlink(itemId: string): readonly OperationBody[] {
  return [{ kind: 'item.setField', itemId, fieldId: ISSUE_FIELD, value: null }]
}

/**
 * Guess an item type from a forge's labels.
 *
 * Only `bug` is inferred, because it is the one label convention that is close
 * to universal. Guessing further would mean quietly retyping someone's work
 * from a label that meant something else to them.
 */
export function typeFromLabels(labels: readonly string[]): ItemType {
  return labels.some((label) => /^(bug|defect|regression)$/i.test(label)) ? 'bug' : 'task'
}

/**
 * Turn a forge's assignee logins into this project's people.
 *
 * This is what `Member.handle` is for, and until now it was for nothing: both
 * connectors have always read `assignees` off an issue, and nothing ever looked
 * at them. A handle is the only bridge available — a forge knows `@ada`, a
 * board knows "Ada Lovelace", and there is no directory to ask.
 *
 * A login nobody claims is dropped rather than invented as a new member.
 * Importing a repository would otherwise fill the team with every drive-by
 * contributor a project has ever had, and a person on the board is a person
 * somebody agreed to.
 */
export function membersForHandles(project: Project, logins: readonly string[]): readonly string[] {
  const byHandle = new Map<string, string>()
  for (const member of project.members) {
    if (member.handle) byHandle.set(member.handle.toLowerCase().replace(/^@/, ''), member.id)
  }

  const found = logins
    .map((login) => byHandle.get(login.toLowerCase().replace(/^@/, '')))
    .filter((id): id is string => id !== undefined)

  return [...new Set(found)]
}

/** What an issue is told: its state, and the text that was edited on the card. */
export type IssuePush = {
  readonly item: Item
  readonly number: number
  readonly state: 'open' | 'closed'
  readonly title?: string
  readonly body?: string
}

export type IssueSyncPlan = {
  readonly repository: string
  /** Issues with no matching item: they become new cards. */
  readonly toCreate: readonly RemoteIssue[]
  /** Items whose issue moved on: the card catches up. */
  readonly toUpdate: readonly { readonly item: Item; readonly issue: RemoteIssue }[]
  /** Items closed here whose issue is still open, and the reverse. */
  readonly toPush: readonly IssuePush[]
  /**
   * Cards that carry the number of an issue here, and may mean another one.
   * Nothing is done about either until a person says which it is.
   */
  readonly unconfirmed: readonly { readonly item: Item; readonly issue: RemoteIssue }[]
}

/** Every title and description each card has had, read off the log. */
function textsHeld(log: readonly Operation[]): (itemId: string, text: string) => boolean {
  const held = new Set<string>()
  const keep = (itemId: string, text: string | undefined) => {
    if (text !== undefined) held.add(`${itemId} ${text}`)
  }
  for (const operation of log) {
    if (operation.kind === 'item.create') {
      keep(operation.item.id, operation.item.title)
      keep(operation.item.id, operation.item.description)
    } else if (operation.kind === 'item.set') {
      keep(operation.itemId, operation.patch.title)
      keep(operation.itemId, operation.patch.description)
    }
  }
  return (itemId, text) => held.has(`${itemId} ${text}`)
}

/**
 * Work out what a two-way sync would do, without doing any of it.
 *
 * Pure, so the decision is testable and so the UI can show what is about to
 * happen before anything is written to someone's repository. Reconciliation
 * that surprises people is reconciliation they turn off.
 *
 * A card counts as the mirror of an issue only when it names this repository.
 * Cards linked before the repository was recorded name none, and guessing would
 * close somebody's issue in a repository the card has nothing to do with. The
 * same number in another repository is another issue, unless the title is the
 * same too: that is what a renamed repository looks like, so it is asked about.
 *
 * The text of a card is only sent over one the card has had itself, which is
 * what `log` is for. Any other text is an edit made on the forge that nobody
 * here has seen, and a card can be the newer one because it was merely moved.
 */
export function planIssueSync(
  project: Project,
  issues: readonly RemoteIssue[],
  doneStatusIds: ReadonlySet<string>,
  repository: string,
  log: readonly Operation[] = [],
): IssueSyncPlan {
  const wasHeld = textsHeld(log)
  const push = (item: Item, issue: RemoteIssue, state: 'open' | 'closed'): IssuePush => ({
    item,
    number: issue.number,
    state,
    ...(item.title !== issue.title && wasHeld(item.id, issue.title) ? { title: item.title } : {}),
    ...(item.description !== issue.body && wasHeld(item.id, issue.body)
      ? { body: item.description }
      : {}),
  })
  const byNumber = new Map<number, Item>()
  const doubtful: { item: Item; number: number; elsewhere: boolean }[] = []
  for (const item of project.items) {
    const number = issueNumberOf(item)
    if (number === null) continue
    const named = item.fields[ISSUE_REPOSITORY_FIELD]
    if (named === repository) byNumber.set(number, item)
    else doubtful.push({ item, number, elsewhere: typeof named === 'string' })
  }

  const toCreate: RemoteIssue[] = []
  const toUpdate: { item: Item; issue: RemoteIssue }[] = []
  const toPush: IssuePush[] = []
  const unconfirmed: { item: Item; issue: RemoteIssue }[] = []

  for (const issue of issues) {
    const item = byNumber.get(issue.number)
    if (!item) {
      const maybe = doubtful.filter(
        (link) =>
          link.number === issue.number && (!link.elsewhere || link.item.title === issue.title),
      )
      if (maybe.length === 0) toCreate.push(issue)
      for (const link of maybe) unconfirmed.push({ item: link.item, issue })
      continue
    }

    const closedHere = doneStatusIds.has(item.statusId)
    const closedThere = issue.state === 'closed'

    if (closedHere !== closedThere) {
      // Whichever side changed more recently wins. `updatedAt` is wall clock
      // from two systems, which is exactly the sort of comparison the internal
      // merge refuses — but here there is no shared counter to appeal to, and
      // saying so is better than pretending the ambiguity does not exist.
      if (item.updatedAt >= issue.updatedAt) {
        toPush.push(push(item, issue, closedHere ? 'closed' : 'open'))
      } else {
        toUpdate.push({ item, issue })
      }
      continue
    }

    if (item.title !== issue.title || item.description !== issue.body) {
      if (issue.updatedAt > item.updatedAt) toUpdate.push({ item, issue })
      else if (item.updatedAt > issue.updatedAt) {
        toPush.push(push(item, issue, closedHere ? 'closed' : 'open'))
      }
    }
  }

  return { repository, toCreate, toUpdate, toPush, unconfirmed }
}

/** One issue the forge would not let us write, and what it said. */
export type FailedPush = { readonly number: number; readonly reason: string }

/** What to say about the issues that could not be written, or null. */
export function failedNotice(failed: readonly FailedPush[]): string | null {
  const [first] = failed
  if (!first) return null
  const count = failed.length === 1 ? `#${first.number}` : `${failed.length} issues`
  return `Could not update ${count}: ${first.reason}`
}

/**
 * Write the state of finished and reopened cards to the forge, and the text of
 * those edited here: left out, the next sync would take the old one back.
 *
 * One issue we cannot write does not stop the rest, and is not forgotten
 * either: a card that says done beside an issue that is still open is exactly
 * what somebody pressed the button to get rid of.
 */
export async function pushStates(
  connector: Pick<IssueConnector, 'updateIssue'>,
  plan: IssueSyncPlan,
): Promise<{ readonly pushed: number; readonly failed: readonly FailedPush[] }> {
  let pushed = 0
  const failed: FailedPush[] = []
  for (const { item: _, number, ...patch } of plan.toPush) {
    try {
      await connector.updateIssue(number, patch)
      pushed++
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'the forge gave no reason.'
      failed.push({ number, reason })
    }
  }
  return { pushed, failed }
}

/**
 * What to say about the cards nobody has confirmed, or null.
 *
 * Shared, because a terminal and a browser that explained this differently
 * would sound like two different problems.
 */
export function unconfirmedNotice(plan: IssueSyncPlan): string | null {
  const count = new Set(plan.unconfirmed.map(({ item }) => item.id)).size
  if (count === 0) return null
  return count === 1
    ? '1 card may mirror an issue of another repository, and was left alone.'
    : `${count} cards may mirror issues of another repository, and were left alone.`
}

/** Operations that bring imported issues onto the board. */
export function operationsForImport(
  issues: readonly RemoteIssue[],
  repository: string,
  makeItem: (issue: RemoteIssue) => Item,
): readonly OperationBody[] {
  return issues.flatMap((issue) => {
    // Called once and held: `makeItem` mints an id, so calling it twice would
    // create the item and then tag a different, non-existent one.
    const item = makeItem(issue)
    return [
      { kind: 'item.create' as const, item },
      ...operationsForLink(item.id, issue.number, repository),
    ]
  })
}

/**
 * The two columns reconciliation lands issues in.
 *
 * Sorted before choosing, because a team can have several todo and several done
 * columns. Unsorted, the landing column for an imported issue would be
 * whichever status happened to be created first — invisible on screen, and
 * liable to change the day someone reorders the board.
 */
export function landingStatuses(project: Project): {
  readonly backlog: Status | undefined
  readonly done: Status | undefined
} {
  const inOrder = project.statuses.toSorted(byOrder)
  return {
    backlog: inOrder.find((status) => status.category === 'todo'),
    done: inOrder.find((status) => status.category === 'done'),
  }
}

/** Keys that put new cards at the top of their columns, in the order given. */
function ordersAtTop(project: Project, items: readonly Item[]): ReadonlyMap<string, string> {
  const orders = new Map<string, string>()
  for (const statusId of new Set(items.map((item) => item.statusId))) {
    const arriving = items.filter((item) => item.statusId === statusId)
    const top = project.items.filter((item) => item.statusId === statusId).toSorted(byOrder)[0]
    const keys = keysBetween(null, top?.order ?? null, arriving.length)
    for (const [at, item] of arriving.entries()) orders.set(item.id, keys[at] ?? item.order)
  }
  return orders
}

/**
 * A reconciliation plan, as the operations that carry it out.
 *
 * This is where the policy lives, and it lives here once. A browser and a
 * terminal reconciling the same repository differently would be worse than
 * either of them not reconciling at all: whichever ran last would look like the
 * truth. The decisions it encodes are worth naming —
 *
 * An issue that arrives assigned to somebody the board knows lands on their
 * plate, but only on import: a local assignment is a real decision, and the
 * forge is not more authoritative about it than the person who made it.
 *
 * A closed issue moves the card to a done column rather than setting a field,
 * because in Kanbo "closed" *is* the column — which is also what keeps cycle
 * time honest.
 */
export function operationsForSync(
  project: Project,
  plan: IssueSyncPlan,
  makeItem: (issue: RemoteIssue, statusId: string | undefined) => Item,
): readonly OperationBody[] {
  const { backlog, done } = landingStatuses(project)

  // Every issue in the plan is made against the same snapshot, so every one of
  // them would take the same reference — importing a repository landed the
  // whole thing on KAN-3. The reference is reassigned from a counter that moves
  // with the batch, because a duplicate here is not the harmless offline
  // collision `newItem` describes: `show KAN-3` refuses as ambiguous, and a
  // pull request naming KAN-3 attaches itself to every card that answers to it.
  //
  // The place in the column has the same problem: every one of them would sit on
  // the same key, in no order, with no room to drop a card between two of them.
  const made = new Map(
    plan.toCreate.map((issue, offset) => [
      issue,
      {
        ...makeItem(issue, issue.state === 'closed' ? done?.id : backlog?.id),
        ref: refAt(project, offset),
      },
    ]),
  )
  const orders = ordersAtTop(project, [...made.values()])
  const bodies: OperationBody[] = [
    ...operationsForImport(plan.toCreate, plan.repository, (issue) => {
      const item = made.get(issue)!
      return { ...item, order: orders.get(item.id) ?? item.order }
    }),
  ]

  for (const { item, issue } of plan.toUpdate) {
    bodies.push({
      kind: 'item.set',
      itemId: item.id,
      patch: { title: issue.title, description: issue.body },
    })
    const target = issue.state === 'closed' ? done : backlog
    if (target && target.id !== item.statusId) {
      bodies.push({ kind: 'item.move', itemId: item.id, statusId: target.id, order: item.order })
    }
  }

  return bodies
}

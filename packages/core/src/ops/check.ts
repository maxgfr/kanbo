/**
 * Is this value an operation we can replay?
 *
 * Operations arrive from files that people keep, edit and send each other. One
 * without its title, or with a word where a counter goes, would be folded into
 * the board and saved, and every later opening of that board would fail on it.
 * So they are checked at the door, field by field.
 *
 * Only shapes are checked. A priority or a kind this build has never heard of
 * may come from a newer one, and is carried like the reducer carries it.
 */
import type { Operation, OperationKind } from './types.ts'

type Check = (value: unknown) => boolean
type Shape = Readonly<Record<string, Check>>

/** The largest instant a JavaScript date can hold. */
const LAST_INSTANT = 8.64e15
/** Far beyond any real project, and still far from where adding one stops working. */
const LAST_COUNTER = 1e15

const text: Check = (value) => typeof value === 'string'
const flag: Check = (value) => typeof value === 'boolean'
const number: Check = (value) => typeof value === 'number' && Number.isFinite(value)
const instant: Check = (value) => number(value) && Math.abs(value as number) <= LAST_INSTANT
const counter: Check = (value) =>
  Number.isInteger(value) && (value as number) >= 0 && (value as number) <= LAST_COUNTER
const id: Check = (value) => text(value) && value !== ''
const orNull =
  (check: Check): Check =>
  (value) =>
    value === null || check(value)
const listOf =
  (check: Check): Check =>
  (value) =>
    Array.isArray(value) && value.every(check)

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** The first part of `value` that does not have its shape, or null. */
function misshapen(value: unknown, shape: Shape, at = '', optional = false): string | null {
  if (!isRecord(value)) return at || 'the operation'
  for (const [key, check] of Object.entries(shape)) {
    if (optional && value[key] === undefined) continue
    if (!check(value[key])) return at ? `${at}.${key}` : key
  }
  return null
}

const fits =
  (shape: Shape): Check =>
  (value) =>
    misshapen(value, shape) === null

const LINK: Shape = { type: text, itemId: id }

const fieldValue: Check = (value) =>
  value === null || text(value) || number(value) || flag(value) || listOf(text)(value)

/**
 * What a patch must not carry, because the board derives it or another kind of
 * operation owns it. The reducer copies a patch as it stands, so `items: []` in
 * one that renames the project would empty the board, and `fields: null` in one
 * that renames a card would stop the next edit of a field.
 *
 * Kanbo has never written any of these in a patch. Other names it does not know
 * may come from a newer version, and are still carried.
 */
const NOT_OF_PROJECT = [
  'id',
  'schemaVersion',
  'nextRef',
  'statuses',
  'fields',
  'items',
  'iterations',
  'milestones',
  'labels',
  'members',
  'comments',
]
const NOT_OF_ITEM = [
  'id',
  'ref',
  'statusId',
  'links',
  'fields',
  'createdAt',
  'updatedAt',
  'startedAt',
  'completedAt',
]

const SETTABLE: Shape = {
  title: text,
  description: text,
  type: text,
  priority: text,
  estimate: orNull(number),
  assignees: listOf(text),
  labels: listOf(text),
  milestoneId: orNull(text),
  iterationId: orNull(text),
  parentId: orNull(text),
  dueOn: orNull(text),
  archived: flag,
}

const ITEM: Shape = {
  ...SETTABLE,
  id,
  ref: text,
  statusId: text,
  order: text,
  links: listOf(fits(LINK)),
  fields: (value) => isRecord(value) && Object.values(value).every(fieldValue),
  createdAt: instant,
  updatedAt: instant,
  startedAt: orNull(instant),
  completedAt: orNull(instant),
}

const META: Shape = { id, deviceId: id, lamport: counter, at: instant, kind: text }

/** What each kind carries: plain values, whole entities, and patches of one. */
type Payload = {
  readonly values?: Shape
  readonly entity?: readonly [name: string, shape: Shape]
  readonly patch?: readonly [shape: Shape, refused: readonly string[]]
}

const PAYLOADS: Readonly<Record<OperationKind, Payload>> = {
  'project.set': { patch: [{ name: text, description: text, key: text }, NOT_OF_PROJECT] },
  'item.create': { entity: ['item', ITEM] },
  'item.set': { values: { itemId: id }, patch: [SETTABLE, NOT_OF_ITEM] },
  'item.move': { values: { itemId: id, statusId: id, order: text } },
  'item.setField': { values: { itemId: id, fieldId: id, value: fieldValue } },
  'item.link': { values: { itemId: id }, entity: ['link', LINK] },
  'item.unlink': { values: { itemId: id, targetId: id, linkType: text } },
  'item.delete': { values: { itemId: id } },
  'status.upsert': {
    entity: [
      'status',
      {
        id,
        name: text,
        category: text,
        order: text,
        wipLimit: orNull(number),
        color: orNull(text),
      },
    ],
  },
  'status.delete': { values: { statusId: id, moveToId: id } },
  'field.upsert': {
    entity: ['field', { id, name: text, type: text, options: listOf(text), order: text }],
  },
  'field.delete': { values: { fieldId: id } },
  'iteration.upsert': {
    entity: [
      'iteration',
      {
        id,
        name: text,
        goal: text,
        startsAt: text,
        endsAt: text,
        capacity: orNull(number),
        order: text,
      },
    ],
  },
  'iteration.delete': { values: { iterationId: id } },
  'milestone.upsert': {
    entity: [
      'milestone',
      { id, name: text, description: text, dueOn: orNull(text), order: text },
    ],
  },
  'milestone.delete': { values: { milestoneId: id } },
  'label.upsert': { entity: ['label', { id, name: text, color: text }] },
  'label.delete': { values: { labelId: id } },
  'member.upsert': { entity: ['member', { id, name: text, handle: orNull(text) }] },
  'member.delete': { values: { memberId: id } },
  'comment.upsert': {
    entity: [
      'comment',
      {
        id,
        itemId: id,
        authorId: orNull(text),
        body: text,
        createdAt: instant,
        editedAt: orNull(instant),
      },
    ],
  },
  'comment.delete': { values: { commentId: id } },
}

/** What is wrong with this operation: the name of the part, or null when it is sound. */
export function flawIn(value: unknown): string | null {
  const flaw = misshapen(value, META)
  if (flaw !== null) return flaw

  const operation = value as Record<string, unknown> & { readonly kind: string }
  if (!Object.hasOwn(PAYLOADS, operation.kind)) return null
  const { values, entity, patch } = PAYLOADS[operation.kind as OperationKind]
  return (
    (values ? misshapen(operation, values) : null) ??
    (entity ? misshapen(operation[entity[0]], entity[1], entity[0]) : null) ??
    (patch ? flawInPatch(operation['patch'], ...patch) : null)
  )
}

function flawInPatch(value: unknown, shape: Shape, refused: readonly string[]): string | null {
  const flaw = misshapen(value, shape, 'patch', true)
  if (flaw !== null) return flaw
  const intruder = refused.find((key) => Object.hasOwn(value as object, key))
  return intruder === undefined ? null : `patch.${intruder}`
}

export function isOperation(value: unknown): value is Operation {
  return flawIn(value) === null
}

import { type Operation, importJson, reduceOperations } from '@kanbo/core'

export type Incoming = {
  readonly operations: readonly Operation[]
  /** Set when the file comes from another project than the one that is open. */
  readonly other: { readonly name: string; readonly items: number } | null
}

/**
 * Read an export, and say whether it belongs with what is already here.
 *
 * Copies of one project always share operations: the ones that created it.
 * Without a single one in common, a merge would put two unrelated projects on
 * one board, each with its own set of columns, and nothing can part them again.
 */
export function readImport(text: string, log: readonly Operation[]): Incoming {
  const operations = importJson(text)
  const known = new Set(log.map((operation) => operation.id))
  const related =
    log.length === 0 ||
    operations.length === 0 ||
    operations.some((operation) => known.has(operation.id))
  if (related) return { operations, other: null }

  const project = reduceOperations(operations)
  return {
    operations,
    other: { name: project.name || 'Untitled project', items: project.items.length },
  }
}

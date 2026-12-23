import type { IssueSyncPlan } from '@kanbo/core'
import { useState } from 'react'

import { type IssueSyncReport, settleLink } from '../../state/issues.ts'
import { usePorts } from '../../state/useStore.ts'
import { Button } from '../design/Button.tsx'

type Doubt = IssueSyncPlan['unconfirmed'][number]

/**
 * Cards whose issue number may belong to another repository.
 *
 * Asked by a person, with both titles in view: a wrong yes lets the next
 * reconciliation close an issue that has nothing to do with the card.
 */
export function UnconfirmedLinks({ report }: { readonly report: IssueSyncReport }) {
  const store = usePorts()
  const [settled, setSettled] = useState<ReadonlySet<Doubt>>(new Set())
  const { repository, unconfirmed = [] } = report
  if (repository === undefined || unconfirmed.length === 0) return null

  const left = unconfirmed.filter((doubt) => !settled.has(doubt))
  if (left.length === 0) {
    return (
      <p role="status" className="kb-muted" style={{ margin: 0 }}>
        Noted. Reconcile again to bring these issues up to date.
      </p>
    )
  }

  const answer = (doubts: readonly Doubt[], same: boolean) => {
    setSettled(new Set([...settled, ...doubts]))
    for (const doubt of doubts) void settleLink(store, doubt, repository, same)
  }
  const alike = left.filter(({ item, issue }) => item.title === issue.title)

  return (
    <>
      {alike.length > 1 && (
        <div>
          <Button onClick={() => answer(alike, true)}>
            Yes to the {alike.length} that have the same title
          </Button>
        </div>
      )}
      <ul
        aria-label="Cards to check"
        style={{ display: 'grid', gap: 'var(--space-3)', listStyle: 'none', margin: 0, padding: 0 }}
      >
        {left.map((doubt) => (
          <li key={`${doubt.item.id} ${doubt.issue.number}`} style={{ overflowWrap: 'anywhere' }}>
            <p style={{ margin: 0, lineHeight: 1.6 }}>
              Is {doubt.item.ref} “{doubt.item.title}” issue #{doubt.issue.number} “
              {doubt.issue.title}”?
            </p>
            <div className="kb-row">
              <Button onClick={() => answer([doubt], true)}>Yes, the same</Button>
              <Button variant="quiet" onClick={() => answer([doubt], false)}>
                No, another one
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </>
  )
}

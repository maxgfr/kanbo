import { useState } from 'react'

import { Button } from './Button.tsx'

/**
 * A delete button that says what goes, and waits for a second press.
 *
 * Nothing in the interface brings a deleted card, label or person back, and
 * the button sits beside controls that are pressed all day.
 */
export function DeleteButton({
  question,
  onDelete,
  label,
  children,
}: {
  /** What will be lost, asked before it is. */
  readonly question: string
  readonly onDelete: () => void
  /** The name of a button that only shows an icon. */
  readonly label?: string
  readonly children?: string
}) {
  const [asking, setAsking] = useState(false)

  return (
    <>
      <Button
        variant={children ? 'danger' : 'quiet'}
        icon="trash"
        aria-label={label}
        aria-expanded={asking}
        onClick={() => setAsking(!asking)}
      >
        {children}
      </Button>
      {asking && (
        <div className="kb-row" style={{ flexBasis: '100%', flexWrap: 'wrap' }}>
          <span role="alert">{question}</span>
          <Button
            variant="danger"
            onClick={() => {
              setAsking(false)
              onDelete()
            }}
          >
            Yes, delete
          </Button>
          <Button variant="quiet" onClick={() => setAsking(false)}>
            Cancel
          </Button>
        </div>
      )}
    </>
  )
}

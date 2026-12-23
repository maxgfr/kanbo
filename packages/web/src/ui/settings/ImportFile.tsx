import { useRef, useState } from 'react'

import { type Incoming, readImport } from '../../state/importFile.ts'
import { keepStorage } from '../../state/keepStorage.ts'
import { usePorts } from '../../state/useStore.ts'
import { Button } from '../design/Button.tsx'

/**
 * Pick an export and merge it.
 *
 * Merging a copy of this project is safe and happens at once. Another project
 * is asked about first, because two boards merged into one stay that way.
 */
export function ImportFile({ label }: { readonly label: string }) {
  const store = usePorts()
  const [message, setMessage] = useState<string | null>(null)
  const [waiting, setWaiting] = useState<Incoming | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  async function merge(incoming: Incoming) {
    const before = store.getLog().length
    keepStorage()
    await store.absorb(incoming.operations)
    setWaiting(null)
    setMessage(`Merged ${store.getLog().length - before} new operations.`)
  }

  async function take(file: File) {
    setMessage(null)
    setWaiting(null)
    try {
      // Inside the try: a read that fails — file moved, permission gone — is a
      // message rather than an unhandled rejection nobody sees.
      const incoming = readImport(await file.text(), store.getLog())
      if (incoming.other) setWaiting(incoming)
      else await merge(incoming)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'That file could not be read.')
    }
  }

  return (
    <>
      <div>
        <Button icon="plus" onClick={() => fileRef.current?.click()}>
          {label}
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="kb-visually-hidden"
          // The button beside it is what opens it, from the keyboard too.
          tabIndex={-1}
          aria-label="Import a Kanbo export"
          onChange={(event) => {
            const file = event.target.files?.[0]
            // Cleared so that picking the same path again fires `change` at
            // all. Without it, someone who fixed a rejected file on disk and
            // chose it again got nothing — not even the message updating.
            event.target.value = ''
            if (file) void take(file)
          }}
        />
      </div>
      {waiting?.other && (
        <div role="alert" className="kb-field" style={{ flexBasis: '100%' }}>
          <p style={{ margin: 0, lineHeight: 1.6 }}>
            That file holds another project, “{waiting.other.name}”, with {waiting.other.items}{' '}
            items. Merging puts both on this board, columns included, and they cannot be separated
            afterwards. Export this board first to keep a copy of it.
          </p>
          <div className="kb-row">
            <Button variant="danger" onClick={() => void merge(waiting)}>
              Merge both projects
            </Button>
            <Button variant="quiet" onClick={() => setWaiting(null)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
      {message && (
        <p role="status" className="kb-muted" style={{ margin: 0, flexBasis: '100%' }}>
          {message}
        </p>
      )}
    </>
  )
}

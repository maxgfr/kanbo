// The policy boot runs on import and must stay the first one: it narrows the
// connected document's CSP, and a policy inserted late is a policy ignored.
import { navigatingAway } from './boot/policy.ts'

import { type ShareLink, ShareError, parseFragment } from '@kanbo/core'
import { type ReactNode, StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import { createStore } from './state/store.ts'
import { StoreContext } from './state/useStore.ts'
import { App } from './ui/App.tsx'
import { Button } from './ui/design/Button.tsx'
import { download } from './ui/design/download.ts'
import { ReaderView } from './ui/share/ReaderView.tsx'
import { applyTheme } from './ui/theme.ts'
import './styles.css'

const root = document.getElementById('root')
if (!root) throw new Error('Kanbo: #root is missing from the document.')

// Before the first paint, so the board never flashes the wrong ground.
applyTheme()

const reactRoot = createRoot(root)

function fatal(title: string, detail: string, action?: ReactNode): void {
  reactRoot.render(
    <main className="kb-empty" style={{ height: '100dvh' }}>
      <h1 className="kb-empty__title">{title}</h1>
      <p className="kb-empty__body">{detail}</p>
      {action}
    </main>,
  )
}

/**
 * A share opens before anything else, and without the vault.
 *
 * Deciding this here rather than inside the app is the whole point: someone
 * following a share link must not have their own project opened, read, or
 * touched at all. The reader gets a standalone copy and no route back into the
 * rest of the application.
 */
function start(): void {
  let share: ShareLink | null = null
  let damaged: string | null = null
  try {
    share = parseFragment(window.location.hash)
  } catch (error) {
    damaged = error instanceof ShareError ? error.message : 'The link is damaged.'
  }

  if (damaged !== null) {
    fatal('This share could not be opened', damaged)
    return
  }

  if (share) {
    reactRoot.render(
      <StrictMode>
        <ReaderView link={share} />
      </StrictMode>,
    )
    return
  }

  // A fragment that announces a share but carries nothing is a link cut short
  // on the way here — the exact failure the share dialog warns the sender
  // about. It must not fall through to the board: that would open the reader's
  // own project under someone else's link, and an empty body used to render
  // nothing at all, which is the one outcome a recipient cannot diagnose.
  if (window.location.hash.startsWith('#s=')) {
    fatal(
      'This share could not be opened',
      'The link is incomplete. Chat clients and mail clients cut long links short — ask for it again, as a file if it keeps happening.',
    )
    return
  }

  const store = createStore()

  // The one moment a deferred write must not still be deferred. `pagehide`
  // fires on close, on navigation, and when the tab enters the back/forward
  // cache — unlike `beforeunload`, which browsers increasingly decline to fire
  // at all on mobile.
  window.addEventListener('pagehide', () => void store.flush())
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void store.flush()
  })
  // Asked only while something is not on disk: the moment after an edit, or for
  // as long as the browser refuses to write.
  window.addEventListener('beforeunload', (event) => {
    if (!store.isUnsaved()) return
    void store.flush()
    event.preventDefault()
  })

  store
    .load()
    .then(() => {
      reactRoot.render(
        <StrictMode>
          <StoreContext value={store}>
            <App />
          </StoreContext>
        </StrictMode>,
      )
    })
    .catch((error: unknown) => {
      // A vault we cannot read must never be silently replaced by an empty one:
      // the next write would destroy it. Say so, and stop.
      fatal(
        'Kanbo could not open your data',
        `${error instanceof Error ? error.message : 'The stored project could not be read.'} Nothing has been changed or overwritten.`,
        // Nothing else on this page can reach those bytes, and someone about to
        // clear the browser's data to get going again needs a copy first.
        <Button
          icon="archive"
          onClick={() =>
            void store
              .readStored()
              .then((stored) =>
                download('kanbo-stored-project.json', stored ?? '', 'application/json'),
              )
              .catch(() => undefined)
          }
        >
          Download the stored data
        </Button>,
      )
    })
}

// Nothing to start when the boot module has already sent this document
// elsewhere: opening the vault and folding the log on a page the browser is
// about to discard is work thrown away.
if (!navigatingAway) start()

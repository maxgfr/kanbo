/** @vitest-environment jsdom */
import {
  ISSUE_FIELD,
  ISSUE_REPOSITORY_FIELD,
  type RemoteIssue,
  defaultStatuses,
  newItem,
} from '@kanbo/core'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it } from 'vitest'

import { Harness, fakePorts, storeWith } from '../../state/testing.tsx'
import { UnconfirmedLinks } from './UnconfirmedLinks.tsx'

afterEach(cleanup)

const REPOSITORY = 'https://api.github.com/repos/o/r'

it('answers for the look-alikes at once, and leaves the others to be asked', async () => {
  const ports = fakePorts()
  let next = 0
  const statuses = defaultStatuses(() => `column-${++next}`)
  const store = await storeWith(
    ...statuses.map((status) => ({ kind: 'status.upsert' as const, status })),
  )
  const cards = ['Login throws', 'Export is slow', 'Pay the bill']
  const issues: RemoteIssue[] = cards.map((title, at) => ({
    number: at + 1,
    title: at < 2 ? title : 'Something else',
    body: '',
    state: 'open',
    labels: [],
    assignees: [],
    url: '',
    updatedAt: 0,
  }))
  for (const [at, title] of cards.entries()) {
    const item = newItem(store.getProject(), ports, { title, fields: { [ISSUE_FIELD]: at + 1 } })
    await store.dispatch({ kind: 'item.create', item })
  }
  const unconfirmed = store.getProject().items.map((item, at) => ({ item, issue: issues[at]! }))
  const report = { imported: 0, updated: 0, pushed: 0, message: '' }

  render(
    <Harness store={store}>
      <UnconfirmedLinks report={{ ...report, repository: REPOSITORY, unconfirmed }} />
    </Harness>,
  )
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: /Yes to the 2/ }))

  const named = () => store.getProject().items.map((item) => item.fields[ISSUE_REPOSITORY_FIELD])
  expect(named()).toEqual([REPOSITORY, REPOSITORY, undefined])
  expect(screen.getAllByRole('listitem')).toHaveLength(1)

  await user.click(screen.getByRole('button', { name: 'No, another one' }))
  expect(store.getProject().items[2]?.fields[ISSUE_FIELD]).toBeNull()
  expect(screen.getByRole('status').textContent).toMatch(/Reconcile again/)
})

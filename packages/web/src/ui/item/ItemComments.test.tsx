/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'

import { useProject } from '../../state/useStore.ts'
import { Harness, storeWith } from '../../state/testing.tsx'
import { ItemComments } from './ItemComments.tsx'

afterEach(cleanup)

function Thread({ itemId }: { itemId: string }) {
  return <ItemComments project={useProject()} itemId={itemId} />
}

async function open(itemId: string) {
  const store = await storeWith({
    kind: 'comment.upsert',
    comment: {
      id: `comment-${itemId}`,
      itemId,
      authorId: null,
      body: 'Written with care.',
      createdAt: 1000,
      editedAt: null,
    },
  })
  const show = () =>
    render(
      <Harness store={store}>
        <Thread itemId={itemId} />
      </Harness>,
    )
  show()
  return { store, show, user: userEvent.setup() }
}

describe('a comment being written', () => {
  it('is still there when the item is closed and opened again', async () => {
    const { show, user } = await open('draft')
    await user.type(screen.getByLabelText('New comment'), 'Half a thought')
    cleanup()
    show()
    expect(screen.getByLabelText('New comment')).toHaveProperty('value', 'Half a thought')
  })

  it('is gone from the field once it is posted', async () => {
    const { store, show, user } = await open('posted')
    await user.type(screen.getByLabelText('New comment'), 'Done')
    await user.click(screen.getByRole('button', { name: 'Comment' }))
    cleanup()
    show()
    expect(screen.getByLabelText('New comment')).toHaveProperty('value', '')
    expect(store.getProject().comments).toHaveLength(2)
  })
})

describe('deleting a comment', () => {
  it('waits for a second press', async () => {
    const { store, user } = await open('delete')
    await user.click(screen.getByRole('button', { name: 'Delete this comment' }))
    expect(store.getProject().comments).toHaveLength(1)

    await user.click(screen.getByRole('button', { name: 'Yes, delete' }))
    expect(store.getProject().comments).toHaveLength(0)
  })
})

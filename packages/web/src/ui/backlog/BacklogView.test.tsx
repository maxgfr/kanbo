/** @vitest-environment jsdom */
import { byOrder, defaultStatuses, newItem } from '@kanbo/core'
import type { DndContextProps, DragEndEvent } from '@dnd-kit/core'
import { cleanup, render } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

import { Harness, fakePorts, storeWith } from '../../state/testing.tsx'
import { BacklogView } from './BacklogView.tsx'

/** jsdom has no layout to drag across, so the drop is announced by hand. */
const drag = vi.hoisted(() => ({ end: undefined as DndContextProps['onDragEnd'] }))
vi.mock('@dnd-kit/core', async (original) => {
  const real = await original<typeof import('@dnd-kit/core')>()
  const DndContext = (props: DndContextProps) => {
    drag.end = props.onDragEnd
    return <real.DndContext {...props} />
  }
  return { ...real, DndContext }
})

afterEach(cleanup)

it('drops a card between the first cards of two columns, which have the same key', async () => {
  const ports = fakePorts()
  let next = 0
  const statuses = defaultStatuses(() => `column-${++next}`)
  const store = await storeWith(
    ...statuses.map((status) => ({ kind: 'status.upsert' as const, status })),
  )
  for (const { id: statusId } of statuses.slice(0, 3)) {
    const item = newItem(store.getProject(), ports, { title: statusId, statusId })
    await store.dispatch({ kind: 'item.create', item })
  }
  const listed = () => store.getProject().items.toSorted(byOrder)
  const [first, second, third] = listed()
  const columns = new Map(listed().map((item) => [item.id, item.statusId]))

  render(
    <Harness store={store}>
      <BacklogView project={store.getProject()} onOpen={() => {}} />
    </Harness>,
  )
  await drag.end!({ active: { id: third!.id }, over: { id: second!.id } } as DragEndEvent)

  expect(listed().map((item) => item.id)).toEqual([first!.id, third!.id, second!.id])
  // Making room moved nobody to another column.
  expect(new Map(listed().map((item) => [item.id, item.statusId]))).toEqual(columns)
})

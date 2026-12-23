/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it } from 'vitest'

import { useDialog } from './useDialog.ts'

afterEach(cleanup)

function Page() {
  const { ref, onKeyDown } = useDialog<HTMLDivElement>(() => {})
  return (
    <>
      <button type="button">Behind</button>
      <div ref={ref} role="dialog" aria-label="Panel" tabIndex={-1} onKeyDown={onKeyDown}>
        <button type="button">First</button>
        <button type="button">Last</button>
      </div>
      <button type="button">After</button>
    </>
  )
}

it('keeps Tab inside the dialog, in both directions', async () => {
  render(<Page />)
  const user = userEvent.setup()
  const name = () => document.activeElement?.textContent

  await user.tab()
  await user.tab()
  expect(name()).toBe('Last')
  await user.tab()
  expect(name()).toBe('First')
  await user.tab({ shift: true })
  expect(name()).toBe('Last')
  expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true)
})

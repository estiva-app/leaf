/**
 * Members — the dialog's rows for whoever holds a part (an initiative's Author).
 *
 * What is pinned: a person with a part who left is listed "· not following"; an agent with a part is never a row,
 * since its person stands for it (NOA-4).
 */
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Members } from './Members'

const ME = 'c'.repeat(64)
const ANA = 'a'.repeat(64)
const CLAUDE = 'd'.repeat(64)

const draw = (roles: { pubkey: string; role: string }[]) =>
  render(
    <Members
      members={new Map([[ME, { member: true }]])}
      me={ME}
      directory={{ [ME]: { displayName: 'Miky' }, [ANA]: { displayName: 'Ana Duarte' }, [CLAUDE]: { displayName: 'Claude (steered by Miky)', bot: true } }}
      roles={roles}
      onSetMine={vi.fn(async () => true)}
      onAdd={vi.fn(async () => true)}
    />,
  )

const open = async () => {
  await userEvent.setup().click(screen.getByRole('button', { name: /members?$/ }))
  return screen.findByRole('dialog', { name: /Members/ })
}

afterEach(cleanup)

describe('Members', () => {
  it('keeps a person with a part who left, saying they are not following', async () => {
    draw([{ pubkey: ANA, role: 'Author' }])
    expect(within(await open()).getByText('Author · not following')).toBeTruthy()
  })

  it('draws no row for an agent that holds a part: its person stands for it (NOA-4)', async () => {
    draw([{ pubkey: CLAUDE, role: 'Author' }])
    const dialog = await open()
    expect(dialog.textContent).not.toContain('Claude')
    expect(dialog.textContent).not.toContain('not following')
  })
})

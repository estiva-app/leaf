import type { PublishResult, UnsignedEvent } from '@estiva-app/protocol'
import { ToastProvider } from '@estiva-app/ui'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

const ME = 'a'.repeat(64)
const published: UnsignedEvent[] = []
/* Who is signed in: ME, unless a test signs out. */
const signedIn = vi.hoisted(() => ({ pubkey: 'a'.repeat(64) as string | null }))
vi.mock('../relay/bridge', () => ({
  viewerPubkey: () => signedIn.pubkey,
  query: async () => [],
  // A change written in order (ALL-8): what reaches the relay, signed.
  changeWriter: {
    sign: async (event: UnsignedEvent) => ({ ...event, id: 'f'.repeat(64), sig: '' }),
    publish: async (event: UnsignedEvent) => {
      published.push(event)
      return { ok: true, eventId: 'f'.repeat(64) }
    },
  },
  publish: async (event: UnsignedEvent): Promise<PublishResult> => {
    published.push(event)
    return { ok: true } as PublishResult
  },
}))

const { OwnerRow } = await import('./OwnerRow')
const { shipIssue } = await import('./fixtures/shipFiles')
const { noteFromCopy } = await import('../document/references')
const tag = (event: UnsignedEvent, name: string) => event.tags.find((t) => t[0] === name)?.[1]

afterEach(() => {
  cleanup()
  published.length = 0
  signedIn.pubkey = ME
})

const rowOf = (file = shipIssue()) => (
  <ToastProvider>
    <OwnerRow file={file} />
  </ToastProvider>
)
const row = (file = shipIssue()) => render(rowOf(file))

describe("Ship's row on a Ship issue's own page in Leaf", () => {
  it('offers the Status and Assignee pickers its card has, and a status chosen is written at the issue, in its own Folder', async () => {
    const issue = shipIssue()
    row(issue)
    expect(screen.getByRole('combobox', { name: 'Assignee' })).toBeTruthy()
    const user = userEvent.setup()
    await user.click(screen.getByRole('combobox', { name: 'Status' }))
    await user.click(await screen.findByRole('option', { name: 'Done' }))
    await waitFor(() => expect(published).toHaveLength(1))
    const [change] = published
    expect(change.kind).toBe(1851)
    expect([tag(change, 'a'), tag(change, 'field'), tag(change, 'value'), tag(change, 'h')]).toEqual([issue.address, 'status', 'done', issue.folder])
    // Shown at once, until the page reads the issue again.
    expect(screen.getByRole('combobox', { name: 'Status' }).textContent).toContain('Done')
  })

  describe('on an issue shown from this device’s copy', () => {
    /** Done is chosen before the relay has answered. */
    const choseDone = async () => {
      const kept = shipIssue()
      noteFromCopy(kept)
      const { rerender } = row(kept)
      const user = userEvent.setup()
      await user.click(screen.getByRole('combobox', { name: 'Status' }))
      await user.click(await screen.findByRole('option', { name: 'Done' }))
      await waitFor(() => expect(screen.getByRole('combobox', { name: 'Status' }).textContent).toContain('Done'))
      expect(published).toHaveLength(0)
      return (file: ReturnType<typeof shipIssue>) => rerender(rowOf(file))
    }

    it('a status chosen is sent once the relay has answered', async () => {
      const answer = await choseDone()
      answer(shipIssue())
      await waitFor(() => expect(published.map((event) => [event.kind, tag(event, 'field'), tag(event, 'value')])).toEqual([[1851, 'status', 'done']]))
    })

    it('a status somebody changed meanwhile is not written over, and the row says why', async () => {
      const answer = await choseDone()
      const issue = shipIssue()
      const status = issue.actions.find((one) => one.options?.some((option) => option.label === 'Done'))
      const other = status?.options?.find((option) => option.value !== 'done' && option.value !== status.current)
      answer({ ...issue, actions: issue.actions.map((one) => (one === status ? { ...one, current: other?.value } : one)) })
      expect(await screen.findByText(`Not sent: changed meanwhile to ${other?.label}.`)).toBeTruthy()
      expect(published).toHaveLength(0)
    })
  })

  it('shows the status and the assignee as words when the issue is archived', () => {
    row(shipIssue({ archived: true }))
    expect(screen.queryByRole('combobox')).toBeNull()
    expect(screen.getByText('In Progress')).toBeTruthy()
    expect(screen.getByText('Ravi Mehta')).toBeTruthy()
  })

  it('shows them as words to a reader who is not signed in', () => {
    signedIn.pubkey = null
    row()
    expect(screen.queryByRole('combobox')).toBeNull()
    expect(screen.getByText('In Progress')).toBeTruthy()
  })
})

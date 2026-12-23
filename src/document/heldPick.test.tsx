/**
 * A status picked on a card drawn from the copy on this device (LEAFO-5): held until the relay has answered, then sent,
 * or dropped when somebody changed it while Leaf was closed. The reads are played, the copy's and the relay's apart;
 * what is sent is looked at where it leaves for the relay.
 */
import type { ForeignObject } from '@estiva-app/interop'
import type { SignedEvent, UnsignedEvent } from '@estiva-app/protocol'
import { addrToNaddr } from '@estiva-app/protocol'
import { ToastProvider } from '@estiva-app/ui'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const ME = 'c4'.repeat(32)
const SHIP = 'f3'.repeat(32)
const ANA = 'a1'.repeat(32)
const PEOPLE = { [ME]: { displayName: 'Miky' } }
const play = vi.hoisted(() => ({ relay: (() => new Promise(() => {})) as (addresses: string[]) => Promise<unknown>, sent: [] as unknown[] }))
vi.mock('@estiva-app/interop', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@estiva-app/interop')>()),
  resolveForeignRoots: (addresses: string[], query: { copy?: true }) => (query.copy ? Promise.resolve([issue(addresses[0]!, 'todo')]) : play.relay(addresses)),
  resolveForeignObjects: async () => ({}),
}))
vi.mock('../relay/copyReads', async (importOriginal) => {
  const real = await importOriginal<typeof import('../relay/copyReads')>()
  return { ...real, fromCopy: { ...real.fromCopy, query: Object.assign(async () => [], { copy: true }) } }
})
// The people a picker offers: their reading has its own tests.
vi.mock('../comments/people', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../comments/people')>()),
  useDirectory: () => PEOPLE,
}))
vi.mock('../relay/bridge', () => ({
  query: vi.fn(async () => []),
  queryAll: vi.fn(async () => []),
  publish: vi.fn(),
  viewerPubkey: () => ME,
  changeWriter: {
    sign: async (event: UnsignedEvent) => ({ ...event, id: 'e'.repeat(64), sig: '' }) as SignedEvent,
    publish: async (event: SignedEvent) => {
      play.sent.push(event)
      return { ok: true, eventId: event.id }
    },
  },
}))

import { CommentCard } from '../comments/CommentCard'

const STATUSES = [
  { value: 'todo', label: 'Todo' },
  { value: 'doing', label: 'In progress' },
  { value: 'done', label: 'Done' },
]
function issue(address: string, status: string): ForeignObject {
  return {
    ref: address,
    address,
    folder: '05ed05b2-0687-4be9-a096-7ab21d79fad4',
    kind: 30851,
    // The change a next one follows: a pick must go out after the relay's, never after the copy's.
    eventId: 'a'.repeat(64),
    prevs: { status: status.padEnd(64, '0') },
    noun: 'issue',
    widget: 'card',
    slots: { title: { value: 'Fix the login' }, status: { value: STATUSES.find((s) => s.value === status)!.label, field: 'status' } },
    meta: [{ label: 'Assignee', field: 'assignee', value: ANA, isPubkey: true }],
    people: { [ANA]: { displayName: 'Ana' } },
    actions: [
      { id: 'set-status', label: 'Status', control: 'select', field: 'status', current: status, options: STATUSES },
      { id: 'set-assignee', label: 'Assignee', control: 'pubkey', field: 'assignee', current: ANA },
    ],
    viaRecommendation: false,
  } as unknown as ForeignObject
}

let made = 0
/** The card of an issue no other test drew, with the relay's answer still out. */
async function cardFromTheCopy() {
  const d = `held-${++made}`
  const address = `30851:${SHIP}:${d}`
  let land!: (value: unknown) => void
  let fail!: (error: Error) => void
  play.relay = () => new Promise((resolve, reject) => ([land, fail] = [resolve, reject]))
  const page = (shown?: string) => <ToastProvider>{shown && <CommentCard uri={`nostr:${addrToNaddr(shown)}`} />}</ToastProvider>
  const { rerender } = render(page(address))
  await screen.findByText('Fix the login')
  return {
    address,
    answers: (status: string) => act(async () => land([issue(address, status)])),
    refuses: () => act(async () => fail(new Error('query failed: relay_membership_required'))),
    /** The page is left, or its link replaced by another file's. */
    shows: (other?: string) => act(async () => rerender(page(other))),
  }
}
const status = () => screen.getByRole('combobox', { name: 'Status' }).textContent
async function pick(label: string, user = userEvent.setup()) {
  await user.click(screen.getByRole('combobox', { name: 'Status' }))
  await user.click(await screen.findByRole('option', { name: label }))
}
async function pickMiky(user = userEvent.setup()) {
  await user.click(screen.getByRole('combobox', { name: 'Assignee' }))
  await user.click(await screen.findByRole('option', { name: 'Miky' }))
}
const tag = (event: unknown, name: string) => (event as SignedEvent).tags.find((t) => t[0] === name)?.[1]

beforeEach(() => {
  play.sent = []
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

it('a status picked before the relay has answered shows at once, and is sent when it does', async () => {
  const relay = await cardFromTheCopy()
  await pick('Done')
  expect(status()).toContain('Done')
  expect(play.sent).toEqual([])
  play.relay = async () => []
  await relay.answers('todo')
  expect(play.sent.map((e) => [tag(e, 'field'), tag(e, 'value')])).toEqual([['status', 'done']])
})

it('a status and an owner picked before the relay has answered are both sent when it does', async () => {
  const relay = await cardFromTheCopy()
  await pick('Done')
  await pickMiky()
  expect(status()).toContain('Done')
  play.relay = async () => []
  await relay.answers('todo')
  await waitFor(() => expect(play.sent.map((e) => [tag(e, 'field'), tag(e, 'value')])).toEqual([['status', 'done'], ['assignee', ME]]))
})

it('a status picked just before opening another page is sent once the relay answers', async () => {
  const relay = await cardFromTheCopy()
  await pick('Done')
  play.relay = async () => [issue(relay.address, 'todo')]
  await relay.shows(undefined)
  await waitFor(() => expect(play.sent.map((e) => [tag(e, 'a'), tag(e, 'field'), tag(e, 'value')])).toEqual([[relay.address, 'status', 'done']]))
})

it('a status picked just before opening another page is not sent when somebody changed it, and a message says so', async () => {
  const relay = await cardFromTheCopy()
  await pick('Done')
  play.relay = async () => [issue(relay.address, 'doing')]
  await relay.shows(undefined)
  // The toast, and its words for a screen reader.
  expect(await screen.findAllByText('Not sent: changed meanwhile to In progress.')).not.toHaveLength(0)
  expect(play.sent).toEqual([])
})

it('a pick stays with the issue it was made on when the link the card draws is replaced by another', async () => {
  const relay = await cardFromTheCopy()
  await pick('Done')
  const other = relay.address + '-other'
  play.relay = async (addresses) => addresses.map((address) => issue(address, 'todo'))
  await relay.shows(other)
  await waitFor(() => expect(play.sent).toHaveLength(1))
  expect(tag(play.sent[0], 'a')).toBe(relay.address)
  expect(status()).toContain('Todo')
})

it("a card drawn from the copy goes once the relay refuses its reader", async () => {
  const relay = await cardFromTheCopy()
  vi.useFakeTimers({ shouldAdvanceTime: true })
  play.relay = () => Promise.reject(new Error('query failed: relay_membership_required'))
  await relay.refuses()
  await act(async () => void (await vi.advanceTimersByTimeAsync(5_000)))
  expect(screen.queryByText('Fix the login')).toBeNull()
})

it('a pick is not sent when somebody changed the status while Leaf was closed, and the card says what it is now', async () => {
  const relay = await cardFromTheCopy()
  await pick('Done')
  await relay.answers('doing')
  expect(play.sent).toEqual([])
  expect(status()).toContain('In progress')
  expect(screen.getByText('Not sent: changed meanwhile to In progress.')).toBeTruthy()
})

it('a pick the relay never answers for is dropped, and the card says so', async () => {
  await cardFromTheCopy()
  vi.useFakeTimers({ shouldAdvanceTime: true })
  await pick('Done', userEvent.setup({ advanceTimers: vi.advanceTimersByTime }))
  expect(status()).toContain('Done')
  await act(async () => void (await vi.advanceTimersByTimeAsync(20_000)))
  expect(status()).toContain('Todo')
  expect(screen.getByText('Not sent: Leaf could not reach the server. Try again.')).toBeTruthy()
  expect(play.sent).toEqual([])
})

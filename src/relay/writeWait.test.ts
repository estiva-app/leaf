/**
 * 43513783. Past the relay's 300 requests a minute (reads and saves together), a Leaf comment said "Not sent" and a
 * page edit "Could not save. Your text is still here." The relay refuses such a write before taking it and says how
 * long to wait. Through Leaf's bridge, the write now waits that long and the same event is sent again; while a change
 * of the person's waits, leaving the page asks first (Ship's SHI-69, Peek's 53433afe).
 */
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'

const ME = 'a'.repeat(64)
const FOLDER = '05ed05b2-0687-4be9-a096-7ab21d79fad4'
vi.mock('../lib/failureReports', () => ({ heardRefusal: vi.fn() }))
vi.mock('../config', () => ({
  ID_CONFIG: { base: 'https://id.estiva.app', clientId: 'estiva-leaf' },
  APP_TITLE: 'Leaf',
  RELAY_URL: 'https://estiva.estiva.app',
}))
vi.mock('../auth/estivaId', () => ({
  heldToken: () => ({ accessToken: 'at', pubkey: ME, expiresAt: Date.now() + 3_600_000 }),
  renew: vi.fn(),
  sessionEnded: vi.fn(),
}))
// Encrypted by Estiva ID in the app; here the read-state slot only has to reach the relay.
vi.mock('../auth/nip44', () => ({ nip44: { encrypt: async (text: string) => text, decrypt: async (text: string) => text } }))
// Signed here, not by Estiva ID: only the relay's answers are under test. Each event gets its own id.
let signed = 0
const signedOut = vi.hoisted(() => ({ startingOver: false }))
vi.mock('@estiva-app/identity', async (original) => ({
  ...(await original<object>()),
  isStartingOver: () => signedOut.startingOver,
  estivaIdSigner: () => ({
    pubkey: ME,
    sign: async (event: Record<string, unknown>) => ({ created_at: 1, ...event, pubkey: ME, id: (signed++).toString(16).padStart(64, '0'), sig: 's'.repeat(128) }),
  }),
}))

import { channelContext } from '@estiva-app/conversation'
import { postComment } from '../comments/comments'
import { deleteDocument, moveDocument } from '../document/fileMenu'
import { flushReadState, markRead } from './readState'

const QUOTA = JSON.stringify({ error: 'rate-limited: quota exceeded; retry in 12s' })
const taken = (id: string) => JSON.stringify({ accepted: true, event_id: id })

type Sent = { kind: number; id: string; body: string }

/**
 * The relay: `writes` answers each POST /events in turn (the last repeats), `reads` each read; the events sent, in
 * order. A status 429 answers with the relay's quota words.
 */
function relayAnswering(writes: number[], reads: number[] = [200]) {
  const sent: Sent[] = []
  let read = 0
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: { body?: string } = {}) => {
      if (!String(url).endsWith('/events')) {
        const status = reads[Math.min(read++, reads.length - 1)]
        return new Response(status === 429 ? QUOTA : '[]', { status })
      }
      const event = JSON.parse(init.body!) as { kind: number; id: string }
      const status = writes[Math.min(sent.length, writes.length - 1)]
      sent.push({ kind: event.kind, id: event.id, body: init.body! })
      return new Response(status === 429 ? QUOTA : taken(event.id), { status })
    }),
  )
  return sent
}

/** Whether leaving the page now would ask first. */
function leavingAsks(): boolean {
  const leave = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(leave)
  return leave.defaultPrevented
}

/** Moves the clock until `promise` settles. */
async function settled<T>(promise: Promise<T>): Promise<T> {
  let done = false
  void promise
    .finally(() => {
      done = true
    })
    .catch(() => {})
  for (let i = 0; i < 300 && !done; i++) await vi.advanceTimersByTimeAsync(1_000)
  return promise
}

const PAGE = { address: `30842:${ME}:week-notes`, folder: FOLDER }

// Each case starts ten minutes after the one before: the tab remembers when the relay said to ask again.
let clock = Date.UTC(2026, 11, 8)
beforeEach(() => {
  clock += 600_000
  vi.useFakeTimers({ now: clock })
  vi.spyOn(Math, 'random').mockReturnValue(0.5)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('a Leaf change past the per-minute limit', () => {
  it('a comment waits the time the relay names and goes through, sending the same comment again', async () => {
    const sent = relayAnswering([429, 200])
    const result = await settled(postComment(PAGE, { text: 'Moved to Thursday.' }))
    expect(result.ok).toBe(true)
    expect(sent.map((e) => e.kind)).toEqual([1111, 1111])
    expect(sent[1].body).toBe(sent[0].body)
  })

  it('asks before the page is left while the comment waits, and not once it is through', async () => {
    relayAnswering([429, 200])
    const comment = postComment(PAGE, { text: 'Moved to Thursday.' })
    await vi.advanceTimersByTimeAsync(1_000)
    expect(leavingAsks()).toBe(true)
    expect((await settled(comment)).ok).toBe(true)
    expect(leavingAsks()).toBe(false)
  })

  it('does not ask when the page goes because somebody signed out, where Cancel would keep it', async () => {
    relayAnswering([429, 200])
    const comment = postComment(PAGE, { text: 'Moved to Thursday.' })
    await vi.advanceTimersByTimeAsync(1_000)
    expect(leavingAsks()).toBe(true)
    signedOut.startingOver = true
    onTestFinished(() => void (signedOut.startingOver = false))
    expect(leavingAsks()).toBe(false)
    await settled(comment)
  })

  it('gives up after a little over a minute and the comment is not sent, as before', async () => {
    const sent = relayAnswering([429])
    const result = await settled(postComment(PAGE, { text: 'Moved to Thursday.' }))
    expect(result.ok).toBe(false)
    expect(sent.length).toBeGreaterThan(1)
    expect(leavingAsks()).toBe(false)
  })

  it('a delete whose read of the page waits out the limit asks before the page is left, before anything is sent', async () => {
    const sent = relayAnswering([200], [429, 200])
    const deleting = deleteDocument({ ...PAGE, kind: 30842 })
    await vi.advanceTimersByTimeAsync(1_000)
    expect(sent).toHaveLength(0)
    expect(leavingAsks()).toBe(true)
    await settled(deleting)
    expect(leavingAsks()).toBe(false)
  })

  it('a move whose read of the team it leaves waits out the limit asks before the page is left, before anything is sent', async () => {
    const sent = relayAnswering([200], [429, 200])
    const HERE = { id: FOLDER, name: 'QA', hasState: true }
    const THERE = { id: '11111111-1111-4111-8111-111111111111', name: 'Steer', hasState: true }
    const file = { ...PAGE, kind: 30842, ref: PAGE.address } as Parameters<typeof moveDocument>[0]
    const moving = moveDocument(file, { from: [HERE], to: THERE })
    await vi.advanceTimersByTimeAsync(1_000)
    expect(sent).toHaveLength(0)
    expect(leavingAsks()).toBe(true)
    await settled(moving)
    expect(leavingAsks()).toBe(false)
  })

  it("Leaf's own read-state write waits too, but never holds the person on the page", async () => {
    const sent = relayAnswering([429, 200])
    markRead([channelContext(FOLDER)], clock)
    const flushing = flushReadState()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(sent.map((e) => e.kind)).toEqual([30078])
    expect(leavingAsks()).toBe(false)
    await settled(flushing)
    expect(sent.map((e) => e.kind)).toEqual([30078, 30078])
  })
})

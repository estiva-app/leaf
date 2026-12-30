/**
 * A reopen of Leaf catches up with the relay from the copy on the device (LEAFO-7): what goes on the wire (HTTP `/query`,
 * NIP-77 comparisons on the socket), what a screen's read gets back, and what this device still holds of a lost team.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { memorySnapshotStorage } from '@estiva-app/platform'
import type { ReconcileOutcome, SignedEvent } from '@estiva-app/protocol'

const ME = 'a'.repeat(64)
const OTHER = 'b'.repeat(64)
const RELAY = 'https://relay.test'
const [OURS, THEIRS] = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222']

vi.mock('../config', () => ({ ID_CONFIG: { base: 'https://id.test', clientId: 'estiva-leaf' }, APP_TITLE: 'Leaf', RELAY_URL: 'https://relay.test' }))
vi.mock('../auth/estivaId', () => ({
  heldToken: () => ({ accessToken: 'at', pubkey: 'a'.repeat(64), expiresAt: Date.now() + 86_400_000 }),
  currentToken: () => ({ accessToken: 'at', pubkey: 'a'.repeat(64), expiresAt: Date.now() + 86_400_000 }),
  renew: vi.fn(),
  sessionEnded: vi.fn(),
}))
vi.mock('../auth/deviceKeys', () => ({
  bindLegacySign: vi.fn(),
  signOnDevice: async (event: Record<string, unknown>) => ({ ...event, pubkey: 'a'.repeat(64), id: 'f'.repeat(64), sig: 's'.repeat(128) }),
}))

/** What the relay holds now, and what it was asked. */
let onRelay: SignedEvent[] = []
let asked: Record<string, unknown>[] = []
let compared: Record<string, unknown>[] = []

const tagsOf = (event: SignedEvent, name: string) => event.tags.filter((tag) => tag[0] === name).map((tag) => tag[1])
/** The relay leaves a private team's events out for a person its newest roster does not name; the roster itself it serves. */
function readable(event: SignedEvent): boolean {
  const team = tagsOf(event, 'h')[0]
  if (!team) return true
  const roster = onRelay.filter((e) => e.kind === 39002 && tagsOf(e, 'd')[0] === team).sort((a, b) => b.created_at - a.created_at)[0]
  return !!roster && tagsOf(roster, 'p').includes(ME)
}
function answer(filter: Record<string, unknown>): SignedEvent[] {
  return onRelay
    .filter((event) => {
      if (!readable(event)) return false
      if (Array.isArray(filter.ids) && !filter.ids.includes(event.id)) return false
      if (Array.isArray(filter.kinds) && !filter.kinds.includes(event.kind)) return false
      if (typeof filter.since === 'number' && event.created_at < filter.since) return false
      return ['d', 'h'].every((name) => !Array.isArray(filter[`#${name}`]) || tagsOf(event, name).some((value) => (filter[`#${name}`] as unknown[]).includes(value)))
    })
    .sort((a, b) => b.created_at - a.created_at)
}

// The tab's socket: only its comparisons are under test, and the package's own tests cover the reader over it.
vi.mock('./client', () => ({
  relayClient: () => ({
    state: () => 'live',
    onState: () => () => {},
    relay: {
      reconcile: async (filter: Record<string, unknown>, held: readonly { id: string }[]): Promise<ReconcileOutcome> => {
        compared.push(filter)
        const there = new Set(answer(filter).map((event) => event.id))
        const holds = new Set(held.map((event) => event.id))
        return { ok: true, need: [...there].filter((id) => !holds.has(id)), have: [...holds].filter((id) => !there.has(id)) }
      },
    },
  }),
}))

// Loaded once here, outside any test's five seconds: on a busy machine that alone took longer.
await Promise.all([import('./deviceCopy'), import('./bridge'), import('./caughtUpLater')])

let ids = 0
const event = (kind: number, tags: string[][], created_at: number, content = '', pubkey = ME): SignedEvent => ({
  id: (++ids).toString(16).padStart(64, '0'), kind, pubkey, created_at, tags, content, sig: '0'.repeat(128),
})
const NOW = 1_800_000_000
const roster = (team: string, at: number, ...members: string[]) => event(39002, [['d', team], ...members.map((p) => ['p', p])], at)
const pageOf = (team: string, d: string, words: string) => event(30842, [['d', d], ['h', team], ['title', words]], NOW - 20_000, words)
const pagesIn = (team: string) => ({ kinds: [30842], '#h': [team] })

/** A page load of Leaf: a fresh set of modules over what the device kept. */
async function pageLoad(storage: ReturnType<typeof memorySnapshotStorage>) {
  vi.resetModules()
  const copy = await import('./deviceCopy')
  copy.resetDeviceCopyForTests(storage)
  const { query } = await import('./bridge')
  const { subscribeCaughtUpLater } = await import('./caughtUpLater')
  copy.openDeviceCopy(RELAY, ME)
  const heldOf = async (team: string) => ((await copy.heldInCopy(RELAY, ME, [pagesIn(team)])) ?? []).map((e) => e.content)
  return { query, subscribeCaughtUpLater, heldOf }
}
/** Long enough for the copy to keep the answers and save them. */
const settle = () => vi.advanceTimersByTimeAsync(12_000)
/** A read's answer: reads that start together are merged a moment later, so the clock has to move. */
async function read(ask: Promise<SignedEvent[]>): Promise<string[]> {
  void ask.catch(() => {})
  await vi.advanceTimersByTimeAsync(1_000)
  return (await ask).map((e) => e.content).sort()
}

/** Leaf opened on both teams' pages, then again an hour later, `change` having happened while it was closed. */
async function reopenedAfter(change: () => void) {
  const storage = memorySnapshotStorage()
  onRelay = [
    roster(OURS, NOW - 30_000, ME, OTHER), roster(THEIRS, NOW - 30_000, ME, OTHER),
    event(39000, [['d', OURS], ['private']], NOW - 30_000), event(39000, [['d', THEIRS], ['private']], NOW - 30_000),
    pageOf(OURS, 'plan', 'Plan'), pageOf(OURS, 'notes', 'Notes'), pageOf(THEIRS, 'secret', 'Secret'),
  ]
  const first = await pageLoad(storage)
  await read(first.query([pagesIn(OURS)]))
  await read(first.query([pagesIn(THEIRS)]))
  await settle()
  vi.setSystemTime((NOW + 3_600) * 1000)
  change()
  asked = []
  compared = []
  return pageLoad(storage)
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW * 1000)
  localStorage.clear()
  vi.stubGlobal('fetch', async (_url: string, init?: { body?: string }) => {
    if (!init?.body) return new Response(JSON.stringify({ supported_nips: [1, 77] }), { status: 200 })
    const filters = JSON.parse(init.body) as Record<string, unknown>[]
    asked.push(...filters)
    return new Response(JSON.stringify([...new Map(filters.flatMap(answer).map((e) => [e.id, e])).values()]), { status: 200 })
  })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('a reopen asks a team’s pages only for what is newer, and draws the kept ones with the new one', async () => {
  const leaf = await reopenedAfter(() => onRelay.push(event(30842, [['d', 'new'], ['h', OURS]], NOW + 60, 'New')))
  expect(await read(leaf.query([pagesIn(OURS)]))).toEqual(['New', 'Notes', 'Plan'])
  const pages = asked.filter((filter) => (filter.kinds as number[] | undefined)?.includes(30842))
  expect(pages.length).toBeGreaterThan(0)
  expect(pages.every((filter) => typeof filter.since === 'number')).toBe(true)
})

it('pages deleted in two teams while Leaf was closed are found by the comparisons after, and the screens are told once to read again', async () => {
  const leaf = await reopenedAfter(() => {
    onRelay = onRelay.filter((e) => e.content !== 'Notes' && e.content !== 'Secret')
  })
  const again = vi.fn()
  leaf.subscribeCaughtUpLater(again)
  await read(leaf.query([pagesIn(OURS)]))
  await read(leaf.query([pagesIn(THEIRS)]))
  await vi.advanceTimersByTimeAsync(30_000)
  expect(again).toHaveBeenCalledTimes(1)
  expect(await read(leaf.query([pagesIn(OURS)]))).toEqual(['Plan'])
  expect(await read(leaf.query([pagesIn(THEIRS)]))).toEqual([])
})

it('the pages of a private team the person was taken out of leave the device, whichever team’s are read first', async () => {
  const leaf = await reopenedAfter(() => onRelay.push(roster(THEIRS, NOW + 60, OTHER)))
  expect(await leaf.heldOf(THEIRS)).toEqual(['Secret'])
  await read(leaf.query([pagesIn(OURS)]))
  await settle()
  expect(await leaf.heldOf(THEIRS)).toEqual([])
  expect((await leaf.heldOf(OURS)).sort()).toEqual(['Notes', 'Plan'])
})

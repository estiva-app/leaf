/**
 * Leaf opened again on a device it was open on before (LEAFO-5): Home, the sidebar and an initiative's page are drawn
 * from the copy before the relay has said anything, stay while it cannot be reached, and go when it refuses. The whole
 * app runs, over a device whose storage outlives each tab; only the relay's answers and the signer are played.
 */
import { planListInTopic } from '@estiva-app/interop'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import { memorySnapshotStorage } from '@estiva-app/platform'
import { KIND, buildDocument, type SignedEvent, type UnsignedEvent } from '@estiva-app/protocol'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { buildManifest } from './manifest'
import { withAddedApps } from './test/addedApps'
import { relayAnswer, timesAnswer } from './test/listRead'

// Each test loads the whole app twice.
vi.setConfig({ testTimeout: 30_000 })
vi.mock('./config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./config')>()),
  ID_CONFIG: { base: 'https://id.estiva.app', clientId: 'estiva-leaf' },
  RELAY_URL: 'https://estiva.estiva.app',
}))
vi.mock('./auth/deviceKeys', () => ({
  bindLegacySign: () => {},
  signOnDevice: async (event: UnsignedEvent, _token: string, pubkey: string) => ({ ...event, pubkey, id: 'e'.repeat(64), sig: 's'.repeat(128) }),
  decryptOnDevice: async (ciphertext: string) => ciphertext,
  encryptOnDevice: async (plaintext: string) => plaintext,
}))

const ME = 'a'.repeat(64)
const THEM = 'b'.repeat(64)
const TEAM = '05ed05b2-0687-4be9-a096-7ab21d79fad4'
const OTHER = 'a78e60b1-a41f-48c9-bcb0-6ceacdee8c69'
const PLAN = '22222222-2222-4222-8222-222222222222'
const PRICES = '33333333-3333-4333-8333-333333333333'
const TOPIC_D = '11111111-1111-4111-8111-111111111111'
const TOPIC = `30840:${ME}:${TOPIC_D}`
const NOW = Math.floor(Date.now() / 1000)
const HOUR = 3600

let next = 0
let events: SignedEvent[] = []
const add = (event: Partial<UnsignedEvent> & { kind: number }) => {
  const made = { pubkey: ME, created_at: NOW - 48 * HOUR, tags: [], content: '', ...event, id: (++next).toString(16).padStart(64, '0'), sig: '' } as SignedEvent
  events.push(made)
  return made
}
const page = (d: string, title: string, folder: string, hoursAgo: number) => add({ ...buildDocument(ME, (NOW - hoursAgo * HOUR) * 1000, { fileId: d, title, channelUuid: folder }), created_at: NOW - hoursAgo * HOUR })
const rename = (d: string, title: string, pubkey = THEM) =>
  add({ kind: 1851, pubkey, created_at: NOW - 60, tags: [['a', `${KIND.DOCUMENT}:${ME}:${d}`], ['O', d], ['field', 'title'], ['value', title], ['h', TEAM]] })

/** How the relay answers a read: as it holds, never, busy, or refusing the person. */
let relay: 'answers' | 'silent' | 'busy' | 'refuses'
/** A silent relay's answers come once this does. */
let held: Promise<void> | undefined
/** The questions a relay that answers the rest is too busy for. */
let busyWith: (filter: Record<string, unknown>) => boolean
let disk: ReturnType<typeof memorySnapshotStorage>

function respond(init?: RequestInit): Promise<Response> {
  if (relay === 'silent') return held ? held.then(() => respond(init)) : new Promise(() => {})
  if (relay === 'busy') return Promise.resolve(new Response(JSON.stringify({ error: 'rate-limited: slow down' }), { status: 429, headers: { 'retry-after': '5' } }))
  if (relay === 'refuses') return Promise.resolve(new Response(JSON.stringify({ error: 'relay_membership_required' }), { status: 403 }))
  if (init?.method === 'GET' || !init?.body) return Promise.resolve(new Response(JSON.stringify({ file_list: { fields: ['newest', 'times'] } })))
  const filters = JSON.parse(init.body as string) as Record<string, unknown>[]
  // Not a read: the read state Leaf keeps, which nothing here looks at.
  if (!Array.isArray(filters)) return Promise.resolve(new Response(JSON.stringify({ accepted: true, message: '' })))
  if (filters.some(busyWith)) return Promise.resolve(new Response(JSON.stringify({ error: 'busy' }), { status: 503 }))
  return Promise.resolve(new Response(JSON.stringify(filters.every((f) => f.fields === 'times') ? { times: timesAnswer(events, filters) } : { events: relayAnswer(events, filters) })))
}

/** Leaf opened at `path` in a new tab, every module loaded afresh: only what the browser keeps is left. */
async function open(path: string) {
  cleanup()
  vi.resetModules()
  window.history.replaceState(null, '', path)
  const { resetDeviceCopyForTests } = await import('./relay/deviceCopy')
  resetDeviceCopyForTests(disk)
  const { App } = await import('./App')
  render(<App />)
}
/** The pages this browser keeps to show before Leaf has loaded (which are kept, and how they look: `lib/savedScreen.test.tsx`). */
const savedPages = () => Object.keys(localStorage).flatMap((key) => (key.startsWith('leaf-screen-picture:') ? [key.slice('leaf-screen-picture:'.length)] : []))
const savedBefore = (...paths: string[]) => {
  for (const path of paths) localStorage.setItem(`leaf-screen-picture:${path}`, 'as last seen')
}

/** Leaf open once at `path`, everything read and kept, then closed. */
async function openedBefore(path: string, shows: string) {
  relay = 'answers'
  await open(path)
  await waitFor(() => expect(screen.getAllByText(shows).length).toBeGreaterThan(0), { timeout: 4000 })
  // The copy saves a moment after the last answer.
  await act(async () => void (await vi.advanceTimersByTimeAsync(5000)))
  expect(disk.records.size).toBeGreaterThan(0)
}

const signIn = (pubkey: string) => localStorage.setItem('leaf.estiva-id.token', JSON.stringify({ accessToken: 't', refreshToken: 'r', pubkey, expiresAt: Date.now() + 3_600_000 }))

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  localStorage.clear()
  disk = memorySnapshotStorage()
  events = []
  next = 0
  held = undefined
  busyWith = () => false
  signIn(ME)
  vi.stubGlobal('WebSocket', class { addEventListener() {} removeEventListener() {} send() {} close() {} })
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => (new URL(url, 'https://leaf.estiva.app').origin === 'https://estiva.estiva.app' ? respond(init) : new Promise(() => {}))))
  for (const [id, name, file] of [[TEAM, 'Launch team', PLAN], [OTHER, 'Sales', PRICES]]) {
    add({ kind: 30890, pubkey: 'd'.repeat(64), tags: [['d', id!], ['a', `${KIND.DOCUMENT}:${ME}:${file}`]] })
    add({ kind: 39000, pubkey: 'd'.repeat(64), tags: [['d', id!], ['name', name!]] })
    add({ kind: 39002, pubkey: 'd'.repeat(64), tags: [['d', id!], ['p', ME, '', 'member'], ['p', THEM, '', 'member']] })
  }
  add({ kind: 0, content: JSON.stringify({ name: 'QA-1' }) })
  add({ kind: 0, pubkey: THEM, content: JSON.stringify({ name: 'QA-2' }) })
  events.push(...withAddedApps([add(buildManifest(ME, (NOW - 90 * HOUR) * 1000))]))
  page(PLAN, 'Launch plan', TEAM, 5)
  page(PRICES, 'Price list', OTHER, 9)
  add({ kind: 30840, tags: [['d', TOPIC_D], ['title', 'Website relaunch'], ['h', TEAM]] })
  add({ kind: 1851, tags: [['a', TOPIC], ['O', TOPIC_D], ['field', `member:${ME}`], ['value', 'true'], ['h', TEAM]] })
  for (const event of planListInTopic(ME, (NOW - HOUR) * 1000, { topic: { address: TOPIC, folder: TEAM }, file: PLAN })) add(event)
  add({ kind: 1111, pubkey: THEM, content: 'Shall we ship on Friday?', tags: [['A', TOPIC], ['K', '30840'], ['P', ME], ['a', TOPIC], ['k', '30840'], ['p', ME], ['h', TEAM]] })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  localStorage.clear()
})

const main = () => within(screen.getByRole('main'))
const recent = () => main().getAllByRole('link').map((row) => row.textContent ?? '')
/** Longer than any read waits before it is made again. */
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
/** In steps: an answer is read between them, as it is while a clock runs. */
const minutes = async (many: number) => {
  for (let n = 0; n < many * 12; n++) await wait(5_000)
}

it('Home and the sidebar show their rows before the relay has answered', async () => {
  await openedBefore('/', 'Launch plan')
  relay = 'silent'
  await open('/')
  await waitFor(() => expect(recent()[0]).toContain('Launch plan'))
  expect(recent()[1]).toContain('Price list')
  // The sidebar: the initiative you are in, and both teams.
  await waitFor(() => expect(screen.getByText('Website relaunch')).toBeTruthy())
  expect(screen.getAllByText('Launch team').length).toBeGreaterThan(0)
  expect(screen.getAllByText('Sales').length).toBeGreaterThan(0)
})

it('Home and the sidebar still show their rows when this device lost track of when files last changed', async () => {
  await openedBefore('/', 'Website relaunch')
  localStorage.removeItem('leaf.timesCopy')
  relay = 'silent'
  await open('/')
  await waitFor(() => expect(recent()[0]).toContain('Launch plan'))
  await waitFor(() => expect(screen.getByText('Website relaunch')).toBeTruthy())
})

it('a page renamed while Leaf was closed takes its new name once the relay has answered, without a reload', async () => {
  await openedBefore('/', 'Launch plan')
  rename(PLAN, 'Launch plan, final')
  relay = 'silent'
  let land!: () => void
  const landed = new Promise<void>((resolve) => (land = resolve))
  held = landed
  await open('/')
  await waitFor(() => expect(recent()[0]).toContain('Launch plan'))
  expect(screen.queryByText('Launch plan, final')).toBeNull()
  relay = 'answers'
  land()
  await waitFor(() => expect(recent()[0]).toContain('Launch plan, final'), { timeout: 4000 })
})

it('rows from the copy stay while the relay is too busy to answer', async () => {
  await openedBefore('/', 'Launch plan')
  relay = 'busy'
  await open('/')
  await waitFor(() => expect(recent()[0]).toContain('Launch plan'))
  await wait(60_000)
  expect(recent()[0]).toContain('Launch plan')
  expect(screen.queryByText(/could not be read/)).toBeNull()
})

it('nothing from the copy stays once the relay says the person was removed from the workspace', async () => {
  await openedBefore('/', 'Launch plan')
  relay = 'refuses'
  await open('/')
  await wait(3000)
  await waitFor(() => expect(screen.queryByText('Launch plan')).toBeNull())
  expect(screen.queryByText('Website relaunch')).toBeNull()
})

it('and nothing is left in the copy for the next open, though the relay is silent by then', async () => {
  await openedBefore('/', 'Launch plan')
  relay = 'refuses'
  await open('/')
  await wait(3000)
  relay = 'silent'
  await open('/')
  await wait(3000)
  expect(screen.queryByText('Launch plan')).toBeNull()
  expect(disk.records.size).toBe(0)
})

it('a team lost while another tab was open is in no saved screen, though the copy no longer names it', async () => {
  await openedBefore('/', 'Price list')
  const withSales = localStorage.getItem('leaf.listedTeams')
  events = events.filter((e) => !e.tags.some((t) => (t[0] === 'd' || t[0] === 'h') && t[1] === OTHER))
  await openedBefore('/', 'Launch plan')
  // A tab still showing Sales saved its screen after this one cleared them, and the copy has Sales nowhere.
  localStorage.setItem('leaf.listedTeams', withSales!)
  savedBefore('/')
  await open('/')
  await wait(3000)
  await waitFor(() => expect(savedPages()).toEqual([]))
})

it('nor does a screen saved for the next tab, whichever page it was, once the person was removed', async () => {
  await openedBefore('/', 'Launch plan')
  savedBefore('/', `/topic/${TOPIC_D}`)
  relay = 'refuses'
  await open('/')
  await wait(3000)
  await waitFor(() => expect(savedPages()).toEqual([]))
})

it('a team lost while Leaf was closed is in no saved screen once the relay has listed the teams', async () => {
  await openedBefore('/', 'Price list')
  savedBefore('/', `/topic/${TOPIC_D}`)
  // With every team still there, nothing goes.
  await open('/')
  await wait(3000)
  expect(savedPages()).toHaveLength(2)
  events = events.filter((e) => !e.tags.some((t) => (t[0] === 'd' || t[0] === 'h') && t[1] === OTHER))
  await open('/')
  await wait(3000)
  await waitFor(() => expect(savedPages()).toEqual([]))
})

it("an initiative the person can no longer open takes its saved screen with it, and Home keeps its own", async () => {
  await openedBefore(`/topic/${TOPIC_D}`, 'Shall we ship on Friday?')
  savedBefore('/', `/topic/${TOPIC_D}`)
  events = events.filter((e) => !e.tags.some((t) => t[1] === TOPIC || t[1] === TOPIC_D))
  await open(`/topic/${TOPIC_D}`)
  await wait(3000)
  await waitFor(() => expect(savedPages()).toEqual(['/']))
})

it('a team the person was removed from while Leaf was closed goes with its pages, once the relay has listed their teams', async () => {
  await openedBefore('/', 'Price list')
  events = events.filter((e) => !e.tags.some((t) => (t[0] === 'd' || t[0] === 'h') && t[1] === OTHER))
  await open('/')
  await waitFor(() => expect(recent()[0]).toContain('Launch plan'))
  await wait(3000)
  expect(screen.queryByText('Price list')).toBeNull()
  expect(screen.queryByText('Sales')).toBeNull()
})

it("an initiative's page opened again asks the relay for the teams once, as the sidebar does", async () => {
  await openedBefore(`/topic/${TOPIC_D}`, 'Shall we ship on Friday?')
  let listings = 0
  busyWith = (filter) => {
    if (Array.isArray(filter.kinds) && filter.kinds.includes(39000) && !filter['#d'] && !filter.since && !filter.until) listings++
    return false
  }
  await open(`/topic/${TOPIC_D}`)
  await waitFor(() => expect(main().getByText('Launch plan')).toBeTruthy())
  await wait(5000)
  expect(listings).toBe(1)
})

it('an initiative lets go of a page in a team the person was removed from, before the relay has given its files', async () => {
  for (const event of planListInTopic(ME, (NOW - 60) * 1000, { topic: { address: TOPIC, folder: TEAM }, file: PRICES })) add(event)
  await openedBefore(`/topic/${TOPIC_D}`, 'Shall we ship on Friday?')
  expect(main().getByText('Price list')).toBeTruthy()
  events = events.filter((e) => !e.tags.some((t) => (t[0] === 'd' || t[0] === 'h') && t[1] === OTHER))
  busyWith = (filter) => Array.isArray(filter['#d']) && filter['#d'].includes(PRICES)
  await open(`/topic/${TOPIC_D}`)
  await waitFor(() => expect(main().getByText('Launch plan')).toBeTruthy())
  await wait(3000)
  expect(screen.queryByText('Sales')).toBeNull()
  expect(main().getByText('Launch plan')).toBeTruthy()
  expect(main().queryByText('Price list')).toBeNull()
})

it("an initiative's page shows what it lists and its conversation before the relay has answered", async () => {
  await openedBefore(`/topic/${TOPIC_D}`, 'Shall we ship on Friday?')
  relay = 'silent'
  await open(`/topic/${TOPIC_D}`)
  await waitFor(() => expect(main().getAllByText('Website relaunch').length).toBeGreaterThan(0))
  await waitFor(() => expect(main().getByText('Launch plan')).toBeTruthy())
  await waitFor(() => expect(screen.getByText('Shall we ship on Friday?')).toBeTruthy())
  await waitFor(() => expect(screen.getByText('QA-2')).toBeTruthy())
})

it("what an initiative lists stays while the relay is too busy to give it, and is the relay's once it does", async () => {
  // Another team's page: the tree does not have it yet when the initiative asks.
  await openedBefore(`/topic/${TOPIC_D}`, 'Shall we ship on Friday?')
  const outside = '44444444-4444-4444-8444-444444444444'
  page(outside, 'Press list', 'f'.repeat(8) + '-0687-4be9-a096-7ab21d79fad4', 3)
  for (const event of planListInTopic(ME, (NOW - 60) * 1000, { topic: { address: TOPIC, folder: TEAM }, file: outside })) add(event)
  // The files a page lists are read by their authors; the initiative itself is read before, and answers.
  busyWith = (filter) => !!filter.authors && Array.isArray(filter['#d']) && filter['#d'].includes(outside)
  await open(`/topic/${TOPIC_D}`)
  await minutes(2)
  expect(main().getByText('Launch plan')).toBeTruthy()
  expect(screen.queryByText(/didn’t load/)).toBeNull()
  busyWith = () => false
  await minutes(2)
  await waitFor(() => expect(main().getByText('Press list')).toBeTruthy())
})

it('a new comment comes on its own after the relay was too busy to give the conversation', async () => {
  await openedBefore(`/topic/${TOPIC_D}`, 'Shall we ship on Friday?')
  busyWith = (filter) => Array.isArray(filter.kinds) && filter.kinds.length === 1 && filter.kinds[0] === 1111 && filter.limit === 500
  await open(`/topic/${TOPIC_D}`)
  await minutes(2)
  expect(screen.getByText('Shall we ship on Friday?')).toBeTruthy()
  expect(screen.getByText(/Wait a moment/)).toBeTruthy()
  add({ kind: 1111, pubkey: THEM, created_at: NOW, content: 'Friday it is.', tags: [['A', TOPIC], ['K', '30840'], ['P', ME], ['a', TOPIC], ['k', '30840'], ['p', ME], ['h', TEAM]] })
  busyWith = () => false
  await minutes(2)
  await waitFor(() => expect(screen.getByText('Friday it is.')).toBeTruthy())
  expect(screen.queryByText(/Wait a moment/)).toBeNull()
})

it('a conversation is drawn from the copy although another read brought a comment nobody asked the reactions of', async () => {
  await openedBefore(`/topic/${TOPIC_D}`, 'Shall we ship on Friday?')
  add({ kind: 1111, pubkey: THEM, created_at: NOW, content: 'Friday it is.', tags: [['A', TOPIC], ['K', '30840'], ['P', ME], ['a', TOPIC], ['k', '30840'], ['p', ME], ['h', TEAM]] })
  // The sidebar's read, which says when a page last changed, brings the comment to this device.
  await openedBefore('/', 'Launch plan')
  relay = 'silent'
  await open(`/topic/${TOPIC_D}`)
  await waitFor(() => expect(screen.getByText('Friday it is.')).toBeTruthy(), { timeout: 4000 })
  expect(screen.getByText('Shall we ship on Friday?')).toBeTruthy()
})

it('nothing of the last person is shown to the next one who signs in on this device', async () => {
  await openedBefore('/', 'Launch plan')
  signIn(THEM)
  relay = 'silent'
  await open('/')
  await wait(3000)
  expect(screen.queryByText('Launch plan')).toBeNull()
  expect(screen.queryByText('Website relaunch')).toBeNull()
})

it('a screen never opened on this device waits for the relay as before', async () => {
  relay = 'silent'
  await open('/')
  await wait(3000)
  expect(screen.queryByText('Launch plan')).toBeNull()
  expect(screen.queryByText('Nothing here yet.')).toBeNull()
})

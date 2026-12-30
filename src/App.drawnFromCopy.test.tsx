/**
 * Leaf opened again on a device it was open on before (LEAFO-5): Home, the sidebar, an initiative's page and a document,
 * which can be typed in at once (LEAFO-6), are drawn from the copy before the relay has said anything, stay while it cannot be reached, and go when it refuses. The whole
 * app runs, over a device whose storage outlives each tab; only the relay's answers and the signer are played.
 */
import { planListInTopic } from '@estiva-app/interop'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { memorySnapshotStorage } from '@estiva-app/platform'
import { KIND, buildDocument, type SignedEvent, type UnsignedEvent } from '@estiva-app/protocol'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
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
const signed = vi.hoisted(() => ({ count: 0 }))
vi.mock('./auth/deviceKeys', () => ({
  bindLegacySign: () => {},
  signOnDevice: async (event: UnsignedEvent, _token: string, pubkey: string) => ({ ...event, pubkey, id: (++signed.count).toString(16).padStart(64, 'e'), sig: 's'.repeat(128) }),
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

const tagOf = (event: Pick<SignedEvent, 'tags'>, name: string) => event.tags.find((t) => t[0] === name)?.[1]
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
/** The reads the relay never answers, while it answers the rest. */
let silentWith: (filter: Record<string, unknown>) => boolean
/** When each read of the plan was asked. */
let planAskedAt: number[] = []
let disk: ReturnType<typeof memorySnapshotStorage>

/** The changes this person's Leaf sent, each as the relay got it. */
let sent: SignedEvent[] = []
/** The comments it sent. */
let commentsSent: SignedEvent[] = []
function kept(event: SignedEvent): { accepted: boolean; message: string } {
  if (event.kind === 1111) commentsSent.push(event)
  if (event.kind !== 1851) return { accepted: true, message: '' }
  sent.push(event)
  const [file, field, prev] = ['a', 'field', 'prev'].map((name) => tagOf(event, name))
  const root = events.find((e) => e.kind >= 30000 && `${e.kind}:${e.pubkey}:${tagOf(e, 'd')}` === file)
  const current = events.filter((e) => e.kind === 1851 && tagOf(e, 'a') === file && tagOf(e, 'field') === field).at(-1) ?? root
  if (prev && prev !== current?.id) return { accepted: false, message: `conflict: ${field} follows ${current?.id}` }
  events.push(event)
  return { accepted: true, message: '' }
}

function respond(init?: RequestInit): Promise<Response> {
  if (relay === 'silent') return held ? held.then(() => respond(init)) : new Promise(() => {})
  if (relay === 'busy') return Promise.resolve(new Response(JSON.stringify({ error: 'rate-limited: slow down' }), { status: 429, headers: { 'retry-after': '5' } }))
  if (relay === 'refuses') return Promise.resolve(new Response(JSON.stringify({ error: 'relay_membership_required' }), { status: 403 }))
  if (init?.method === 'GET' || !init?.body) return Promise.resolve(new Response(JSON.stringify({ file_list: { fields: ['newest', 'times'] } })))
  const filters = JSON.parse(init.body as string) as Record<string, unknown>[]
  // Not a read: a change, kept in order as the relay keeps each field (SPEC §6.2), or the read state Leaf keeps.
  if (!Array.isArray(filters)) return Promise.resolve(new Response(JSON.stringify(kept(filters))))
  if (filters.some((filter) => Array.isArray(filter['#d']) && filter['#d'].includes(PLAN))) planAskedAt.push(Date.now())
  if (filters.some(silentWith)) return new Promise(() => {})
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
  silentWith = () => false
  commentsSent = []
  planAskedAt = []
  vi.useFakeTimers({ shouldAdvanceTime: true })
  localStorage.clear()
  disk = memorySnapshotStorage()
  events = []
  sent = []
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

it('a team’s pages show in the sidebar before the relay has answered when a page is filed under one that is gone and this device knows nothing of', async () => {
  add({ kind: 1851, tags: [['a', `${KIND.DOCUMENT}:${ME}:${PRICES}`], ['O', PRICES], ['field', 'parent'], ['value', `${KIND.DOCUMENT}:${ME}:7f0a3c52-1d6e-4b8f-9c21-5e8d4a6b9f03`], ['h', OTHER]] })
  await openedBefore('/', 'Price list')
  localStorage.removeItem('leaf.timesCopy')
  relay = 'silent'
  await open('/')
  const sidebar = () => within(screen.getByRole('navigation'))
  const team = await waitFor(() => sidebar().getByRole('button', { name: 'Sales' }))
  if (!sidebar().queryByText('Price list')) act(() => team.click())
  await waitFor(() => expect(sidebar().getByText('Price list')).toBeTruthy())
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

/* jsdom implements neither `getClientRects` nor `getBoundingClientRect` on text nodes, and ProseMirror calls them on every change. */
beforeAll(() => {
  Element.prototype.scrollIntoView = () => {}
  const rects = () => ({ length: 0, item: () => null, [Symbol.iterator]: function* () {} }) as unknown as DOMRectList
  const empty = () => ({ top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect
  for (const proto of [Element.prototype, Range.prototype] as { getClientRects?: unknown; getBoundingClientRect?: unknown }[]) {
    proto.getClientRects = rects
    proto.getBoundingClientRect = empty
  }
})

const PLAN_PAGE = `${KIND.DOCUMENT}:${ME}:${PLAN}`
const textOf = (blocks: Record<string, string>) =>
  JSON.stringify({ type: 'doc', content: Object.entries(blocks).map(([id, text]) => ({ type: 'paragraph', id, content: [{ type: 'text', text }] })) })
/** The plan's text saved by `pubkey`, after the text it was before. */
const saveText = (blocks: Record<string, string>, pubkey = THEM) => {
  const before = events.filter((e) => e.kind === 1851 && tagOf(e, 'a') === PLAN_PAGE && tagOf(e, 'field') === 'description').at(-1) ?? events.find((e) => tagOf(e, 'd') === PLAN)!
  return add({ kind: 1851, pubkey, created_at: NOW - 30, tags: [['a', PLAN_PAGE], ['O', PLAN], ['field', 'description'], ['value', textOf(blocks)], ['content-format', 'estiva-blocks-1'], ['h', TEAM], ['prev', before.id]] })
}
const FIRST = { b1: 'We ship on Friday.', b2: 'Prices stay.' }
const DOC = `/document/${PLAN}`

type EditorBox = HTMLElement & { editor: { isInitialized: boolean; isEditable: boolean; state: { doc: { descendants: (each: (node: { isText: boolean; text?: string }, pos: number) => void) => void } }; chain: () => { insertContentAt: (pos: number, text: string) => { run: () => boolean } } } }
/** The document's text, once it can be typed in. */
async function documentBox(): Promise<EditorBox> {
  const box = (await screen.findByRole('textbox', { name: 'Document' }, { timeout: 4000 })) as EditorBox
  await waitFor(() => expect(box.editor?.isInitialized && box.editor.isEditable).toBe(true))
  return box
}
/** Type `words` at the end of the line that reads `line`, the caret left in it. jsdom cannot type: it goes in through the editor. */
function typeAfter(box: EditorBox, line: string, words: string) {
  act(() => box.focus())
  let end = -1
  box.editor.state.doc.descendants((node, pos) => {
    if (node.isText && node.text === line) end = pos + line.length
  })
  expect(end).toBeGreaterThan(0)
  act(() => void box.editor.chain().insertContentAt(end, words).run())
}
const leave = (box: EditorBox) => act(() => box.blur())
/** The plan's text as the relay holds it. */
const savedText = () => tagOf(events.filter((e) => e.kind === 1851 && tagOf(e, 'a') === PLAN_PAGE && tagOf(e, 'field') === 'description').at(-1)!, 'value')!
const textsSent = () => sent.filter((e) => tagOf(e, 'field') === 'description')
/** The relay, silent since the page was opened, answers from here on. */
const silentUntil = () => {
  let answer!: () => void
  relay = 'silent'
  held = new Promise((resolve) => (answer = resolve))
  return async () => {
    relay = 'answers'
    answer()
    await wait(2000)
  }
}

it('a document opened before can be typed in before the relay has answered, and its save keeps what somebody else changed meanwhile', async () => {
  saveText(FIRST, ME)
  await openedBefore(DOC, 'Prices stay.')
  saveText({ ...FIRST, b1: 'We ship on Monday.' })
  const answer = silentUntil()
  await open(DOC)
  const box = await documentBox()
  expect(box.textContent).toContain('We ship on Friday.')
  typeAfter(box, 'Prices stay.', ' Until June.')
  await answer()
  expect(box.textContent).toContain('Prices stay. Until June.')
  leave(box)
  await waitFor(() => expect(savedText()).toContain('Until June.'))
  expect(savedText()).toContain('We ship on Monday.')
  await waitFor(() => expect(box.textContent).toContain('We ship on Monday.'))
  expect(box.isConnected).toBe(true)
})

it('words typed in a block somebody else changed meanwhile are not saved over theirs: both are on the page, to choose from', async () => {
  saveText(FIRST, ME)
  await openedBefore(DOC, 'Prices stay.')
  const theirs = saveText({ ...FIRST, b2: 'Prices go up.' })
  const answer = silentUntil()
  await open(DOC)
  const box = await documentBox()
  typeAfter(box, 'Prices stay.', ' Until June.')
  await answer()
  leave(box)
  await waitFor(() => expect(main().getAllByRole('button', { name: 'Use mine' }).length).toBeGreaterThan(0))
  expect(main().getByText('Prices go up.')).toBeTruthy()
  expect(main().getAllByText('Prices stay. Until June.').length).toBeGreaterThan(0)
  expect(savedText()).toBe(tagOf(theirs, 'value'))
})

it('a document stays, with the words typed in it, while the relay cannot be reached, and they are saved once it answers', async () => {
  saveText(FIRST, ME)
  await openedBefore(DOC, 'Prices stay.')
  relay = 'busy'
  await open(DOC)
  const box = await documentBox()
  typeAfter(box, 'Prices stay.', ' Until June.')
  leave(box)
  await minutes(3)
  expect(box.isConnected).toBe(true)
  expect(box.textContent).toContain('Until June.')
  expect(main().getAllByText(/Wait a moment/).length).toBeGreaterThan(0)
  relay = 'answers'
  await minutes(2)
  expect(main().queryByText(/Wait a moment/)).toBeNull()
  await waitFor(() => expect(savedText()).toContain('Until June.'))
  expect(textsSent()).toHaveLength(1)
})

it('a document the person can no longer open goes once the relay has said so', async () => {
  saveText(FIRST, ME)
  await openedBefore(DOC, 'Prices stay.')
  events = events.filter((e) => tagOf(e, 'd') !== PLAN && tagOf(e, 'a') !== PLAN_PAGE)
  const answer = silentUntil()
  await open(DOC)
  await documentBox()
  await answer()
  await wait(3000)
  await waitFor(() => expect(screen.queryByText('Prices stay.')).toBeNull())
  expect(screen.queryByRole('textbox', { name: 'Document' })).toBeNull()
})

it('a document in a team the person was removed from goes once the relay has listed their teams, before it has given the document', async () => {
  const path = `/document/${PRICES}`
  await openedBefore(path, 'Price list')
  events = events.filter((e) => !e.tags.some((t) => (t[0] === 'd' || t[0] === 'h') && t[1] === OTHER))
  silentWith = (filter) => JSON.stringify(filter).includes(PRICES)
  const answer = silentUntil()
  await open(path)
  await documentBox()
  await answer()
  await wait(3000)
  expect(main().queryByText('Price list')).toBeNull()
  expect(screen.queryByRole('textbox', { name: 'Document' })).toBeNull()
})

it('a document open while the relay stays busy is asked for less and less often', async () => {
  saveText(FIRST, ME)
  await openedBefore(DOC, 'Prices stay.')
  busyWith = () => true
  await open(DOC)
  await documentBox()
  await minutes(6)
  planAskedAt = []
  await minutes(4)
  expect(main().getAllByText(/Prices stay/).length).toBeGreaterThan(0)
  expect(planAskedAt.length).toBeGreaterThan(0)
  // Asked again after 5 s every time, it is about 60.
  expect(planAskedAt.length).toBeLessThan(40)
})

it('a document this browser never opened waits for the relay, though its row is in the copy', async () => {
  saveText(FIRST, ME)
  await openedBefore('/', 'Launch plan')
  const answer = silentUntil()
  await open(DOC)
  await wait(3000)
  expect(screen.queryByRole('textbox', { name: 'Document' })).toBeNull()
  expect(screen.queryByText('Prices stay.')).toBeNull()
  await answer()
  expect((await documentBox()).textContent).toContain('Prices stay.')
})

it('a document opened before is on screen before the sidebar lists its teams, and until then a link to it does not say its title', async () => {
  saveText(FIRST, ME)
  await openedBefore(DOC, 'Prices stay.')
  silentUntil()
  await open(DOC)
  const { documentPath } = await import('./route')
  const drawn: string[] = []
  let link = ''
  const watch = new MutationObserver(() => {
    const words = document.body.textContent ?? ''
    if (words.includes('Prices stay.') && !drawn.includes('document')) {
      drawn.push('document')
      link = documentPath(PLAN, 'Launch plan')
    }
    if (words.includes('Sales') && !drawn.includes('teams')) drawn.push('teams')
  })
  watch.observe(document.body, { childList: true, subtree: true, characterData: true })
  await documentBox()
  await waitFor(() => expect(screen.getAllByText('Sales').length).toBeGreaterThan(0))
  watch.disconnect()
  expect(drawn).toEqual(['document', 'teams'])
  expect(link).toBe(`/document/${PLAN}`)
  // Both teams are open: listed, the link says the title again.
  expect(documentPath(PLAN, 'Launch plan')).toContain('launch-plan')
})

it('the sidebar lists its teams from the copy though the document opened is not in it', async () => {
  saveText(FIRST, ME)
  await openedBefore('/', 'Launch plan')
  silentUntil()
  await open(DOC)
  await waitFor(() => expect(screen.getAllByText('Sales').length).toBeGreaterThan(0))
  expect(screen.queryByText('Prices stay.')).toBeNull()
})

it("a document's comments and signals are beside its text before the relay has answered", async () => {
  saveText(FIRST, ME)
  add({ kind: 1111, pubkey: THEM, content: 'Is Friday still right?', tags: [['A', PLAN_PAGE], ['K', String(KIND.DOCUMENT)], ['P', ME], ['O', PLAN], ['a', PLAN_PAGE], ['k', String(KIND.DOCUMENT)], ['p', ME], ['h', TEAM]] })
  await openedBefore(DOC, 'Is Friday still right?')
  silentUntil()
  await open(DOC)
  await documentBox()
  await waitFor(() => expect(screen.getByText('Is Friday still right?')).toBeTruthy())
})

it('words saved just before Leaf was closed are in the document when it opens again, the relay still silent', async () => {
  saveText(FIRST, ME)
  await openedBefore(DOC, 'Prices stay.')
  const box = await documentBox()
  typeAfter(box, 'Prices stay.', ' Until June.')
  // The save lands and nothing is read after it.
  busyWith = () => true
  leave(box)
  await waitFor(() => expect(savedText()).toContain('Until June.'))
  await wait(5000)
  silentUntil()
  await open(DOC)
  expect((await documentBox()).textContent).toContain('Prices stay. Until June.')
})

it("an answer asked before a save never puts the text from before it back on the page", async () => {
  saveText(FIRST, ME)
  await openedBefore(DOC, 'Prices stay.')
  const before = events.slice()
  const answer = silentUntil()
  await open(DOC)
  const box = await documentBox()
  typeAfter(box, 'Prices stay.', ' Until June.')
  leave(box)
  await answer()
  await waitFor(() => expect(savedText()).toContain('Until June.'))
  await wait(5000)
  expect(before.length).toBeLessThan(events.length)
  expect(box.textContent).toContain('Until June.')
})

it('words typed in a document archived meanwhile are not saved, and stay on this device', async () => {
  saveText(FIRST, ME)
  await openedBefore(DOC, 'Prices stay.')
  add({ kind: 1851, pubkey: THEM, created_at: NOW - 20, tags: [['a', PLAN_PAGE], ['O', PLAN], ['field', 'archived'], ['value', 'true'], ['h', TEAM]] })
  const answer = silentUntil()
  await open(DOC)
  const box = await documentBox()
  // As `main.tsx` says whose words this tab keeps.
  ;(await import('./auth/heldTyping')).holdTypingFor(ME)
  typeAfter(box, 'Prices stay.', ' Until June.')
  leave(box)
  await answer()
  await waitFor(() => expect(main().getAllByText(/archived/i).length).toBeGreaterThan(0))
  await wait(3000)
  expect(textsSent()).toEqual([])
  expect(Object.values(localStorage).some((value) => value.includes('Until June.'))).toBe(true)
})

/** The plan archived by somebody else while Leaf was closed. */
const archivedMeanwhile = () => add({ kind: 1851, pubkey: THEM, created_at: NOW - 20, tags: [['a', PLAN_PAGE], ['O', PLAN], ['field', 'archived'], ['value', 'true'], ['h', TEAM]] })
/** The fields of the plan this person's Leaf changed. */
const sentAboutPlan = () => sent.filter((e) => tagOf(e, 'a') === PLAN_PAGE).map((e) => tagOf(e, 'field'))

it('words left in a document that turns out archived are said to be not saved, though the caret is still in them', async () => {
  saveText(FIRST, ME)
  await openedBefore(DOC, 'Prices stay.')
  archivedMeanwhile()
  const answer = silentUntil()
  await open(DOC)
  const box = await documentBox()
  ;(await import('./auth/heldTyping')).holdTypingFor(ME)
  typeAfter(box, 'Prices stay.', ' Until June.')
  await answer()
  await waitFor(() => expect(screen.getAllByText('Not saved. Archived. Unarchive it to edit.').length).toBeGreaterThan(0))
  expect(sentAboutPlan()).toEqual([])
})

it('a document left before the relay has answered is not written to when it was archived meanwhile, and its words stay on this device', async () => {
  saveText(FIRST, ME)
  await openedBefore(DOC, 'Prices stay.')
  archivedMeanwhile()
  const answer = silentUntil()
  await open(DOC)
  const box = await documentBox()
  ;(await import('./auth/heldTyping')).holdTypingFor(ME)
  typeAfter(box, 'Prices stay.', ' Until June.')
  fireEvent.click(screen.getByRole('link', { name: 'Home' }))
  await waitFor(() => expect(box.isConnected).toBe(false))
  await answer()
  await wait(3000)
  expect(sentAboutPlan()).toEqual([])
  expect(Object.values(localStorage).some((value) => value.includes('Until June.'))).toBe(true)
})

it('a document left before the relay has answered is saved once it has', async () => {
  saveText(FIRST, ME)
  await openedBefore(DOC, 'Prices stay.')
  const answer = silentUntil()
  await open(DOC)
  const box = await documentBox()
  typeAfter(box, 'Prices stay.', ' Until June.')
  fireEvent.click(screen.getByRole('link', { name: 'Home' }))
  await waitFor(() => expect(box.isConnected).toBe(false))
  expect(sentAboutPlan()).toEqual([])
  await answer()
  await waitFor(() => expect(savedText()).toContain('Until June.'))
  expect(textsSent()).toHaveLength(1)
})

it('a title and a summary written before the relay has answered do not go to a document archived meanwhile', async () => {
  saveText(FIRST, ME)
  await openedBefore(DOC, 'Prices stay.')
  archivedMeanwhile()
  const answer = silentUntil()
  await open(DOC)
  await documentBox()
  for (const [name, words] of [['Title', 'Launch in May'], ['Summary', 'What ships in May.']] as const) {
    const field = screen.getByRole('textbox', { name }) as EditorBox
    act(() => field.focus())
    act(() => void field.editor.chain().insertContentAt(1, words).run())
    act(() => field.blur())
  }
  await answer()
  await waitFor(() => expect(screen.getAllByText('Not renamed. Archived. Unarchive it to edit.').length).toBeGreaterThan(0))
  await wait(3000)
  expect(sentAboutPlan()).toEqual([])
})

it('a comment sent before the relay has answered does not go to a document archived meanwhile', async () => {
  saveText(FIRST, ME)
  await openedBefore(DOC, 'Prices stay.')
  archivedMeanwhile()
  const answer = silentUntil()
  await open(DOC)
  await documentBox()
  const box = (await screen.findByRole('textbox', { name: /comment/i })) as EditorBox
  act(() => box.focus())
  act(() => void box.editor.chain().insertContentAt(1, 'Shall we wait?').run())
  fireEvent.keyDown(box, { key: 'Enter', code: 'Enter' })
  await answer()
  await wait(3000)
  expect(sent).toEqual([])
  expect(commentsSent).toEqual([])
})

/** The price list's link as somebody pasted it into the plan's text, alone on its line. */
const PRICES_LINK = `https://leaf.estiva.app/document/price-list-${PRICES}`
const planLinksPrices = () => {
  add(buildManifest(ME, (NOW - HOUR) * 1000, 'https://leaf.estiva.app/'))
  saveText({ ...FIRST, b3: PRICES_LINK }, ME)
}

it('a link pasted into a document’s text is its file’s card before the relay has answered, and a save still holds the link as pasted', async () => {
  planLinksPrices()
  await openedBefore(DOC, 'Price list')
  expect((await documentBox()).textContent).toContain('Price list')
  const answer = silentUntil()
  await open(DOC)
  const box = await documentBox()
  await waitFor(() => expect(box.textContent).toContain('Price list'))
  expect(box.textContent).not.toContain('https://')
  typeAfter(box, 'Prices stay.', ' Until June.')
  leave(box)
  await answer()
  await waitFor(() => expect(savedText()).toContain('Until June.'))
  expect(savedText()).toContain(PRICES_LINK)
  expect(savedText()).not.toContain('nostr:')
})

it('a link in a document’s text to a page of a team the person was removed from shows no title once the relay has listed their teams', async () => {
  planLinksPrices()
  await openedBefore(DOC, 'Price list')
  expect((await documentBox()).textContent).toContain('Price list')
  events = events.filter((e) => !e.tags.some((t) => (t[0] === 'd' || t[0] === 'h') && t[1] === OTHER))
  await open(DOC)
  const box = await documentBox()
  await wait(3000)
  expect(box.textContent).not.toContain('Price list')
  expect(box.textContent).toContain(PRICES_LINK)
})

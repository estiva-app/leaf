// @vitest-environment jsdom
/**
 * Leaf's page-open timings, read at the wire: the body that would leave the
 * browser for Estiva ID names the kind of screen and how it was opened, and
 * none of the text planted in a title or the page address. The timer's own
 * rules (quiet spell, hidden tabs, allowance, the sign-in pass) are
 * `@estiva-app/platform`'s, tested there; here, which navigations in Leaf
 * start one, and that leaving for sign-in hands the open on.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { memorySnapshotStorage } from '@estiva-app/platform'

// The sign-in's own token handling is @estiva-app/identity's, tested there; here a signed-in QA-1.
vi.mock('@/config', () => ({ ID_CONFIG: { base: 'https://id.estiva.app', clientId: 'estiva-leaf' } }))
const leaving = new Set<() => void>()
/** The sign-in: `null` while it has ended and its renewal is out. */
const signIn = vi.hoisted(() => ({ now: { accessToken: 'qa-1-token' } as { accessToken: string } | null, renewed: undefined as Promise<string> | undefined }))
vi.mock('@/auth/estivaId', () => ({
  currentToken: () => signIn.now,
  heldToken: () => signIn.now ?? { accessToken: 'ended' },
  renew: () => signIn.renewed,
  onLeavingForSignIn: (listener: () => void) => {
    leaving.add(listener)
    return () => leaving.delete(listener)
  },
}))

// Loaded once here, before any test's clock starts: the first load takes seconds on a busy machine, and
// inside the first `beforeEach` it ran that hook, and the tests behind it, out of time. Each test
// evaluates them again, in milliseconds.
import './pageTimings'
import '@/route'

const PLANTED_TITLE = 'plantedtitle board offsite'
const DOC = '/document/plantedslug-board-offsite-70a66624-a6d2-4ce9-968f-e5adc23e1ede'
const OTHER_DOC = '/document/plantedslug-two-9c69f247-be6a-4ae7-9703-71cb971f5f93'

let requests: Array<{ url: string; body: string; as?: string }>
/** What the page load of each test's tab sent, before the test's own moves. */
let pageLoad: Array<Record<string, unknown>>
let stopTimings: () => void
/** What is on the device. */
let disk: ReturnType<typeof memorySnapshotStorage>

const RELAY = 'https://estiva.estiva.app'
const QA1 = 'a'.repeat(64)
const PAGE = { id: '1'.repeat(64), kind: 30842, pubkey: QA1, created_at: 1_790_000_000, tags: [['d', 'page']], content: PLANTED_TITLE, sig: '0'.repeat(128) }

/** MutationObserver callbacks and the token read are microtasks. */
async function flush() {
  for (let i = 0; i < 5; i++) await Promise.resolve()
}

/** The page draws a loading placeholder in its main area, then the page itself. */
async function load(ms: number) {
  const main = document.createElement('main')
  main.innerHTML = '<div class="animate-pulse h-4"></div>'
  document.body.replaceChildren(main)
  await flush()
  vi.advanceTimersByTime(ms)
  main.innerHTML = `<h1>${PLANTED_TITLE}</h1>`
  await flush()
  vi.advanceTimersByTime(1000)
  await flush()
}

const bodies = () => requests.map((r) => JSON.parse(r.body))

/** Where the wait of an open that asked nothing went: all of it Leaf's own work. */
const onlyWork = (ms: number) => ({
  spentSignInMs: 0,
  spentCodeMs: 0,
  spentCopyMs: 0,
  spentIdMs: 0,
  spentRelayMs: 0,
  spentWorkMs: ms,
  idAsks: 0,
  relayAsks: 0,
})

/** QA-1 opens Leaf in a tab on a device holding this copy, and reads a page: the load is sent before it returns. */
async function openTab(disk: ReturnType<typeof memorySnapshotStorage>) {
  vi.resetModules()
  const copy = await import('@/relay/deviceCopy')
  copy.resetDeviceCopyForTests(disk)
  copy.openDeviceCopy(RELAY, QA1)
  const { startPageTimings } = await import('./pageTimings')
  stopTimings = startPageTimings()
  copy.keepRelayAnswer(RELAY, QA1, [{ kinds: [30842] }], [PAGE])
  // This load drew no placeholder: it goes out as such.
  await vi.advanceTimersByTimeAsync(5000)
  await flush()
}

beforeEach(async () => {
  vi.useFakeTimers()
  leaving.clear()
  signIn.now = { accessToken: 'qa-1-token' }
  sessionStorage.clear()
  localStorage.clear()
  requests = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: { body: string; headers?: Record<string, string> }) => {
      requests.push({ url, body: init.body, as: init.headers?.authorization })
      return new Response(null, { status: 202 })
    }),
  )
  window.history.replaceState({}, '', DOC)
  document.body.replaceChildren()
  disk = memorySnapshotStorage()
  await openTab(disk)
  // Each test starts clean, after the load.
  pageLoad = bodies()
  requests = []
})

afterEach(() => {
  stopTimings()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('Leaf page-open timings', () => {
  it('times a page opened by a link, named by kind of screen, with none of the planted text', async () => {
    const { navigate } = await import('@/route')
    navigate(OTHER_DOC)
    await load(700)
    expect(bodies()).toEqual([
      { release: expect.any(String), screen: 'document', how: 'in-app', waitMs: 700, ready: 'placeholder-gone', ...onlyWork(700) },
    ])
    // A move inside the app keeps what the page already has: it says nothing about what was kept.
    expect(bodies()[0]).not.toHaveProperty('kept')
    expect(requests[0]?.url).toBe('https://id.estiva.app/timing')
    expect(requests[0]?.body).not.toMatch(/planted|offsite|9c69f247/)
  })

  it('the first page load in this browser says the copy had none of the page, and the next one that it had all of it', async () => {
    expect(pageLoad).toEqual([expect.objectContaining({ screen: 'document', how: 'new-tab', kept: false, copyHad: 'none', copyLetGo: false })])
    stopTimings()
    await openTab(disk)
    expect(bodies()).toEqual([expect.objectContaining({ screen: 'document', kept: true, copyHad: 'all', copyLetGo: false })])
    expect(requests[0]?.body).not.toMatch(/planted|offsite/)
  })

  it('a page opened while an ended sign-in is being renewed is timed once it is, with the new one', async () => {
    let renewed!: (token: string) => void
    stopTimings()
    signIn.now = null
    signIn.renewed = new Promise((resolve) => (renewed = resolve))
    await openTab(disk)
    expect(requests).toEqual([])
    renewed('renewed')
    await flush()
    expect(requests.map((r) => r.as)).toEqual(['Bearer renewed'])
  })

  it('times Home opened by a link', async () => {
    const { navigate } = await import('@/route')
    navigate('/')
    await load(300)
    expect(bodies().map((b) => [b.screen, b.how])).toEqual([['home', 'in-app']])
  })

  it('a move says where its wait went: Estiva ID and the relay with their counts, a moment both hold counted as Estiva ID, adding up to the wait', async () => {
    const { navigate } = await import('@/route')
    const { waitingOn } = await import('@estiva-app/platform') // as Leaf's decrypts, reads and the shared signer call it
    navigate(OTHER_DOC)
    const main = document.createElement('main')
    main.innerHTML = '<div class="animate-pulse h-4"></div>'
    document.body.replaceChildren(main)
    await flush()
    const decrypt = waitingOn('id')
    vi.advanceTimersByTime(200)
    const read = waitingOn('relay')
    const secondRead = waitingOn('relay')
    vi.advanceTimersByTime(100) // both wait: Estiva ID's
    decrypt()
    vi.advanceTimersByTime(400)
    read()
    secondRead()
    vi.advanceTimersByTime(300) // Leaf draws
    main.innerHTML = `<h1>${PLANTED_TITLE}</h1>`
    await flush()
    vi.advanceTimersByTime(1000)
    await flush()
    expect(bodies()).toEqual([
      expect.objectContaining({ screen: 'document', how: 'in-app', waitMs: 1000, spentIdMs: 300, spentRelayMs: 400, spentWorkMs: 300, idAsks: 1, relayAsks: 2 }),
    ])
  })

  it('times another tab on the same page as a move, named by its screen', async () => {
    const route: { navigate: (href: string) => void; openedInPlace?: () => void } = await import('@/route')
    route.navigate('/topics')
    await load(300)
    requests = []
    route.openedInPlace?.() // as Topics calls it when a person picks another of its tabs
    await load(250)
    expect(bodies().map((b) => [b.screen, b.how, b.waitMs, b.spentWorkMs])).toEqual([['topics', 'in-app', 250, 250]])
  })

  it('starts no timing for a redirect in place, nor for a link to the page already open', async () => {
    const { navigate, replace } = await import('@/route')
    replace(OTHER_DOC)
    await load(300)
    navigate(OTHER_DOC)
    await load(300)
    expect(requests).toEqual([])
  })

  it("times the browser's own back button", async () => {
    const { navigate } = await import('@/route')
    navigate(OTHER_DOC)
    await load(100)
    navigate('/')
    await load(100)
    requests = []
    window.history.replaceState({}, '', OTHER_DOC)
    window.dispatchEvent(new PopStateEvent('popstate'))
    await load(400)
    expect(bodies().map((b) => [b.screen, b.how, b.waitMs])).toEqual([['document', 'in-app', 400]])
  })

  it('leaving for sign-in while a page loads sends nothing and keeps the open for the page the tab comes back to', async () => {
    const { navigate } = await import('@/route')
    navigate(OTHER_DOC)
    document.body.innerHTML = '<main><div class="animate-pulse"></div></main>'
    await flush()
    for (const leave of leaving) leave()
    vi.advanceTimersByTime(60_000)
    await flush()
    expect(requests).toEqual([])
    expect(JSON.parse(sessionStorage.getItem('estiva.pageTimer.carried') ?? 'null')).toMatchObject({ how: 'in-app' })
  })
})

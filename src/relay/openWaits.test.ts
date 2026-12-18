/**
 * Leaf's own requests in the page-open timing (EVE-5): each is one wait on Estiva ID or on the relay, held from before
 * it is sent until its whole answer is in, refused or lost, so an open says which of the two it waited on and how
 * often. Heard through the same global hook `@estiva-app/platform`'s timer installs; the timer's own sums are tested
 * there and in `src/lib/pageTimings.test.tsx`. The socket's reads and `/sign` report through the shared packages.
 */
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'

const ME = 'a'.repeat(64)
vi.mock('../lib/failureReports', () => ({ heardRefusal: vi.fn() }))
vi.mock('../config', () => ({
  ID_CONFIG: { base: 'https://id.estiva.app', clientId: 'estiva-leaf' },
  APP_TITLE: 'Leaf',
  RELAY_URL: 'https://estiva.estiva.app',
}))
vi.mock('../auth/estivaId', () => ({
  heldToken: () => ({ accessToken: 'at', pubkey: ME, expiresAt: Date.now() + 3_600_000 }),
  renew: vi.fn(async () => 'renewed'),
  sessionEnded: vi.fn(),
}))
// Signed here, not by Estiva ID: the shared signer's own wait is tested in its package.
vi.mock('@estiva-app/identity', async (original) => ({
  ...(await original<object>()),
  estivaIdSigner: () => ({
    pubkey: ME,
    sign: async (event: Record<string, unknown>) => ({ created_at: 1, ...event, pubkey: ME, id: 'e'.repeat(64), sig: 's'.repeat(128) }),
  }),
}))

import { nip44 } from '../auth/nip44'
import { query } from './bridge'
import { resetRelayReadsForTests, searchedKinds } from './fileReads'

const NOTE = { id: 'f'.repeat(64), kind: 1, pubkey: ME, created_at: 5, tags: [], content: 'Week of 26 October', sig: 's'.repeat(128) }
const HOOK = Symbol.for('estiva.open-tally')
const heard: string[] = []

beforeEach(() => {
  ;(globalThis as Record<symbol, unknown>)[HOOK] = {
    waiting: (kind: string) => {
      heard.push(`${kind} waits`)
      return () => heard.push(`${kind} answered`)
    },
  }
})

afterEach(() => {
  delete (globalThis as Record<symbol, unknown>)[HOOK]
  heard.length = 0
  vi.unstubAllGlobals()
})

/** An answer that says when its body was read. */
function answer(body: string, status = 200): Response {
  const res = new Response(body, { status })
  const read = res.text.bind(res)
  res.text = async () => {
    heard.push('answer read')
    return read()
  }
  return res
}

describe("Leaf's requests in the page-open timing", () => {
  it('a read over HTTP waits on the relay until its whole answer is read, not only its headers, and still gets its events', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => (heard.push('request'), answer(JSON.stringify([NOTE])))))
    const events = await query([{ kinds: [1], authors: [ME] }])
    expect(events.map((e) => e.content)).toEqual(['Week of 26 October'])
    expect(heard).toEqual(['relay waits', 'request', 'answer read', 'relay answered'])
  })

  it('a read the relay never answers ends its wait too', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => (heard.push('request'), Promise.reject(new TypeError('Failed to fetch')))))
    // Asked again for half a minute before it gives up (LFB-23): each ask is a wait of its own.
    vi.useFakeTimers()
    onTestFinished(() => void vi.useRealTimers())
    const gaveUp = query([{ kinds: [1], authors: [ME] }]).catch(() => undefined)
    await vi.advanceTimersByTimeAsync(40_000)
    await gaveUp
    expect(heard.slice(0, 3)).toEqual(['relay waits', 'request', 'relay answered'])
    expect(heard.filter((h) => h === 'relay waits').length).toBe(heard.filter((h) => h === 'relay answered').length)
  })

  it('a decrypt waits on Estiva ID for each request, a renewed one and a refused one included', async () => {
    const answers = [
      () => new Response('expired', { status: 401 }),
      () => Response.json({ plaintext: '["mute"]' }),
      () => new Response('busy', { status: 429 }),
    ]
    vi.stubGlobal('fetch', vi.fn(async () => (heard.push('request'), answers.shift()!())))
    expect(await nip44.decrypt('ciphertext-1')).toBe('["mute"]')
    await nip44.decrypt('ciphertext-2').catch(() => undefined)
    expect(heard).toEqual(['id waits', 'request', 'id answered', 'id waits', 'request', 'id answered', 'id waits', 'request', 'id answered'])
  })

  it("the relay's information document is a wait on the relay, ended when it fails as well", async () => {
    resetRelayReadsForTests()
    vi.stubGlobal('fetch', vi.fn(async () => (heard.push('request'), Promise.reject(new TypeError('Failed to fetch')))))
    expect(await searchedKinds()).toEqual([])
    expect(heard).toEqual(['relay waits', 'request', 'relay answered'])
  })
})

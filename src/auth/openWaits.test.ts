// @vitest-environment jsdom
/**
 * Leaf's requests to Estiva ID that go through the sign-in itself, in the page-open timing (EVE-5): a renewal's token
 * request and the directory read that names who is signed in are each one wait on Estiva ID, held until the answer is
 * in, so a sign-in renewed during an open is Estiva ID's time, not Leaf's own work. Decrypts and the relay's requests
 * are in `src/relay/openWaits.test.ts`.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../config', () => ({ ID_CONFIG: { base: 'https://id.estiva.app', clientId: 'estiva-leaf' } }))

const ME = 'a'.repeat(64)
const HOOK = Symbol.for('estiva.open-tally')
const heard: string[] = []

// Load the sign-in module once, outside the tests: a cold load under a busy machine took over 5 s, timed the first
// test out, and its request then landed in the second test's record (NOA-4, 11 Dec). The module reads nothing on load.
beforeAll(() => import('./estivaId'), 60_000)

beforeEach(() => {
  localStorage.setItem(
    'leaf.estiva-id.token',
    JSON.stringify({ accessToken: 'qa-1-token', refreshToken: 'qa-1-refresh', pubkey: ME, expiresAt: Date.now() + 3_600_000 }),
  )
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
  localStorage.clear()
  vi.unstubAllGlobals()
})

describe("Leaf's sign-in requests in the page-open timing", () => {
  it('asking the directory who this is waits on Estiva ID until its answer is read', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => (heard.push('request'), Response.json({ displayName: 'QA-1' }))))
    const { whoAmI } = await import('./estivaId')
    expect(await whoAmI()).toEqual({ name: 'QA-1', email: undefined })
    expect(heard).toEqual(['id waits', 'request', 'id answered'])
  })

  it("a renewal's token request waits on Estiva ID, and ends its wait when Estiva ID cannot be reached", async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (heard.push(`request ${new URL(url).pathname}`), Promise.reject(new TypeError('Failed to fetch')))))
    const { renew } = await import('./estivaId')
    await renew().catch(() => undefined)
    expect(heard).toEqual(['id waits', 'request /token', 'id answered'])
  })
})

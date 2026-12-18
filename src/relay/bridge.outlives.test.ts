/**
 * A write on its way when the tab closes still reaches the relay (LFB-31): it is sent so that the browser finishes it.
 * A browser holds 64 KB of such requests at once and fails the one that goes past it, which would lose a long text.
 */
import { afterEach, expect, it, vi } from 'vitest'

const ME = 'a'.repeat(64)
vi.mock('../config', () => ({
  ID_CONFIG: { base: 'https://id.estiva.app', clientId: 'estiva-leaf' },
  APP_TITLE: 'Leaf',
  RELAY_URL: 'https://estiva.estiva.app',
}))
vi.mock('../auth/estivaId', () => ({
  heldToken: () => ({ accessToken: 'at', pubkey: 'a'.repeat(64), expiresAt: Date.now() + 3_600_000 }),
  renew: vi.fn(),
  sessionEnded: vi.fn(),
}))
vi.mock('../auth/deviceKeys', () => ({
  bindLegacySign: () => {},
  signOnDevice: async (event: object) => ({ ...event, id: 'e'.repeat(64), sig: 's'.repeat(128) }),
}))

import { publish, query } from './bridge'

afterEach(() => vi.unstubAllGlobals())

const writing = (content: string) => ({ kind: 1111, created_at: 1, tags: [], content, pubkey: ME })

/** A browser with its 64 KB for requests that outlive the tab. `sent` is each request: its path, and whether it outlives it. */
function browser(held = 0) {
  const sent: [string, boolean][] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: { body?: string; keepalive?: boolean }) => {
    const size = init.keepalive ? new Blob([init.body ?? '']).size : 0
    if (held + size > 65_536) throw new TypeError('Failed to fetch')
    held += size
    sent.push([new URL(url).pathname, !!init.keepalive])
    await Promise.resolve()
    held -= size
    return new Response(JSON.stringify(url.endsWith('/events') ? { accepted: true, message: '' } : { events: [] }), { status: 200 })
  }))
  return sent
}

it('a write outlives the tab, and a read does not', async () => {
  const sent = browser()
  expect((await publish(writing('A line'))).ok).toBe(true)
  await query([{ kinds: [1] }])
  expect(sent).toContainEqual(['/events', true])
  expect(sent.filter(([path]) => path !== '/events').every(([, outlives]) => !outlives)).toBe(true)
})

it('a text longer than the browser allows is still saved', async () => {
  const sent = browser()
  // Three bytes a letter: counted as the browser counts them, not as letters.
  expect((await publish(writing('語'.repeat(22_000)))).ok).toBe(true)
  expect(sent).toEqual([['/events', false]])
})

it('a write is still saved when the page’s other requests leave it no room', async () => {
  const sent = browser(40_000)
  expect((await publish(writing('x'.repeat(30_000)))).ok).toBe(true)
  expect(sent).toEqual([['/events', false]])
})

it('two long writes at once are both saved, and the room comes back after', async () => {
  const sent = browser()
  const long = 'x'.repeat(40_000)
  const results = await Promise.all([publish(writing(long)), publish(writing(long))])
  expect(results.map((r) => r.ok)).toEqual([true, true])
  expect((await publish(writing(long))).ok).toBe(true)
  expect(sent.map(([, outlives]) => outlives)).toEqual([true, false, true])
})

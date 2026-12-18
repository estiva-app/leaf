/**
 * A read the relay refuses because the person's minute is spent is asked again once the relay's wait is over
 * (LFB-12): Leaf opened a few times in a minute shows loading, then the page, never "could not be read".
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const ME = 'a'.repeat(64)
vi.mock('../lib/failureReports', () => ({ heardRefusal: vi.fn() }))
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
// Signed here, not by Estiva ID: only the relay's answers are under test.
vi.mock('@estiva-app/identity', async (original) => ({
  ...(await original<object>()),
  estivaIdSigner: () => ({
    pubkey: 'a'.repeat(64),
    sign: async (event: Record<string, unknown>) => ({ created_at: 1, ...event, pubkey: 'a'.repeat(64), id: 'e'.repeat(64), sig: 's'.repeat(128) }),
  }),
}))

import { query } from './bridge'
import { answeredAgain, readsWaiting } from './readsWaiting'

const NOTE = { id: 'f'.repeat(64), kind: 1, pubkey: ME, created_at: 5, tags: [], content: 'Week of 26 October', sig: 's'.repeat(128) }
const reading = [{ kinds: [1], authors: [ME] }]
const spent = (seconds: number) => () => new Response(JSON.stringify({ error: `rate-limited: quota exceeded; retry in ${seconds}s` }), { status: 429 })
const answered = () => new Response(JSON.stringify([NOTE]), { status: 200 })

/** The relay's answers to `/query`, in order; the last one repeats. */
function relayAnswers(...answers: (() => Response)[]) {
  let asked = 0
  const fetch = vi.fn(async () => answers[Math.min(asked++, answers.length - 1)]())
  vi.stubGlobal('fetch', fetch)
  return fetch
}

/** What the read has come to so far, without waiting on it. */
function watch<T>(read: Promise<T>) {
  const seen: { value?: T; error?: unknown } = {}
  read.then(
    (value) => (seen.value = value),
    (error: unknown) => (seen.error = error),
  )
  return seen
}

// Each case starts ten minutes after the one before: the tab remembers when the relay said to ask again.
let clock = Date.UTC(2026, 10, 21)
beforeEach(() => {
  clock += 600_000
  vi.useFakeTimers({ now: clock })
  // The spread on top of the relay's seconds: half a second every time, so each wait here is exact.
  vi.spyOn(Math, 'random').mockReturnValue(0.5)
})
afterEach(async () => {
  // Past any wait a case left behind, so the next one starts with none.
  await vi.advanceTimersByTimeAsync(200_000)
  vi.restoreAllMocks()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('reads refused at different moments of one minute ask again together, as one request', async () => {
  const LIKE = { ...NOTE, id: 'd'.repeat(64), kind: 7 }
  let asked = 0
  const fetch = vi.fn(async () => {
    asked += 1
    if (asked === 1) return spent(8)()
    if (asked === 2) return spent(6)()
    return new Response(JSON.stringify([NOTE, LIKE]), { status: 200 })
  })
  vi.stubGlobal('fetch', fetch)

  const first = watch(query(reading))
  await vi.advanceTimersByTimeAsync(1_500)
  const second = watch(query([{ kinds: [7], authors: [ME] }]))
  await vi.advanceTimersByTimeAsync(1_000)
  expect(fetch).toHaveBeenCalledTimes(2)

  await vi.advanceTimersByTimeAsync(8_000)
  expect(fetch).toHaveBeenCalledTimes(3)
  expect(first.value).toEqual([NOTE])
  expect(second.value).toEqual([LIKE])
})

it('a read refused because the minute is spent waits the relay’s seconds, asks again and answers', async () => {
  const fetch = relayAnswers(spent(8), answered)
  const seen = watch(query(reading))

  await vi.advanceTimersByTimeAsync(7_000)
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(seen).toEqual({})

  await vi.advanceTimersByTimeAsync(3_000)
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(seen.value).toEqual([NOTE])
})

it('a read still refused the minute after waits that one out too', async () => {
  relayAnswers(spent(8), spent(59), answered)
  const seen = watch(query(reading))

  await vi.advanceTimersByTimeAsync(60_000)
  expect(seen).toEqual({})
  await vi.advanceTimersByTimeAsync(12_000)
  expect(seen.value).toEqual([NOTE])
})

it('a read refused for any other reason fails at once and is not asked again', async () => {
  const fetch = relayAnswers(() => new Response(JSON.stringify({ error: 'restricted: not a member' }), { status: 403 }), answered)
  const seen = watch(query(reading))

  await vi.advanceTimersByTimeAsync(1_000)
  expect(String(seen.error)).toContain('restricted: not a member')
  await vi.advanceTimersByTimeAsync(120_000)
  expect(fetch).toHaveBeenCalledTimes(1)
})

it('a read refused for three minutes running fails, so the page can say it could not be read', async () => {
  relayAnswers(spent(59))
  const seen = watch(query(reading))

  await vi.advanceTimersByTimeAsync(170_000)
  expect(seen).toEqual({})
  await vi.advanceTimersByTimeAsync(20_000)
  expect(String(seen.error)).toContain('rate-limited')
})

it('while a read waits out the minute the page can say so, and stops saying it once the read answers', async () => {
  relayAnswers(spent(8), answered)
  const seen = watch(query(reading))

  await vi.advanceTimersByTimeAsync(1_000)
  expect(readsWaiting()).toBe(true)
  await vi.advanceTimersByTimeAsync(9_000)
  expect(seen.value).toEqual([NOTE])
  expect(readsWaiting()).toBe(false)
})

it('a read the server stays busy for past the client’s quiet retries is asked again and answers, never failing as no access', async () => {
  const busy = () => new Response(JSON.stringify({ error: 'the relay is busy' }), { status: 503 })
  // Busy for the client's four asks, then once more after its wait: a busy spell of about fifteen seconds.
  const fetch = relayAnswers(busy, busy, busy, busy, busy, answered)
  const seen = watch(query(reading))

  await vi.advanceTimersByTimeAsync(9_000)
  expect(seen).toEqual({})
  expect(readsWaiting()).toBe(true)
  await vi.advanceTimersByTimeAsync(15_000)
  expect(fetch).toHaveBeenCalledTimes(6)
  expect(seen.value).toEqual([NOTE])
})

it('a read the server stays busy for a whole minute stops waiting and fails', async () => {
  relayAnswers(() => new Response(JSON.stringify({ error: 'the relay is busy' }), { status: 503 }))
  const seen = watch(query(reading))

  await vi.advanceTimersByTimeAsync(50_000)
  expect(seen).toEqual({})
  await vi.advanceTimersByTimeAsync(30_000)
  expect(String(seen.error)).toMatch(/busy/)
})

/** No answer at all, as a browser says it: the relay restarting (the proxy's 502 carries no CORS headers), or the network gone. */
const noAnswer = () => {
  throw new TypeError('Failed to fetch')
}

it('a read that gets no answer while the relay restarts is asked again and answers, and the page says it waits the whole time', async () => {
  // Away for the 18–19 s a relay deploy takes (LFB-23): Leaf said "Could not load" at the first unanswered read.
  const backAt = Date.now() + 19_000
  const fetch = vi.fn(async () => (Date.now() < backAt ? noAnswer() : answered()))
  vi.stubGlobal('fetch', fetch)
  const seen = watch(query(reading))

  for (let second = 1; second <= 18; second++) {
    await vi.advanceTimersByTimeAsync(1_000)
    expect(seen).toEqual({})
    expect(readsWaiting()).toBe(true)
  }
  await vi.advanceTimersByTimeAsync(12_000)
  expect(seen.value).toEqual([NOTE])
  expect(readsWaiting()).toBe(false)
  expect(fetch.mock.calls.length).toBeLessThanOrEqual(6)
})

it('a read that gets no answer for half a minute fails as not reached, and the page stops saying it waits', async () => {
  const fetch = relayAnswers(noAnswer)
  const seen = watch(query(reading))

  await vi.advanceTimersByTimeAsync(29_000)
  expect(seen).toEqual({})
  await vi.advanceTimersByTimeAsync(2_000)
  expect(seen.error).toBeInstanceOf(TypeError)
  expect(readsWaiting()).toBe(false)
  const asked = fetch.mock.calls.length
  await vi.advanceTimersByTimeAsync(120_000)
  expect(fetch).toHaveBeenCalledTimes(asked)
})

it('reads made one after another while nothing answers share one half minute, and Try again starts another', async () => {
  // Opening a document reads several things in turn: offline, each must not wait its own half minute.
  relayAnswers(noAnswer)
  const inTurn = watch(query(reading).catch(() => query(reading)))
  await vi.advanceTimersByTimeAsync(29_000)
  expect(inTurn).toEqual({})
  await vi.advanceTimersByTimeAsync(3_000)
  expect(inTurn.error).toBeInstanceOf(TypeError)

  answeredAgain()
  const again = watch(query(reading))
  await vi.advanceTimersByTimeAsync(20_000)
  expect(again).toEqual({})
  relayAnswers(answered)
  await vi.advanceTimersByTimeAsync(10_000)
  expect(again.value).toEqual([NOTE])
})

it('a read refused once the relay is back, after no answer, fails at once with what the relay said', async () => {
  const fetch = relayAnswers(noAnswer, () => new Response(JSON.stringify({ error: 'restricted: not a member' }), { status: 403 }), answered)
  const seen = watch(query(reading))

  await vi.advanceTimersByTimeAsync(4_000)
  expect(String(seen.error)).toContain('restricted: not a member')
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(readsWaiting()).toBe(false)
})

it('a relay that restarts, answers busy, then drops a read once more is waited for again', async () => {
  // Back after 19 s and busy while it warms up: the half minute of the first outage is over when the last one comes.
  const start = Date.now()
  const busy = () => new Response(JSON.stringify({ error: 'error: relay busy' }), { status: 503 })
  let dropped = false
  vi.stubGlobal('fetch', vi.fn(async () => {
    const at = Date.now() - start
    if (at < 19_000) return noAnswer()
    if (at < 35_000) return busy()
    if (!dropped) {
      dropped = true
      return noAnswer()
    }
    return answered()
  }))
  const seen = watch(query(reading))

  await vi.advanceTimersByTimeAsync(75_000)
  expect(dropped).toBe(true)
  expect(seen.value).toEqual([NOTE])
  expect(readsWaiting()).toBe(false)
})

it('reads that got no answer at different moments ask again together, as one request', async () => {
  const LIKE = { ...NOTE, id: 'd'.repeat(64), kind: 7 }
  let asked = 0
  const fetch = vi.fn(async () => ((asked += 1) <= 2 ? noAnswer() : new Response(JSON.stringify([NOTE, LIKE]), { status: 200 })))
  vi.stubGlobal('fetch', fetch)

  const first = watch(query(reading))
  await vi.advanceTimersByTimeAsync(1_000)
  const second = watch(query([{ kinds: [7], authors: [ME] }]))
  await vi.advanceTimersByTimeAsync(5_000)
  expect(fetch).toHaveBeenCalledTimes(3)
  expect(first.value).toEqual([NOTE])
  expect(second.value).toEqual([LIKE])
})

it('while the client asks a busy server again quietly the page can say so, and stops once the server answers', async () => {
  const busy = () => new Response(JSON.stringify({ error: 'error: relay busy' }), { status: 503 })
  const fetch = relayAnswers(busy, answered)
  const seen = watch(query(reading))

  await vi.advanceTimersByTimeAsync(100)
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(readsWaiting()).toBe(true)
  await vi.advanceTimersByTimeAsync(3_000)
  expect(seen.value).toEqual([NOTE])
  expect(readsWaiting()).toBe(false)
})

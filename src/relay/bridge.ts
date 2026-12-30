import { estivaIdSigner, SignRefused } from '@estiva-app/identity'
import { DEFAULT_BACKOFF_MS, ListReadRelay, MIN_BACKOFF_MS, isRateLimited, retryHintMs } from '@estiva-app/platform'
import { MERGE_READS_MS, gotNoAnswer, type Relay, type FetchLike, type FileTimes, type PublishResult, type SignedEvent, type Signer, type UnsignedEvent } from '@estiva-app/protocol'
import { refusalCause } from '@estiva-app/conversation'
import { heldToken, renew, sessionEnded } from '../auth/estivaId'
import { bindLegacySign, signOnDevice } from '../auth/deviceKeys'
import { ID_CONFIG, RELAY_URL } from '../config'
import { heardRefusal } from '../lib/failureReports'
import { heardFailure } from '../lib/heardFailures'
import { catchUpFromCopy, noteAnswered } from './catchUp'
import { keepRelayAnswer, keepWholeList, noteAsked, openDeviceCopy } from './deviceCopy'
import { answeredAgain, heardAnswer, heardBusy, heardNoAnswer, waiting } from './readsWaiting'
import { heardMember, heardReadRefused } from './removed'
import { WRITE_WAIT, answering } from './writeWait'
import { timesCopy } from './timesCopy'

/**
 * The relay's HTTP bridge, for reads and writes that are one request each: the
 * Folder listings, a Folder's contents, a new page. Ship reads the same way.
 * Not a socket — the tab's one connection stays `relayClient()`'s.
 *
 * `null` when this build has no relay or no sign-in: the relay refuses a read
 * before sign-in, so there is nothing to ask.
 */
function bridge(): Held | null {
  // The held token, expired or not: in its last minute, or while a renewal is out, the page is still this person's,
  // and the signer renews on `/sign`'s 401 (AUT-5, as Ship's `api/store.ts`).
  const token = heldToken()
  if (!RELAY_URL || !ID_CONFIG || !token) return null
  if (held?.pubkey === token.pubkey) return held
  const viaEstivaId = estivaIdSigner({
    base: ID_CONFIG.base,
    pubkey: token.pubkey,
    // A reader, not the token: a renewal replaces the stored one, and a captured
    // string would go stale with it (identity 0.2.2).
    token: () => heldToken()?.accessToken,
    renew,
  })
  // Signed on the person's device, else by Estiva ID's `/sign` as before (PEEKS-7): the same person and checks either way.
  bindLegacySign((unsigned) => viaEstivaId.sign(unsigned))
  const pubkey = token.pubkey
  const signer: Signer = {
    pubkey,
    kind: viaEstivaId.kind,
    sign: (unsigned) => signOnDevice(unsigned, heldToken()?.accessToken ?? '', pubkey),
  }
  // Every refused write is reported by its reason code, busy answers included (PROD-5).
  // Plain reads that start together go out as one request, as Ship's do (SHI-61): an open spends less of the minute.
  // A write past the per-minute limit waits for the minute to turn and goes through (43513783, `writeWait.ts`).
  // A list read goes out in one request, as Ship's do, and every answer is kept on the device for this person (LEAFO-4).
  const url = RELAY_URL
  const relay = answering(new ListReadRelay(url, signer, { onRefused: heardRefusal, mergeReadsMs: MERGE_READS_MS, fetch: hearingBusy, ...WRITE_WAIT }))
  openDeviceCopy(url, pubkey)
  relay.onAsked = (filters) => noteAsked(url, pubkey, filters)
  relay.onAnswer = (filters, events, askedAt) => {
    keepRelayAnswer(url, pubkey, filters, events, askedAt)
    // A page of a longer list is not a whole answer.
    noteAnswered(url, pubkey, filters.filter((filter) => filter.until === undefined))
  }
  // A question the copy holds is asked only for what is newer, or compared, instead of downloaded again (LEAFO-7).
  relay.catchUp = (filters, plain) => catchUpFromCopy(url, filters, plain)
  relay.onWhole = (filter, events, askedAt) => keepWholeList(url, pubkey, filter, events, askedAt)
  // The same reads, kept nowhere: what is newer than a kept times answer, which only that answer's rows hold.
  const unkept = answering(new ListReadRelay(url, signer, { onRefused: heardRefusal, fetch: hearingBusy, ...WRITE_WAIT }))
  held = { relay, unkept, signer, pubkey }
  return held
}
type Held = { relay: Relay; unkept: Relay; signer: Signer; pubkey: string }

/**
 * The relay's transport, hearing whether the server is busy: the client asks a busy server again quietly, and a page
 * still loading says "Wait a moment…" meanwhile (37b768b1). The runtime's `fetch`, looked up on each ask.
 */
const hearingBusy: FetchLike = async (url, init) => {
  // Each request sent is a wait on the relay in the page-open timing: `ListReadRelay` counts it, until this returns,
  // so the whole answer is read here: a big read's download is the relay's answer arriving, not Leaf's own work.
  // why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-page-open-timing-also-carries-where-its-wait-went-and-a-move-inside-the-app-sends-it-too.md
  // A write on its way when the tab closes still reaches the relay (LFB-31). A browser allows 64 KB of these at once and
  // fails one past it, so a bigger write goes as before.
  const bytes = String(url).endsWith('/events') && typeof init?.body === 'string' ? new Blob([init.body]).size : 0
  const outlives = bytes > 0 && outliving + bytes <= OUTLIVES_MAX_BYTES
  if (outlives) outliving += bytes
  let response: Response
  let text: string
  try {
    // The 64 KB is the whole page's: with other requests in it, a write refused for room goes once more as before.
    response = await (outlives ? fetch(url, { ...init, keepalive: true }).catch(() => fetch(url, init)) : fetch(url, init))
    text = await response.text()
  } finally {
    if (outlives) outliving -= bytes
  }
  if (response.status === 502 || response.status === 503) heardBusy()
  else if (response.ok) heardAnswer()
  // The answer as read, for the client to read again: a status that carries no body is handed back with none.
  return new Response(NO_BODY.has(response.status) ? null : text, { status: response.status, statusText: response.statusText, headers: response.headers })
}
const NO_BODY = new Set([204, 205, 304])
/** Bytes of writes on their way that outlive the tab, and the most at once: under the browser's 64 KB. */
let outliving = 0
const OUTLIVES_MAX_BYTES = 60_000
let held: Held | null = null

/** How long a read waits out the person's per-minute limit before it fails as any other read does: three of the relay's minutes. */
export const WAIT_OUT_MS = 180_000
/** How long a read waits out a busy server, after the client's own quiet retries, before it fails as any other does. */
export const BUSY_WAIT_OUT_MS = 60_000
/** How long after a busy answer the reads waiting ask again the first time; each round after waits twice as long. */
const BUSY_AGAIN_MS = 5_000
const BUSY_AGAIN_MAX_MS = 20_000
/** When this tab's reads waiting out a busy server ask again, and how many rounds the server has been busy for. */
let busyAgainAt = 0
let busyRounds = 0

/**
 * A read the relay refuses because this person's minute is spent (300 requests, every app together) waits the time
 * the relay names and asks again, so a page opened a few times in a minute shows loading, then the page, never "could
 * not be read" (LFB-12). Under every read rather than in each screen: every screen's failure words are for a read that
 * will not answer, and this one will. Any other failure is thrown at once: a refusal can mean this person lost access.
 *
 * A read that gets no answer at all waits too (LFB-23): the network gone for a moment, or the relay restarting, whose
 * proxy's 502 carries no CORS headers and so reaches a browser as its own "Failed to fetch". A document opened then
 * said "Could not load" within about a second, at every relay deploy.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-busy-relay-says-it-is-busy.md
 */
async function waitingOut<T>(read: (relay: Relay, held: Held) => Promise<T>): Promise<T> {
  const asked = bridge()
  if (!asked) throw notSignedIn()
  const giveUpAt = Date.now() + WAIT_OUT_MS
  const busyGiveUpAt = Date.now() + BUSY_WAIT_OUT_MS
  // Set by this read's first ask that got no answer: when it stops waiting for one.
  let awayGiveUpAt: number | undefined
  try {
    for (;;) {
      // Whoever is signed in now: a read that waited through a sign-out is not asked again as the person before.
      const b = bridge()
      if (!b || b.pubkey !== asked.pubkey) throw notSignedIn()
      const askedAt = Date.now()
      try {
        const value = await read(b.relay, b)
        heardMember(askedAt)
        busyRounds = 0
        answeredAgain()
        return value
      } catch (error) {
        // Why, for the report of the failure a screen draws if this read ends as one (34396209).
        heardFailure(error)
        const reason = error instanceof Error ? error.message : String(error)
        heardReadRefused(reason)
        const now = Date.now()
        if (gotNoAnswer(error)) {
          const { againAt, giveUpAt: tabGivesUpAt } = heardNoAnswer(askedAt, now)
          // The page says it waits from the first ask to the last, the moments a request is out included.
          if (awayGiveUpAt === undefined) waiting(+1)
          awayGiveUpAt ??= tabGivesUpAt
          if (now >= awayGiveUpAt) throw error
          const wait = Math.min(againAt, awayGiveUpAt) - now
          await new Promise((resolve) => setTimeout(resolve, wait))
          continue
        }
        // It answered, if only to say wait or no: the next ask that gets no answer meets a new outage.
        answeredAgain()
        if (awayGiveUpAt !== undefined) {
          awayGiveUpAt = undefined
          waiting(-1)
        }
        // A server still busy after the client's quiet retries (about seven seconds) is asked again later, for up to a
        // minute, so the page says "Wait a moment…" and then draws, never "You can't open this page" (37b768b1). One
        // moment for the whole tab, as the minute's `clearAt` is, so the reads waiting go out together and merge, and
        // each round waits twice as long as the last (5, 10, 20 s): a busy server is not asked harder while it is busy.
        if (refusalCause(reason) === 'busy' && !isRateLimited(reason)) {
          if (busyAgainAt <= now) {
            busyRounds += 1
            busyAgainAt = now + Math.min(BUSY_AGAIN_MS * 2 ** (busyRounds - 1), BUSY_AGAIN_MAX_MS) + Math.random() * MIN_BACKOFF_MS
          }
          if (busyAgainAt > busyGiveUpAt) throw error
          waiting(+1)
          try {
            await new Promise((resolve) => setTimeout(resolve, busyAgainAt - now))
          } finally {
            waiting(-1)
          }
          continue
        }
        if (!isRateLimited(reason)) throw error
        // The relay's seconds are what is left of its minute, rounded down. The spread, one per tab and minute, keeps
        // the tabs that waited from all asking in the instant the minute turns.
        if (clearAt <= now) clearAt = now + Math.max(retryHintMs(reason) ?? DEFAULT_BACKOFF_MS, MIN_BACKOFF_MS) + Math.random() * MIN_BACKOFF_MS
        if (clearAt > giveUpAt) throw error
        waiting(+1)
        try {
          await new Promise((resolve) => setTimeout(resolve, clearAt - now))
        } finally {
          waiting(-1)
        }
      }
    }
  } finally {
    if (awayGiveUpAt !== undefined) waiting(-1)
  }
}
/** A read with nobody signed in, said for the report as any failed read is (34396209). */
function notSignedIn(): Error {
  // Its cause, as `refusalCause` reads it: the words name no sign-in it recognises, and a page says it as one (SHIPP-7).
  const error = new Error('Not signed in to a relay.', { cause: 'signed-out' })
  heardFailure(error)
  return error
}
/**
 * When this tab asks again: one moment for every read refused in the same minute, so they go out together and as few
 * requests as the open made the first time. Each waiting on its own would ask one by one, and spend the next minute too.
 */
let clearAt = 0

/** Who is signed in, or `null`. */
export function viewerPubkey(): string | null {
  return bridge()?.pubkey ?? null
}

/** The relay's origin and the signed-in signer, for a request the bridge does not make itself (a file's bytes, `blobs.ts`); `null` signed out. */
export function relaySigner(): { relayUrl: string; signer: Signer; pubkey: string } | null {
  const b = bridge()
  // bridge() is null without a relay, so RELAY_URL is set whenever b is.
  return b ? { relayUrl: RELAY_URL!, signer: b.signer, pubkey: b.pubkey } : null
}

/**
 * A filter query, as interop's resolvers take it. Throws when the relay
 * refused or could not be reached, so "nothing here" and "could not read"
 * stay different sentences on screen.
 */
export async function query(filters: Record<string, unknown>[]): Promise<SignedEvent[]> {
  return waitingOut((relay) => relay.query(filters))
}

/**
 * The times read (SPEC §6.13, `"fields": "times"`), as interop's activity read takes it; only where the relay offers it.
 * A question asked before is answered from the rows this device keeps, caught up by what is new, as Peek's is.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-times-answer-only-grows-so-a-copy-asks-only-what-is-new.md
 */
export async function queryTimes(filters: Record<string, unknown>[]): Promise<FileTimes[]> {
  // A read that fails throws, so it waits out a busy relay above as every read does.
  const answered = async (read: Promise<SignedEvent[]>) => ({ ok: true, events: await read })
  return waitingOut((relay, { unkept, pubkey }) =>
    timesCopy.read(RELAY_URL!, pubkey, filters, {
      whole: (asking) => relay.queryTimes(asking),
      plain: (asking) => answered(unkept.query(asking)),
      rosters: (teams) => answered(relay.query([{ kinds: [39002], '#d': teams }])),
    }),
  )
}

// The same reader's times read rides on the query (interop's `QueryFn.times`): a file the list read leaves out, a
// deleted parent or a deleted page, is read by its current changes, never by every change it ever had (aa0ddf0c).
query.times = queryTimes

/** {@link query}, paged to the end: for a read that must be whole, which the relay's per-filter cap would cut. */
export async function queryAll(filters: Record<string, unknown>[]): Promise<SignedEvent[]> {
  return waitingOut((relay) => relay.queryAll(filters))
}
queryAll.times = queryTimes

/** {@link query} answered with what each event matched: the relay's search by a file's current fields (§6.13). */
export async function queryWithMatches(filters: Record<string, unknown>[]): Promise<Awaited<ReturnType<Relay['queryWithMatches']>>> {
  return waitingOut((relay) => relay.queryWithMatches(filters))
}

/**
 * Sign and publish apart, for interop's `writeChange`, which signs each attempt and reads the relay's words (§6.2).
 * Signing throws with what to tell the person; publishing answers `ok: false` with the relay's reason.
 */
export const changeWriter = {
  async sign(unsigned: UnsignedEvent): Promise<SignedEvent> {
    const b = bridge()
    if (!b) throw new Error('Not signed in to a relay.')
    try {
      return await b.signer.sign(unsigned)
    } catch (error) {
      console.warn('[relay] could not sign', error)
      throw new Error(signingFailure(error), { cause: error })
    }
  },
  async publish(event: SignedEvent): Promise<{ ok: boolean; reason?: string; eventId: string }> {
    const b = bridge()
    if (!b) return { ok: false, reason: 'Not signed in to a relay.', eventId: event.id }
    try {
      const result = await b.relay.publish(event)
      // In the copy at once: a page closed before it is read again opens on what was just saved (LEAFO-6).
      if (result.ok) keepRelayAnswer(RELAY_URL!, b.pubkey, [{ ids: [event.id] }], [event], Date.now())
      return { ok: result.ok, reason: result.reason, eventId: event.id }
    } catch (error) {
      console.warn('[relay] could not publish', error)
      return { ok: false, reason: 'Leaf could not reach the workspace. Try again.', eventId: event.id }
    }
  },
}

/**
 * Sign through Estiva ID and publish. Read `ok`, never a status code: the relay
 * refuses as 200 with `accepted: false`.
 */
export async function publish(unsigned: UnsignedEvent, options: { onSigned?: (event: SignedEvent) => void } = {}): Promise<PublishResult> {
  const b = bridge()
  if (!b) return { ok: false, reason: 'Not signed in to a relay.' }
  let signed: SignedEvent
  try {
    signed = await b.signer.sign(unsigned)
  } catch (error) {
    // Estiva ID's own words name kinds and ceilings; the console keeps them, the person gets what to do.
    console.warn('[relay] could not sign', error)
    return { ok: false, reason: signingFailure(error) }
  }
  // Signed and about to go: a screen that draws it at once draws this event (a comment, leaf#193).
  options.onSigned?.(signed)
  try {
    // The signed event's id is the one the relay keeps, whether or not its answer names it.
    const result = await b.relay.publish(signed)
    return result.ok ? { ...result, eventId: result.eventId ?? signed.id } : result
  } catch (error) {
    console.warn('[relay] could not publish', error)
    return { ok: false, reason: 'Leaf could not reach the workspace. Try again.' }
  }
}

/**
 * What a person reads when Estiva ID did not sign. "Sign in again" only when the
 * sign-in has ended, which the passkey screen also says: a refusal of this one
 * event, or no answer, leaves them signed in (AUT-5).
 */
export function signingFailure(error: unknown): string {
  if (sessionEnded()) return 'Your sign-in ended. Sign in again, then try again.'
  if (error instanceof SignRefused && error.status === 403) return 'Your Estiva account is not active, so Leaf cannot save as you.'
  if (error instanceof SignRefused) return 'Estiva ID would not sign this for Leaf.'
  return 'Leaf could not reach Estiva ID. Try again.'
}

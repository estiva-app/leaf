import { MIN_BACKOFF_MS } from '@estiva-app/platform'
import { RELAY_AWAY_WRITE_WAIT_MS } from '@estiva-app/protocol'

/**
 * How many reads are waiting out the person's per-minute limit now (`bridge.ts`'s `waitingOut`), or on a signer being
 * asked again (`deviceKeys.ts`, PEEKS-26): a screen still loading
 * says "Wait a moment…" while any is (37b768b1). Apart from the bridge, so a test that stands in for the bridge
 * still draws a screen that asks.
 */
let waitingReads = 0
const heardBy = new Set<() => void>()

/** One more read waiting (`+1`), or one done waiting (`-1`). */
export function waiting(by: number): void {
  waitingReads += by
  for (const heard of heardBy) heard()
}

/**
 * Until when the server last said it is busy: the relay client asks again quietly for about seven seconds
 * (`retryWhileBusy`), and a page still loading says "Wait a moment…" through them too.
 */
let busyUntil = 0
let busyTimer: ReturnType<typeof setTimeout> | undefined
const BUSY_RETRIES_MS = 8_000

/** The server answered busy (a 502 or 503): wait with the person through the quiet retries. */
export function heardBusy(): void {
  busyUntil = Date.now() + BUSY_RETRIES_MS
  clearTimeout(busyTimer)
  busyTimer = setTimeout(() => waiting(0), BUSY_RETRIES_MS)
  waiting(0)
}

/** The server answered: it is not busy any more. */
export function heardAnswer(): void {
  if (!busyUntil) return
  busyUntil = 0
  clearTimeout(busyTimer)
  waiting(0)
}

/** Whether a read is waiting, out the per-minute limit or a busy server, for `useSyncExternalStore`. */
export const readsWaiting = (): boolean => waitingReads > 0 || Date.now() < busyUntil

/** Hears each change of `readsWaiting()`; returns the way to stop. */
export function onReadsWaiting(heard: () => void): () => void {
  heardBy.add(heard)
  return () => heardBy.delete(heard)
}

/** How long this tab's reads wait for a relay that gives no answer at all, as a write does (LFB-17): a deploy takes 18–19 s. */
export const AWAY_WAIT_OUT_MS = RELAY_AWAY_WRITE_WAIT_MS
/** How long after a read that got no answer the reads waiting ask again the first time; each round waits twice as long. */
const AWAY_AGAIN_MS = 2_000
const AWAY_AGAIN_MAX_MS = 8_000
/** A read asked longer than this after the last unanswered one meets a new outage, not the end of that one. */
const AWAY_OVER_MS = 10_000

/** The outage this tab is waiting out: one for all its reads, so those that follow one another share its half minute. */
let away: { giveUpAt: number; againAt: number; rounds: number; lastAt: number } | null = null
const hearNoAnswer = new Set<() => void>()

/**
 * A read asked at `askedAt` got no answer (LFB-23): when the tab's reads ask again, all together so they merge, and
 * when they give up. Counted from the first that got none, not by each read: opening a document makes several, one
 * after another, and each waiting its own half minute would keep a person offline waiting for minutes.
 */
export function heardNoAnswer(askedAt: number, now: number): { againAt: number; giveUpAt: number } {
  if (!away || askedAt - away.lastAt > AWAY_OVER_MS) away = { giveUpAt: now + AWAY_WAIT_OUT_MS, againAt: 0, rounds: 0, lastAt: now }
  away.lastAt = now
  if (away.againAt <= now) {
    away.againAt = now + Math.min(AWAY_AGAIN_MS * 2 ** away.rounds, AWAY_AGAIN_MAX_MS) + Math.random() * MIN_BACKOFF_MS
    away.rounds += 1
  }
  for (const heard of hearNoAnswer) heard()
  return away
}

/** A read was answered, or a person opened a page or pressed Try again: a read that gets no answer now waits afresh. */
export function answeredAgain(): void {
  away = null
}

/**
 * `what`, given up on as soon as a read gets no answer: for a pressed control that draws nothing while it reads, which
 * would look broken through half a minute of waiting. It rejects; what it was reading goes on, and is dropped.
 * Any read of the tab counts, not only this one's: they ask the same relay, and a press can be made again.
 */
export function unlessNoAnswer<T>(what: Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const heard = () => reject(new Error('The workspace did not answer.'))
    hearNoAnswer.add(heard)
    void what.then(resolve, reject).finally(() => hearNoAnswer.delete(heard))
  })
}

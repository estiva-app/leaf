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

/**
 * How many reads are waiting out the person's per-minute limit now (`bridge.ts`'s `waitingOut`): a screen still loading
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

/** Whether a read is waiting out the per-minute limit, for `useSyncExternalStore`. */
export const readsWaiting = (): boolean => waitingReads > 0

/** Hears each change of `readsWaiting()`; returns the way to stop. */
export function onReadsWaiting(heard: () => void): () => void {
  heardBy.add(heard)
  return () => heardBy.delete(heard)
}

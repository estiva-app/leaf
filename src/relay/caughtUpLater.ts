/**
 * The full comparison after a reopen's quick catch-up found something the screen does not show yet (LEAFO-7): a file
 * changed or deleted that the quick ask could not see. Nothing on the socket says so, so the tree reads again when this
 * does. As Ship's `src/api/caughtUpLater.ts`.
 */
const listeners = new Set<() => void>()

/** Read again when the comparison after a reopen changed what the copy holds. Returns an unsubscribe. */
export function subscribeCaughtUpLater(listener: () => void): () => void {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

export function caughtUpLater(): void {
  for (const listener of [...listeners]) listener()
}

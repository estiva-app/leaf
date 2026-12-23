import { isStartingOver } from '@estiva-app/identity'
import { RATE_LIMITED_WRITE_WAIT_MS, type RelayOptions, type SignedEvent } from '@estiva-app/protocol'

/**
 * A change the relay refused for its per-minute limit waits for the minute to turn and goes through, and leaving the
 * page while a person's change waits asks first (43513783, round 2 of the wait; Ship's `src/api/writeWait.ts`, Peek's
 * `src/nostr/writeWait.ts`).
 *
 * The relay keeps one count of 300 requests a minute per person, reads and saves together, so a page edit or a comment
 * made after a lot of opening is refused before the relay takes it ("rate-limited: quota exceeded; retry in Ns"), and
 * Leaf said "Could not save. Your text is still here." or "Not sent". Reads already wait the limit out (LFB-12,
 * `bridge.ts`); now a write does too: the same signed event is sent again after the wait the relay names (protocol's
 * `writeWaitMs`), for at most {@link RATE_LIMITED_WRITE_WAIT_MS}, and the page keeps its usual saving state meanwhile.
 * Past that it gives up, and the screen says what it said before.
 *
 * **Leaving while a change waits asks first.** A wait is long enough to close the tab in, and a change lost then is
 * lost with no word. So while a change of the person's is still on its way and a write waits, closing or reloading the
 * tab brings up the browser's own "Leave site?". Leaf's own bookkeeping (read state) waits the same way and never holds
 * the person ({@link quietly}).
 */

/** Writes still waiting out the limit, the person's and Leaf's own. */
const waiting = new Set<Promise<unknown>>()

/** The person's changes not yet answered: one sent after a write that waits is queued behind it (protocol's lane). */
const unanswered = new Set<Promise<unknown>>()

/** Events published for Leaf's own bookkeeping, never a change the person made. */
const background = new WeakSet<object>()

let watching: EventTarget | undefined

/** Holds `promise` in `set` until it settles. */
function holdIn(set: Set<Promise<unknown>>, promise: Promise<unknown>): void {
  set.add(promise)
  const settled = () => {
    set.delete(promise)
  }
  promise.then(settled, settled)
}

function watch(target: EventTarget | undefined): void {
  if (!target || watching === target) return
  watching?.removeEventListener('beforeunload', warnWhileWaiting)
  target.addEventListener('beforeunload', warnWhileWaiting)
  watching = target
}

/**
 * A change of the person's is still on its way while a write waits out the limit: its own wait, or a write of Leaf's
 * it is queued behind (Ship's security review of ship#472: a change queued behind the read-state write's wait was lost).
 */
export function aChangeWaits(): boolean {
  return waiting.size > 0 && unanswered.size > 0
}

function warnWhileWaiting(event: Event): void {
  // Not when the page goes because somebody signed out: Cancel would keep it.
  if (!aChangeWaits() || isStartingOver()) return
  event.preventDefault()
  // Older browsers ask only when a value is set; the words are the browser's own.
  ;(event as BeforeUnloadEvent).returnValue = ''
}

/** Mark `event` as Leaf's own bookkeeping: it waits out the limit like any write, and never holds the person on the page. */
export function quietly<E extends object>(event: E): E {
  background.add(event)
  return event
}

/** A write is waiting out the limit until `done` settles. */
function holdWhileWaiting(done: Promise<unknown>): void {
  holdIn(waiting, done)
  watch(typeof window === 'undefined' ? undefined : window)
}

/**
 * A change of the person's that reads before it writes, such as a move (it reads each team it leaves), a delete (it
 * reads the file's last change) or a comment with links (it reads what they point at): its reads wait out the limit
 * before any write is sent, where the relay's write wait never hears of it. So the whole of it holds the person on the
 * page until it settles (peek#786).
 */
export function holdWhileChanging<T>(change: Promise<T>): Promise<T> {
  holdIn(unanswered, change)
  holdWhileWaiting(change)
  return change
}

/** `relay.publish`, keeping each of the person's changes as unanswered until the relay answers it. */
export function answering<R extends { publish(event: SignedEvent): Promise<unknown> }>(relay: R): R {
  const publish = relay.publish.bind(relay)
  relay.publish = ((event: SignedEvent) => {
    const answer = publish(event)
    if (!background.has(event)) holdIn(unanswered, answer)
    return answer
  }) as R['publish']
  return relay
}

/** The relay's options for a write past the limit: wait for the minute to turn, and hold the person while it does. */
export const WRITE_WAIT: Pick<RelayOptions, 'writeWaitMs' | 'onWriteWaiting'> = {
  writeWaitMs: RATE_LIMITED_WRITE_WAIT_MS,
  onWriteWaiting: (_event, done) => holdWhileWaiting(done),
}

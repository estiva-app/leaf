/**
 * Marking a topic's conversation read, and getting it onto the relay, so a topic read in Leaf is read in Peek and Ship
 * (SPEC §11).
 *
 * The queue is `@estiva-app/conversation`'s `createReadStateQueue` (TOPIC-3), the one Ship uses: one per tab, since a
 * slot is one replaceable blob per installation; the whole blob on every publish, read back from our own slot before
 * each one; debounced on marks. What stays here is Leaf's own: where its slot is kept, what it is called, and how it
 * reaches the relay. The read half is one thing: whether a highlight an agent marked on a page has been opened.
 *
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-reply-is-read-only-when-its-thread-is-opened.md
 */
import { READ_DWELL_MS, READ_STATE_PUBLISH_DEBOUNCE_MS, createReadStateQueue, createSlotCache, fetchReadState } from '@estiva-app/conversation'
import type { QueryFn } from '@estiva-app/interop'
import { nip44 } from '../auth/nip44'
import { changeWriter, query, viewerPubkey } from './bridge'
import { fromCopy, plaintextHeld } from './copyReads'
import { quietly } from './writeWait'

/** Leaf's slot, kept apart from anything else this app stores. Changing it gives every Leaf user a fresh slot. */
export const SLOT_STORAGE_KEY = 'leaf.readstate.slot'

/** Long enough to batch a few marks, short enough to survive a tab close. */
export const PUBLISH_DEBOUNCE_MS = READ_STATE_PUBLISH_DEBOUNCE_MS

/** How long a conversation must be on screen before it counts as read. */
export { READ_DWELL_MS }

/**
 * The tab's one queue. Leaf's `nip44.decrypt` throws on every refusal, a 429 above all, so our own slot read back
 * through it is never mistaken for one that will never decrypt.
 */
const queue = createReadStateQueue({
  storage: () => (typeof localStorage === 'undefined' ? undefined : localStorage),
  storageKey: SLOT_STORAGE_KEY,
  // Names Leaf in a new `client_id`: `leaf-1a2b3c4d`.
  clientPrefix: 'leaf',
  random: (n) => crypto.getRandomValues(new Uint8Array(n)),
  pubkey: () => viewerPubkey() ?? undefined,
  query,
  nip44,
  // Leaf's own bookkeeping: it waits out the per-minute limit like any write, and never asks "Leave site?".
  sign: async (event) => quietly(await changeWriter.sign(event)),
  publish: (event) => changeWriter.publish(event),
})

// Each slot decrypted once per tab: a page read again asks Estiva ID only for a slot that changed.
const slots = createSlotCache()

/**
 * What the person has read, every installation's slots merged with this tab's own marks (§11.1), for judging what is
 * new to them: a highlight drawn fainter until opened (HIGH-4). Null when it cannot be judged — signed out, the relay
 * not answering, or a slot that would not decrypt — so nothing is drawn as new on a guess (PEE-68).
 */
export async function readMarkers(): Promise<Record<string, number> | null> {
  return markersFrom(query, nip44, slots)
}

/** {@link readMarkers} from the copy on this device (LEAFO-6): null when it does not hold every slot and its words. */
export async function readMarkersHeld(): Promise<Record<string, number> | null> {
  return markersFrom(fromCopy.query, { ...nip44, decrypt: async (ciphertext: string) => plaintextHeld(ciphertext) }, createSlotCache())
}

async function markersFrom(ask: QueryFn, words: typeof nip44, cache: typeof slots): Promise<Record<string, number> | null> {
  const pubkey = viewerPubkey()
  if (!pubkey) return null
  const fetched = await fetchReadState(ask, pubkey, words, queue.identity(), Date.now(), undefined, cache).catch(() => null)
  if (!fetched?.reachable || !fetched.complete) return null
  const merged = { ...fetched.merged }
  for (const [context, at] of Object.entries(queue.state().known)) merged[context] = Math.max(merged[context] ?? 0, at)
  return merged
}

/** Publish what is pending now. */
export function flushReadState(): Promise<void> {
  return queue.flush()
}

/** Mark these contexts read at `atMs`; the publish follows, debounced. Contexts come from the conversation package's builders. */
export function markRead(contexts: readonly (string | undefined)[], atMs: number = Date.now()): void {
  queue.markRead(contexts, atMs)
}

/** Publish before the tab goes away — `visibilitychange` is the one a phone fires. */
export function installReadStateFlush(): () => void {
  return queue.installFlushOnHide(document)
}

/** Test seam: drop the tab's state so a suite starts clean. */
export function resetReadStateForTests(): void {
  queue.reset()
}

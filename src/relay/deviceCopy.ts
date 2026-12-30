/**
 * The copy on the device of what the relay told Leaf (LEAFO-4).
 *
 * Every answer the relay gives a read is kept here, for the person signed in, when the tab is idle: signed events in
 * IndexedDB, never a folded view, by the shared package's `createDeviceCopy`, which Peek and Ship use too. What stays
 * here is Leaf's own: its database, its owner key and what else goes with the copy. The sidebar, Home and an initiative's
 * page are drawn from it until the relay answers (LEAFO-5, `copyReads.ts`).
 *
 * It lasts exactly as long as the Leaf sign-in:
 * - signing out of Leaf wipes it, every other tab following ({@link followWipeElsewhere});
 * - a sign-in that ends on the page wipes it (`auth/estivaId.ts`, `endSession`);
 * - Leaf opened with no sign-in it can use or renew wipes it before it draws anything (`auth/boot.ts`);
 * - another person signing in wipes it before theirs is read.
 * A locked key wipes nothing: the person is still signed in. Words typed and not yet saved are not part of it
 * (`auth/heldTyping.ts`).
 *
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/leaf-keeps-its-own-copy-as-ship-does-and-a-document-shown-from-it-can-be-typed-in-at-once.md
 */
import {
  createCaughtUpAt,
  createDeviceCopy,
  indexedDbSnapshotStorage,
  memorySnapshotStorage,
  snapshotScope,
  type DeviceCopyPageRead,
  type EventSnapshot,
  type IdbFactoryLike,
  type SnapshotStorage,
} from '@estiva-app/platform'
import type { SignedEvent } from '@estiva-app/protocol'
import { RELAY_URL } from '../config'
import { forgetLinkMemory } from '../document/linkMemory'
import { forgetSavedScreens } from '../lib/savedScreen'
import { COPY_IN_PAGE } from './deviceCopyNames'
import { onRemoved } from './removed'
import { timesCopy } from './timesCopy'

/** Bump when what Leaf reads from the copy changes meaning: a copy written under another version is dropped unread. */
const DEVICE_COPY_VERSION = 1

const { database: DATABASE, name: PAGE_READ } = COPY_IN_PAGE

/** Whose copy this device last held: somebody else signing in wipes it first. */
export const OWNER_KEY = COPY_IN_PAGE.ownerKey

const pageStorage = () => (typeof localStorage === 'undefined' ? null : localStorage)

const page = globalThis as { [name: string]: unknown }
const dropPageRead = (): void => void delete page[PAGE_READ]

/** When each question last had a whole answer: a reopen asks it only what is newer (`catchUp.ts`). Goes with the copy. */
export const caughtUpAt = createCaughtUpAt({ storageKey: 'leaf.caughtUpAt', storage: pageStorage })

const copy = createDeviceCopy({
  storage: (): SnapshotStorage =>
    typeof indexedDB === 'undefined' ? memorySnapshotStorage() : indexedDbSnapshotStorage(indexedDB as unknown as IdbFactoryLike, DATABASE),
  ownerStorage: pageStorage,
  ownerKey: OWNER_KEY,
  version: DEVICE_COPY_VERSION,
  caughtUpAt,
  // What this device remembers of the links it drew, and when each file changed, belongs to the same person.
  forget: ({ signOut }) => {
    forgetLinkMemory()
    timesCopy.clear({ signOut })
    forgetSavedScreens()
  },
  // What the page's own script read before this code had loaded.
  pageRead: () => page[PAGE_READ] as DeviceCopyPageRead | undefined,
  dropPageRead,
  // For the page-open timing (`copyHeldAtOpen`).
  noteHeldAtOpen: true,
  // A page opens on the text the relay last answered for it, and saves after the change that holds it (LEAFO-6).
  answersOpens: true,
})

/** Start reading what this device keeps before anybody is entered; {@link openDeviceCopy} takes it for its owner only. */
export function readDeviceCopyEarly(): void {
  copy.readEarly()
  // Signed out elsewhere since: the shared package turns the page's read down and leaves it there.
  dropPageRead()
}

/** Keep a copy for this person on this relay, from now on; another person's copy on this device goes first. */
export const openDeviceCopy = (relayUrl: string, pubkey: string): void => copy.open(relayUrl, pubkey)

/** Whether what this device keeps is `pubkey`'s, before any of it is opened: a sign-out or another person takes the mark. */
export function copyIsOf(pubkey: string | undefined): boolean {
  try {
    return !!pubkey && !!RELAY_URL && pageStorage()?.getItem(OWNER_KEY) === snapshotScope(RELAY_URL, pubkey)
  } catch {
    return false
  }
}

/**
 * Whether the copy open now is this person's. Leaf makes a new reader when the person signed in changes under an open
 * page, so an answer asked as the last person can land once the next one's copy is open: it is never kept there.
 */
const isTheirs = (relayUrl: string, pubkey: string): boolean => copy.keepingFor() === snapshotScope(relayUrl, pubkey)

/**
 * Keep the relay's answer to one request this person's reader made: what it sent, and what it no longer has.
 * `askedAt` is when it was asked (`askClock`): an older answer never undoes a newer one.
 */
export function keepRelayAnswer(relayUrl: string, pubkey: string, filters: Record<string, unknown>[], events: SignedEvent[], askedAt?: number): void {
  if (isTheirs(relayUrl, pubkey)) copy.keep(filters, events, askedAt)
}

/** Keep a list this person's reader read to its end: the copy then answers it whole. */
export function keepWholeList(relayUrl: string, pubkey: string, filter: Record<string, unknown>, events: SignedEvent[], askedAt?: number): void {
  if (isTheirs(relayUrl, pubkey)) copy.keepWholeList(filter, events, askedAt)
}

/** The person's own words behind a ciphertext the copy holds (read marks, the mute list): it always decrypts to the same text. */
export const plaintextFromCopy = (ciphertext: string): string | undefined => copy.plaintextOf(ciphertext)
export const keepPlaintext = (ciphertext: string, plaintext: string): void => copy.keepPlaintext(ciphertext, plaintext)

/** What the copy holds for these filters, or `null` when it never saw the relay answer them, or nobody is signed in. */
export const readFromCopy = (filters: Record<string, unknown>[]): Promise<SignedEvent[] | null> => copy.read(filters)

/** The copy a reopen catches up from, once it has loaded: `null` on the open that first fills it, or when it is not this person's. */
export const copyToCatchUp = (relayUrl: string, pubkey: string, options?: { firstOpen?: boolean }): Promise<EventSnapshot | null> =>
  copy.toCatchUp(relayUrl, pubkey, options)

/** Whether this is still the copy open now: an answer that lands after a sign-out is never kept. */
export const copyIsOpen = (held: EventSnapshot): boolean => copy.isOpen(held)

/** Every event the copy holds that these filters match, whether or not it saw the relay answer them; `null` when it is not this person's. */
export async function heldInCopy(relayUrl: string, pubkey: string, filters: Record<string, unknown>[]): Promise<SignedEvent[] | null> {
  // `firstOpen`: read whatever this device holds, a copy filled earlier in this visit included.
  const snapshot = await copy.toCatchUp(relayUrl, pubkey, { firstOpen: true })
  if (!snapshot) return null
  const events = new Map<string, SignedEvent>()
  for (const filter of filters) for (const event of snapshot.held(filter) ?? []) events.set(event.id, event)
  return [...events.values()]
}

/** For the page-open timing: whether the copy held anything when this page load read it, `undefined` when not known. */
export const copyKeptAtOpen = (): boolean | undefined => copy.keptAtOpen()
/** For the page-open timing: how much of what this page load asked for the copy had, and whether it ever let data go. */
export const copyHeldAtOpen = (): ReturnType<typeof copy.heldAtOpen> => copy.heldAtOpen()
/** This person's reader asks these now: they count in {@link copyHeldAtOpen} even when no answer comes. */
export function noteAsked(relayUrl: string, pubkey: string, filters: Record<string, unknown>[]): void {
  if (isTheirs(relayUrl, pubkey)) copy.noteAsked(filters)
}

/** The sign-in ended, or was never there: every copy on this device goes. Never throws; waits about a second at most. */
export const clearDeviceCopy = (): Promise<void> => copy.clear()
// Removed from the workspace, though still signed in: the next open has nothing of it to draw either.
// why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/someone-you-remove-loses-access-at-once.md
onRemoved(() => void clearDeviceCopy())

/** Another tab wiped the copy: this tab stops keeping anything and clears again, for a save it had under way. */
export const followWipeElsewhere = (event: Pick<StorageEvent, 'key' | 'newValue'>): void => copy.followWipeElsewhere(event)
if (typeof window !== 'undefined') window.addEventListener('storage', followWipeElsewhere)

/** Test seam: forget the open copy and use this storage, as a reload would. */
export const resetDeviceCopyForTests = (next?: SnapshotStorage): void => copy.resetForTest(next)

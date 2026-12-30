/**
 * A reopen of Leaf catches up with the relay instead of reading everything again (LEAFO-7).
 *
 * A screen opened before is drawn from the copy on the device, and the relay was then asked everything again: 4–9 MB on
 * every reopen as Miky (21 Dec). Now each question the copy holds is brought up to date by the shared package's
 * `createCopyReads`, as Ship's and Peek's are: who is in which team first, a file list compared at once, every other
 * question asked only for what is newer than its last whole answer, and the full comparison after, in the background.
 * What the copy holds of a private team the person is out of leaves the device. What stays here is Leaf's own: its share
 * of the socket, and what else it forgets with a lost team.
 *
 * The comparisons (NIP-77) go over the tab's one socket. What is new, and what a comparison finds missing, is asked over
 * HTTP as every other Leaf read is.
 *
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-copy-on-the-device-catches-up-with-nip-77.md
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-reopen-asks-what-is-new-first-and-compares-in-full-after.md
 */
import {
  createCopyCatchUp,
  createCopyReads,
  createRelayBudget,
  createSocketReader,
  createSpeaksNip77,
  DEFAULT_BACKOFF_MS,
  type BudgetChannel,
  type LanedSocketReader,
  type SocketReaderPacing,
} from '@estiva-app/platform'
import { heldToken } from '../auth/estivaId'
import { RELAY_URL } from '../config'
import { cardShapes } from '../document/linkMemory'
import { savedScreen } from '../lib/savedScreen'
import { caughtUpLater } from './caughtUpLater'
import { relayClient } from './client'
import { caughtUpAt, copyIsOpen, copyToCatchUp, keepRelayAnswer } from './deviceCopy'
import { outOfTeams } from './lostTeams'
import { relayInfo } from './relayInfo'
import { timesCopy } from './timesCopy'

/**
 * Leaf's share of the person's 50 metered frames per 5 s on the relay, paced over 6 s as Peek's and Ship's are. Peek
 * takes 42 when it is busy and Ship 30, so two apps reopening in the same seconds still meet the relay's limit: what is
 * refused waits for the relay's next window.
 */
export const LEAF_PACING: SocketReaderPacing = {
  perWindow: 30,
  windowMs: 6_000,
  aheadReserve: 10,
  // Plain reads stay on HTTP: the reader's spill is only for a read sent to it, which Leaf never does.
  spillPerMinute: 60,
  aheadSpillPerMinute: 15,
}

function otherTabs(): BudgetChannel | undefined {
  if (typeof window === 'undefined' || typeof window.BroadcastChannel !== 'function') return undefined
  return new window.BroadcastChannel('leaf-socket-budget')
}

let reader: LanedSocketReader | undefined
function socketReader(): LanedSocketReader {
  return (reader ??= createSocketReader({
    getClient: (relayUrl) => (relayUrl === RELAY_URL ? relayClient() : null),
    currentPubkey: () => heldToken()?.pubkey ?? null,
    budget: createRelayBudget({ defaultBackoffMs: DEFAULT_BACKOFF_MS, channel: otherTabs() }),
    // HTTP's pause is `bridge.ts`'s own (`waitingOut`), and nothing spills there from here.
    httpBudget: { pausedForMs: () => 0 },
    pacing: LEAF_PACING,
  }))
}

const speaksNip77 = createSpeaksNip77({
  relayUrl: () => RELAY_URL,
  read: relayInfo,
  storageKey: 'leaf.relaySpeaksNip77',
  storage: () => (typeof localStorage === 'undefined' ? null : localStorage),
})

const copyCatchUp = createCopyCatchUp({ speaksNip77 })
// What a reopen caught up from the copy and what it asked plainly, for a probe, as Peek's.
if (typeof window !== 'undefined') (window as { __catchUps?: typeof copyCatchUp.catchUps }).__catchUps = copyCatchUp.catchUps

const reads = createCopyReads({
  copy: {
    toCatchUp: copyToCatchUp,
    isOpen: copyIsOpen,
    // Asked only while this person's copy is open (`isOpen`), so whoever is signed in now is whose answer it is.
    keep: (filters, events, askedAt) => {
      const me = heldToken()?.pubkey
      if (RELAY_URL && me) keepRelayAnswer(RELAY_URL, me, filters, events, askedAt)
    },
  },
  catchUp: copyCatchUp,
  caughtUpAt,
  reader: socketReader,
  me: () => heldToken()?.pubkey,
  speaksNip77,
  // Its pages left the copy: what else this device drew of them goes too.
  // why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/someone-you-remove-loses-access-at-once.md
  lostTeams: () => {
    savedScreen.clear()
    // Not the links found unavailable: that note is what keeps a lost page's card from drawing its title.
    cardShapes.clear()
    timesCopy.clear()
  },
  outOfTeams,
  changedLater: caughtUpLater,
})

/**
 * `filters` brought up to date from the copy, or `null` to ask the relay as before: an open that found the copy empty,
 * no sign-in, a socket that cannot compare now, or questions the copy holds too little of.
 */
export const catchUpFromCopy = reads.catchUpFromCopy

/** A whole answer, from the relay or a catch-up: the next reopen asks these questions only what is newer. */
export const noteAnswered = reads.noteAnswered

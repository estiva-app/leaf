/**
 * A page's text that was not saved when its tab closed (LFB-31). Leaf saves a text when you leave it, and a tab closed
 * with the caret in it, or before that save was answered, lost the words with nothing said. They stay on this device
 * until the next time Leaf is opened here, by the same person, and are saved then (Miky, 18 Dec 2026: "Save on return"):
 * by the page's own editor when the page is opened, else by {@link sendKeptTexts}.
 *
 * Each is saved as edited from the text it was typed over, by that text's own change, so someone's later save is merged
 * with and never replaced. A save the tab closed on may have landed: what was sent is kept with the words, and asked
 * about before they are saved again (`save.ts`'s `afterUnheard`).
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/merging-two-changes-to-one-text-never-loses-words.md
 */
import { BLOCK_DOCUMENT_FORMAT, addrToNaddr } from '@estiva-app/protocol'
import { BODY_SLOT } from '@estiva-app/interop'
import type { DocumentCodec, HeldTyping, KeptTyping } from '@estiva-app/ui/editor'
import { heldKeys, heldText, isHoldOpen, keepText, releaseHeld } from '../auth/heldTyping'
import { dOf } from '../route'
import { noteTextChange, noteUnheard, onTextSent, readDocument, saveText, stillReadable, textChangeOf, type SentText } from './save'
import { sharesText } from './writable'

/** What an open page's text is held under, for a sign-in ending and for the page closing. */
export const textHoldKey = (address: string) => `document:${address}`
const KEPT = 'kept:'
/**
 * Each tab keeps its text under a key of its own, `kept:<tab>/<address>`: a page open in two tabs holds two texts, and
 * one tab saving its own must not let go of the other's.
 */
const TAB = crypto.randomUUID()
const ownKey = (address: string) => `${KEPT}${TAB}/${address}`
const tabIn = (key: string) => key.slice(KEPT.length, key.indexOf('/'))
const addressIn = (key: string) => key.slice(key.indexOf('/') + 1)
/** The key of the text each open page was given back, until this tab keeps or saves it. */
const taken = new Map<string, string>()

/** As it is stored: the editor's document, and what a save of it needs with no editor there. */
interface Kept extends KeptTyping {
  value: string
  format?: string
  /** The change holding the text it was typed over. */
  prev?: string
  /** The save of it, or of an earlier text typed over the same one, that was out as the tab closed. */
  sent?: SentText
}

/**
 * Which tabs are open. A text is kept as it is typed, so one kept by a tab still open is that tab's to save: sent from
 * here too, it would ask the person about their own words. Each tab that keeps one holds a lock by its name, which the
 * browser frees when the tab closes, crashes or is put away.
 */
const lockOf = (tab: string) => `leaf.kept-text:${tab}`
let freeLock: (() => void) | undefined
let going = false
function markOpen(): void {
  if (going || freeLock || typeof navigator === 'undefined' || !navigator.locks) return
  const held = new Promise<void>((resolve) => (freeLock = resolve))
  void navigator.locks.request(lockOf(TAB), () => held).catch(() => {})
}
if (typeof window !== 'undefined') {
  // A page going into the browser's back cache may hold no lock. Coming back, its next keep takes it again.
  window.addEventListener('pagehide', () => {
    going = true
    freeLock?.()
    freeLock = undefined
  })
  window.addEventListener('pageshow', () => {
    going = false
  })
}

let openTabs: ReadonlySet<string> = new Set()
/** The open tabs this one waits on: the browser hands it a tab's lock once that tab closes. */
const waiting = new Set<string>()
/**
 * Read which tabs are open: before the page draws, when another tab keeps a text, and when one closes. An editor opens
 * without waiting, so the list is there before it asks.
 */
export async function noteOpenTabs(): Promise<void> {
  try {
    const { held = [] } = await navigator.locks.query()
    openTabs = new Set(held.map((lock) => lock.name ?? ''))
    for (const name of openTabs) {
      if (!name.startsWith(lockOf('')) || name === lockOf(TAB) || waiting.has(name)) continue
      waiting.add(name)
      void navigator.locks
        .request(name, () => {})
        .catch(() => {})
        .then(() => {
          waiting.delete(name)
          return noteOpenTabs()
        })
    }
  } catch {
    // A browser with no locks: every kept text reads as a closed tab's.
  }
}
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.newValue === null || !event.key) return
    const key = heldKeys(KEPT).find((one) => event.key!.endsWith(one))
    if (!key) return
    // It was open a moment ago; the read says whether it still is.
    openTabs = new Set([...openTabs, lockOf(tabIn(key))])
    void noteOpenTabs()
  })
}
/** The texts tabs now closed kept, by their keys. */
const leftKeys = () => heldKeys(KEPT).filter((key) => tabIn(key) !== TAB && !openTabs.has(lockOf(tabIn(key))))

function readKept(key: string): Kept | undefined {
  try {
    const kept = JSON.parse(heldText(key) ?? 'null') as Kept | null
    return kept && typeof kept.doc === 'string' && typeof kept.from === 'string' && typeof kept.value === 'string' ? kept : undefined
  } catch {
    return undefined
  }
}

/** The last text sent from each page of this tab, until one is edited from a later text. */
const sending = new Map<string, SentText>()

// Written down before it goes out, on every text kept here that holds it: this tab's, or one an earlier tab kept.
onTextSent((address, sent) => {
  sending.set(address, sent)
  for (const key of heldKeys(KEPT)) {
    const kept = addressIn(key) === address ? readKept(key) : undefined
    if (kept && kept.from === sent.from && (key === ownKey(address) || kept.value === sent.value)) keepText(key, JSON.stringify({ ...kept, sent }))
  }
})

/** What a save of `kept` starts from, for `save.ts`. */
function noteKept(address: string, kept: Kept): void {
  if (kept.prev) noteTextChange(address, kept.from, kept.prev)
  noteUnheard(address, kept.sent)
}

/** Whether words typed in the page at `address` are kept here because they were not saved. */
export const keepsTextOf = (address: string): boolean => [ownKey(address), taken.get(address)].some((key) => !!key && !!readKept(key))

/** The kit editor's store for a text the page closed on, its key {@link textHoldKey}'s. */
export function keptTexts(codec: DocumentCodec): NonNullable<HeldTyping['kept']> {
  const addressOf = (key: string) => key.slice(textHoldKey('').length)
  return {
    read(key) {
      const address = addressOf(key)
      const left = [...leftKeys(), ownKey(address)].find((one) => addressIn(one) === address && readKept(one))
      const kept = left && readKept(left)
      if (!kept) return undefined
      taken.set(address, left)
      noteKept(address, kept)
      return kept
    },
    keep(key, { doc, from }) {
      markOpen()
      const address = addressOf(key)
      const written = codec.write(JSON.parse(doc))
      const prev = textChangeOf(address, from)
      const given = taken.get(address)
      const sent = [sending.get(address), given ? readKept(given)?.sent : undefined].find((one) => one?.from === from)
      const kept: Kept = { doc, from, value: written.value, ...(written.contentFormat ? { format: written.contentFormat } : {}), ...(prev ? { prev } : {}), ...(sent ? { sent } : {}) }
      if (!keepText(ownKey(address), JSON.stringify(kept))) return
      // It holds what this tab was given back, which is now kept here.
      if (given && given !== ownKey(address)) releaseHeld(given)
      taken.delete(address)
    },
    release(key) {
      const address = addressOf(key)
      for (const one of [ownKey(address), taken.get(address)]) if (one) releaseHeld(one)
      taken.delete(address)
      noteUnheard(address, undefined)
    },
  }
}

/** Whether this tab shows the page, or is about to: its own editor puts the words back and saves them. */
function shownHere(address: string): boolean {
  const path = window.location.pathname
  return isHoldOpen(textHoldKey(address)) || path.includes(dOf(address)) || path.includes(addrToNaddr(address))
}

/**
 * Save every text kept on this device, as Leaf opens. One that cannot be saved now stays: a page archived or deleted
 * since, one that cannot be read, a save refused, or a block someone else changed too, which asks on the page itself.
 */
export async function sendKeptTexts(): Promise<void> {
  // One at a time, and one that fails stays kept without stopping the next.
  await noteOpenTabs()
  for (const key of leftKeys()) {
    try {
      await sendKept(key)
    } catch (error) {
      console.warn('[document] kept text not sent', error)
    }
  }
}

async function sendKept(key: string): Promise<void> {
  const address = addressIn(key)
  const kept = readKept(key)
  const replaced = () => readKept(key)?.doc !== kept?.doc
  if (!kept || shownHere(address)) return
  const file = await readDocument(addrToNaddr(address))
  // The page is not this person's to read any more: what Leaf holds of it goes too.
  // why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/someone-you-remove-loses-access-at-once.md
  if (!file?.eventId) {
    if (!(await stillReadable(address))) releaseHeld(key)
    return
  }
  // Opened, saved or typed in again while it was read.
  if (file.archived || file.deleted || !sharesText(file) || shownHere(address) || replaced()) return
  let saved = (file.slots[BODY_SLOT]?.value ?? '') === kept.value
  if (!saved) {
    noteKept(address, kept)
    const from = { content: kept.from, ...(kept.from.startsWith('{"type":"doc"') ? { format: BLOCK_DOCUMENT_FORMAT } : {}) }
    const result = await saveText(file, { content: kept.value, ...(kept.format ? { format: kept.format } : {}) }, from)
    // An earlier save of it had landed, and the page has moved on since.
    saved = result.ok || result.landed === true
  }
  if (saved && !replaced()) releaseHeld(key)
}

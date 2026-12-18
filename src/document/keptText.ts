/**
 * A page's text that was not saved when its tab closed (LFB-31). Leaf saves a text when you leave it, and a tab closed
 * with the caret in it, or before that save was answered, lost the words with nothing said. They stay on this device
 * until the next time Leaf is opened here, by the same person, and are saved then (Miky, 18 Dec 2026: "Save on return"):
 * by the page's own editor when the page is opened, else by {@link sendKeptTexts}.
 *
 * Each is saved as edited from the text it was typed over, by that text's own change, so someone's later save is merged
 * with and never replaced.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/merging-two-changes-to-one-text-never-loses-words.md
 */
import { BLOCK_DOCUMENT_FORMAT, addrToNaddr } from '@estiva-app/protocol'
import { BODY_SLOT } from '@estiva-app/interop'
import type { DocumentCodec, HeldTyping, KeptTyping } from '@estiva-app/ui/editor'
import { heldKeys, heldText, isHoldOpen, keepText, releaseHeld } from '../auth/heldTyping'
import { dOf } from '../route'
import { noteTextChange, readDocument, saveText, textChangeOf } from './save'
import { sharesText } from './writable'

/** What an open page's text is held under, for a sign-in ending and for the page closing. */
export const textHoldKey = (address: string) => `document:${address}`
const KEPT = 'kept:'

/** As it is stored: the editor's document, and what a save of it needs with no editor there. */
interface Kept extends KeptTyping {
  value: string
  format?: string
  /** The change holding the text it was typed over. */
  prev?: string
}

function readKept(address: string): Kept | undefined {
  try {
    const kept = JSON.parse(heldText(KEPT + address) ?? 'null') as Kept | null
    return kept && typeof kept.doc === 'string' && typeof kept.from === 'string' && typeof kept.value === 'string' ? kept : undefined
  } catch {
    return undefined
  }
}

/** The kit editor's store for a text the page closed on, its key {@link textHoldKey}'s. */
export function keptTexts(codec: DocumentCodec): NonNullable<HeldTyping['kept']> {
  const addressOf = (key: string) => key.slice(textHoldKey('').length)
  return {
    read(key) {
      const address = addressOf(key)
      const kept = readKept(address)
      if (kept?.prev) noteTextChange(address, kept.from, kept.prev)
      return kept
    },
    keep(key, { doc, from }) {
      const address = addressOf(key)
      const written = codec.write(JSON.parse(doc))
      const prev = textChangeOf(address, from)
      const kept: Kept = { doc, from, value: written.value, ...(written.contentFormat ? { format: written.contentFormat } : {}), ...(prev ? { prev } : {}) }
      keepText(KEPT + address, JSON.stringify(kept))
    },
    release: (key) => releaseHeld(KEPT + addressOf(key)),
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
  for (const key of heldKeys(KEPT)) {
    const address = key.slice(KEPT.length)
    const held = heldText(key)
    const kept = readKept(address)
    if (!kept || shownHere(address)) continue
    const file = await readDocument(addrToNaddr(address)).catch(() => null)
    // Opened, saved or typed in again while it was read.
    if (!file || file.archived || file.deleted || !sharesText(file) || shownHere(address) || heldText(key) !== held) continue
    let saved = (file.slots[BODY_SLOT]?.value ?? '') === kept.value
    if (!saved) {
      if (kept.prev) noteTextChange(address, kept.from, kept.prev)
      const from = { content: kept.from, ...(kept.from.startsWith('{"type":"doc"') ? { format: BLOCK_DOCUMENT_FORMAT } : {}) }
      saved = (await saveText(file, { content: kept.value, ...(kept.format ? { format: kept.format } : {}) }, from)).ok
    }
    if (saved && heldText(key) === held) releaseHeld(key)
  }
}

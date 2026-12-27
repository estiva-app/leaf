import { createContext, useContext, useEffect, useEffectEvent, useState } from 'react'
import { openingWords } from '@estiva-app/conversation'
import { referenceToPointer } from '@estiva-app/protocol'
import type { ForeignObject, ResolvedAction } from '@estiva-app/interop'
import { linkStateFrom, loadingShapeOf, thingKindOf, useToast, type LinkState, type LinkedFromOptions, type LinkedKind, type LoadingShape } from '@estiva-app/ui'
import { links } from '../comments/links'
import { knownName, useDirectory } from '../comments/people'
import { viewerPubkey } from '../relay/bridge'
import { COMMENTS_HASH, pagePath } from '../route'
import { useCardConversation } from './cardConversation'
import { currentFile, isDeleted, isFromCopy, readSoon, rereadReference, useFile } from './references'
import { saveCardChoice } from './save'
import { cardShapes } from './linkMemory'
import { sharesText } from './writable'
import { isKnownSpace, isTopicAddress, topicOpener, useKnownSpaces } from '../topics/topicLinks'

/*
  What a link in a page or a comment stands for, as the kit's chip, row and
  card draw it: the kit's one builder (`linkStateFrom`), which Peek and Ship
  use too, so one file draws as one card in every app (5ebf2756). What is
  Leaf's own is where a link opens, a message's words, and what an address is
  before it is read.
  why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/every-app-edits-a-document-with-one-shared-editor.md
*/

/** What an address is, by its kind, before anything has been read. */
const KIND_WORDS: Record<number, { kind: LinkedKind; noun: string }> = {
  30850: { kind: 'project', noun: 'Project' },
  30851: { kind: 'issue', noun: 'Issue' },
  // An initiative, the apps' word for kind 30840 since 16 November (Katerina, 18 November, A6). `topic` stays the code's name.
  30840: { kind: 'topic', noun: 'Initiative' },
  30842: { kind: 'page', noun: 'Document' },
}

/** What an `naddr` names, without asking the relay; `undefined` for anything else. */
function pointerOf(uri: string): ReturnType<typeof referenceToPointer> | undefined {
  if (!/^nostr:naddr1/i.test(uri)) return undefined
  try {
    return referenceToPointer(uri)
  } catch {
    return undefined
  }
}

/**
 * What an event kind draws as: a document is a page of text, with its own icon and the word "Document", never the
 * generic file another app's would get.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-document-is-its-own-type-of-file.md
 */
export function linkedKindOf(kind: number | undefined): LinkedKind {
  return (kind !== undefined && KIND_WORDS[kind]?.kind) || thingKindOf(kind)
}

/** What a reference names, by its icon and its word, before anything has been read. */
function unreadOf(uri: string): { kind: LinkedKind; noun: string } {
  if (/^nostr:(?:nevent1|note1)/i.test(uri)) return { kind: 'message', noun: 'Message' }
  const pointer = pointerOf(uri)
  const kind = pointer?.kind
  // A topic a team marks as its own wears #, where an initiative, the same kind of file, wears ◎ (PEE-127).
  if (pointer && isKnownSpace(`${pointer.kind}:${pointer.pubkey}:${pointer.identifier}`)) return { kind: 'space', noun: 'Topic' }
  return (kind !== undefined && KIND_WORDS[kind]) || { kind: 'file', noun: 'File' }
}

/**
 * Where a link opens: a topic's page here (LTN-3), unless it is a space or the
 * link names one message; else the URL the page wrote, on a host an app serves
 * (LTX-6), else the address its own app gives it, https only — another app's
 * address comes from a manifest anyone may publish.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-link-opens-in-the-app-you-are-in-when-it-has-a-page-made-for-that-kind.md
 */
function openerOf(object: Pick<ForeignObject, 'openUrl' | 'address' | 'slots' | 'unclaimed'>, written?: string): string {
  // No app here opens it (fb6e45f8): its page in Leaf, which says so, never the host its link was written on.
  if (object.unclaimed && object.address) return pagePath({ kind: Number(object.address.split(':')[0]), address: object.address })
  return topicOpener(object, written) ?? awayOf(object, written)
}

/** Where a link opens in the app it names: as written, else its own app's address. */
function awayOf(object: { openUrl?: string }, written?: string): string {
  return links.opener(written, object.openUrl, window.location.origin) ?? (object.openUrl && /^https:\/\//i.test(object.openUrl) ? object.openUrl : '')
}

/**
 * Where a reference's read stands, for the kit: `undefined` is still read,
 * `null` an answer of nothing. `written` is the URL the text wrote for it:
 * one that cannot be read stays that URL (SPEC §13.1), so "not available" and
 * "deleted" are only for a `nostr:` reference. A file a trusted deletion names
 * says it was deleted (SPEC §13.6.1), not that it is not available. A component that draws it subscribes with
 * `useKnownSpaces`, as the topics may be read after it.
 */
export function linkStateOf(
  uri: string,
  object: ForeignObject | null | undefined,
  written?: string,
  more: Pick<LinkedFromOptions, 'onAct' | 'conversation' | 'directory'> = {},
): LinkState {
  const gone = (object === null || !!object?.unreachable) && isDeleted(uri)
  const url = written && /^https?:\/\//i.test(written) ? written : undefined
  return linkStateFrom(gone ? null : object, { ...unreadOf(uri), ...(gone ? { deleted: true } : {}), ...(url ? { url } : {}) }, {
    hrefOf: (file, top) => openerOf(file, top ? written : undefined),
    // A message's words as every app previews them: an app link reads as what it names, a `nostr:` one by its type word.
    previewText: (body, people) => openingWords(body, (pubkey) => people?.[pubkey]?.displayName ?? knownName(pubkey), { resolveLink: links.known }),
    isSpace: isKnownSpace,
    ...more,
  })
}

/**
 * Where a file's comment count opens: its conversation. Leaf shows a file's
 * comments beside its page, so a file Leaf opens as a page (its own
 * documents, a file whose app shares its text) opens there with them shown
 * (`COMMENTS_HASH`). Any other file opens in its own app, as its title does:
 * Ship's count does the same for a file it does not own. A topic's opens in
 * Peek even though its title opens its page here: that page shows no
 * conversation (LTN-3).
 */
function conversationOf(file: ForeignObject, opens: string, written?: string): string {
  if (isTopicAddress(file.address)) return awayOf(file, written) || opens
  if (!file.address || !sharesText(file)) return opens
  const title = file.slots.title?.isPubkey ? undefined : file.slots.title?.value
  return `${pagePath({ kind: file.kind, address: file.address, title, scopedTo: file.scopedTo })}${COMMENTS_HASH}`
}

/** A read file's comment count and where it opens, once counted (5ebf2756); nothing for a file with nowhere to open. */
function useConversation(read: ForeignObject | null | undefined, written?: string): LinkedFromOptions['conversation'] {
  const count = useCardConversation(read && !read.unreachable ? read.address : undefined)
  const opens = read ? openerOf(read, written) : ''
  return read && count !== undefined && opens ? { count, href: conversationOf(read, opens, written) } : undefined
}

/** A link alone on its line, with its comment count, as a card has (Katerina, 30 Oct: the count on rows too). */
export function useRowLinkState(uri: string, written?: string): LinkState {
  const read = useFile(uri)
  const conversation = useConversation(read, written)
  useKnownSpaces()
  return linkStateOf(uri, read, written, conversation ? { conversation } : {})
}

/** How long a held pick waits for the relay, as Ship's: past a slow whole read, not forever. */
const HELD_PICK_MS = 20_000

/** A picker's value in words: the option's label, or the person's name. */
function valueLabel(action: ResolvedAction, value: string, people: Record<string, { displayName?: string } | undefined>): string {
  if (action.control === 'pubkey') return value ? (people[value]?.displayName ?? 'someone else') : 'Unassigned'
  return action.options?.find((option) => option.value === value)?.label ?? (value || 'none')
}

/** A pick made on a file drawn from the copy: `shown` is what its field said then. */
interface HeldPick {
  actionId: string
  value: string
  shown: string
}

/** What becomes of held picks once the relay has given the file: the ones to send, and why any other is not. */
function settled(file: ForeignObject | null, picks: readonly HeldPick[], people: Parameters<typeof valueLabel>[2]): { send: HeldPick[]; note?: string } {
  const send: HeldPick[] = []
  const changed: string[] = []
  for (const pick of picks) {
    const now = file && !file.unreachable && !file.archived ? file.actions.find((one) => one.id === pick.actionId) : undefined
    if (!now) return { send: [], note: 'Not sent: this can no longer be changed here.' }
    const current = now.current ?? ''
    if (current === pick.value) continue
    if (current === pick.shown) send.push(pick)
    else changed.push(valueLabel(now, current, { ...file?.people, ...people }))
  }
  return { send, ...(changed.length ? { note: `Not sent: changed meanwhile to ${changed.join(', ')}.` } : {}) }
}

const NONE_HELD: { picks: readonly HeldPick[] } = { picks: [] }
const NOT_REACHED = 'Not sent: Leaf could not reach the server. Try again.'

const Acts = createContext(true)

/**
 * Whether the reader may change a file from its card here: not on an archived
 * page or in its closed comments, where a card's status and owner read as
 * words (Katerina, 30 Oct). A signed-out reader never may.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/an-archived-file-is-read-only-in-every-app.md
 */
export const CardActsProvider = Acts.Provider

/**
 * A file's status and owner pickers, as its card offers them: each change
 * written, and shown at once until the file is read again (`reread`, or a new
 * read handed in), since the relay is the authority on whether it happened. A
 * refused change says why. No `onAct` where the reader may not change it.
 *
 * On a file drawn from the copy on this device a pick is held: shown at once, sent once the relay has answered (asked
 * by `held.now`), and not sent when somebody changed that field while Leaf was closed, which `note` then says, as
 * Peek's cards do (Miky, 16 Oct and 2 Dec). One pick per field. A card closed before the answer has its picks settled
 * the same way from `held.current`, a dropped one said in a toast.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-card-changes-what-a-files-app-shares.md
 */
export function useFileChoices(
  read: ForeignObject | null | undefined,
  reread?: () => Promise<void>,
  /** Asks the relay for the file now; and gives it, for picks whose card has closed (`undefined`: not reached). */
  held?: { of: string; now: () => void; current: () => Promise<ForeignObject | null | undefined> },
): { object: ForeignObject | null | undefined; note?: string; onAct?: (actionId: string, value: string) => void } {
  // Shown for the read they were made on: the next read is the relay's answer.
  const [chosen, choose] = useState<{ on: ForeignObject; picks: readonly { actionId: string; value: string }[] } | null>(null)
  const [holding, hold] = useState<{ of?: string; picks: readonly HeldPick[]; current?: () => Promise<ForeignObject | null | undefined> }>(NONE_HELD)
  // A card is kept when the link it draws changes: a pick stays with the file it was made on.
  const waiting = holding.of === held?.of ? holding.picks : NONE_HELD.picks
  const [note, setNote] = useState<string>()
  const fromCopy = !!read && isFromCopy(read)
  const directory = useDirectory()
  const drawn = waiting.length ? waiting : read && chosen?.on === read ? chosen.picks : []
  const object = read && drawn.length ? { ...read, actions: read.actions.map((one) => ({ ...one, current: drawn.find((pick) => pick.actionId === one.id)?.value ?? one.current })) } : read
  const acts = useContext(Acts) && !!viewerPubkey()
  const { showToast } = useToast()
  const save = async (file: ForeignObject, picks: readonly { actionId: string; value: string }[]) => {
    let refused = false
    for (const { actionId, value } of picks) {
      const result = await saveCardChoice(file, actionId, value)
      // The picker goes back to what the relay holds, so say why rather than let it look like a slip.
      if (!result.ok) showToast({ label: result.reason, type: 'error', failure: 'not-saved' })
      refused ||= !result.ok
    }
    return !refused
  }
  const send = async (picks: readonly { actionId: string; value: string }[]) => {
    if (!read) return
    choose({ on: read, picks })
    const saved = await save(read, picks)
    if (reread) await reread()
    if (!saved || reread) choose(null)
  }
  const act = (actionId: string, value: string | null) => {
    // The kit's picker says null on its own when the choice before leaves its list, as an owner who left the workspace
    // does: that is nobody's pick ("Unassigned" is the empty value).
    if (!read || value === null) return
    setNote(undefined)
    if (!fromCopy) return void send([{ actionId, value }])
    const now = read.actions.find((one) => one.id === actionId)?.current ?? ''
    // A second pick of the same field keeps the value the card first showed.
    const shown = waiting.find((pick) => pick.actionId === actionId)?.shown ?? now
    hold({ ...held, picks: [...waiting.filter((pick) => pick.actionId !== actionId), { actionId, value, shown }] })
    held?.now()
  }

  // The relay has answered: each held pick is sent from its file, already true, or dropped with a note.
  const answerHeld = useEffectEvent(() => {
    const { send: due, note: why } = settled(read ?? null, waiting, directory)
    hold(NONE_HELD)
    if (why) setNote(why)
    if (due.length) void send(due)
  })
  const answer = waiting.length > 0 && read !== undefined && !fromCopy
  useEffect(() => {
    if (!answer) return
    let live = true
    queueMicrotask(() => {
      if (live) answerHeld()
    })
    return () => {
      live = false
    }
  }, [answer])
  // A relay that never answers drops them too, rather than leave a pick that never goes.
  useEffect(() => {
    if (!waiting.length) return
    const timer = setTimeout(() => {
      hold(NONE_HELD)
      setNote(NOT_REACHED)
    }, HELD_PICK_MS)
    return () => clearTimeout(timer)
  }, [waiting])

  // The card closed first, as when its reader opened another page, or draws another file now: what they picked still
  // goes, or a toast says why not.
  const closed = useEffectEvent(() => {
    const { picks, current } = holding
    if (!picks.length || !current) return
    hold(NONE_HELD)
    const late = new Promise<undefined>((resolve) => setTimeout(resolve, HELD_PICK_MS))
    void Promise.race([current(), late]).then((file) => {
      if (file === undefined) return showToast({ label: NOT_REACHED, type: 'error', failure: 'not-saved' })
      const { send: due, note: why } = settled(file, picks, directory)
      if (why) showToast({ label: why, type: 'error' })
      if (file && due.length) void save(file, due)
    })
  })
  const of = held?.of
  useEffect(() => () => closed(), [of])

  return { object, ...(note ? { note } : {}), ...(acts ? { onAct: act } : {}) }
}

/**
 * A link's state with what a card adds: its comment count, and its status and
 * owner pickers ({@link useFileChoices}), the file read again after each
 * change. A field its own app shares may be changed from its card in any app
 * (Miky, 21 Oct). While it is read, its placeholder takes the shape the card
 * last drew at on this device (`cardShapes`), so nothing around it moves. `note` is why a pick was not sent.
 */
export function useCardLinkState(uri: string, written?: string): { link: LinkState; note?: string } {
  const read = useFile(uri)
  useKnownSpaces()
  const { object, note, onAct } = useFileChoices(read, () => rereadReference(uri), { of: uri, now: () => readSoon(uri), current: () => currentFile(uri) })
  const conversation = useConversation(read, written)
  const directory = useDirectory()
  const state = linkStateOf(uri, object, written, {
    ...(onAct ? { onAct } : {}),
    directory,
    ...(conversation ? { conversation } : {}),
  })
  // Noted once it draws, by its shape's words, so a redraw of the same card writes nothing.
  const drawn = state.state === 'ready' ? JSON.stringify(loadingShapeOf(state.linked)) : undefined
  useEffect(() => {
    if (drawn) cardShapes.note(uri, JSON.parse(drawn) as LoadingShape)
  }, [uri, drawn])
  const said = note ? { note } : {}
  if (state.state !== 'loading') return { link: state, ...said }
  const shape = cardShapes.of(uri, state.kind)
  return { link: shape ? { ...state, shape } : state, ...said }
}

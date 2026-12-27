import {
  BODY_SLOT,
  KIND_CHANNEL_METADATA,
  createPeopleCache,
  fieldsSetBy,
  openFile,
  prevOf,
  resolveForeignObject,
  resolveForeignObjects,
  resolveForeignRoots,
  resolveManifest,
  stageTagFor,
  textOf,
  type ForeignObject,
  type ProjectionCache,
  type QueryFn,
  type WriteChangeResult,
} from '@estiva-app/interop'
import {
  BLOCK_DOCUMENT_FORMAT,
  KIND,
  addrToNaddr,
  addressToPointer,
  attachmentsInDocument,
  changeTypeTags,
  documentForEditing,
  imetaTag,
  mergeTexts,
  parseProfile,
  publishableFromEditor,
  serializeBlockDocument,
  textAsksOf,
  toEditorDocument,
  toNostrSeconds,
  type PublishResult,
  type SignedEvent,
  type UnsignedEvent,
} from '@estiva-app/protocol'
import { MAX_MENTIONED_PEOPLE, buildMembershipChange, byOrder, newlyNamedPeople, peopleNamedInText, personOfFrom, type FileText, type PersonOf } from '@estiva-app/conversation'
import type { DocumentAsks } from '@estiva-app/ui/editor'
import { changeWriter, publish, query as relayQuery, viewerPubkey } from '../relay/bridge'
import { fromCopy } from '../relay/copyReads'
import { writeChange } from '../relay/writeChange'
import { holdWhileChanging } from '../relay/writeWait'
import { isFileKind } from '../relay/fileReads'
import { projections as manifests, resolveQuery as query } from '../relay/manifests'
import { markRowOnly } from '../relay/rowOnly'
import { documentPath } from '../route'
import { refusalCause, refusalSentence } from '@estiva-app/conversation'

/** A save that gave up: going too fast or a busy server in their few words (Miky, 8 Dec), anything else as before. */
const notSaved = (result: unknown): string => {
  // A field written in order says why under `refused` (interop's WriteChangeResult), which the mapper does not read.
  const why = result && typeof result === 'object' && typeof (result as { refused?: unknown }).refused === 'string' ? (result as { refused: string }).refused : result
  const cause = refusalCause(why)
  return cause === 'too-fast' || cause === 'busy' ? `${refusalSentence(why)} Your text is still here.` : 'Could not save. Your text is still here.'
}

/** A change to a file's field (SPEC §6.2); protocol has no name for it yet. */
export const CHANGE = 1851

/** A file's text field (SPEC §6.2). */
const TEXT_FIELD = 'description'

const people = createPeopleCache()

/**
 * One file, read again on its own: what the page shows after a change to it arrives, and a file opened by its address.
 * Archived with the closest archived file above it, at any depth, counts too (SPEC §6.5), so a file reached directly
 * is read-only as every app draws it.
 */
export async function readDocument(naddr: string): Promise<ForeignObject | null> {
  for (;;) {
    const saves = textSaves
    const file = await resolveForeignObject(naddr, query, people.viaRelay(query), 0, manifests, { archivedWith: true })
    // A save of its text went out meanwhile, which a page shown from the copy is ready to make (LEAFO-6): this answer may
    // be the text from before it, and would take the words just saved off the page. Read again once that save is over.
    const writing = file?.address ? textWrites.get(file.address) : undefined
    if (writing || (saves !== textSaves && file?.address && savedLast === file.address)) {
      await writing
      continue
    }
    if (file) noteRead(file)
    return file
  }
}

/**
 * The same file from the copy on this device (LEAFO-6), its text with the change holding it, so what is typed over it is
 * saved after that change. Its other fields' changes are not held: the relay's own answer says what those follow. Throws
 * when the copy does not hold the relay's answer to a read of its text.
 */
export async function readCopiedDocument(naddr: string): Promise<ForeignObject | null> {
  const names = fromCopy.people.viaRelay(fromCopy.query)
  const file = await resolveForeignObject(naddr, fromCopy.query, (keys) => names(keys).catch(() => ({})), 0, fromCopy.manifests, { archivedWith: true })
  if (file?.address && isFileKind(file.address)) {
    const change = prevOf(file, TEXT_FIELD)
    if (change) noteTextChange(file.address, file.slots[BODY_SLOT]?.value ?? '', change)
  }
  return file
}

/** Whether the relay still answers this file to the person, however it would be drawn. Throws when it cannot be asked. */
export async function stillReadable(address: string): Promise<boolean> {
  return (await openFile(query, pointerOf(address), { text: false })) !== undefined
}

/** Several files read as {@link readDocument} reads one, in one request: keyed by the `naddr` given. */
export async function readDocuments(naddrs: readonly string[]): Promise<Record<string, ForeignObject | null>> {
  const read = await resolveForeignObjects(naddrs, query, people.viaRelay(query), manifests, { archivedWith: true })
  for (const file of Object.values(read)) if (file) noteRead(file)
  return read
}

/**
 * Other apps' files as Home lists them, keyed by address: what each is now, without its comments, its children or its
 * people, by the list read. A project costs its current values, never every change of every issue under it, which
 * {@link readDocuments} reads: 4.3 MB of Miky's cold Home on 19 Nov (ISS-6). A file the reader cannot read, or one
 * deleted, is absent.
 *
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/the-old-way-goes-once-miky-has-looked.md
 */
export async function readFileRows(addresses: readonly string[], from: { query: QueryFn; manifests: ProjectionCache } = { query, manifests }): Promise<Record<string, ForeignObject>> {
  const read = await resolveForeignRoots(addresses, from.query, from.manifests, { archivedWith: true })
  // The relay's file kinds come by the list read, their text unread: any other kind keeps its own body-slot rule.
  markRowOnly(read.filter((file) => isFileKind(file.address)))
  return Object.fromEntries(read.flatMap((file) => (file.address ? [[file.address, file] as const] : [])))
}

/**
 * Per project read by its fields, the change each field's next change follows, and each text this tab has shown or
 * saved with the change holding it (Ship's `textChanges`, ALO-5): a text save follows the change holding the text it
 * was edited from, and a merge with a newer one starts from it (§13.3). A text edited from one nobody here holds would
 * merge against the wrong base, so it is not saved.
 */
const held = new Map<string, { prevs: Record<string, string>; texts: Map<string, string>; mine?: string }>()
// A text save of each page still under way, from the moment the editor commits: a passage marked meanwhile waits for it.
const textWrites = new Map<string, Promise<unknown>>()
/** How many text saves this tab has made, and the page of the last: a read asked before one may hold the text it replaced. */
let textSaves = 0
let savedLast: string | undefined
/** Once the text save of the page at `address` that is under way is over; at once when none is. */
export const textSaveLanded = async (address: string): Promise<void> => void (await textWrites.get(address))

function heldOf(address: string) {
  let one = held.get(address)
  if (!one) held.set(address, (one = { prevs: {}, texts: new Map() }))
  return one
}

/** Hold what a read of a file says each field's next change follows, and the text it shows. */
export function noteRead(file: Pick<ForeignObject, 'address' | 'prevs' | 'eventId' | 'slots'>): void {
  if (!isFileKind(file.address)) return
  const one = heldOf(file.address!)
  for (const [field, id] of Object.entries(file.prevs ?? {})) if (id && field !== TEXT_FIELD) one.prevs[field] = id
  // A file nobody has changed since it was made names no change at all: its empty text follows its first record (ISS-6).
  const text = prevOf(file, TEXT_FIELD)
  if (text) one.texts.set(file.slots[BODY_SLOT]?.value ?? '', text)
}

/** The change holding `text`, as this tab last read or wrote it: what a save of words typed over it follows. */
export function textChangeOf(address: string, text: string): string | undefined {
  return held.get(address)?.texts.get(text)
}

/** Hold the change `text` was saved by, read in an earlier tab (`keptText.ts`): the relay says whether a newer one follows it. */
export function noteTextChange(address: string, text: string, change: string): void {
  const { texts } = heldOf(address)
  if (!texts.has(text)) texts.set(text, change)
}

/** A text as this tab sent it, not yet answered: the event that carried it, and the text it was edited from. */
export interface SentText {
  id: string
  from: string
  value: string
  format?: string
  /** An earlier save typed over the same text that landed: this one went out on top of it. */
  earlier?: SentText
}

const typedAs = (text: FileText & { content: string }, editedFrom: FileText): Omit<SentText, 'id'> => ({
  from: typeof editedFrom.content === 'string' ? editedFrom.content : '',
  value: text.content,
  ...(text.format ? { format: text.format } : {}),
})

/** Hear each text as it is signed, before it goes out: the tab may close before the answer (`keptText.ts`). */
let textSent: (address: string, sent: SentText) => void = () => {}
export function onTextSent(listener: typeof textSent): void {
  textSent = listener
}

/** A text an earlier tab sent and closed on, per file: whether it landed is asked before its words are saved again. */
const unheard = new Map<string, SentText>()
export function noteUnheard(address: string, sent: SentText | undefined): void {
  if (sent) unheard.set(address, sent)
  else unheard.delete(address)
}

/**
 * What to save of `text`, when the tab it was typed in closed on a save of it. That save landed: whatever the page holds
 * now came after it, so it is saved as edited from what landed, or not at all when that is the whole of it (`now`, the
 * page's text). Words deleted since stay deleted, and nobody is asked about their own save.
 */
async function afterUnheard(
  address: string,
  text: FileText & { content: string },
  editedFrom: FileText,
): Promise<{ text: FileText & { content: string }; editedFrom: FileText; earlier?: SentText } | { now: string }> {
  const last = unheard.get(address)
  if (!last || last.from !== editedFrom.content) return { text, editedFrom }
  const out = [last, ...(last.earlier ? [last.earlier] : [])]
  const events = await query([{ ids: out.map((one) => one.id) }])
  const sent = out.find((one) => events.some((event) => event.id === one.id))
  const landed = events.find((event) => event.id === sent?.id)
  const landedText = landed && textOf(landed)
  if (sent && landedText) {
    const one = heldOf(address)
    if (text.content === sent.value) {
      const current = (await openFile(query, pointerOf(address), { text: true }))?.fields[TEXT_FIELD]?.event
      const now = current && textOf(current)
      if (!now) throw new Error('its text could not be read')
      one.texts.set(now.value, current.id)
      unheard.delete(address)
      return { now: now.value }
    }
    // It may have landed merged onto someone's change: what was typed after it is put onto what it became.
    const typed = { value: text.content, ...(text.format ? { format: text.format } : {}) }
    const merge = mergeTexts({ value: sent.value, ...(sent.format ? { format: sent.format } : {}) }, landedText, typed)
    if (!merge.asks) {
      one.texts.set(landedText.value, sent.id)
      const asText = (one: { value: string; format?: string }) => ({ content: one.value, ...(one.format ? { format: one.format } : {}) })
      return { text: asText(merge.merged), editedFrom: asText(landedText), earlier: { ...sent, earlier: undefined } }
    }
  }
  return { text, editedFrom }
}

/**
 * The save a passage marked now is pinned to (SPEC §6.1, `sources`): a save of this tab's still under way once it
 * lands, else the change that saved `text`, as this tab last
 * read or wrote it, else the page's current text change read afresh, else its first record (a page never changed).
 */
export async function savedTextId(address: string, text: string): Promise<string | undefined> {
  // A save under way (typed, then marked before it landed) holds the marked words: the passage is pinned to it.
  const writing = textWrites.get(address)
  if (writing) {
    await writing
    const mine = held.get(address)?.mine
    if (mine) return mine
  }
  const mine = held.get(address)?.texts.get(text)
  if (mine) return mine
  const file = await openFile(query, pointerOf(address), { text: true }).catch(() => null)
  return file ? (file.fields[TEXT_FIELD]?.id ?? file.root.id) : undefined
}

/**
 * The closest archived file above an archived file, for the lines that name it (PEEKM-8): what its app calls it —
 * "project", "document", from its manifest's projection — and where it is unarchived: a Folder in Peek, Leaf's own
 * pages here (no app named, LED-4), anything else in its own app. Read through the tab's manifest cache,
 * which the file's own read has already filled. And where the notice's Open opens it (a3257366): a Leaf page at its
 * own path here, anything else at the address its own app gives it, where it can be unarchived (Miky, 2026-10-29) —
 * https only, since that comes from a manifest anyone may publish — and its title, which the notice names it by, as
 * Ship's card does (Miky, 2026-10-29); both read only when `opens` asks for them, since they cost the file's own read.
 * Each is absent when nobody declares it.
 *
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-file-is-archived-with-the-closest-archived-file-above-it.md
 */
export async function archivedAbove(address: string, opens = false): Promise<{ noun?: string; app?: string; href?: string; title?: string }> {
  let pointer
  try {
    pointer = addressToPointer(address)
  } catch {
    return {}
  }
  if (pointer.kind === KIND_CHANNEL_METADATA) return { noun: 'team', app: 'Peek' }
  const read = async () => (opens ? resolveForeignObject(addrToNaddr(address), query, people.viaRelay(query), 0, manifests).catch(() => null) : null)
  const titled = (file: ForeignObject | null) => file?.slots.title?.value?.trim() || undefined
  // Leaf calls its own documents pages, as the LED-1 prototype's lines do, and opens them here.
  if (pointer.kind === KIND.DOCUMENT) return { noun: 'page', href: documentPath(pointer.identifier), title: titled(await read()) }
  const [found, file] = await Promise.all([resolveManifest(pointer, query, manifests).catch(() => null), read()])
  const noun = found?.manifest.projections?.[String(pointer.kind)]?.noun
  const href = file?.openUrl && /^https:\/\//i.test(file.openUrl) ? file.openUrl : undefined
  return { noun, app: found?.manifest.name, href, title: titled(file) }
}

/**
 * The Folder a file's archive is written to, so its unarchive can be heard (PEEKM-8): its own Folder, the only one
 * its archive counts in (SPEC §6.2) — a Ship project's record Folder, not the one its issues live in. Read from the
 * file itself, never from a change's `h`, which anyone can write. Absent when it cannot be read.
 */
export async function archiveFolderOf(address: string): Promise<string | undefined> {
  let pointer
  try {
    pointer = addressToPointer(address)
  } catch {
    return undefined
  }
  if (pointer.kind === KIND_CHANNEL_METADATA) return pointer.identifier
  const found = await resolveForeignObject(addrToNaddr(address), query, people.viaRelay(query), 0, manifests).catch(() => null)
  return found?.folder
}

/**
 * A page's whole summary, for its editor: interop's `subtitle` stops at 280
 * characters with an "…", and saving that back would cut the summary short.
 * The `summary` field folded as SPEC §6.12 says — the newest change in the
 * page's own Folder by `ts`, then `created_at`, then id, else the root's seed —
 * read only when the slot was cut. `null` when it cannot be read.
 */
export async function readSummary(file: Pick<ForeignObject, 'address' | 'folder' | 'eventId' | 'prevs'>): Promise<string | null> {
  if (!file.address || !file.folder) return null
  try {
    const value = (e: { tags: string[][] }, name: string) => e.tags.find((t) => t[0] === name)?.[1]
    // A file names its summary's current change, which the relay kept in order: that one change is read, not every
    // change (ALO-6).
    if (isFileKind(file.address) && file.prevs) {
      // As this tab last read or wrote it: the file a page hands in is the one it opened.
      const current = held.get(file.address)?.prevs.summary ?? file.prevs.summary
      const [event] = await query([{ ids: [current ?? file.eventId] }])
      if (!event) return null
      return (current ? fieldsSetBy(event).find((set) => set.field === 'summary')?.value : value(event, 'summary')) ?? ''
    }
    const [changes, roots] = await Promise.all([query([{ kinds: [CHANGE], '#a': [file.address] }]), query([{ ids: [file.eventId] }])])
    // §6.3's order, the suite's own: a `ts` counts only when it agrees with `created_at`, so a forged one is ignored.
    const newest = changes
      .filter((e: SignedEvent) => value(e, 'field') === 'summary' && value(e, 'h') === file.folder && value(e, 'value') !== undefined)
      .sort(byOrder)
      .at(-1)
    return (newest ? value(newest, 'value') : roots[0] && value(roots[0], 'summary')) ?? ''
  } catch {
    return null
  }
}

/** A person's name for "<name> saved a newer version", from their profile; `null` when they have none. */
export async function nameOf(pubkey: string): Promise<string | null> {
  return (await profileOf(pubkey))?.displayName ?? null
}

/** A person's name and picture, and `bot` for an agent, from their profile, as Peek and Ship draw them; `null` when they have none. */
export async function profileOf(pubkey: string): Promise<{ displayName?: string; picture?: string; bot?: true } | null> {
  const lookup = await people.viaRelay(query)([pubkey])
  return lookup[pubkey] ?? null
}

/** What a chosen option means, as interop's `stageTagFor` gives it: `["stage", field, stage]`, one of the four. */
type StageTag = NonNullable<ReturnType<typeof stageTagFor>>

/**
 * The `K` a change to `target` carries: the type its kind has. A file of a named type (`30852`) says its type in its
 * first record, which a save here does not hold, so its change says none: the relay takes it and it is found by address.
 */
function typeTagsOf(target: string, type?: string): string[][] {
  try {
    return changeTypeTags(target, type)
  } catch {
    return []
  }
}

/**
 * A change to one field of a document — `kind:1851`, SPEC §6.2, the same event
 * Ship's `buildChange` makes: `a`, `field`, `value`, `h`, then the body's
 * `content-format`, `ts` and an `imeta` for each file the body places. The `h`
 * is always the document's own Folder: a change carrying another is accepted
 * by the relay and ignored by every reader, so it would look saved and not be.
 *
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-files-text-is-a-readable-snapshot.md
 */
export function buildChange(
  pubkey: string,
  createdAtMs: number,
  args: {
    target: string
    /** The type of a file named by its type (`kind:30852`), word for word as its first record says it: its kind alone does not (SPEC §6.2). */
    type?: string
    field: string
    value: string
    folder: string
    contentFormat?: string
    /** The change this one follows for its field, or the record's id for its first (SPEC §6.2); only where the relay keeps the file in order. */
    prev?: string
    /** The person the change names: they become a member of the file and are told, as from the file's own app (SPEC §7.3). */
    person?: string
    /** What the chosen option means, `["stage", field, stage]`, written last (SPEC §6.2, §7.3): interop's `stageTagFor`. */
    stage?: StageTag
  },
): UnsignedEvent {
  return {
    pubkey,
    created_at: toNostrSeconds(createdAtMs),
    kind: CHANGE,
    tags: [
      ['a', args.target],
      // The file it is about, by its id, as a comment names its file (SPEC §6.2), as Ship's change does.
      // why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-change-is-about-its-file-as-a-comment-is.md
      ['O', args.target.split(':').slice(2).join(':')],
      // The type of the file it changes, so a read can ask for changes by type (SPEC §6.2): Home asks for none of a page's.
      // why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-change-says-the-type-of-its-file.md
      ...typeTagsOf(args.target, args.type),
      ['field', args.field],
      ['value', args.value],
      ['h', args.folder],
      ...(args.contentFormat ? [['content-format', args.contentFormat]] : []),
      ['ts', String(Math.floor(createdAtMs))],
      ...(args.prev ? [['prev', args.prev]] : []),
      ...(args.person ? [['p', args.person]] : []),
      ...attachmentsInDocument(args.value, args.contentFormat).map(imetaTag),
      ...(args.stage ? [args.stage] : []),
    ],
    content: '',
  }
}

const saved = new Set<() => void>()

/**
 * Hear every save the relay accepted. A page saves when you leave it, so Home
 * opens while that save is still on its way and reads again when it lands.
 */
export function onSaved(listener: () => void): () => void {
  saved.add(listener)
  return () => {
    saved.delete(listener)
  }
}

const merged = new Set<(address: string) => void>()

/**
 * Hear a text save merged onto someone's newer one, by the project's address. The editor still holds the text as typed,
 * and only the merged one is the next save's base: the open page reads it again, so it is drawn even with no live
 * connection to bring it (ALO-6; Ship hands its editor the merged text the same way).
 */
export function onMerged(listener: (address: string) => void): () => void {
  merged.add(listener)
  return () => {
    merged.delete(listener)
  }
}

/** The fields a page writes: its title, its summary (plain text, never a `content-format`, SPEC §6.12) and its text. */
export type DocumentField = 'title' | 'summary' | 'description'

/** What a save answers: saved, refused with what to tell the person, or a text that asks (ALO-6). */
export type SaveResult = { ok: true } | { ok: false; reason: string; asks?: DocumentAsks }

/** The file a save is handed: where it is, and for a project read by its fields, what each change follows. */
type Writable = Pick<ForeignObject, 'address' | 'folder'> & Partial<Pick<ForeignObject, 'prevs' | 'eventId' | 'namedType'>>

/**
 * One field of a project read by its fields, after the change it follows (SPEC §6.2), through interop's
 * `writeChange`, as Ship's `writeProjectField`: a field set again keeps the later without asking, a text merges onto
 * the newer one, and a block both changed asks with nothing saved. `prev` is the field's change as this tab last read
 * or wrote it, else the record's id for its first.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/merging-two-changes-to-one-text-never-loses-words.md
 */
async function writeInOrder(
  pubkey: string,
  file: Writable & { address: string; folder: string },
  field: string,
  value: string,
  prev: string,
  contentFormat?: string,
  base?: { value: string; format?: string },
  stage?: StageTag,
  onSigned?: (id: string) => void,
  person?: string,
): Promise<WriteChangeResult> {
  const pointer = pointerOf(file.address)
  try {
    // After a conflict it reads the newer change before it writes again: the whole of it holds the person on the page
    // (`relay/writeWait.ts`).
    const result = await holdWhileChanging(writeChange({
      field,
      value,
      ...(contentFormat ? { format: contentFormat } : {}),
      prev,
      ...(base ? { base } : {}),
      build: (input) => buildChange(pubkey, input.createdAtMs, { target: file.address, type: file.namedType, field, value: input.value, folder: file.folder, contentFormat: input.format, prev: input.prev, person, stage }),
      sign: async (event) => {
        const signed = await changeWriter.sign(event)
        onSigned?.(signed.id)
        return signed
      },
      publish: changeWriter.publish,
      query,
      current: async (asked) => (await openFile(query, pointer, { text: asked === TEXT_FIELD }))?.fields[asked]?.event,
    }))
    if (result.ok && field !== TEXT_FIELD) heldOf(file.address).prevs[field] = result.id
    return result
  } catch (error) {
    return { ok: false, refused: error instanceof Error ? error.message : String(error) }
  }
}

/** A file's address as `openFile` names it: its kind, author and `d`. */
function pointerOf(address: string): { kind: number; pubkey: string; d: string } {
  const [kind, pubkey, ...d] = address.split(':')
  return { kind: Number(kind), pubkey: pubkey!, d: d.join(':') }
}

/** The change a field's next change follows: as this tab last read or wrote it, else as the file was read. */
function prevFor(file: Writable, field: string): string | undefined {
  const mine = file.address ? held.get(file.address)?.prevs[field] : undefined
  return mine ?? (file.eventId ? prevOf({ prevs: file.prevs, eventId: file.eventId }, field) : undefined)
}

/**
 * Save a document's title, summary or text. `ok: false` carries what to tell the person. `editedFrom` is the text the
 * person edited, for the text: it is saved after the change holding it, and words saved since are merged.
 */
export async function saveField(file: Writable, field: DocumentField, value: string, contentFormat?: string, editedFrom?: FileText): Promise<SaveResult> {
  const pubkey = viewerPubkey()
  if (!pubkey) return { ok: false, reason: 'Sign in to save.' }
  const { address, folder } = file
  if (!address || !folder) return { ok: false, reason: 'This cannot be saved from here.' }
  if (isFileKind(address)) {
    const at = { ...file, address, folder }
    if (field === TEXT_FIELD) {
      if (!editedFrom) return { ok: false, reason: 'Could not save. Reload the page and try again.' }
      return saveTextInOrder(pubkey, at, { content: value, format: contentFormat }, editedFrom)
    }
    const prev = prevFor(file, field)
    if (!prev) return { ok: false, reason: 'Could not save. Reload the page and try again.' }
    return answered(await writeInOrder(pubkey, at, field, value, prev))
  }
  const result: PublishResult = await publish(buildChange(pubkey, Date.now(), { target: address, type: file.namedType, field, value, folder, contentFormat }))
  if (result.ok) {
    for (const listener of saved) listener()
    return { ok: true }
  }
  // The relay's reason names kinds and rules: the console keeps it.
  console.warn('[relay] save refused', result)
  return { ok: false, reason: notSaved(result) }
}

/** A field written in order, as a save answers it; the relay's words go to the console. */
function answered(result: WriteChangeResult): SaveResult {
  if (result.ok) {
    for (const listener of saved) listener()
    return { ok: true }
  }
  console.warn('[relay] save refused', result)
  return { ok: false, reason: notSaved(result) }
}

const CHANGED_MEANWHILE = 'Someone changed it while you were editing. Copy your text, then reload.'

type TextValue = { value: string; format?: string }

/**
 * Both texts of a page saved before blocks, which has no block two people can be asked about: theirs, then each block
 * of yours that neither they nor the text you started from holds. `null` where there is nothing of yours to add.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/merging-two-changes-to-one-text-never-loses-words.md
 */
function bothTexts(base: TextValue, theirs: TextValue, mine: TextValue): string | null {
  // All read the way the editor reads them, so a block nobody changed is the same in each.
  const blocksOf = ({ value, format }: TextValue) =>
    documentForEditing(publishableFromEditor(toEditorDocument(documentForEditing(value, format === BLOCK_DOCUMENT_FORMAT ? 'blocks' : 'marker'), { links: true })).value, 'blocks')
  const words = (block: unknown) => JSON.stringify(block, (key, value: unknown) => (key === 'id' ? undefined : value))
  const now = blocksOf(theirs)
  const known = new Set([...now.content, ...blocksOf(base).content].map(words))
  const added = blocksOf(mine).content.filter((block) => !known.has(words(block)))
  return added.length ? serializeBlockDocument({ ...now, content: [...now.content, ...added] }) : null
}

/**
 * A file's text, saved after the change holding the text it was edited from (ALO-6). A text that someone changed
 * since is merged onto theirs; a block both changed asks with the kit's ask, nothing saved (protocol's `textAsksOf`,
 * Ship's). A text edited from one this tab never held is not saved: merging it would start from the wrong base.
 */
async function saveTextInOrder(
  pubkey: string,
  file: Writable & { address: string; folder: string },
  text: FileText & { content: string },
  editedFrom: FileText,
  asTyped = typedAs(text, editedFrom),
): Promise<SaveResult> {
  const one = heldOf(file.address)
  const from = typeof editedFrom.content === 'string' ? editedFrom.content : undefined
  const prev = from === undefined ? undefined : one.texts.get(from)
  if (!prev) return { ok: false, reason: CHANGED_MEANWHILE }
  const base = { value: from ?? '', ...(editedFrom.format ? { format: editedFrom.format } : {}) }
  const result = await writeInOrder(pubkey, file, TEXT_FIELD, text.content, prev, text.format, undefined, undefined, (id) =>
    textSent(file.address, { id, ...asTyped }),
  )
  if (result.ok) {
    // What the relay now holds: mine, or mine merged onto theirs — the text the editor is handed back next.
    const kept = 'event' in result ? textOf(result.event)?.value : textOf(result.mergedOnto)?.value
    one.texts.set(kept ?? text.content, result.id)
    one.mine = result.id
    if (result.mergedOnto) for (const listener of merged) listener(file.address)
  }
  if (result.ok || 'refused' in result) return answered(result)
  const theirs = textOf(result.theirs) ?? { value: '' }
  one.texts.set(theirs.value, result.theirs.id)
  const mine = { value: text.content, ...(text.format ? { format: text.format } : {}) }
  const asks = textAsksOf(base, theirs, mine, result.asks)
  if (asks.blocks.length > 0) return { ok: false, reason: 'asks', asks }
  const both = bothTexts(base, theirs, mine)
  const added = both === null ? null : await writeInOrder(pubkey, file, TEXT_FIELD, both, result.theirs.id, BLOCK_DOCUMENT_FORMAT, undefined, undefined, (id) => textSent(file.address, { id, ...asTyped }))
  // Someone saved again meanwhile: yours stays where you typed it, and the next save tries again.
  if (added && !added.ok) return 'refused' in added ? answered(added) : { ok: false, reason: CHANGED_MEANWHILE }
  if (added) {
    one.texts.set(('event' in added ? textOf(added.event)?.value : undefined) ?? both!, added.id)
    one.mine = added.id
  }
  for (const listener of merged) listener(file.address)
  return { ok: true }
}

/**
 * Delete a file, or restore it (SPEC §6.5): a change setting `deleted` to `true`, or to the empty value, after the one
 * it follows — the change Ship's Delete and Restore declare. It keeps its id, record and changes, so Restore brings it
 * back whole.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-file-is-its-fields-each-kept-in-order-by-the-relay.md
 */
export async function setDeleted(file: Writable, deleted: boolean): Promise<SaveResult> {
  const pubkey = viewerPubkey()
  if (!pubkey) return { ok: false, reason: 'Sign in to restore it.' }
  const { address, folder } = file
  const prev = prevFor(file, 'deleted')
  if (!address || !folder || !prev || !isFileKind(address)) return { ok: false, reason: 'This can’t be restored from here.' }
  return answered(await writeInOrder(pubkey, { ...file, address, folder }, 'deleted', deleted ? 'true' : '', prev))
}

/** The fields a card never writes: a file's words, and its archive. */
const NOT_ON_A_CARD = new Set(['title', 'summary', 'description', 'archived'])

/**
 * Change a file from its card: a status or an owner, through a choice its
 * owner's app shares — an action of the file's own (never a borrowed one), a
 * select or a person, and for a select one of its options (5ebf2756). Written
 * as the same one-field change as the text, in the file's Folder. Never a
 * field a card does not hold: its words, where it is filed, or its archive.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-card-changes-what-a-files-app-shares.md
 */
export async function saveCardChoice(
  file: Writable & Pick<ForeignObject, 'actions' | 'archived' | 'parentField'>,
  actionId: string,
  value: string,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const pubkey = viewerPubkey()
  if (!pubkey) return { ok: false, reason: 'Sign in to change it.' }
  const action = file.actions.find((one) => one.id === actionId)
  const shared =
    action &&
    !action.declaredBy &&
    action.field &&
    !NOT_ON_A_CARD.has(action.field) &&
    action.field !== file.parentField &&
    (action.control === 'select' || action.control === 'pubkey')
  if (!shared || file.archived || !file.address || !file.folder) return { ok: false, reason: 'This can’t be changed from here.' }
  if (action.control === 'select' && !action.options?.some((option) => option.value === value)) return { ok: false, reason: 'This can’t be changed from here.' }
  // A person is named by their key, or nobody is (the empty value); the change then names them, so they are told.
  const person = action.control === 'pubkey' && value ? value : undefined
  if (person && !/^[0-9a-f]{64}$/.test(person)) return { ok: false, reason: 'This can’t be changed from here.' }
  // What the chosen status means, as its owner's app declares it, so every app counts it the same (SPEC §7.3, EAC-5).
  // why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-companys-statuses-are-its-own-layer-of-a-types-properties.md
  const stage = action.control === 'select' ? stageTagFor(action.field!, value, action.options) : undefined
  // A file: after the change the choice's field follows; a crossing one is set again on top (ALO-6).
  if (isFileKind(file.address)) {
    const prev = prevFor(file, action.field!)
    const result = prev ? await writeInOrder(pubkey, { ...file, address: file.address, folder: file.folder }, action.field!, value, prev, undefined, undefined, stage, undefined, person) : { ok: false as const, refused: 'no change to follow' }
    if (result.ok) return { ok: true }
    console.warn('[relay] change refused', result)
    return { ok: false, reason: 'Could not change it.' }
  }
  const result = await publish(buildChange(pubkey, Date.now(), { target: file.address, type: file.namedType, field: action.field!, value, folder: file.folder, person, stage }))
  if (result.ok) return { ok: true }
  console.warn('[relay] change refused', result)
  return { ok: false, reason: 'Could not change it.' }
}

/**
 * Whom each of these keys stands for, from their newest profiles: a person's
 * agent its person (the NIP-OA tag protocol's `parseProfile` verifies), an
 * agent nobody owns nobody, any other key itself. A read that fails reads every
 * key as a person: the relay then refuses an agent's Add, and the next save
 * that names it tries again.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/naming-a-persons-agent-places-its-person.md
 */
async function personOfKeys(keys: readonly string[]): Promise<PersonOf> {
  if (keys.length === 0) return (key) => key
  try {
    const newest = new Map<string, SignedEvent>()
    for (const event of await relayQuery([{ kinds: [0], authors: [...keys] }])) {
      const held = newest.get(event.pubkey)
      if (keys.includes(event.pubkey) && (!held || held.created_at < event.created_at)) newest.set(event.pubkey, event)
    }
    return personOfFrom([...newest.values()].map((event) => ({ ...parseProfile(event), pubkey: event.pubkey })))
  } catch {
    return (key) => key
  }
}

/**
 * Save a file's text, and add each person it names whom the text it was
 * edited from did not, as the Add button does (SPEC §11.8). The save carries
 * no `p`: a typo fix names nobody new, so it adds nobody, and someone who left
 * stays out. `refused` is who could not be added, after a save that went
 * through; pass them back as `unadded` and the next save that still names them
 * tries again, since its text no longer names them anew.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-mention-in-a-files-text-adds-the-person-with-no-unread.md
 */
export async function saveText(
  file: Writable,
  typed: FileText & { content: string },
  typedOver: FileText,
  unadded: readonly string[] = [],
): Promise<{ ok: true; refused: string[] } | { ok: false; reason: string; asks?: DocumentAsks; landed?: true }> {
  const pubkey = viewerPubkey()
  const { address, folder } = file
  let saved = typed
  let editedFrom = typedOver
  // What is sent is remembered as it was typed, which is how it is kept, whatever it was put onto.
  let asTyped = typedAs(typed, typedOver)
  if (address && unheard.has(address)) {
    try {
      const after = await afterUnheard(address, typed, typedOver)
      // Nothing to save and nothing to choose: the editor takes the text as it is now.
      if ('now' in after) return { ok: false, reason: 'asks', landed: true, asks: { value: after.now, theirs: after.now, mine: typed.content, blocks: [] } }
      saved = after.text
      editedFrom = after.editedFrom
      if (after.earlier) asTyped = { ...asTyped, earlier: after.earlier }
    } catch (error) {
      // Whether it landed is not known, so it is not sent again yet.
      console.warn('[relay] save refused', error)
      return { ok: false, reason: 'Could not save. Try again in a moment. Your text is still here.' }
    }
  }
  const writing = pubkey && address && folder && isFileKind(address) ? saveTextInOrder(pubkey, { ...file, address, folder }, saved, editedFrom, asTyped) : saveField(file, 'description', saved.content, saved.format, editedFrom)
  if (address) {
    textSaves += 1
    savedLast = address
    const landed = writing.catch(() => null).then(() => {
      if (textWrites.get(address) === landed) textWrites.delete(address)
    })
    textWrites.set(address, landed)
    if (held.get(address)) held.get(address)!.mine = undefined
  }
  const result = await writing
  // Known until a save is answered: one that failed on the way is tried again from what had landed.
  if (address && (result.ok || result.asks)) unheard.delete(address)
  if (!result.ok || !pubkey || !address || !folder) return result.ok ? { ok: true, refused: [] } : result
  const named = peopleNamedInText(saved)
  // A person's agent named is its person (CLAU-7): the keys are read for whom they stand, only when somebody may be added.
  const asking = newlyNamedPeople(saved, editedFrom).length > 0 || unadded.length > 0
  const personOf = asking ? await personOfKeys([...new Set([...named, ...peopleNamedInText(editedFrom), ...unadded])]) : (key: string) => key
  const persons = new Set([...named].map(personOf))
  // A refused Add is tried again by whom its key stands for now: an agent's key refused while its profile was unread retries as its person.
  const retry = unadded.map(personOf).filter((person): person is string => !!person && persons.has(person))
  const people = [...new Set([...newlyNamedPeople(saved, editedFrom, personOf), ...retry])]
    .filter((person) => person !== pubkey)
    .slice(0, MAX_MENTIONED_PEOPLE)
  const now = Date.now()
  const answers = await Promise.all(people.map((person) => publish(buildMembershipChange(pubkey, now, { file: address, folder, person, member: true }))))
  return {
    ok: true,
    refused: people.filter((_, i) => {
      if (answers[i].ok) return false
      console.warn('[relay] mention add refused', answers[i])
      return true
    }),
  }
}

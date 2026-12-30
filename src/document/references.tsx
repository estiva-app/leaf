import { createContext, useContext, useEffect, useReducer } from 'react'
import { useEditorState, type Editor } from '@tiptap/react'
import { createPeopleCache, resolveForeignObjects, resolveForeignRoots, type ForeignObject, type PeopleCache, type ProjectionCache, type QueryFn } from '@estiva-app/interop'
import { FILE_KINDS, KIND, readAbsence, referenceToPointer } from '@estiva-app/protocol'
import { rememberFileTeams } from '../insideLinks'
import { query } from '../relay/bridge'
import { fromCopy } from '../relay/copyReads'
import { onAppsChanged } from '../relay/followApps'
import { projections as manifests } from '../relay/manifests'
import { readsAgain } from '../relay/readAgain'
import { followFiles } from './followFiles'
import { isOutOf, subscribeOutOfTeams } from '../relay/lostTeams'
import { unavailableLinks } from './linkMemory'

/** What each reference names: the file, `null` when it cannot be read, absent while it is being read. */
export type Resolved = Record<string, ForeignObject | null | undefined>

const people = createPeopleCache()
/** What each file was read as, by its address (or its reference, for one that names none): see {@link keyOf}. */
const known: Resolved = {}
/** When each file in {@link known} was read, in ms. */
const readAt = new Map<string, number>()
/** A failed read is asked again this many times, after 5, 10 and 20 seconds. */
const RETRIES = 3
const RETRY_MS = 5000
/** After the last retry: read again this often, quietly, while the link says it is not available. */
const QUIET_MS = 30_000

/** The reads out now, by {@link keyOf}: a second chip or card asking for a file already being read waits for that read. */
const reading = new Map<string, Promise<void>>()
/** Every page and card holding read references, told when one is read again. */
const listeners = new Set<() => void>()

/** Which team a file read here is in, before a link to it is drawn: the tree may say so only after it (PRI-5). */
function noteTeam(file: ForeignObject): void {
  if (file.address) rememberFileTeams([{ address: file.address, team: file.scopedTo }])
}

/** One more each time the workspace's apps changed (ANE-4). */
let apps = 0
/** The files last read with the apps as they were before that, by {@link keyOf}: drawn as they are, and read again once they are. */
const outdated = new Set<string>()

/** What a read asked while `apps` was `asked` answered, kept for the tab and noted for the next open: nothing, or a file this reader cannot read, is not available. */
function answered(uris: readonly string[], found: Record<string, ForeignObject | null | undefined>, asked: number): void {
  const empty: string[] = []
  const before = uris.filter((uri) => asked !== apps && known[keyOf(uri)] === undefined)
  for (const uri of uris) {
    // An app changed while this read was out. One made since says more; without one, this is drawn until it is made.
    if (asked !== apps) {
      if (!before.includes(uri)) continue
      outdated.add(keyOf(uri))
    } else outdated.delete(keyOf(uri))
    known[keyOf(uri)] = found[uri] ?? null
    readAt.set(keyOf(uri), Date.now())
    failing.delete(uri)
    refused.delete(keyOf(uri))
    const readable = !!found[uri] && !found[uri]!.unreachable
    unavailableLinks.note(uri, readable)
    if (readable) {
      deleted.delete(keyOf(uri))
      noteTeam(found[uri]!)
    } else empty.push(uri)
  }
  // A file read for the first time, or moved to another team, is followed where it is now.
  following.settle()
  askWhetherDeleted(empty)
  following.again(before.map(keyOf))
}

/** Where files are read from: the relay, or the copy on this device until it answers (LEAFO-5). */
interface Source {
  query: QueryFn
  manifests: ProjectionCache
  people: PeopleCache
}
const fromRelay: Source = { query, manifests, people }

/**
 * What the copy on this device has of each file the relay has not answered for yet, by {@link keyOf}: only a file it
 * can draw. A pick made on one is held until the relay's answer (`useFileChoices`).
 */
const kept: Record<string, ForeignObject> = {}

/** The copy's file, unless it is in a team this person is out of (LEAFO-7): then the link waits for the relay's answer. */
function keptOf(key: string): ForeignObject | undefined {
  const file = kept[key]
  return file && !isOutOf(file.folder) && !isOutOf(file.scopedTo) ? file : undefined
}
subscribeOutOfTeams(() => {
  for (const listener of listeners) listener()
})
const askedCopy = new Set<string>()
/** The files whose last read the relay refused, by {@link keyOf}: what the copy has of them is not drawn. */
const refused = new Set<string>()
const copies = new WeakSet<ForeignObject>()

/** Whether this is the copy's file: the relay has not said yet what it is now. */
export function isFromCopy(file: ForeignObject): boolean {
  return copies.has(file)
}

/** Mark `file` as the copy's: a pick made on it is held until the relay's answer. */
export function noteFromCopy(file: ForeignObject): void {
  copies.add(file)
}

/** Read each file from the copy, once per tab and each on its own, so one the copy lacks does not cost the others. */
function readKept(uris: readonly string[]): void {
  for (const uri of uris) {
    const key = keyOf(uri)
    if (askedCopy.has(key)) continue
    askedCopy.add(key)
    void readNow([uri], fromCopy).then(
      (found) => {
        const file = found[uri]
        if (!file || file.unreachable || file.deleted || known[key]) return
        copies.add(file)
        noteTeam(file)
        kept[key] = file
        for (const listener of listeners) listener()
      },
      // Not in the copy: the link waits for the relay.
      () => undefined,
    )
  }
}

/** Ask the relay for a file drawn from the copy now, unless its read is out already. */
export function readSoon(uri: string): void {
  if (!reading.has(keyOf(uri))) void rereadReference(uri)
}

/** References a trusted deletion names, by {@link keyOf}: "Issue deleted", not "Issue not available" (SPEC §13.6.1, deleted is not not-permitted). */
const deleted = new Set<string>()

/** Whether a trusted deletion names what `uri` names, as asked once its read came back empty. */
export function isDeleted(uri: string): boolean {
  return deleted.has(keyOf(uri))
}

/** The address an `naddr` reference names, or nothing: no deletion names anything else by its address. */
function addressOfReference(uri: string): string | undefined {
  if (!/^nostr:naddr1/i.test(uri)) return undefined
  try {
    const { kind, pubkey, identifier } = referenceToPointer(uri)
    return `${kind}:${pubkey}:${identifier}`
  } catch {
    return undefined
  }
}

const keys = new Map<string, string>()
/**
 * What a reference is read and kept by: the address it names, so two spellings of one file's link (with relay hints
 * and without, a link's and a mention's) share one read (ALO-24: one project's card was read twice in one open), or
 * the reference itself when it names no address.
 */
function keyOf(uri: string): string {
  let key = keys.get(uri)
  if (key === undefined) keys.set(uri, (key = addressOfReference(uri) ?? uri))
  return key
}

/** A reference that names what `key` stands for, as a link on the page spells it. */
const spellingOf = (key: string): string => [...keys].find(([, held]) => held === key)?.[0] ?? key

/** The kinds a card draws by their current fields alone, read by the list read: a topic's card draws its messages. */
const LISTED_KINDS = FILE_KINDS.filter((kind) => kind !== KIND.FILE)

/** A file's events once each: the relay answers every filter on its own, so an issue asked by its own card and as its project's comes back twice. */
function onceEach(children: readonly ForeignObject[]): ForeignObject[] {
  const seen = new Set<string | undefined>()
  return children.filter((child) => !seen.has(child.address) && !!seen.add(child.address))
}

/** Every key a file draws as a person, as interop's full read names them: its person fields, controls and deleter. */
function pubkeysOf(object: ForeignObject): string[] {
  const found: string[] = []
  for (const slot of [...Object.values(object.slots), ...object.meta]) if (slot.isPubkey && slot.value) found.push(slot.value)
  for (const action of object.actions) if (action.control === 'pubkey' && action.current) found.push(action.current)
  if (object.deleted) found.push(object.deleted.by)
  return found
}

/**
 * Files by the list read (SPEC §6.13): each as it is now, its first record and its fields' newest changes, with its
 * own files under it (a project's issues) the same way, and the people they name in one lookup, because the list
 * read names nobody. Not every change ever made to it, nor its comments: a card draws neither, and counts its
 * comments with a read of its own (`useCardConversation`). Ship's cards read the same way (ALO-23). A file the list
 * read leaves out (deleted, or not readable here) is read in full, so its card still names its app, or says deleted.
 *
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-relay-advertises-the-list-read-apart-from-the-switch.md
 */
async function readListed(uris: readonly string[], from: Source): Promise<Resolved> {
  const addresses = uris.map(keyOf)
  // Not from the copy: it never knows a file's own files are all there, and a card's count of them must not start wrong.
  const objects = await resolveForeignRoots(addresses, from.query, from.manifests, { archivedWith: true, children: from === fromRelay })
  const named = [...new Set(objects.flatMap((object) => [object, ...(object.children ?? [])].flatMap(pubkeysOf)))]
  const found = named.length ? await from.people.viaRelay(from.query)(named).catch(() => ({})) : {}
  const byAddress = new Map(
    objects.map((object) => [
      object.address,
      { ...object, people: found, ...(object.children ? { children: onceEach(object.children).map((child) => ({ ...child, people: found })) } : {}) },
    ]),
  )
  // One the list read leaves out (deleted, or in a team this reader is not in) by its full read, which costs little when
  // the relay holds nothing to send: it still names the file's app and kind, "Issue · you can't open it", not a blank.
  const left = uris.filter((uri) => !byAddress.has(keyOf(uri)))
  const full = left.length ? await readFull(left, from) : {}
  return Object.fromEntries(uris.map((uri) => [uri, byAddress.get(keyOf(uri)) ?? full[uri] ?? null]))
}

/** The files `uris` name, each with its every change and comments: interop's full read, as every card read before ALO-24. */
async function readFull(uris: readonly string[], from: Source): Promise<Resolved> {
  return resolveForeignObjects(uris, from.query, from.people.viaRelay(from.query), from.manifests, { archivedWith: true })
}

/**
 * The files `uris` name: a project, issue or document by the list read ({@link readListed}); anything else (a topic,
 * an event) by its full read. A card draws no text, and one the list read leaves out is read in full.
 */
async function readNow(uris: readonly string[], from: Source = fromRelay): Promise<Resolved> {
  const listed = uris.filter((uri) => LISTED_KINDS.some((kind) => keyOf(uri).startsWith(`${kind}:`)))
  const rest = uris.filter((uri) => !listed.includes(uri))
  const [full, current] = await Promise.all([rest.length ? readFull(rest, from) : {}, listed.length ? readListed(listed, from) : {}])
  return { ...full, ...current }
}

/** The references asked in this moment, and their one read. */
let batch: { uris: Set<string>; read: Promise<Resolved> } | undefined

/**
 * The files `uris` name, in one read with every other chip, row and card asking in the same moment: a page's comments
 * mount their cards a few at a time, and each asked on its own (ALO-24). Every asker gets the whole read's answer.
 */
function readFiles(uris: readonly string[]): Promise<Resolved> {
  if (!batch) {
    const asked = new Set<string>()
    // After this render's effects, so every component it mounts has asked before the read goes, and no later.
    const read = Promise.resolve().then(() => {
      batch = undefined
      return readNow([...asked])
    })
    batch = { uris: asked, read }
  }
  for (const uri of uris) batch.uris.add(uri)
  return batch.read
}

/**
 * Ask, for each reference whose read came back empty, whether a trusted deletion names it (protocol's `readAbsence`,
 * the read Peek and Ship make). A failed ask leaves it as it was: neither answer is known.
 */
function askWhetherDeleted(uris: readonly string[]): void {
  for (const uri of uris) {
    const address = addressOfReference(uri)
    if (!address) continue
    void readAbsence(address, query)
      .then((absence) => {
        if ((absence === 'deleted') === deleted.has(address)) return
        if (absence === 'deleted') deleted.add(address)
        else deleted.delete(address)
        for (const listener of listeners) listener()
      })
      .catch(() => {})
  }
}

/**
 * The references whose reads still failed after the last retry: drawn as not
 * available — never a placeholder for good — and read again every 30 s, in
 * one read, until one answers. No Try again: it comes back on its own.
 */
const failing = new Set<string>()
let quiet: ReturnType<typeof setTimeout> | undefined
function readQuietly(): void {
  if (quiet !== undefined || failing.size === 0) return
  quiet = setTimeout(() => {
    quiet = undefined
    const uris = [...failing]
    const asked = apps
    void readNow(uris)
      .then((found) => {
        answered(uris, found, asked)
        for (const listener of listeners) listener()
      })
      .catch(() => {})
      .finally(readQuietly)
  }, QUIET_MS)
}

/**
 * Read one reference again, after a change from its card: the card then shows
 * what the relay now holds rather than what was chosen. A failed read keeps
 * what was known.
 */
export async function rereadReference(uri: string): Promise<void> {
  await currentFile(uri)
}

/** The file as the relay holds it now, `null` when there is none for this reader; `undefined` when it could not be reached. */
export async function currentFile(uri: string): Promise<ForeignObject | null | undefined> {
  let found: Resolved
  const asked = apps
  try {
    found = await readNow([uri])
  } catch {
    return undefined
  }
  answered([uri], found, asked)
  for (const listener of listeners) listener()
  return found[uri] ?? null
}

/** The files drawn, kept current as others change them; a read that fails keeps what was known. */
const following = followFiles(
  (key) => known[key] ?? keptOf(key),
  (key) => readAt.get(key),
  async (changed) => {
    const files = changed.map(spellingOf)
    let found: Resolved
    const asked = apps
    try {
      found = await readNow(files)
    } catch (error) {
      return !readsAgain(error)
    }
    answered(files, found, asked)
    for (const listener of listeners) listener()
    return asked === apps
  },
)

// An app changed: every file read before is read again, at once when it is drawn and else when it next is.
onAppsChanged(() => {
  apps += 1
  for (const [key, file] of Object.entries(known)) if (file !== undefined) outdated.add(key)
  following.again()
})

/** A file as it is drawn: the relay's answer, else the copy's while it is read or cannot be reached. */
function shownOf(uri: string): ForeignObject | null | undefined {
  const key = keyOf(uri)
  const answer = known[key]
  // Not reached is not an answer of nothing: what the copy has stays, and is read again quietly.
  if (answer === undefined || (answer === null && failing.has(uri))) {
    if (answer === undefined && unavailableLinks.has(uri)) return null
    return (refused.has(key) ? undefined : keptOf(key)) ?? answer
  }
  return answer
}

/** The files a page's references name, read once per tab and shared by every chip and card. */
export function useReferences(uris: readonly string[]): Resolved {
  const key = [...new Set(uris)].sort().join('\n')
  const [, landed] = useReducer((n: number) => n + 1, 0)
  const [attempt, retry] = useReducer((n: number) => n + 1, 0)
  useEffect(() => {
    listeners.add(landed)
    return () => void listeners.delete(landed)
  }, [])
  useEffect(() => {
    const drawn = [...new Set(key ? key.split('\n').map(keyOf) : [])]
    const stop = following.follow(drawn)
    following.again(drawn.filter((each) => outdated.has(each)))
    return stop
  }, [key])
  useEffect(() => {
    const all = key ? key.split('\n') : []
    // One reference per file: a second spelling of a file already asked waits for that read.
    const missing = [...new Map(all.filter((uri) => !(keyOf(uri) in known)).map((uri) => [keyOf(uri), uri])).values()]
    const asked = new Set(missing.map(keyOf))
    // Another chip or card's read: this one draws when it lands too, or reads again if it failed.
    const elsewhere = [...new Set(all.flatMap((uri) => (asked.has(keyOf(uri)) ? [] : (reading.get(keyOf(uri)) ?? []))))]
    if (missing.length === 0 && elsewhere.length === 0) return
    let live = true
    let again: ReturnType<typeof setTimeout> | undefined
    for (const read of elsewhere) {
      void read.finally(() => {
        if (!live) return
        // Its read failed: read again on the same backoff as a read of this one's own.
        if (all.some((uri) => !(keyOf(uri) in known))) {
          if (attempt < RETRIES) again = setTimeout(retry, RETRY_MS * 2 ** attempt)
        } else landed()
      })
    }
    if (missing.length === 0) return () => void (live = false)
    for (const key of asked) known[key] = undefined
    readKept(missing)
    // With its parent's archive too: an issue in an archived project is read-only, so its card offers no pickers.
    // A project, issue or document as it is now, with every card asking in this moment (ALO-24).
    const askedIn = apps
    const read = readFiles(missing)
      .then((found) => answered(missing, found, askedIn))
      .catch((error: unknown) => {
        if (!readsAgain(error)) for (const key of asked) refused.add(key)
        // Read again rather than say "cannot be read" for a dropped connection: a row or a card waits on it, not only a chip.
        if (attempt < RETRIES) {
          for (const key of asked) delete known[key]
          if (live) again = setTimeout(retry, RETRY_MS * 2 ** attempt)
          return
        }
        // The last retry failed too: not available, and read again quietly from now on (widget review, item 41).
        for (const uri of missing) {
          known[keyOf(uri)] = null
          failing.add(uri)
        }
        readQuietly()
      })
      .finally(() => {
        for (const key of asked) if (reading.get(key) === read) reading.delete(key)
        if (live) landed()
      })
    for (const key of asked) reading.set(key, read)
    return () => {
      live = false
      clearTimeout(again)
    }
  }, [key, attempt])
  // A new object on every draw, so a chip reading it through context draws again when a read lands. One this device
  // last found not available says so from the first paint while it is read, rather than a placeholder that shrinks.
  return Object.fromEntries((key ? key.split('\n') : []).map((uri) => [uri, shownOf(uri)]))
}

const References = createContext<Resolved>({})

/** Hands the page's read references to every chip inside the editor, whose node views React does not otherwise reach. */
export const ReferencesProvider = References.Provider

/**
 * The file one reference names: from the page's read when it holds it, else
 * read here, so a chip a pasted link became or the card under the comment box
 * still finds its file (COMM-8).
 */
export function useFile(uri: string): ForeignObject | null | undefined {
  const page = useContext(References)
  const own = useReferences(uri in page ? [] : [uri])
  return uri in page ? page[uri] : own[uri]
}

/** Every reference in the editor's document, so each chip and card has its file read. */
export function useEditorReferences(editor: Editor | null): Resolved {
  const key = useEditorState({
    editor,
    selector: ({ editor: ed }) => {
      if (!ed || ed.isDestroyed) return ''
      const uris = new Set<string>()
      ed.state.doc.descendants((node) => {
        if (node.type.name === 'reference' && node.attrs.uri) uris.add(String(node.attrs.uri))
      })
      return [...uris].join('\n')
    },
  })
  return useReferences(key ? key.split('\n') : [])
}

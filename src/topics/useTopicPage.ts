import { isArchived, type Archive, type FileLook, type ForeignObject, type ReadTopic } from '@estiva-app/interop'
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { heldTopics, listedInTab, loadTopics, readTopicsAgain } from '../document/fileTopics'
import type { StillRead } from '../folders/copiedTree'
import { useCopiedHere } from '../relay/copyReads'
import { appsVersion, useReadOnAppsChanged } from '../relay/followApps'
import { createReadAgain, readsAgain } from '../relay/readAgain'
import { answeredAgain } from '../relay/readsWaiting'
import { readCopiedTopic } from './copiedTopics'
import { topicTitleOf } from './sidebarTopics'
import { readTopicFiles, topicOfD, type ListedFiles } from './topicFiles'
import { topicInPeek } from './topicLinks'

/** A topic's page as Leaf draws it (LTN-3): its title, summary, team, where its conversation is, and what it lists. */
export interface TopicPageData {
  address: string
  title: string
  summary?: string
  /** Its team's id, from its root (§6.2). */
  folder: string
  archived: boolean
  /** Who archived it, when, and what they wrote: the kit's notice says it, as Ship's initiative page (review, C1). */
  archive?: Archive
  /** A team marks it one of its spaces: Peek's, so the page sends it on (D4). */
  space: boolean
  /** "Conversation in Peek": the topic's path on Peek's host. */
  peekUrl?: string
  /**
   * What it lists that Leaf opens, in the topic's one order (TOPI-5); the archived ones apart. Each with the look
   * somebody chose for it on this topic, by address: absent, it is drawn as its own app says ({@link lookOf}).
   */
  files: ListedFiles | 'loading' | 'failed'
}

/**
 * How a file shows on a topic's page (TOPI-5): the look chosen on the topic, else as its own app says, the first row
 * or card in its manifest's widget chain (a page and a project as cards, an issue as a row; Miky, 9 Nov), else a card.
 *
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/each-file-on-a-topic-keeps-its-own-place-and-look.md
 */
export function lookOf(file: ForeignObject, chosen: FileLook | undefined): FileLook {
  if (chosen) return chosen
  return [file.widget].flat().find((widget): widget is FileLook => widget === 'row' || widget === 'card') ?? 'card'
}

export type TopicPageState = TopicPageData | 'loading' | 'failed' | 'unavailable'

const subscribe = (listener: () => void) => heldTopics.subscribe(listener)
const snapshot = () => heldTopics.snapshot()

/**
 * A topic's page, from the tab's one held read of every topic the sidebar and Add to topic draw from, so a topic opened
 * from the sidebar reads nothing more for itself. Asked for at once, not after the Folders as the sidebar's is, so a
 * cold open draws the topic's title, summary and Peek link before the tree is read. What it lists waits for the tree,
 * whose copies are taken as they are, and the rest is read in one batch: read before the tree, a listed Ship project
 * was read twice, 0.53 MB more on QA-1's cold open (4 Nov). A topic the read held at open does not have is read for
 * once more before the page says it is not available.
 *
 * Until the relay has answered, the page and what it lists are the copy's (LEAFO-5), and `waiting` says so.
 */
export function useTopicPage(
  d: string,
  inTree: (address: string) => ForeignObject | null,
  /** The Folders are read (or failed): what it lists is read only then, so a file the tree reads is not read twice. */
  treeRead: boolean,
  /** What of the copy may still be drawn; absent, nothing is drawn from it. */
  stillRead?: StillRead,
): { state: TopicPageState; retry: () => void; topic?: ReadTopic; waiting?: 'reading' | 'failed' } {
  const held = useSyncExternalStore(subscribe, snapshot)
  const listedHere = useSyncExternalStore(listedInTab.subscribe, listedInTab.snapshot)
  const lookup = useRef(inTree)
  useEffect(() => {
    lookup.current = inTree
  })

  useEffect(() => {
    void heldTopics.ensure(loadTopics)
  }, [])

  const topic = held.value ? topicOfD(held.value, d) : undefined
  // A read this open made has every topic the reader can read; only one held from before is read again.
  const [heldAtOpen] = useState(() => !!heldTopics.snapshot().value)
  const [readAgain, setReadAgain] = useState<'landed' | 'failed'>()
  const askedAgain = useRef(false)
  // A failed read keeps the held answer, so whether it landed is whether the answer changed: "didn't load", not "can't open".
  const readOnceMore = () => {
    const before = heldTopics.snapshot().value
    void heldTopics.reload(loadTopics).then(() => setReadAgain(heldTopics.snapshot().value !== before ? 'landed' : 'failed'))
  }
  useEffect(() => {
    if (!held.value || topic || !heldAtOpen || askedAgain.current) return
    askedAgain.current = true
    readOnceMore()
  }, [held.value, topic, heldAtOpen])

  const [attempt, setAttempt] = useState(0)
  // A read of what it lists that failed on the way is made again on its own; `waits` says it will be.
  const [tries, setTries] = useState(0)
  const [again] = useState(createReadAgain)
  useEffect(() => () => again.stop(), [again])
  const [files, setFiles] = useState<{ topic: ReadTopic; listedHere: unknown; attempt: number; files: TopicPageData['files']; waits?: boolean }>()
  // Reads land in the order they were asked: one from before an app changed never replaces the one made since.
  const reads = useRef({ asked: 0, landed: 0 })
  useEffect(() => {
    if (!topic || !treeRead) return
    let live = true
    const mine = ++reads.current.asked
    // Once an app has changed the tree may still hold its files as they were, so they are the relay's to say.
    readTopicFiles(topic, (address) => (appsVersion() ? null : lookup.current(address)), listedHere)
      .then((shown) => {
        if (!live || mine < reads.current.landed) return
        reads.current.landed = mine
        again.answered('files')
        setFiles({ topic, listedHere, attempt, files: shown })
      })
      .catch((error: unknown) => {
        if (live && mine > reads.current.landed) setFiles({ topic, listedHere, attempt, files: 'failed', waits: again.failed('files', error, () => setTries((n) => n + 1)) })
      })
    return () => {
      live = false
    }
  }, [topic, listedHere, attempt, tries, treeRead, again])
  // An app changed (ANE-4): each row's type, status and link come from its app.
  useReadOnAppsChanged(async () => {
    if (!topic || !treeRead) return
    const mine = ++reads.current.asked
    const shown = await readTopicFiles(topic, () => null, listedHere)
    if (mine < reads.current.landed) return
    reads.current.landed = mine
    setFiles({ topic, listedHere, attempt, files: shown })
  })

  const answer = topic && files && files.topic === topic && files.listedHere === listedHere && files.attempt === attempt ? files : undefined
  const shownFiles = answer?.files ?? 'loading'
  // Not read yet, or not reached: neither says anything of who may read, so the copy's rows stay.
  const fromHere = shownFiles === 'loading' || !!answer?.waits
  const copy = useCopiedHere(stillRead && (!topic || fromHere) ? d : undefined, () => readCopiedTopic(d))
  const kept = copy && stillRead?.(copy.topic.folder) ? copy : undefined
  const keptFiles = useMemo<ListedFiles | undefined>(() => {
    if (!kept || !stillRead) return undefined
    const mine = (all: ForeignObject[]) => all.filter((file) => stillRead(file.folder))
    return { live: mine(kept.files.live), archived: mine(kept.files.archived), looks: kept.files.looks }
  }, [kept, stillRead])

  const retry = () => {
    answeredAgain()
    if (topic) return setAttempt((n) => n + 1)
    if (readAgain === 'failed') {
      setReadAgain(undefined)
      readOnceMore()
    } else readTopicsAgain()
  }

  if (!topic) {
    if (held.value && (!heldAtOpen || readAgain === 'landed')) return { state: 'unavailable', retry }
    const failure = !held.value ? held.error : undefined
    // A read that failed on the way says nothing of who may read: the copy's page stays, saying it waits.
    if (kept && keptFiles && !held.value && (!failure || readsAgain(failure)))
      return { state: pageOf(kept.topic, keptFiles), retry, topic: kept.topic, waiting: failure ? 'failed' : 'reading' }
    return { state: failure || readAgain === 'failed' ? 'failed' : 'loading', retry }
  }
  // Drawn from what was read for this topic and this tab's adds; a newer ask is still on its way until then.
  const drawn = fromHere && keptFiles ? keptFiles : shownFiles
  const waiting = shownFiles === 'loading' ? 'reading' : fromHere && keptFiles ? 'failed' : undefined
  return { state: pageOf(topic, drawn), retry, topic, ...(waiting ? { waiting } : {}) }
}

/** A topic as its page draws it, with what it lists. */
function pageOf(topic: ReadTopic, files: TopicPageData['files']): TopicPageData {
  const title = topicTitleOf(topic)
  const summary = topic.object.slots.subtitle?.value?.trim()
  const peekUrl = topicInPeek(topic.object.openUrl, topic.address, title)
  return {
    address: topic.address,
    title,
    ...(summary ? { summary } : {}),
    folder: topic.folder,
    archived: isArchived(topic.object),
    ...(topic.object.archived ? { archive: topic.object.archived } : {}),
    space: topic.space,
    ...(peekUrl ? { peekUrl } : {}),
    files,
  }
}

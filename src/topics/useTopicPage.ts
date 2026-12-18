import { isArchived, type Archive, type FileLook, type ForeignObject, type ReadTopic, type TopicsRead } from '@estiva-app/interop'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { heldTopics, listedInTab, loadTopics, readTopicsAgain } from '../document/fileTopics'
import { answeredAgain } from '../relay/readsWaiting'
import { dOf } from '../route'
import { listedThatLeafOpens, readListedFiles, topicTitleOf } from './sidebarTopics'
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
  files: { live: ForeignObject[]; archived: ForeignObject[]; looks: ReadonlyMap<string, FileLook> } | 'loading' | 'failed'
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

/** The one topic a `d` names in the read; none when two authors hold it, as a link names only one. */
export function topicOfD(read: TopicsRead, d: string): ReadTopic | undefined {
  const held = read.topics.filter((topic) => dOf(topic.address) === d)
  return held.length === 1 ? held[0] : undefined
}

/**
 * A topic's page, from the tab's one held read of every topic the sidebar and Add to topic draw from, so a topic opened
 * from the sidebar reads nothing more for itself. Asked for at once, not after the Folders as the sidebar's is, so a
 * cold open draws the topic's title, summary and Peek link before the tree is read. What it lists waits for the tree,
 * whose copies are taken as they are, and the rest is read in one batch: read before the tree, a listed Ship project
 * was read twice, 0.53 MB more on QA-1's cold open (4 Nov). A topic the read held at open does not have is read for
 * once more before the page says it is not available.
 */
export function useTopicPage(
  d: string,
  inTree: (address: string) => ForeignObject | null,
  /** The Folders are read (or failed): what it lists is read only then, so a file the tree reads is not read twice. */
  treeRead: boolean,
): { state: TopicPageState; retry: () => void } {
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
  const [files, setFiles] = useState<{ topic: ReadTopic; listedHere: unknown; attempt: number; files: TopicPageData['files'] }>()
  useEffect(() => {
    if (!topic || !treeRead) return
    let live = true
    const addresses = listedThatLeafOpens(topic, listedHere)
    readListedFiles(addresses, (address) => lookup.current(address))
      .then((fileAt) => {
        const all = addresses.flatMap((address) => fileAt(address) ?? [])
        const looks = new Map(topic.listed.flatMap((entry) => (entry.address && entry.look ? [[entry.address, entry.look] as const] : [])))
        const shown = { live: all.filter((file) => !isArchived(file)), archived: all.filter(isArchived), looks }
        if (live) setFiles({ topic, listedHere, attempt, files: shown })
      })
      .catch(() => live && setFiles({ topic, listedHere, attempt, files: 'failed' }))
    return () => {
      live = false
    }
  }, [topic, listedHere, attempt, treeRead])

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
    return { state: (held.error && !held.value) || readAgain === 'failed' ? 'failed' : 'loading', retry }
  }
  const title = topicTitleOf(topic)
  const summary = topic.object.slots.subtitle?.value?.trim()
  const peekUrl = topicInPeek(topic.object.openUrl, topic.address, title)
  return {
    state: {
      address: topic.address,
      title,
      ...(summary ? { summary } : {}),
      folder: topic.folder,
      archived: isArchived(topic.object),
      ...(topic.object.archived ? { archive: topic.object.archived } : {}),
      space: topic.space,
      ...(peekUrl ? { peekUrl } : {}),
      // Drawn from what was read for this topic and this tab's adds; a newer ask is still on its way until then.
      files: files && files.topic === topic && files.listedHere === listedHere && files.attempt === attempt ? files.files : 'loading',
    },
    retry,
  }
}

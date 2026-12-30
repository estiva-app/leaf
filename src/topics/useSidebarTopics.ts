import type { ForeignObject, ReadTopic } from '@estiva-app/interop'
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { heldTopics, heldYourTopics, listedInTab, loadTopics, loadYourTopics } from '../document/fileTopics'
import { appsVersion, useReadOnAppsChanged } from '../relay/followApps'
import { createReadAgain, readsAgain } from '../relay/readAgain'
import { useRemoved } from '../relay/removed'
import { useCopied } from '../relay/copyReads'
import type { StillRead } from '../folders/copiedTree'
import { copiedSidebarTopics } from './copiedTopics'
import { fiveNewest, readSidebarTopics, TOPICS_SHOWN, yourTopics, type SidebarTopic } from './sidebarTopics'
import { useHeldTopics, useHeldTopicsFailure, useMuted, useTopicActivity, useTopicsOnReturn, type ReadFailure } from './topicReads'
import { joinedOrLeftSince, useYourTopics, useYourTopicsFailure, useYourTopicsRead } from './yourTopics'

/**
 * The sidebar's Topics: `'loading'` until the first read lands, `'failed'` when it could not be read, `'retrying'` when
 * it failed on the way and is read again on its own (LFB-37), as the teams and Home are.
 */
export type SidebarTopicsState = SidebarTopic[] | 'loading' | 'failed' | 'retrying'

/**
 * Your five newest topics for the sidebar (LTN-2, TOPI-4), as Ship's, read on open and again when you come back to the
 * tab after a minute, never live, so the five stay put while you work (Miky, 6 Nov).
 *
 * Where it reads them (ALO-20, Ship's ALO-17): from one lean read of only your topics, their activity and your mute
 * list. A page that reads every topic itself (`pageReadsEveryTopic`: Explore topics, a topic's page) draws from that
 * read, its activity and your mute list only when the tab holds no read of yours (a cold open there), or when that read
 * says you joined or left a topic since yours was read; yours is read again on the next page that draws from it.
 *
 * Read once `ready` — the Folders are read — so the page's text is not behind it, and the tree's copy of a listed file
 * is used rather than read again. The five wait for the mute list's first answer, so a muted topic is never drawn and
 * then taken out. Each one's files are drawn again when this tab adds a file to a topic or removes one.
 *
 * Until they are drawn, the five as the copy on this device has them stand in their place (LEAFO-5).
 *
 * With nothing drawn, whichever of its reads failed on the way is asked again until it answers. Once the five are drawn
 * a failed read waits for the next return to the tab, so they stay put while you work. Removed from the workspace, they
 * go at once, and the teams with them (LFB-39).
 *
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/someone-you-remove-loses-access-at-once.md
 */
export function useSidebarTopics(
  ready: boolean,
  inTree: (address: string) => ForeignObject | null,
  pageReadsEveryTopic = false,
  /** What of the copy may still be drawn; absent, nothing is drawn from it. */
  stillRead?: StillRead,
): SidebarTopicsState {
  const fromEvery = ready && pageReadsEveryTopic
  const removed = useRemoved()
  const held = useHeldTopics()
  const lean = useYourTopics()
  useTopicsOnReturn(fromEvery)
  const every = typeof held === 'object' ? held : undefined
  // Yours, held, counting the same topics as yours as the read of every topic: its five stay drawn on every page, so
  // moving to Explore or a topic's page never reorders them (Miky, 6 Nov). A join or a leave since reads yours again.
  const outOfDate = useMemo(() => typeof lean === 'object' && joinedOrLeftSince(lean, every), [lean, every])
  const leanHolds = typeof lean === 'object' && !outOfDate
  // Yours is read on every other page, and on Explore or a topic's page once held, so its five move on a return there too.
  useYourTopicsRead(ready && (!pageReadsEveryTopic || typeof lean === 'object'), outOfDate)
  // The tree as it is when the read runs: it fills in as Folders and projects are read, and is not a reason to read.
  const lookup = useRef(inTree)
  useEffect(() => {
    lookup.current = inTree
  })

  useEffect(() => {
    if (fromEvery) void heldTopics.ensure(loadTopics)
  }, [fromEvery])

  const read = fromEvery && !leanHolds ? every : undefined
  const { muted, settled } = useMuted(read, read !== undefined)
  const yours = useMemo(() => (read && settled ? yourTopics(read, muted) : undefined), [read, settled, muted])
  const order = useTopicActivity(read, yours)
  const everyFive = useMemo(() => (read && yours && order.values ? fiveNewest(read, order.values, muted) : undefined), [read, yours, order.values, muted])
  // interop's lean read leaves out what is archived, muted or not yours, and orders by activity: the sidebar leaves out spaces.
  const leanFive = useMemo<ReadTopic[] | undefined>(
    () => (ready && typeof lean === 'object' ? lean.topics.filter((topic) => !topic.space).slice(0, TOPICS_SHOWN) : undefined),
    [ready, lean],
  )
  const five = fromEvery && !leanHolds ? (everyFive ?? leanFive) : leanFive

  const [drawn, setDrawn] = useState<SidebarTopic[] | null>(null)
  const [filesFailure, setFilesFailure] = useState<ReadFailure>()
  const [filesTries, setFilesTries] = useState(0)
  const listedHere = useSyncExternalStore(listedInTab.subscribe, listedInTab.snapshot)
  // Reads land in the order they were asked: one from before an app changed never replaces the one made since.
  const reads = useRef({ asked: 0, landed: 0 })
  useEffect(() => {
    if (!five) return
    let live = true
    const mine = ++reads.current.asked
    // Once an app has changed the tree may still hold its files as they were, so they are the relay's to say.
    readSidebarTopics(five, (address) => (appsVersion() ? null : lookup.current(address)), listedHere)
      .then((topics) => {
        if (!live || mine < reads.current.landed) return
        reads.current.landed = mine
        setDrawn(topics)
      })
      // A failed re-read keeps what was drawn; only a failed first read says so.
      .catch((error: unknown) => live && mine > reads.current.landed && setFilesFailure({ error }))
    return () => {
      live = false
    }
  }, [five, listedHere, filesTries])
  // An app changed (ANE-4): each row's type and link come from its app.
  useReadOnAppsChanged(async () => {
    if (!five) return
    const mine = ++reads.current.asked
    const topics = await readSidebarTopics(five, () => null, listedHere)
    if (mine < reads.current.landed) return
    reads.current.landed = mine
    setDrawn(topics)
  })

  // The read that keeps the section empty, if one failed: what is asked again below.
  const everyFailure = useHeldTopicsFailure()
  const yoursFailure = useYourTopicsFailure()
  const waiting = ready && !drawn
  const source = !waiting ? undefined : five ? 'files' : !fromEvery ? 'yours' : every ? 'activity' : 'every'
  const failure = source && { files: filesFailure, yours: yoursFailure, activity: order.failure, every: everyFailure }[source]
  const retryActivity = useRef(order.retry)
  useEffect(() => {
    retryActivity.current = order.retry
  })
  const [again] = useState(createReadAgain)
  // Another read is what the section waits for now, or none: the old one's wait is over.
  useEffect(() => (source ? () => again.answered(source) : undefined), [again, source])
  useEffect(() => {
    if (!source || !failure) return
    again.failed(source, failure.error, () => {
      if (source === 'files') setFilesTries((n) => n + 1)
      else if (source === 'activity') retryActivity.current()
      else if (source === 'every') void heldTopics.reload(loadTopics)
      else void heldYourTopics.reload(loadYourTopics)
    })
  }, [again, source, failure])

  // Said once, it stays until they are drawn or refused: a read under way again, or the next of the reads the section
  // needs, would take the line away and put it back a moment later. So would the teams coming back, which are read
  // whole again (`ready` is false meanwhile): what is drawn stays through that too.
  const retrying = failure !== undefined && readsAgain(failure.error)
  const copy = useCopied(copiedSidebarTopics, stillRead !== undefined)
  const kept = useMemo(
    () =>
      stillRead &&
      copy?.filter((topic) => stillRead(topic.folder)).map((topic) => ({ ...topic, files: topic.files.filter((file) => stillRead(file.folder)) })),
    [copy, stillRead],
  )
  const [saidSo, setSaidSo] = useState(false)
  if (retrying && !saidSo) setSaidSo(true)

  if (removed) return 'failed'
  if (drawn) return drawn
  if (failure && !retrying) return 'failed'
  if (kept?.length) return kept
  return retrying || saidSo ? 'retrying' : 'loading'
}

import { useCallback, useEffect, useRef, useState } from 'react'
import { KIND_COMMENT } from '@estiva-app/conversation'
import { viewerPubkey } from '../relay/bridge'
import { relayClient } from '../relay/client'
import { conversationFromCopy, useCopiedHere } from '../relay/copyReads'
import { createReadAgain } from '../relay/readAgain'
import { COMMENT_KINDS, readThreads, type Commented, type Thread, type Threads } from './comments'

/** The column's threads: `null` while the first read is out, and whether that read failed. */
export interface ThreadsState {
  threads: Thread[] | null
  /** How many of the oldest comments and replies were not asked about reactions, and whether the reaction read was cut (SPEC §6.6). */
  reactionsOmitted: number
  reactionsCut: boolean
  failed: boolean
  /** The relay has given them: until then they are the copy's, or none. */
  current: boolean
  /** When they were read, in ms: the "now" a card's "2 minutes ago" is said from. */
  readAt: number
  /** Read again now: after your own write, so it shows without waiting for the relay to echo it. */
  reread: () => void
}

/**
 * A document's threads, kept current: someone else's comment or reply on it,
 * an edit or a deletion of one of its comments, a resolution of one of its
 * threads, or a reaction to one of its comments or its taking back, arrives on
 * the tab's one connection (its Folder, kinds `1111`, `40003`, `9101`, `7` and
 * `5`), and the threads are read again, so it shows
 * without a reload. Other files' comments in the Folder are passed by.
 *
 * With `copyFirst`, an initiative's page, they are the copy's on this device until the relay has answered (LEAFO-5).
 */
export function useThreads(doc: Partial<Commented>, { copyFirst = false }: { copyFirst?: boolean } = {}): ThreadsState {
  const { address, folder } = doc
  // A converted file's forms (ATO-4), as one key: a new array each render must not read again.
  const formsKey = doc.forms?.join(' ') ?? ''
  const [read, setRead] = useState<Threads | null>(null)
  const [readAt, setReadAt] = useState(0)
  const [failed, setFailed] = useState(false)
  const [refused, setRefused] = useState(false)
  const [tick, setTick] = useState(0)
  const reread = useCallback(() => setTick((n) => n + 1), [])
  // A read that failed on the way is made again on its own, so what was written meanwhile comes (LEAFO-5).
  const [again] = useState(createReadAgain)
  useEffect(() => () => again.stop(), [again])

  useEffect(() => {
    if (!address || !folder) return
    let live = true
    readThreads({ address, folder, ...(formsKey ? { forms: formsKey.split(' ') } : {}) }).then(
      (next) => {
        if (!live) return
        setRead(next)
        setReadAt(Date.now())
        setFailed(false)
        again.answered('threads')
      },
      (error: unknown) => {
        console.warn('[relay] comments read failed', error)
        if (!live) return
        setFailed(true)
        setRefused(!again.failed('threads', error, reread))
      },
    )
    return () => {
      live = false
    }
  }, [address, folder, formsKey, tick, again, reread])

  const copy = useCopiedHere(copyFirst && address && folder && !read ? address : undefined, async () => ({ threads: await readThreads({ address: address!, folder: folder! }, conversationFromCopy), at: Date.now() }))
  // Only an answer that says nothing of who may read leaves the copy's drawn.
  const kept = !read && !refused ? copy : undefined

  // What the watch matches by `e`: a resolution or a reaction names a comment or a reply by its id, and a take-back names the reaction's.
  const ids = useRef(new Set<string>())
  useEffect(() => {
    ids.current = new Set(read?.watched ?? [])
  }, [read])

  useEffect(() => {
    const client = relayClient()
    if (!client || !address || !folder) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const me = viewerPubkey()
    const watch = client.watchFolders(
      [folder],
      (_folder, event) => {
        if (!event || !COMMENT_KINDS.includes(event.kind)) return
        // Your own write is read again as it is accepted; its echo here would read it twice.
        if (event.pubkey === me) return
        // The Folder carries every file's comments: only this document's, or what names one of its comments or reactions.
        const ours =
          event.kind === KIND_COMMENT
            ? event.tags.some((t) => t[0] === 'A' && (t[1] === address || (!!formsKey && formsKey.split(' ').includes(t[1]!))))
            : event.tags.some((t) => t[0] === 'e' && ids.current.has(t[1]))
        if (!ours) return
        // A burst — a reply and its resolution — is one read.
        clearTimeout(timer)
        timer = setTimeout(reread, 250)
      },
      // Only what is written from now: what came before is in the first read.
      { kinds: COMMENT_KINDS, since: Math.floor(Date.now() / 1000) },
    )
    return () => {
      clearTimeout(timer)
      watch.stop()
    }
  }, [address, folder, formsKey, reread])

  const shown = read ?? kept?.threads
  return { threads: shown?.threads ?? null, reactionsOmitted: shown?.reactionsOmitted ?? 0, reactionsCut: shown?.reactionsCut ?? false, failed, readAt: read ? readAt : (kept?.at ?? 0), current: read !== null, reread }
}

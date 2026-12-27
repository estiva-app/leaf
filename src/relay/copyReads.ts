/**
 * The reads a screen is drawn from before the relay has answered (LEAFO-5): the same reads, answered only from the copy
 * on this device. One the copy cannot answer throws `NotInCopy`, and that part of the screen waits for the relay.
 *
 * Their manifests and names are held apart from the live reads', so nothing old is ever answered to a live read.
 *
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/leaf-keeps-its-own-copy-as-ship-does-and-a-document-shown-from-it-can-be-typed-in-at-once.md
 */
import { createPeopleCache, createProjectionCache, type QueryFn, type TimesFn } from '@estiva-app/interop'
import { copyFirst, createCopyRelay, NotInCopy } from '@estiva-app/platform'
import type { SignedEvent } from '@estiva-app/protocol'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { RELAY_URL } from '../config'
import { viewerPubkey } from './bridge'
import { heldInCopy, plaintextFromCopy, readFromCopy } from './deviceCopy'
import { timesCopy } from './timesCopy'

type Filters = Record<string, unknown>[]

/** What the copy was asked and could not answer, for the speed kit: `window.__leafCopyMissed`, as Ship's. */
const missedByCopy: Filters[] = []
if (typeof window !== 'undefined') (window as { __leafCopyMissed?: Filters[] }).__leafCopyMissed = missedByCopy

/** What a question that names files says besides their names: nothing that leaves a named file out of the answer. */
const NAMING = new Set(['#d', 'kinds', 'authors', 'limit', 'fields', 'text'])

/**
 * The files a question names, when the copy holds them, however the relay was asked for them: the same files are asked
 * about one by one or many together, as they happen to be waited for. A name stands for one file, so the newest version
 * held is the one last seen. `null` for any other question, and when a named file is not held, unless `partly`.
 */
async function namedHeld(filter: Record<string, unknown>, partly = false): Promise<SignedEvent[] | null> {
  const names = filter['#d']
  // A file's text is never pieced together from what is held of it: only the relay's own answer to that read has it.
  if (filter.text || !Array.isArray(names) || !Object.keys(filter).every((key) => NAMING.has(key))) return null
  const { kinds, authors } = filter
  const held = await eventsHeld([{ kinds, '#d': names, ...(authors ? { authors } : {}) }])
  const found = new Set(held.map((event) => event.tags.find((tag) => tag[0] === 'd')?.[1]))
  return partly || names.every((name) => found.has(String(name))) ? held : null
}

/**
 * Ends the browser's turn. Without it every read answered at once is worked out in one go, and a whole workspace's
 * teams held up a click for 0.8 s (Miky's, LEAFO-5). A message, not a timer: many short timers in a row are slowed down.
 */
function nextTurn(): Promise<void> {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = () => {
      port1.close()
      resolve()
    }
    port2.postMessage(undefined)
  })
}

/** What the copy answers, each answer worked out in a turn of its own. */
async function answered(filters: Filters, partly = false): Promise<SignedEvent[] | null> {
  const answer = await answerHeld(filters, partly)
  await nextTurn()
  return answer
}

/** Each question answered from what the relay said to it, or by name; `null` when one of them cannot be. */
async function answerHeld(filters: Filters, partly: boolean): Promise<SignedEvent[] | null> {
  if (!viewerPubkey()) return null
  const whole = await readFromCopy(filters)
  if (whole) return whole
  const answers = await Promise.all(filters.map(async (filter) => (await readFromCopy([filter])) ?? (await namedHeld(filter, partly))))
  if (answers.some((answer) => !answer)) return null
  return [...new Map(answers.flatMap((answer) => answer!).map((event) => [event.id, event])).values()]
}

// Asked first, so the copy of whoever is signed in is open: `viewerPubkey` opens it.
const copy = createCopyRelay(
  (filters) => answered(filters),
  missedByCopy,
  (filters) => {
    const me = viewerPubkey()
    // A file made since the last visit has no kept time: it is left out, and takes its place when the relay answers.
    return RELAY_URL && me ? timesCopy.held(RELAY_URL, me, filters, { partly: true }) : null
  },
)

const copyTimes: TimesFn = (filters) => copy.queryTimes(filters)
const copyQuery: QueryFn = (filters) => copy.query(filters)
copyQuery.times = copyTimes
const copyQueryAll: QueryFn = (filters) => copy.queryAll(filters)
copyQueryAll.times = copyTimes

/** The reads, answered only from the copy, with the manifests and names read from it. */
export const fromCopy = {
  query: copyQuery,
  queryAll: copyQueryAll,
  times: copyTimes,
  manifests: createProjectionCache(),
  people: createPeopleCache(),
}

/**
 * The files a page or the sidebar lists, from the copy: one the copy does not hold is left out until the relay answers,
 * and never keeps the rest waiting.
 */
export const listedFromCopy = {
  query: (async (filters) => {
    const held = await answered(filters, true)
    if (!held) throw new NotInCopy(filters)
    return held
  }) as QueryFn,
  manifests: createProjectionCache(),
}

/**
 * Every event the copy holds that `filters` match, whether or not the relay was ever asked that question: for reading
 * events by their ids, which never change, and the comments on pages, whose list grows with every page made.
 */
export async function eventsHeld(filters: Filters): Promise<SignedEvent[]> {
  const me = viewerPubkey()
  const held = RELAY_URL && me ? await heldInCopy(RELAY_URL, me, filters) : null
  if (!held) throw new NotInCopy(filters)
  return held
}

/**
 * {@link fromCopy}'s query for a conversation: what the copy holds on its messages (edits, reactions) is enough. A
 * message that reached this device by another read was never asked about, and must not leave the rest undrawn.
 */
export const conversationFromCopy: QueryFn = async (filters) => {
  const answers = await Promise.all(filters.map(async (filter) => (await answered([filter])) ?? (filter['#e'] ? await eventsHeld([filter]) : null)))
  if (answers.some((answer) => !answer)) throw new NotInCopy(filters)
  return [...new Map(answers.flatMap((answer) => answer!).map((event) => [event.id, event])).values()]
}
conversationFromCopy.times = copyTimes

/**
 * When files last changed, as far as the copy knows: a question it holds nothing on is answered with nothing, for a list
 * whose order may be a little off for a moment but which must not wait for it.
 */
export const timesHeld: TimesFn = (filters) => copyTimes(filters).catch((error: unknown) => {
  if (error instanceof NotInCopy) return []
  throw error
})

/** The person's own words behind a ciphertext, from the copy; throws when it does not hold them. */
export function plaintextHeld(ciphertext: string): string {
  const plaintext = plaintextFromCopy(ciphertext)
  if (plaintext === undefined) throw new NotInCopy([])
  return plaintext
}

/** A read from the copy, made once per page load and only for the person who was signed in when it was made. */
export interface Copied<T> {
  /** The one read, shared by every caller. */
  read(): Promise<T>
  ask(): void
  value(): T | undefined
  subscribe(listener: () => void): () => void
}

const resets: (() => void)[] = []

/** `read` answered from the copy, the shared package's `copyFirst`; never the last person's once another signs in on the page. */
export function copied<T>(read: () => Promise<T>): Copied<T> {
  const make = () => {
    let reading: Promise<{ me: string; value: T }> | undefined
    const once = () =>
      (reading ??= (async () => {
        const me = viewerPubkey()
        if (!me) throw new NotInCopy([])
        return { me, value: await read() }
      })())
    return { once, first: copyFirst(once) }
  }
  let now = make()
  resets.push(() => (now = make()))
  return {
    read: async () => (await now.once()).value,
    ask: () => now.first.ask(),
    value: () => {
      const answer = now.first.value()
      return answer && answer.me === viewerPubkey() ? answer.value : undefined
    },
    subscribe: (listener) => now.first.subscribe(listener),
  }
}

/** What the copy answered for `read`, asked on first use while `on`; `undefined` until then, and when it could not. */
export function useCopied<T>(read: Copied<T>, on = true): T | undefined {
  useEffect(() => {
    if (on) read.ask()
  }, [read, on])
  return useSyncExternalStore(read.subscribe, read.value)
}

/** The open pages whose copy is being read or drawn. */
const drawing = new Set<object>()
let whenDrawn: (() => void)[] = []

function drawn(page: object): void {
  if (!drawing.delete(page) || drawing.size) return
  const go = whenDrawn
  whenDrawn = []
  for (const resolve of go) resolve()
}

/**
 * Settles once the page a person opened is on screen, or cannot come from the copy: what is beside it is worked out after
 * it, not in its way (LEAFO-6). At once when no page is being drawn.
 */
export async function pageDrawn(): Promise<void> {
  // The effects of one commit run together: a page that begins in the same one is waited for too.
  await nextTurn()
  if (drawing.size) await new Promise<void>((resolve) => whenDrawn.push(resolve))
}

/**
 * What the copy answers for `read` as this screen opens, for what `key` names; `undefined` until then, when it could
 * not, and while `key` is. Read each time the screen opens, so what this tab read meanwhile is in it. `first` for the page
 * itself: {@link pageDrawn} waits for it.
 */
export function useCopiedHere<T>(key: string | undefined, read: () => Promise<T>, { first = false }: { first?: boolean } = {}): T | undefined {
  const [answer, setAnswer] = useState<{ key: string; me: string; value: T }>()
  const latest = useRef(read)
  const current = useRef<object>(undefined)
  useEffect(() => {
    latest.current = read
  })
  useEffect(() => {
    const me = viewerPubkey()
    if (key === undefined || !me) return
    let live = true
    const page = {}
    if (first) {
      drawing.add(page)
      current.current = page
    }
    latest.current().then(
      (value) => live && setAnswer({ key, me, value }),
      // Not in the copy: the screen waits for the relay.
      () => drawn(page),
    )
    return () => {
      live = false
      drawn(page)
    }
  }, [key, first])
  // Runs once the answer is on the page.
  useEffect(() => {
    if (answer && current.current) drawn(current.current)
  }, [answer])
  return answer && answer.key === key && answer.me === viewerPubkey() ? answer.value : undefined
}

/** Test seam: every read from the copy is made again, as a new page load would. */
export function resetCopiedForTests(): void {
  for (const reset of resets) reset()
  drawing.clear()
  whenDrawn = []
  missedByCopy.length = 0
}

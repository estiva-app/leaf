import type { ForeignObject } from '@estiva-app/interop'
import { relayClient } from '../relay/client'
import { CHANGE } from './save'

/** A link, row or card draws no text, so a change to a file's text is not read again for it. */
const TEXT_FIELD = 'description'
/** Files mounted, and changes made, within this long of each other are one watch and one read. */
const SETTLE_MS = 300
/** A file someone keeps changing is read again at most this often. */
const GAP_MS = 2000
/** A read that did not come back is made again after this long. */
const RETRY_MS = 10_000
/**
 * How long before a file's read landed its changes are heard from: one saved while a slow read was out still arrives,
 * and so does one from a device whose clock is a little behind.
 */
const OVERLAP_S = 60
/** The relay's budget for the teams one watch names. */
const MAX_TEAMS = 128
/** Files named by one filter; a page linking more is watched by several filters in the same watch. */
const FILES_PER_FILTER = 100

/**
 * Keeps the files a page's links, rows and cards draw current: a change to one arrives on the tab's one connection and
 * that file is read again, as Peek's cards are (ANE-2). One watch, naming the files drawn and their teams, so a page's
 * thirty cards cost one subscription and a team's other changes never arrive. A file this reader cannot read, or a
 * thing with no team, is not followed.
 */
export function followFiles(
  fileOf: (key: string) => ForeignObject | null | undefined,
  /** When the file was last read, in ms: a page opened again draws what this tab read before, and hears what changed since. */
  readAt: (key: string) => number | undefined,
  /** Reads them again; `false` when the relay did not answer, so it is worth asking again. */
  reread: (keys: readonly string[]) => Promise<boolean>,
) {
  const heardFrom = (key: string) => Math.floor((readAt(key) ?? Date.now()) / 1000) - OVERLAP_S
  const drawn = new Map<string, number>()
  const changed = new Set<string>()
  const seen = new Set<string>()
  let watched = ''
  let watch: { stop: () => void } | undefined
  let settling: ReturnType<typeof setTimeout> | undefined
  let reading: ReturnType<typeof setTimeout> | undefined
  let lastRead = -Infinity

  const readChanged = (after = SETTLE_MS) => {
    reading ??= setTimeout(
      () => {
        reading = undefined
        lastRead = Date.now()
        const keys = [...changed].filter((key) => drawn.has(key))
        changed.clear()
        if (!keys.length) return
        void reread(keys).then((answered) => {
          if (answered) return
          for (const key of keys) changed.add(key)
          readChanged(RETRY_MS)
        })
      },
      // Never longer than the gap, also when the device's clock was set back.
      Math.max(after, Math.min(GAP_MS, lastRead + GAP_MS - Date.now())),
    )
  }

  const rewatch = () => {
    settling = undefined
    const files = [...drawn.keys()].flatMap((key) => {
      const file = fileOf(key)
      return file?.address && file.folder && !file.unreachable ? [{ key, address: file.address, folder: file.folder }] : []
    })
    const addresses = files.map((file) => file.address).sort()
    const teams = [...new Set(files.map((file) => file.folder))].sort().slice(0, MAX_TEAMS)
    const next = [...addresses, ...teams].join('\n')
    if (next === watched) return
    const client = relayClient()
    if (!client) return
    const last = watch
    watched = next
    const keyOf = new Map(files.map((file) => [file.address, file.key]))
    const ids = [...new Set(addresses.map((address) => address.split(':').slice(2).join(':')))]
    const filters = Array.from({ length: Math.ceil(ids.length / FILES_PER_FILTER) }, (_, n) => ({
      kinds: [CHANGE],
      '#O': ids.slice(n * FILES_PER_FILTER, (n + 1) * FILES_PER_FILTER),
      '#h': teams,
      since: Math.min(...files.map((file) => heardFrom(file.key))),
    }))
    watch = filters.length
      ? client.watch(filters, (event) => {
          const key = keyOf.get(event.tags.find((tag) => tag[0] === 'a')?.[1] ?? '')
          const field = event.tags.find((tag) => tag[0] === 'field')?.[1]
          if (!key || !field || field === TEXT_FIELD || seen.has(event.id) || event.created_at < heardFrom(key)) return
          seen.add(event.id)
          // Already in the file as it was read: this reader's own pick, or one the watch's overlap brings again.
          if (Object.values(fileOf(key)?.prevs ?? {}).includes(event.id)) return
          changed.add(key)
          readChanged()
        })
      : undefined
    // The new watch is out before the old one goes, so no change falls between them.
    last?.stop()
  }

  /** The files drawn, or what was read of them, may have changed: the watch follows, once things settle. */
  const settle = () => {
    settling ??= setTimeout(rewatch, SETTLE_MS)
  }

  return {
    settle,
    /** Read `keys` again, or every file drawn: what they were read with has changed (an app's manifest, ANE-4). */
    again(keys: readonly string[] = [...drawn.keys()]): void {
      for (const key of keys) changed.add(key)
      if (keys.length) readChanged()
    },
    /** Follow `keys` while something draws them. */
    follow(keys: readonly string[]): () => void {
      for (const key of keys) drawn.set(key, (drawn.get(key) ?? 0) + 1)
      if (keys.length) settle()
      return () => {
        for (const key of keys) {
          const left = (drawn.get(key) ?? 1) - 1
          if (left > 0) drawn.set(key, left)
          else drawn.delete(key)
        }
        if (keys.length) settle()
      }
    },
  }
}

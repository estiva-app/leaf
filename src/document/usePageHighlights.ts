import { useEffect, useMemo, useState } from 'react'
import { highlightsMarkedFromFilter } from '@estiva-app/protocol'
import { relayClient } from '../relay/client'
import { fromCopy, useCopiedHere } from '../relay/copyReads'
import { dOf } from '../route'
import { readPageHighlights, type PageHighlight } from './pageHighlights'

const CHANGE = 1851

/**
 * The highlights marked from the page at `address`, kept current: read once when the page opens, and again when a
 * highlight is marked from it or one of them changes (a passage added, its word, its title, a delete), heard on the
 * tab's one connection. By `#o` and `#O`, never by team: a highlight may be filed in another team than its page.
 * Until the relay has answered they are the copy's on this device (LEAFO-6).
 */
export function usePageHighlights(address: string | undefined): PageHighlight[] {
  const pageId = address ? dOf(address) : undefined
  // Kept with the page they were read for, so another page never shows this one's while its own are read.
  const [read, setRead] = useState<{ pageId: string; highlights: PageHighlight[] } | null>(null)
  const mine = read?.pageId === pageId ? read?.highlights : undefined
  const copy = useCopiedHere(mine ? undefined : pageId, () => readPageHighlights(pageId!, fromCopy.query))
  const highlights = useMemo(() => mine ?? copy ?? [], [mine, copy])
  const [reads, setReads] = useState(0)
  useEffect(() => {
    if (!pageId) return
    let live = true
    void readPageHighlights(pageId)
      .then((found) => {
        if (live) setRead({ pageId, highlights: found })
      })
      // Nothing drawn is the page as it was before highlights: the text is all there. The next change heard reads again.
      .catch((error: unknown) => console.debug('[highlights] read failed', error))
    return () => {
      live = false
    }
  }, [pageId, reads])
  // The highlights' ids: their changes are heard by them.
  const ids = useMemo(() => highlights.map((h) => dOf(h.address)).sort().join(' '), [highlights])
  // What was heard on this page, kept while the watch is opened again for a new highlight: its minute back replays it.
  const seen = useMemo(() => (pageId ? new Set<string>() : undefined), [pageId])
  useEffect(() => {
    const client = relayClient()
    if (!pageId || !client || !seen) return
    // From a minute back, not from now: a change made while the read above was on its way, or while this watch was
    // being opened again for a new highlight, is heard rather than lost. What it hears twice only reads again.
    const since = Math.floor(Date.now() / 1000) - 60
    const filters: Record<string, unknown>[] = [{ ...highlightsMarkedFromFilter([pageId]), since }]
    const all = ids ? ids.split(' ') : []
    // At most 100 values to a filter, as the relay takes them.
    for (let i = 0; i < all.length; i += 100) filters.push({ kinds: [CHANGE], '#O': all.slice(i, i + 100), since })
    let timer: ReturnType<typeof setTimeout> | undefined
    const watch = client.watch(filters, (event) => {
      if (seen.has(event.id)) return
      seen.add(event.id)
      // A few arriving together are read once.
      clearTimeout(timer)
      timer = setTimeout(() => setReads((n) => n + 1), 250)
    })
    return () => {
      clearTimeout(timer)
      watch.stop()
    }
  }, [pageId, ids, seen])
  return highlights
}

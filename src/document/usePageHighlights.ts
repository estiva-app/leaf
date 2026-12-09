import { useEffect, useMemo, useState } from 'react'
import { highlightsMarkedFromFilter } from '@estiva-app/protocol'
import { relayClient } from '../relay/client'
import { dOf } from '../route'
import { readPageHighlights, type PageHighlight } from './pageHighlights'

const CHANGE = 1851

/**
 * The highlights marked from the page at `address`, kept current: read once when the page opens, and again when a
 * highlight is marked from it or one of them changes (a passage added, its word, its title, a delete), heard on the
 * tab's one connection. By `#o` and `#O`, never by team: a highlight may be filed in another team than its page.
 */
export function usePageHighlights(address: string | undefined): PageHighlight[] {
  const pageId = address ? dOf(address) : undefined
  // Kept with the page they were read for, so another page never shows this one's while its own are read.
  const [read, setRead] = useState<{ pageId: string; highlights: PageHighlight[] } | null>(null)
  const highlights = useMemo(() => (read && read.pageId === pageId ? read.highlights : []), [read, pageId])
  const [reads, setReads] = useState(0)
  useEffect(() => {
    if (!pageId) return
    let live = true
    void readPageHighlights(pageId)
      .then((found) => {
        if (live) setRead({ pageId, highlights: found })
      })
      // Nothing drawn is the page as it was before highlights: the text is all there.
      .catch(() => {})
    return () => {
      live = false
    }
  }, [pageId, reads])
  // The highlights' ids: their changes are heard by them.
  const ids = useMemo(() => highlights.map((h) => dOf(h.address)).sort().join(' '), [highlights])
  useEffect(() => {
    const client = relayClient()
    if (!pageId || !client) return
    // Only what arrives from now: what came before is in the read above.
    const since = Math.floor(Date.now() / 1000)
    const filters: Record<string, unknown>[] = [{ ...highlightsMarkedFromFilter([pageId]), since }]
    if (ids) filters.push({ kinds: [CHANGE], '#O': ids.split(' '), since })
    let timer: ReturnType<typeof setTimeout> | undefined
    const seen = new Set<string>()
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
  }, [pageId, ids])
  return highlights
}

import { useEffect, useState, type ReactNode } from 'react'
import { highlightSourceOf } from '@estiva-app/protocol'
import { HIGHLIGHT_HASH } from '../document/useHighlightsBeside'
import { query } from '../relay/bridge'
import { documentPath, replace } from '../route'

/** A document's kind: the pages a highlight opened here can be shown on. */
const DOCUMENT = 30842

/**
 * A highlight opened in Leaf by its link or from search: one marked from a Leaf page opens on that page, beside it,
 * where its words are (`#highlight-<d>`). Any other is shown as `fallback`, the file as Leaf shows another app's.
 */
export function HighlightOnItsPage({ address, fallback }: { address: string; fallback: ReactNode }) {
  const [settled, setSettled] = useState(false)
  useEffect(() => {
    let live = true
    const [, author, ...rest] = address.split(':')
    const d = rest.join(':')
    void (async () => {
      const [root] = await query([{ kinds: [30852], authors: [author!], '#d': [d], limit: 1 }]).catch(() => [])
      const page = root ? highlightSourceOf(root)?.file : undefined
      const found = page ? (await query([{ kinds: [DOCUMENT], '#d': [page], limit: 1 }]).catch(() => []))[0] : undefined
      if (!live) return
      if (page && found) replace(`${documentPath(page)}${HIGHLIGHT_HASH}${d}`)
      else setSettled(true)
    })()
    return () => {
      live = false
    }
  }, [address])
  return settled ? <>{fallback}</> : null
}

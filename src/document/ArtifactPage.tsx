import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { IconCodeOff } from '@tabler/icons-react'
import { Card } from '@estiva-app/ui'
import { htmlNodesFromDom, sanitizeHtml, serializeHtml } from '@estiva-app/protocol'

/*
  An Artifact's page drawn in Leaf (TYPES.md `osnova.artifact`; the approved prototype on concept/artifacts). Its stored
  HTML is rebuilt from the allowlist (SPEC §13.7, the same sanitizeHtml the save ran) into an area of its own, a shadow
  root, so its styles stay its own and Leaf's stay Leaf's; nothing in it runs and nothing outside the page loads.
  `:root`, `html` and `body` in its styles are mapped onto the area's wrapper. It draws in Leaf's scheme, light, never
  the device's: Leaf has no dark theme yet (Miky, 16 Dec, at kickoff).
*/

/** The scheme Leaf draws in. Leaf has no dark theme, so a page never follows the device into dark. */
const LEAF_SCHEME = 'light'

/**
 * The page's own stylesheet, pointed at the area and drawn in Leaf's scheme: what it said of the whole page it says of
 * the wrapper, and a rule for the device's dark mode never applies (a rule for light mode always does).
 */
function inTheArea(css: string): string {
  return css
    .replace(/(^|[\s,{}>+~(])(:root|html|body)(?=[\s,{.:#[>+~)]|$)/g, '$1.estiva-root')
    .replace(/\(\s*prefers-color-scheme\s*:\s*dark\s*\)/gi, '(max-width: -1px)')
    .replace(/\(\s*prefers-color-scheme\s*:\s*light\s*\)/gi, '(min-width: 0px)')
}

/** The reader's own rules: the area, wide parts scrolling inside their block, and Leaf's scheme for `light-dark()`. */
const READER_BEFORE = ':host{display:block}.estiva-root{display:flow-root;border-radius:8px;overflow:hidden}[data-lost]{display:block}'
const READER_AFTER =
  `.estiva-root{color-scheme:${LEAF_SCHEME} !important}` +
  '.estiva-root table,.estiva-root pre{display:block;max-width:100%;overflow-x:auto}' +
  '.estiva-root img,.estiva-root svg,.estiva-root video{max-width:100%;height:auto}'

/** The page as the reader draws it: the stored html kept to the allowlist, Leaf's rules around it, and how many parts were lost. */
export function artifactMarkup(html: string): { markup: string; lost: number } {
  const parsed = document.createElement('template')
  parsed.innerHTML = html
  const kept = sanitizeHtml(htmlNodesFromDom(parsed.content.childNodes))
  const styles = kept.styles.map((css) => `<style>${inTheArea(css)}</style>`).join('')
  const markup = `<style>${READER_BEFORE}</style>${styles}<style>${READER_AFTER}</style><div class="estiva-root">${serializeHtml({ styles: [], nodes: kept.nodes })}</div>`
  const drawn = document.createElement('template')
  drawn.innerHTML = markup
  return { markup, lost: drawn.content.querySelectorAll('[data-lost]').length }
}

/** Puts the page in its area. A part the save could not keep gets a slot, so Leaf draws its line there in Leaf's look. */
function drawPage(area: ShadowRoot, markup: string) {
  area.innerHTML = markup
  area.querySelectorAll('[data-lost]').forEach((el, i) => {
    const slot = document.createElement('slot')
    slot.name = `lost-${i}`
    el.replaceChildren(slot)
  })
}

/** An Artifact's page, read-only, in its own look inside Leaf's reading column. */
export function ArtifactPage({ html }: { html: string }) {
  const host = useRef<HTMLDivElement>(null)
  const [area, setArea] = useState<ShadowRoot | null>(null)
  useLayoutEffect(() => {
    const el = host.current
    if (el) setArea(el.shadowRoot ?? el.attachShadow({ mode: 'open' }))
  }, [])
  // The page, rebuilt from the allowlist: never its own markup, and never run.
  const page = useMemo(() => artifactMarkup(html), [html])
  useLayoutEffect(() => {
    if (area) drawPage(area, page.markup)
  }, [area, page])
  return (
    <div ref={host} data-artifact>
      {Array.from({ length: page.lost }, (_, i) => (
        <div key={i} slot={`lost-${i}`}>
          <LostPart />
        </div>
      ))}
    </div>
  )
}

/** Where a part of the page needed a script and the save left it out: one quiet line in its place (Miky, 16 Dec). */
export function LostPart() {
  return (
    <Card fill="inset" className="my-3 flex items-center gap-3 px-3 py-2">
      <IconCodeOff size={16} stroke={1.5} className="shrink-0 text-text-muted" aria-hidden />
      <span className="text-body-2 text-text-muted">This part needed a script, so it wasn't kept.</span>
    </Card>
  )
}

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { IconCodeOff, IconMessage } from '@tabler/icons-react'
import { Card, Toolbar, ToolbarButton } from '@estiva-app/ui'
import { htmlBlockDocument, htmlNodesFromDom, sanitizeHtml, serializeHtml, type BlockDocument } from '@estiva-app/protocol'
import { anchorOfPart, anchorOfRange, pageBlocks, placeOnPage, rangeOfWords, type PageAnchor, type PageBlocks } from './artifactAnchor'

/*
  An Artifact's page drawn in Leaf (TYPES.md `osnova.artifact`; the approved prototype on concept/artifacts). Its stored
  HTML is rebuilt from the allowlist (SPEC §13.7, the same sanitizeHtml the save ran) into an area of its own, a shadow
  root, so its styles stay its own and Leaf's stay Leaf's; nothing in it runs and nothing outside the page loads.
  `:root`, `html` and `body` in its styles are mapped onto the area's wrapper. It draws in Leaf's scheme, light, never
  the device's: Leaf has no dark theme yet (Miky, 16 Dec, at kickoff).

  Comments are drawn over it in Leaf's look, from their block ids (fbf58b31, the approved stories 1, 3, 17–20): words
  selected bring up the strip a Leaf document gives, Point mode picks a whole part, and which part a comment is on shows
  on hover, the side and the page outlining each other; nothing is pinned on the page (Miky, 16 Dec).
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

/**
 * The reader's own rules: the area, wide parts scrolling inside their block, and Leaf's scheme for `light-dark()`.
 * The clip is on `:host`, which the page's own styles cannot name (the allowlist refuses it): `contain: paint` keeps
 * every part of the page, positioned or moved, inside its area, so it never draws over Leaf's bar or menus.
 */
const READER_BEFORE =
  ':host{display:block;position:relative;contain:paint;isolation:isolate;overflow:hidden}' +
  '.estiva-root{display:flow-root;border-radius:8px;overflow:hidden}[data-lost]{display:block}'
const READER_AFTER =
  `.estiva-root{color-scheme:${LEAF_SCHEME} !important}` +
  '.estiva-root table,.estiva-root pre{display:block;max-width:100%;overflow-x:auto}' +
  '.estiva-root img,.estiva-root svg,.estiva-root video{max-width:100%;height:auto}'

/** The page as the reader draws it, and its blocks as §13.7 reads them, where a comment is found. */
export interface ArtifactDrawn {
  styles: string[]
  body: string
  lost: number
  doc: BlockDocument
  blocks: PageBlocks
}

// The last page read, so the file page and its reader parse a large page once.
let lastRead: { html: string; page: ArtifactDrawn } | null = null

/** The page as the reader draws it: its stylesheets as text, its body kept to the allowlist, and how many parts were lost. */
export function artifactPage(html: string): ArtifactDrawn {
  if (lastRead?.html === html) return lastRead.page
  const parsed = document.createElement('template')
  parsed.innerHTML = html
  const kept = sanitizeHtml(htmlNodesFromDom(parsed.content.childNodes))
  // The body through the protocol's serializer, which escapes what it writes; the stylesheets never go through markup.
  const body = serializeHtml({ styles: [], nodes: kept.nodes })
  const drawn = document.createElement('template')
  drawn.innerHTML = body
  const doc = htmlBlockDocument(kept.nodes)
  const page = {
    styles: [READER_BEFORE, ...kept.styles.map(inTheArea), READER_AFTER],
    body,
    lost: drawn.content.querySelectorAll('[data-lost]').length,
    doc,
    blocks: pageBlocks(doc),
  }
  lastRead = { html, page }
  return page
}

/**
 * Puts the page in its area. Each stylesheet is a style element's text, never parsed as markup, so nothing written
 * inside one can close it and become a part. A part the save could not keep gets a slot, so Leaf draws its line there.
 */
function drawPage(area: ShadowRoot, page: { styles: string[]; body: string }) {
  const root = document.createElement('div')
  root.className = 'estiva-root'
  root.innerHTML = page.body
  area.replaceChildren(
    ...page.styles.map((css) => {
      const style = document.createElement('style')
      style.textContent = css
      return style
    }),
    root,
  )
  root.querySelectorAll('[data-lost]').forEach((el, i) => {
    const slot = document.createElement('slot')
    slot.name = `lost-${i}`
    el.replaceChildren(slot)
  })
}

/** A comment drawn on the page: its thread and what it is on. */
export interface PageComment extends PageAnchor {
  id: string
}

/** A box on the page, from the frame's top left. */
interface Box {
  top: number
  left: number
  width: number
  height: number
}

/** The block of the page with this id. */
function blockAt(area: ParentNode, id: string): Element | null {
  return area.querySelector(`[data-block="${CSS.escape(id)}"]`)
}

/** The one box around every box given. */
function around(boxes: readonly Box[]): Box | null {
  if (boxes.length === 0) return null
  const top = Math.min(...boxes.map((b) => b.top))
  const left = Math.min(...boxes.map((b) => b.left))
  const bottom = Math.max(...boxes.map((b) => b.top + b.height))
  const right = Math.max(...boxes.map((b) => b.left + b.width))
  return { top, left, width: right - left, height: bottom - top }
}

/**
 * The selection when it is on the page, as a live range over the page's own nodes. A selection inside a shadow root is
 * read with the root's own `getSelection` where the browser has it (Chromium), else with `getComposedRanges`.
 */
function selectedRange(area: ShadowRoot): Range | null {
  const own = (area as ShadowRoot & { getSelection?: () => Selection | null }).getSelection?.()
  if (own && own.rangeCount > 0 && !own.isCollapsed) {
    const range = own.getRangeAt(0)
    return area.contains(range.commonAncestorContainer) ? range : null
  }
  const picked = document.getSelection() as (Selection & { getComposedRanges?: (o: { shadowRoots: ShadowRoot[] }) => StaticRange[] }) | null
  if (picked?.getComposedRanges) {
    const composed = picked.getComposedRanges({ shadowRoots: [area] })[0]
    if (!composed || composed.collapsed) return null
    const range = document.createRange()
    range.setStart(composed.startContainer, composed.startOffset)
    range.setEnd(composed.endContainer, composed.endOffset)
    return area.contains(range.commonAncestorContainer) ? range : null
  }
  // An older browser with neither (Safari before 17, Firefox before 142) does not retarget the document's selection.
  if (!picked || picked.rangeCount === 0 || picked.isCollapsed) return null
  const range = picked.getRangeAt(0)
  return area.contains(range.commonAncestorContainer) ? range : null
}

/** An Artifact's page, read-only, in its own look inside Leaf's reading column, with its comments drawn over it. */
export function ArtifactPage({
  html,
  comments = [],
  lit = null,
  onHoverComment,
  onCommentOn,
  pointing = false,
  onPointingChange,
}: {
  html: string
  /** The open comments on its parts, washed as a Leaf document washes them. */
  comments?: readonly PageComment[]
  /** The blocks of the comment the side is on (its card under the pointer, or opened): outlined, and brought into view. */
  lit?: readonly string[] | null
  /** The comment whose part the pointer is over, so the side lights its card; null when it leaves. */
  onHoverComment?: (id: string | null) => void
  /** Comment on the words selected, or on a part picked in Point mode. Absent where nobody may comment. */
  onCommentOn?: (anchor: PageAnchor) => void
  /** Point mode: the part under the pointer is outlined, and a click (or a tap) picks it. */
  pointing?: boolean
  onPointingChange?: (on: boolean) => void
}) {
  const frame = useRef<HTMLDivElement>(null)
  const host = useRef<HTMLDivElement>(null)
  const [area, setArea] = useState<ShadowRoot | null>(null)
  useLayoutEffect(() => {
    const el = host.current
    if (el) setArea(el.shadowRoot ?? el.attachShadow({ mode: 'open' }))
  }, [])
  // The page, rebuilt from the allowlist: never its own markup, and never run.
  const page = useMemo(() => artifactPage(html), [html])
  useLayoutEffect(() => {
    if (area) drawPage(area, page)
  }, [area, page])

  // Each comment where it is now: on its words, or on its whole blocks; one whose words are gone is drawn nowhere.
  const placed = useMemo(
    () => comments.map((c) => ({ comment: c, at: placeOnPage(page.doc, page.blocks, c) })).filter(({ at }) => at && at.place.state !== 'detached'),
    [comments, page],
  )

  // The pointer over a commented part: its comment, lit in the side and outlined here.
  const [hovered, setHovered] = useState<string | null>(null)
  const hoveredBlocks = hovered ? placed.find(({ comment }) => comment.id === hovered)?.comment.blocks : undefined
  // The part outlined: the side's comment's, else the one under the pointer.
  const outlined = lit ?? hoveredBlocks ?? null

  // Measured once drawn (the layout effect above runs first), and again when the area changes size (a narrower window
  // wraps the page's lines) or the fonts land.
  const [boxes, setBoxes] = useState<{ washes: Box[]; lit: Box | null }>({ washes: [], lit: null })
  useEffect(() => {
    const el = frame.current
    if (!area || !el) return
    const measure = () => {
      const origin = el.getBoundingClientRect()
      const box = (r: DOMRect): Box => ({ top: r.top - origin.top, left: r.left - origin.left, width: r.width, height: r.height })
      const blockBoxes = (ids: readonly string[]) => ids.flatMap((id) => {
        const part = blockAt(area, id)
        return part ? [box(part.getBoundingClientRect())] : []
      })
      const washes = placed.flatMap(({ comment, at }) => {
        if (!at || at.place.state !== 'resolved') return []
        if (at.words) {
          const range = rangeOfWords(area, at.words)
          return range ? [...range.getClientRects()].map(box) : []
        }
        return blockBoxes(comment.blocks)
      })
      setBoxes({ washes, lit: outlined ? around(blockBoxes(outlined)) : null })
    }
    const next = requestAnimationFrame(measure)
    // Where there is no layout to watch (a test's DOM), the page is measured once.
    const seen = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    seen?.observe(el)
    // A wide table or block of code scrolls sideways in its own box: its washes follow it.
    area.addEventListener('scroll', measure, true)
    // The fonts may land after the page has gone: then nothing is measured.
    let here = true
    void document.fonts?.ready.then(() => here && measure())
    return () => {
      here = false
      cancelAnimationFrame(next)
      seen?.disconnect()
      area.removeEventListener('scroll', measure, true)
    }
  }, [area, page, placed, outlined])

  // A part the side lights is brought into view when it is off screen.
  const litFirst = lit?.[0]
  useEffect(() => {
    if (area && litFirst) blockAt(area, litFirst)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [area, litFirst])

  // The strip over a selection, as a Leaf document's: Comment (Mark as joins it with Claude's marks, 45633f3d).
  const [picked, setPicked] = useState<{ anchor: PageAnchor; top: number; left: number; part?: Box } | null>(null)
  useEffect(() => {
    if (!area || !onCommentOn) return
    const changed = () => {
      const range = selectedRange(area)
      const origin = frame.current?.getBoundingClientRect()
      const anchor = range && origin ? anchorOfRange(range, page.doc) : null
      setPicked((was) => {
        if (!range || !origin || !anchor) return was?.part ? was : null
        const at = range.getBoundingClientRect()
        return { anchor, top: at.top - origin.top - 44, left: at.left - origin.left + at.width / 2 }
      })
    }
    document.addEventListener('selectionchange', changed)
    return () => document.removeEventListener('selectionchange', changed)
  }, [area, page, onCommentOn])

  // Point mode: the innermost part under the pointer is outlined; a click picks it and brings up the same strip.
  const [hover, setHover] = useState<Box | null>(null)
  useEffect(() => {
    const el = frame.current
    const hostEl = host.current
    if (!area || !el || !hostEl) return
    const partAt = (e: Event) => (e.target instanceof Element ? e.target.closest('[data-block]') : null)
    const boxOf = (part: Element): Box => {
      const o = el.getBoundingClientRect()
      const r = part.getBoundingClientRect()
      return { top: r.top - o.top, left: r.left - o.left, width: r.width, height: r.height }
    }
    // Outside Point mode, a press on the page puts away a part picked before.
    const down = (e: Event) => {
      if (pointing) e.preventDefault()
      else setPicked((was) => (was?.part ? null : was))
    }
    area.addEventListener('pointerdown', down, true)
    if (!pointing || !onCommentOn) return () => area.removeEventListener('pointerdown', down, true)
    const move = (e: Event) => {
      const part = partAt(e)
      setHover(part ? boxOf(part) : null)
    }
    const leave = () => setHover(null)
    const click = (e: Event) => {
      const part = partAt(e)
      const anchor = part && anchorOfPart(part)
      if (!part || !anchor) return
      e.preventDefault()
      e.stopPropagation()
      const b = boxOf(part)
      setHover(null)
      setPicked({ anchor, top: b.top - 44, left: b.left + b.width / 2, part: b })
      onPointingChange?.(false)
    }
    area.addEventListener('pointermove', move)
    area.addEventListener('click', click, true)
    hostEl.addEventListener('pointerleave', leave)
    return () => {
      area.removeEventListener('pointerdown', down, true)
      area.removeEventListener('pointermove', move)
      area.removeEventListener('click', click, true)
      hostEl.removeEventListener('pointerleave', leave)
    }
  }, [area, pointing, onCommentOn, onPointingChange])

  // The pointer over a commented part outlines it and lights its comment in the side; the innermost part wins.
  useEffect(() => {
    const hostEl = host.current
    if (!area || !hostEl || pointing) return
    let was: string | null = null
    const over = (id: string | null) => {
      if (id === was) return
      was = id
      setHovered(id)
      onHoverComment?.(id)
    }
    const move = (e: Event) => {
      const target = e.target instanceof Element ? e.target : null
      let found: string | null = null
      let depth = -1
      for (const { comment } of placed) {
        const part = comment.blocks[0] ? blockAt(area, comment.blocks[0]) : null
        if (!part || !target || !part.contains(target)) continue
        let d = 0
        for (let p: Element | null = part; p; p = p.parentElement) d++
        if (d > depth) [found, depth] = [comment.id, d]
      }
      over(found)
    }
    const leave = () => over(null)
    area.addEventListener('pointermove', move)
    hostEl.addEventListener('pointerleave', leave)
    return () => {
      area.removeEventListener('pointermove', move)
      hostEl.removeEventListener('pointerleave', leave)
      if (was !== null) onHoverComment?.(null)
    }
  }, [area, pointing, placed, onHoverComment])
  const drawBox = (b: Box, className: string, key: string): ReactNode => (
    <div key={key} aria-hidden className={`pointer-events-none absolute ${className}`} style={{ top: b.top, left: b.left, width: b.width, height: b.height }} />
  )
  const outline = 'rounded-sm border-2 border-border-focus'
  const shownLit = boxes.lit

  return (
    <div ref={frame} className="relative" data-artifact-frame>
      <div ref={host} data-artifact className={pointing ? 'cursor-crosshair select-none' : undefined}>
        {Array.from({ length: page.lost }, (_, i) => (
          <div key={i} slot={`lost-${i}`}>
            <LostPart />
          </div>
        ))}
      </div>
      {boxes.washes.map((b, i) => drawBox(b, 'rounded-sm bg-warning-muted mix-blend-multiply', `wash-${i}`))}
      {shownLit && drawBox(shownLit, outline, 'lit')}
      {pointing && hover && drawBox(hover, outline, 'hover')}
      {picked?.part && drawBox(picked.part, outline, 'picked')}
      {picked && onCommentOn && (
        // Pressing the strip must not take the selection away before its button reads it.
        <div className="absolute z-10 -translate-x-1/2" style={{ top: Math.max(0, picked.top), left: picked.left }} onMouseDown={(e) => e.preventDefault()}>
          <Toolbar aria-label="Selection">
            <ToolbarButton
              tooltip="Comment"
              aria-label="Comment"
              onClick={() => {
                onCommentOn(picked.anchor)
                setPicked(null)
              }}
            >
              <IconMessage size={16} stroke={1.5} />
            </ToolbarButton>
          </Toolbar>
        </div>
      )}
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

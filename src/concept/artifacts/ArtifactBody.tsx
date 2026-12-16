import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { IconCodeOff, IconHighlight, IconMessage } from '@tabler/icons-react'
import { Card, Menu, Toolbar, ToolbarButton } from '@estiva-app/ui'
import { htmlNodesFromDom, sanitizeHtml, serializeHtml, type Quote } from '@estiva-app/protocol'
import { MarkWordRows } from '../../document/MarkAs'
import { One, Several } from '../../document/PageHighlights'
import type { HighlightWord, PageHighlight } from '../../document/pageHighlights'

/*
  Concept (CLAUD-1): an Artifact's page drawn in Leaf. Its stored HTML is rebuilt from the allowlist (SPEC §13.7, the
  same sanitizeHtml the save ran) into an area of its own, a shadow root, so its styles stay its own and Leaf's stay
  Leaf's; nothing in it runs. `:root`, `html` and `body` in its styles are mapped onto the area's wrapper (CLAUD-2's
  note: otherwise dark mode misrenders). Marks and comments are drawn over it, in Leaf's look, from their block ids.
*/

/** A run of blocks to draw over, with the words in it when only words were marked. */
export interface Passage {
  blocks: readonly string[]
  quote?: Quote
  /** A part pointed at, not words: its first words, for a mark's title. */
  label?: string
}

/** A comment's place on the page, for the column: on its words, on whole blocks, words gone, or blocks gone. */
export type ArtifactPlace = { state: 'resolved'; from: number; to: number; words: boolean } | { state: 'reworded'; from: number; to: number } | { state: 'detached' }

/** What a selection on the page is: its blocks, and its words when it is less than whole blocks. */
export interface ArtifactSelection {
  blocks: string[]
  quote?: Quote
  /** A part pointed at, not words: its first words, for a mark's title. */
  label?: string
}

/** Each word's edge colour, as a Leaf document draws a mark's edge (the kit's passage tones). */
const EDGE: Record<string, string> = {
  insight: 'bg-warning-default',
  question: 'bg-warning-default',
  decision: 'bg-info-default',
  update: 'bg-info-default',
  concern: 'bg-error-default',
  blocker: 'bg-error-default',
  todo: 'bg-success-default',
  highlight: 'bg-border-strong',
}

/** The page's own stylesheet, pointed at the area: what it said of the whole page it says of the wrapper. */
function onTheArea(css: string): string {
  return css.replace(/(^|[\s,{}>+~(])(:root|html|body)(?=[\s,{.:#[>+~)]|$)/g, '$1.estiva-root')
}

/** The reader's own rules: the area, wide parts scrolling inside their block, and the scheme Leaf draws in. */
function readerRules(scheme: 'light' | 'dark', tint: boolean): { before: string; after: string } {
  return {
    before: ':host{display:block}.estiva-root{display:flow-root;border-radius:8px;overflow:hidden}[data-lost]{display:block}',
    after:
      `.estiva-root{color-scheme:${scheme} !important}` +
      '.estiva-root table,.estiva-root pre{display:block;max-width:100%;overflow-x:auto}' +
      '.estiva-root img,.estiva-root svg,.estiva-root video{max-width:100%;height:auto}' +
      // The lean Katerina is asked about: Leaf's text and background on the page's ground; the page keeps the rest.
      (tint ? '.estiva-root{background:var(--bg-surface) !important;color:var(--text-primary) !important}' : ''),
  }
}

/** The words `words` in a block, as a range over its text nodes; null when the block no longer holds them. */
function wordsRange(block: Element, words: string): Range | null {
  const walker = block.ownerDocument.createTreeWalker(block, NodeFilter.SHOW_TEXT)
  const nodes: Text[] = []
  let text = ''
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    nodes.push(n as Text)
    text += (n as Text).data
  }
  const at = text.indexOf(words)
  if (at < 0) return null
  const range = block.ownerDocument.createRange()
  let seen = 0
  let started = false
  for (const node of nodes) {
    const end = seen + node.data.length
    if (!started && at < end) {
      range.setStart(node, at - seen)
      started = true
    }
    if (started && at + words.length <= end) {
      range.setEnd(node, at + words.length - seen)
      return range
    }
    seen = end
  }
  return null
}

/** A box on the page, from the area's top left. */
interface Box {
  top: number
  left: number
  width: number
  height: number
}

/** Where a passage is drawn: the boxes of its words (or its blocks), and its first block's box for the edge and margin. */
interface Drawn {
  words: Box[]
  block: Box | null
}

/** The page as the reader draws it: the stored html kept to the allowlist, Leaf's rules around it, and how many parts were lost. */
function pageMarkup(html: string, scheme: 'light' | 'dark', tint: boolean): { markup: string; lost: number } {
  const parsed = document.createElement('template')
  parsed.innerHTML = html
  const kept = sanitizeHtml(htmlNodesFromDom(parsed.content.childNodes))
  const rules = readerRules(scheme, tint)
  const styles = kept.styles.map((css) => `<style>${onTheArea(css)}</style>`).join('')
  const markup = `<style>${rules.before}</style>${styles}<style>${rules.after}</style><div class="estiva-root">${serializeHtml({ styles: [], nodes: kept.nodes })}</div>`
  const drawn = document.createElement('template')
  drawn.innerHTML = markup
  return { markup, lost: drawn.content.querySelectorAll('[data-lost]').length }
}

/** A signal's first passage on the page, as blocks: the part a hover on its button outlines. */
function firstPassage(signal: PageHighlight): Passage | null {
  const p = signal.passages.find((x) => !('comment' in x))
  return p && 'blocks' in p ? { blocks: p.blocks } : null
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

/** Every mark's and comment's place on the drawn page, measured from the area's top left. */
interface Measured {
  marks: { signal: PageHighlight; drawn: Drawn | null }[]
  washes: (Drawn | null)[]
  /** The part a hover links to (A): outlined on the page. */
  lit: Drawn | null
}

/** Where each signal's passages and each comment's passage sit on the drawn page. */
function measureAll(area: ShadowRoot, frame: HTMLElement, signals: readonly PageHighlight[], comments: readonly Passage[], lit: Passage | null): Measured {
  const origin = frame.getBoundingClientRect()
  const box = (r: DOMRect): Box => ({ top: r.top - origin.top, left: r.left - origin.left, width: r.width, height: r.height })
  const measure = (passage: Passage): Drawn | null => {
    const els = passage.blocks.map((b) => area.querySelector(`[data-block="${CSS.escape(b)}"]`)).filter((el): el is Element => !!el)
    if (els.length === 0) return null
    const first = els[0]!
    const range = passage.quote ? wordsRange(first, passage.quote.start) : null
    if (passage.quote && !range) return null
    const words = range ? [...range.getClientRects()].map(box) : els.map((el) => box(el.getBoundingClientRect()))
    return { words, block: box(first.getBoundingClientRect()) }
  }
  return {
    marks: signals.flatMap((s) => s.passages.flatMap((p) => ('comment' in p ? [] : [{ signal: s, drawn: measure(p) }]))),
    washes: comments.map(measure),
    lit: lit ? measure({ blocks: lit.blocks }) : null,
  }
}

/** Every block of the page, in the page's order, innermost last: the ids a comment's place is counted in. */
function blockOrder(root: ShadowRoot): string[] {
  return [...root.querySelectorAll('[data-block]')].map((el) => el.getAttribute('data-block') ?? '')
}

/** Where a comment is now, from the page as drawn (§13.6's states, counted in blocks rather than positions). */
export function placeOnPage(root: ShadowRoot | null, passage: Passage): ArtifactPlace | null {
  if (!root) return null
  const order = blockOrder(root)
  const at = passage.blocks.map((b) => order.indexOf(b)).filter((i) => i >= 0)
  if (at.length === 0) return { state: 'detached' }
  const from = Math.min(...at)
  const to = Math.max(...at) + 1
  if (!passage.quote) return { state: 'resolved', from, to, words: false }
  const first = root.querySelector(`[data-block="${CSS.escape(passage.blocks[0] ?? '')}"]`)
  return first && wordsRange(first, passage.quote.start) ? { state: 'resolved', from, to, words: true } : { state: 'reworded', from, to }
}

/** The selection's blocks and words, when it is on the page. */
function selectionOn(root: ShadowRoot): { selection: ArtifactSelection; box: DOMRect } | null {
  const picked = (root as ShadowRoot & { getSelection?: () => Selection | null }).getSelection?.() ?? document.getSelection()
  if (!picked || picked.rangeCount === 0 || picked.isCollapsed) return null
  const range = picked.getRangeAt(0)
  if (!root.contains(range.commonAncestorContainer)) return null
  // The innermost blocks it touches, in order.
  const blocks = [...root.querySelectorAll('[data-block]')].filter((el) => range.intersectsNode(el) && !el.querySelector('[data-block]')).map((el) => el.getAttribute('data-block') ?? '')
  if (blocks.length === 0) return null
  const words = picked.toString().trim()
  const only = blocks.length === 1 ? root.querySelector(`[data-block="${CSS.escape(blocks[0]!)}"]`) : null
  const whole = only ? (only.textContent ?? '').trim() === words : blocks.length > 1
  return { selection: { blocks, ...(whole || !words ? {} : { quote: { start: words } }) }, box: range.getBoundingClientRect() }
}

/**
 * An Artifact's page in Leaf (concept): the stored page drawn in its own area, read-only, its marks and comments over
 * it, and the strip a Leaf document offers on a selection: Comment, and Mark as.
 */
export function ArtifactBody({
  html,
  scheme = 'light',
  tint = false,
  signals,
  unopened,
  comments,
  onOpenSignal,
  onCommentOn,
  onMarkAs,
  onRoot,
  pointing = false,
  markers,
  lit = null,
  onHoverComment,
  onPointingChange,
}: {
  html: string
  /** The scheme Leaf draws in: the page's own `light-dark()` colours follow it. */
  scheme?: 'light' | 'dark'
  /** Leaf's text and background on the page's ground (the dark-mode question for Katerina). */
  tint?: boolean
  signals: readonly PageHighlight[]
  /** Claude's marks the reader has not opened: drawn faint, as an agent's mark on a Leaf document is. */
  unopened: ReadonlySet<string>
  /** The comments' passages, washed as a Leaf document washes them. */
  comments: readonly Passage[]
  onOpenSignal: (signal: PageHighlight) => void
  onCommentOn?: (selection: ArtifactSelection) => void
  onMarkAs?: (selection: ArtifactSelection, word: HighlightWord | null) => void
  /** The page's area once drawn: where a comment's place is read. */
  onRoot?: (root: ShadowRoot) => void
  /** Point mode: the part under the pointer is outlined, and a click picks it as words would be. */
  pointing?: boolean
  /** How a mark or comment on a part says which part (Miky, 16 Dec, to compare): linked on hover, or a pin on the part. */
  markers?: 'hover' | 'pins'
  /** A passage the side is hovering (A): its part is outlined. */
  lit?: Passage | null
  /** The comment whose part the pointer is over (A), by its place in `comments`. */
  onHoverComment?: (index: number | null) => void
  onPointingChange?: (on: boolean) => void
}) {
  const host = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLDivElement>(null)
  const [root, setRoot] = useState<ShadowRoot | null>(null)
  const [drawn, setDrawn] = useState<Measured>({ marks: [], washes: [], lit: null })
  // A: what a hover links. The side's hover, else a margin button's, else the part under the pointer.
  const [litHere, setLitHere] = useState<Passage | null>(null)
  const shownLit = markers === 'hover' ? (lit ?? litHere) : null

  useLayoutEffect(() => {
    const el = host.current
    if (!el) return
    setRoot(el.shadowRoot ?? el.attachShadow({ mode: 'open' }))
  }, [])

  // The page, rebuilt from the allowlist: never its own markup, and never run.
  const page = useMemo(() => pageMarkup(html, scheme, tint), [html, scheme, tint])

  useLayoutEffect(() => {
    const area = host.current?.shadowRoot
    if (!root || !area) return
    drawPage(area, page.markup)
    onRoot?.(area)
  }, [root, page, onRoot])

  // Measured once drawn, and again when the area changes size (a narrower window wraps the page's lines) or the fonts land.
  useEffect(() => {
    const el = frame.current
    const area = host.current?.shadowRoot
    if (!root || !el || !area) return
    const remeasure = () => setDrawn(measureAll(area, el, signals, comments, shownLit))
    const next = requestAnimationFrame(remeasure)
    const seen = new ResizeObserver(remeasure)
    seen.observe(el)
    void document.fonts?.ready.then(remeasure)
    return () => {
      cancelAnimationFrame(next)
      seen.disconnect()
    }
  }, [root, page, signals, comments, shownLit])

  const { marks, washes } = drawn
  const lost = page.lost

  // The margin: one button where a mark starts, or the count where several do, as on a Leaf document.
  const margin = useMemo(() => {
    const at = new Map<number, { top: number; here: PageHighlight[] }>()
    for (const { signal, drawn } of marks) {
      if (!drawn?.block) continue
      const top = Math.round(drawn.block.top)
      const row = at.get(top) ?? { top, here: [] }
      if (!row.here.includes(signal)) row.here.push(signal)
      at.set(top, row)
    }
    return [...at.values()]
  }, [marks])

  // The strip over a selection, as a Leaf document's: Comment, then Mark as.
  const [picked, setPicked] = useState<{ selection: ArtifactSelection; top: number; left: number; part?: Box } | null>(null)
  useEffect(() => {
    if (!root || (!onCommentOn && !onMarkAs)) return
    const changed = () => {
      const now = selectionOn(root)
      const origin = frame.current?.getBoundingClientRect()
      if (!now || !origin) return setPicked(null)
      setPicked({ selection: now.selection, top: now.box.top - origin.top - 44, left: now.box.left - origin.left + now.box.width / 2 })
    }
    document.addEventListener('selectionchange', changed)
    return () => document.removeEventListener('selectionchange', changed)
  }, [root, onCommentOn, onMarkAs])

  // Point mode: the innermost part under the pointer is outlined; a click picks it and brings up the same strip.
  const [hover, setHover] = useState<Box | null>(null)
  useEffect(() => {
    const area = host.current?.shadowRoot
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
    if (!pointing) return () => area.removeEventListener('pointerdown', down, true)
    const move = (e: Event) => {
      const part = partAt(e)
      setHover(part ? boxOf(part) : null)
    }
    const leave = () => setHover(null)
    const click = (e: Event) => {
      const part = partAt(e)
      if (!part) return
      e.preventDefault()
      e.stopPropagation()
      const b = boxOf(part)
      const label = (part.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 80)
      setPicked({ selection: { blocks: [part.getAttribute('data-block') ?? ''], label }, top: b.top - 44, left: b.left + b.width / 2, part: b })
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
  }, [root, pointing, onPointingChange])

  // A: a part the side lights is brought into view when it is off screen.
  useEffect(() => {
    const area = host.current?.shadowRoot
    const first = lit?.blocks[0]
    if (!root || !area || !first || markers !== 'hover') return
    area.querySelector(`[data-block="${CSS.escape(first)}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [root, lit, markers])

  // A: the pointer over a commented part outlines it and lights its comment in the side.
  useEffect(() => {
    const area = host.current?.shadowRoot
    const hostEl = host.current
    if (!root || !area || !hostEl || markers !== 'hover' || pointing) return
    let was: number | null = null
    const over = (index: number | null) => {
      if (index === was) return
      was = index
      setLitHere(index === null ? null : comments[index] ?? null)
      onHoverComment?.(index)
    }
    const move = (e: Event) => {
      const target = e.target instanceof Element ? e.target : null
      let found: number | null = null
      let depth = -1
      comments.forEach((c, i) => {
        const el = c.blocks[0] ? area.querySelector(`[data-block="${CSS.escape(c.blocks[0])}"]`) : null
        if (!el || !target || !el.contains(target)) return
        // The innermost commented part wins, so a card's comment beats the section around it.
        let d = 0
        for (let p: Element | null = el; p; p = p.parentElement) d++
        if (d > depth) [found, depth] = [i, d]
      })
      over(found)
    }
    const leave = () => over(null)
    area.addEventListener('pointermove', move)
    hostEl.addEventListener('pointerleave', leave)
    return () => {
      area.removeEventListener('pointermove', move)
      hostEl.removeEventListener('pointerleave', leave)
    }
  }, [root, markers, pointing, comments, onHoverComment])

  const drawBox = (b: Box, className: string, key: string): ReactNode => (
    <div key={key} aria-hidden className={`pointer-events-none absolute ${className}`} style={{ top: b.top, left: b.left, width: b.width, height: b.height }} />
  )
  const blend = scheme === 'light' ? 'mix-blend-multiply' : 'opacity-40'

  return (
    <div ref={frame} className="relative" data-artifact>
      <div ref={host} className={pointing ? 'cursor-crosshair select-none' : undefined}>
        {Array.from({ length: lost }, (_, i) => (
          <div key={i} slot={`lost-${i}`}>
            <LostPart />
          </div>
        ))}
      </div>
      {washes.map((w, i) => w && w.words.map((b, j) => drawBox(b, `rounded-sm bg-warning-muted ${blend}`, `c${i}-${j}`)))}
      {marks.map(({ signal, drawn }, i) => {
        if (!drawn) return null
        const faint = unopened.has(signal.address)
        return (
          <div key={`${signal.address}-${i}`}>
            {/* An agent's mark not yet opened: a dotted line under its words, no wash; opened: the wash. */}
            {drawn.words.map((b, j) => drawBox(b, faint ? 'border-b border-dotted border-border-strong' : `rounded-sm bg-warning-muted ${blend}`, `w${j}`))}
            {markers !== 'pins' && drawn.block && drawBox({ top: drawn.block.top, left: -12, width: 2, height: drawn.block.height }, `rounded-full ${EDGE[signal.word ?? 'highlight']} ${faint ? 'opacity-50' : ''}`, 'edge')}
          </div>
        )
      })}
      {markers !== 'pins' &&
        margin.map(({ top, here }) => (
          // A: a margin button's hover outlines the part its first mark is on.
          <div
            key={top}
            className="absolute left-full ml-2"
            style={{ top }}
            onPointerEnter={markers === 'hover' ? () => setLitHere(firstPassage(here[0]!)) : undefined}
            onPointerLeave={markers === 'hover' ? () => setLitHere(null) : undefined}
          >
            {here.length === 1 ? <One highlight={here[0]!} faint={unopened.has(here[0]!.address)} onOpen={onOpenSignal} /> : <Several highlights={here} onOpen={onOpenSignal} />}
          </div>
        ))}
      {/* B: each mark and comment pinned to its part's top right corner, in place of the margin and the edges. */}
      {markers === 'pins' && (
        <>
          {washes.map(
            (w, i) =>
              w?.block && (
                <div key={`pc${i}`} aria-hidden className="absolute -translate-y-1/2 translate-x-1/2" style={{ top: w.block.top, left: w.block.left + w.block.width }}>
                  <div className="flex size-6 items-center justify-center rounded-full border border-border-default bg-bg-elevated text-text-secondary shadow-sm">
                    <IconMessage size={14} stroke={1.5} />
                  </div>
                </div>
              ),
          )}
          {marks.map(
            ({ signal, drawn }, i) =>
              drawn?.block && (
                <div key={`pm${i}`} className="absolute -translate-y-1/2 translate-x-1/2" style={{ top: drawn.block.top, left: drawn.block.left + drawn.block.width - 28 }}>
                  <div className="rounded-full border border-border-default bg-bg-elevated shadow-sm">
                    <One highlight={signal} faint={unopened.has(signal.address)} onOpen={onOpenSignal} />
                  </div>
                </div>
              ),
          )}
        </>
      )}
      {drawn.lit?.block && drawBox(drawn.lit.block, 'rounded-sm border-2 border-border-focus', 'lit')}
      {pointing && hover && drawBox(hover, 'rounded-sm border-2 border-border-focus', 'hover')}
      {picked?.part && drawBox(picked.part, 'rounded-sm border-2 border-border-focus', 'picked')}
      {picked && (
        // Pressing the strip must not take the selection away before its button reads it.
        <div className="absolute z-10 -translate-x-1/2" style={{ top: Math.max(0, picked.top), left: picked.left }} onMouseDown={(e) => e.preventDefault()}>
          <Toolbar aria-label="Selection">
            {onCommentOn && (
              <ToolbarButton tooltip="Comment" aria-label="Comment" onClick={() => {
                onCommentOn(picked.selection)
                if (picked.part) setPicked(null)
              }}>
                <IconMessage size={16} stroke={1.5} />
              </ToolbarButton>
            )}
            {onMarkAs && (
              <Menu
                className="w-56"
                trigger={
                  <ToolbarButton tooltip="Mark as" aria-label="Mark as">
                    <IconHighlight size={16} stroke={1.5} />
                  </ToolbarButton>
                }
              >
                <MarkWordRows
                  onPick={(word) => {
                    onMarkAs(picked.selection, word)
                    if (picked.part) setPicked(null)
                  }}
                />
              </Menu>
            )}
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

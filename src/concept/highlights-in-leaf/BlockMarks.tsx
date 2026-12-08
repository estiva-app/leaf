/**
 * CONCEPT — a marked block's label in Leaf's page margin as a real button (Katerina, 29 Nov, point 1: "make sure the
 * icon is 16px and maybe use icon button components instead"): the kit's IconButton, 24px square around its word's
 * icon at 16px in the word's colour, its own tooltip saying the word (Miky, 18 Nov: hover says "Insight"); a press
 * opens the item beside the page, and nothing else on the block does. Never merged.
 *
 * The editor draws its blocks itself and keeps their DOM as its own, so the buttons stand in a layer beside the
 * editor, not inside a block: each level with its block's first line, 8px past its right edge, where Jan's CSS label
 * stood. The layer scrolls with the page, so it is measured again only when the page's blocks change size or move.
 * Jan's faint wash and right edge stay the CSS they were (`blockLineCss`, shared with Peek and Ship), without its
 * drawn label; a block changed since your last visit keeps its grey edge, and a grey icon in the button's place.
 */
import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { IconPencil } from '@tabler/icons-react'
import { Button, IconButton, Menu, MenuItem, WithTooltip } from '@estiva-app/ui'
import { blockLineCss, wordIcon, wordTone, type MarkWord } from './MarkAs'

/** The wash and edge on each marked block, and "Changed" on a changed one: the shared CSS, its drawn label taken off. */
export function blockWashCss(marks: Record<string, MarkWord>, changed: string[] = []): string {
  const noLabel = [...Object.keys(marks), ...changed].map((id) => `[data-block-id="${id}"]::after{content:none}`)
  return [blockLineCss(marks, changed, 'gutter'), ...noLabel].join('\n')
}

/** Where each marked block's button stands, in the layer's own coordinates; `word` absent for a changed block. */
type Spot = { id: string; word?: MarkWord; top: number; left: number }

/** The buttons beside the marked blocks of the editor inside `root`. */
export function BlockMarkButtons({ root, marks, titles = {}, changed = [], waiting = [], onOpen }: { root: RefObject<HTMLElement | null>; marks: Record<string, MarkWord>; titles?: Record<string, string>; changed?: string[]; waiting?: string[]; onOpen: (id: string) => void }) {
  const [host, setHost] = useState<HTMLElement | null>(null)
  const [spots, setSpots] = useState<Spot[]>([])
  const key = JSON.stringify([marks, changed.filter((id) => !marks[id])])
  // The body's editor, the one holding the blocks (the title is an editor of its own); once the page has drawn it.
  const editorAt = useRef<HTMLElement | null>(null)
  const [found, setFound] = useState(0)
  useLayoutEffect(() => {
    const find = () => root.current?.querySelector('[data-block-id]')?.closest<HTMLElement>('.ProseMirror') ?? null
    const take = (el: HTMLElement) => {
      editorAt.current = el
      setFound((n) => n + 1)
    }
    const now = find()
    if (now) return take(now)
    const page = root.current
    if (!page) return
    const wait = new MutationObserver(() => {
      const later = find()
      if (!later) return
      wait.disconnect()
      take(later)
    })
    wait.observe(page, { childList: true, subtree: true })
    return () => wait.disconnect()
  }, [root])
  useLayoutEffect(() => {
    const editor = editorAt.current
    const holder = editor?.parentElement
    if (!editor || !holder) return
    // The layer sits in the editor's own box, after the editor and outside its DOM, so it scrolls with the page; the
    // buttons are placed from where the layer itself stands.
    const layer = document.createElement('div')
    Object.assign(layer.style, { position: 'absolute', width: '0', height: '0', zIndex: '1' })
    holder.appendChild(layer)
    setHost(layer)
    const measure = () => {
      const at = layer.getBoundingClientRect()
      setSpots(
        [...Object.entries((JSON.parse(key) as [Record<string, MarkWord>, string[]])[0]), ...(JSON.parse(key) as [Record<string, MarkWord>, string[]])[1].map((id) => [id, undefined] as const)].flatMap(([id, word]) => {
          // A second highlight in one block is keyed `block#1` and stands 28px further out (highlights-in-leaf).
          const [blockId, nth = '0'] = id.split('#')
          const block = editor.querySelector<HTMLElement>(`[data-block-id="${blockId}"]`)
          if (!block) return []
          const r = block.getBoundingClientRect()
          // Level with the first line: the 24px button's middle on the first line's middle, measured: 10px down.
          return [{ id, word, top: r.top - at.top - 2, left: r.right - at.left + 8 + 28 * Number(nth) }]
        }),
      )
    }
    measure()
    let frame = 0
    const soon = () => (cancelAnimationFrame(frame), (frame = requestAnimationFrame(measure)))
    const sizes = new ResizeObserver(soon)
    sizes.observe(editor)
    const edits = new MutationObserver(soon)
    edits.observe(editor, { childList: true, subtree: true, characterData: true })
    return () => (sizes.disconnect(), edits.disconnect(), cancelAnimationFrame(frame), layer.remove())
  }, [found, key])
  if (!host) return null
  // A turn holding two or more highlights shows one button, the generic highlight's icon and their count, and a menu
  // to pick one (Miky, 8 Dec, judging the prototype: buttons side by side do not scale).
  const byBlock = new Map<string, Spot[]>()
  for (const s of spots) if (s.word) byBlock.set(s.id.split('#')[0], [...(byBlock.get(s.id.split('#')[0]) ?? []), s])
  const grouped = [...byBlock.values()].filter((g) => g.length > 1)
  const inGroup = new Set(grouped.flat().map((s) => s.id))
  // @estiva-escape(no-rebuilt-behaviour): concept only, not a layer of its own: the kit's IconButtons, placed beside blocks the editor draws and keeps
  return createPortal(
    <>
      {grouped.map((g) => (
        <span key={g[0].id} className="absolute" style={{ top: g[0].top, left: Math.min(...g.map((s) => s.left)), opacity: g.every((s) => waiting.includes(s.id)) ? 0.5 : 1 }}>
          <Menu
            className="w-72"
            trigger={
              <Button variant="muted" size="small" aria-label={`${g.length} highlights`}>
                <span className="flex items-center gap-1" style={wordTone('Highlight')}>
                  {wordIcon('Highlight', 16)}
                  <span className="text-caption">{g.length}</span>
                </span>
              </Button>
            }
          >
            {g.map((s) => (
              <MenuItem key={s.id} label={titles[s.id] ?? s.word!} leading={<span className="flex" style={wordTone(s.word!)}>{wordIcon(s.word!, 16)}</span>} onClick={() => onOpen(s.id)} />
            ))}
          </Menu>
        </span>
      ))}
      {spots.filter((s) => !inGroup.has(s.id)).map((s) => (
        // A waiting highlight Claude made is a hint (Miky, 8 Dec): its button drawn at half strength until it is opened.
        <span key={s.id} className="absolute" style={{ top: s.top, left: s.left, opacity: waiting.includes(s.id) ? 0.5 : 1 }}>
          {s.word ? (
            <IconButton variant="muted" tooltip={s.word} aria-label={`Open ${s.word}`} onClick={() => onOpen(s.id)}>
              <span className="flex" style={wordTone(s.word)}>
                {wordIcon(s.word, 16)}
              </span>
            </IconButton>
          ) : (
            // What changed since your last visit opens nothing: an icon in the button's place, its words on hover. Jan's grey
            // "Changed" no longer fits the margin in Leaf's frame, and an icon is the marks' own rule (Miky, 18 Nov).
            <WithTooltip label="Changed since your last visit" wrapperClassName="flex size-6 items-center justify-center">
              <span className="flex text-text-muted">
                <IconPencil size={16} stroke={1.5} aria-label="Changed since your last visit" />
              </span>
            </WithTooltip>
          )}
        </span>
      ))}
    </>,
    host,
  )
}

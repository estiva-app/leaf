/**
 * CONCEPT — a Leaf comment's or reply's highlight, as Peek's message wears it (Katerina, 29 Nov, point 6: "they should
 * work and look like in Peek"): the word's small chip after the time, and a thread's marked replies inside the
 * comment, under its words, as Peek draws them (PeekMessages' InHeader and MarkedLines, the same drawing). Leaf's card
 * is the same kit card as Peek's; Leaf's own is only where the thread opens: under its comment, so while it is open
 * every reply shows with its chip, and the lines step aside. Never merged.
 */
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Avatar, MetaText } from '@estiva-app/ui'
import { drawsLine, MarkChip, wordTone, type Mark } from './MarkAs'

/** A chip's tooltip, in Jan's words, as Peek's: the word, the title, who marked it. */
export const tipOf = (mark: Mark, by: string) => `${mark.word} · ${mark.title} · marked by ${by}`

/**
 * Puts `label` into the card's head row as its own item, after the time and "(edited)", where the kit card puts
 * Resolved, as Peek's InHeader does. The kit card has no slot there yet and this prototype makes no kit release.
 */
export function InHeader({ label, children }: { label: ReactNode; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [host, setHost] = useState<HTMLElement | null>(null)
  useLayoutEffect(() => {
    const head = ref.current?.querySelector('[data-head]')
    if (!head || !label) return
    const el = document.createElement('span')
    el.style.display = 'flex'
    el.style.flexShrink = '0'
    head.appendChild(el)
    setHost(el)
    return () => el.remove()
  }, [label])
  // @estiva-escape(no-rebuilt-behaviour): concept only, not a layer: it puts the chip into the kit card's head row, where the kit card has no slot yet
  const placed = host && label ? createPortal(label, host) : null
  return (
    <div ref={ref}>
      {children}
      {placed}
    </div>
  )
}

/** One marked reply under its comment: who, the words, when (as Leaf says a comment's time), and its mark. */
export interface MarkedReply {
  id: string
  name: string
  picture?: string
  text: string
  time: string
  mark: Mark
  /** Who marked it, as the chip's tooltip says it. */
  by: string
}

/**
 * A thread's marked replies inside its comment, under the words, as Peek draws them, as the kit card draws who
 * resolved it — on the thread's line a dot in the word's colour, the face, the name, the time as the comment's own and
 * the word's chip; in Leaf's narrow column the words go on a line of their own under them, cut short at its end. The kit
 * card's replies row follows, its own. The face's line runs to the last dot as one measured bar. While the thread is
 * open under the comment (the kit marks its item `data-open`), every reply shows, so the lines are not drawn.
 */
export function MarkedLines({ replies, onOpenItem }: { replies: MarkedReply[]; onOpenItem: (reply: MarkedReply) => void }) {
  const root = useRef<HTMLOListElement>(null)
  const marked = replies.filter((r) => drawsLine(r.mark))
  const [open, setOpen] = useState(false)
  const [at, setAt] = useState<{ dot: number; bar: { top: number; height: number; left: number } }>()
  useLayoutEffect(() => {
    const list = root.current
    const item = list?.closest('[data-conversation-item]')
    if (!item) return
    const read = () => setOpen(item.hasAttribute('data-open'))
    read()
    const watch = new MutationObserver(read)
    watch.observe(item, { attributes: true, attributeFilter: ['data-open'] })
    return () => watch.disconnect()
  }, [])
  useLayoutEffect(() => {
    const list = root.current
    const face = list?.closest('[data-comment-body]')?.querySelector('[data-face]')
    if (!list || !face || open) return
    const measure = () => {
      const dots = list.querySelectorAll('[data-mark-dot]')
      const lastDot = dots[dots.length - 1]
      const l = list.getBoundingClientRect()
      const f = face.getBoundingClientRect()
      const centre = f.left + f.width / 2 - l.left
      const end = lastDot ? lastDot.getBoundingClientRect() : undefined
      setAt({ dot: centre - 4, bar: { top: f.bottom - l.top, height: end ? end.top + end.height / 2 - f.bottom : 0, left: centre - 1 } })
    }
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(list)
    return () => watch.disconnect()
  }, [open])
  return (
    <ol ref={root} className={open ? 'hidden' : 'relative flex w-full flex-col'} aria-label="Marked in this thread">
      {marked.map((r) => (
        <li key={r.id} data-marked-line className="relative flex min-w-0 items-start gap-1.5 py-0.5">
          {/* The dot on the thread's line, under the face, level with the reply's first line, as the kit's resolution line has it. */}
          <span data-mark-dot className="absolute top-3 z-10 flex size-2 -translate-y-1/2 items-center justify-center rounded-full bg-bg-surface" style={{ left: at?.dot ?? -24 }}>
            <span className="size-1 rounded-full" style={wordTone(r.mark.word, 'backgroundColor')} />
          </span>
          <span className="flex h-5 shrink-0 items-center">
            <Avatar name={r.name} size={16} {...(r.picture ? { src: r.picture } : {})} />
          </span>
          {/* Two lines in Leaf's 384px column, where Peek's one line left the words two letters: who, when and the chip as
              the card's own head row has them, then the words, cut short at the line's end. */}
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="flex h-5 min-w-0 items-center gap-1.5">
              <span className="min-w-0 truncate text-h5 text-text-primary">{r.name}</span>
              <MetaText className="shrink-0">{r.time}</MetaText>
              <MarkChip word={r.mark.word} tooltip={tipOf(r.mark, r.by)} onOpen={() => onOpenItem(r)} />
            </span>
            <span className="min-w-0 truncate text-h5 leading-snug text-text-secondary">{r.text}</span>
          </span>
        </li>
      ))}
      {at && at.bar.height > 0 && <span aria-hidden className="pointer-events-none absolute w-0.5 bg-border-default" style={at.bar} />}
    </ol>
  )
}

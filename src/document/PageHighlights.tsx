import { useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Editor } from '@tiptap/core'
import { IconAlertTriangle, IconBarrierBlock, IconBulb, IconHelpCircle, IconHighlight, IconNotebook, IconSquareCheck } from '@tabler/icons-react'
import { Button, IconButton, Menu, MenuItem } from '@estiva-app/ui'
import { BlockMargin, setPassageMarks, type BlockMarginItem } from '@estiva-app/ui/editor'
import { navigate, pagePath } from '../route'
import { passageMarksOf, type HighlightWord, type PageHighlight } from './pageHighlights'

/** Each word as a person reads it, its icon and its colour (Katerina's colours, 29 Nov; Miky, 16 Nov: Question and Blocker their own icons). */
const WORD: Record<HighlightWord | 'highlight', { label: string; icon: (size: number) => ReactNode; text: string }> = {
  insight: { label: 'Insight', icon: (s) => <IconBulb size={s} stroke={1.5} />, text: 'text-warning-default' },
  question: { label: 'Question', icon: (s) => <IconHelpCircle size={s} stroke={1.5} />, text: 'text-warning-default' },
  decision: { label: 'Decision', icon: (s) => <IconNotebook size={s} stroke={1.5} />, text: 'text-info-default' },
  update: { label: 'Update', icon: (s) => <IconNotebook size={s} stroke={1.5} />, text: 'text-info-default' },
  concern: { label: 'Concern', icon: (s) => <IconAlertTriangle size={s} stroke={1.5} />, text: 'text-error-default' },
  blocker: { label: 'Blocker', icon: (s) => <IconBarrierBlock size={s} stroke={1.5} />, text: 'text-error-default' },
  todo: { label: 'To-do', icon: (s) => <IconSquareCheck size={s} stroke={1.5} />, text: 'text-success-default' },
  highlight: { label: 'Highlight', icon: (s) => <IconHighlight size={s} stroke={1.5} />, text: 'text-text-secondary' },
}

const wordOf = (h: PageHighlight) => WORD[h.word ?? 'highlight']

/** The block ids the editor's text holds now. */
function blocksIn(editor: Editor): Set<string> {
  const ids = new Set<string>()
  editor.state.doc.descendants((node) => {
    const id = node.attrs.blockId as unknown
    if (typeof id === 'string' && id) ids.add(id)
    return true
  })
  return ids
}

// Its team, so a highlight filed in a private team opens with no title in its link (PRI-5).
const open = (h: PageHighlight) => navigate(pagePath({ kind: 30852, address: h.address, title: h.title, ...(h.team ? { scopedTo: h.team } : {}) }))

/**
 * The highlights marked from a page, drawn on its text: each passage takes the comment's wash and an edge in its
 * word's colour, and the block where it starts a button in the margin that opens it. A block where several start has
 * one button, the highlight icon and how many, whose menu names each. A passage cut from the page is not drawn, and is
 * again when an undo brings it back.
 */
export function PageHighlights({ editor, highlights }: { editor: Editor | null; highlights: readonly PageHighlight[] }) {
  const marks = useMemo(() => passageMarksOf(highlights), [highlights])
  useEffect(() => {
    if (editor && !editor.isDestroyed) setPassageMarks(editor, marks)
  }, [editor, marks])
  // Which blocks the text holds, read again as it changes: a passage starts at the first of its blocks still there.
  const [present, setPresent] = useState<Set<string>>(() => new Set())
  useEffect(() => {
    if (!editor || editor.isDestroyed) return
    // Kept as it was while typing leaves the same blocks, so the margin is not placed again for every key.
    const read = () => {
      const now = blocksIn(editor)
      setPresent((was) => (was.size === now.size && [...now].every((id) => was.has(id)) ? was : now))
    }
    read()
    // Every change of the text, someone else's save read in too, which the editor sets without an update.
    const changed = ({ transaction }: { transaction: { docChanged: boolean } }) => {
      if (transaction.docChanged) read()
    }
    editor.on('transaction', changed)
    return () => {
      editor.off('transaction', changed)
    }
  }, [editor])
  const items = useMemo<BlockMarginItem[]>(() => {
    const at = new Map<string, PageHighlight[]>()
    for (const h of highlights) {
      // Once per block, however many of its passages start there.
      const starts = new Set(h.passages.flatMap((p) => ('comment' in p ? [] : p.blocks.filter((b) => present.has(b)).slice(0, 1))))
      for (const block of starts) at.set(block, [...(at.get(block) ?? []), h])
    }
    return [...at].map(([blockId, here]) => ({ key: blockId, blockId, node: here.length === 1 ? <One highlight={here[0]} /> : <Several highlights={here} /> }))
  }, [highlights, present])
  return <BlockMargin editor={editor} items={items} />
}

/** One highlight's button: its word's icon, in its colour; hover says the word. */
function One({ highlight }: { highlight: PageHighlight }) {
  const word = wordOf(highlight)
  return (
    <IconButton variant="muted" tooltip={word.label} aria-label={`Open ${highlight.title || word.label}`} onClick={() => open(highlight)}>
      <span className={`flex ${word.text}`}>{word.icon(16)}</span>
    </IconButton>
  )
}

/** Several highlights starting in one block: the highlight icon and how many; its menu names each, with its word's icon. */
function Several({ highlights }: { highlights: readonly PageHighlight[] }) {
  return (
    <Menu
      className="w-72"
      trigger={
        <Button variant="muted" size="small" aria-label={`${highlights.length} highlights`}>
          <span className="flex items-center gap-1 text-text-secondary">
            <IconHighlight size={16} stroke={1.5} />
            <span className="text-caption">{highlights.length}</span>
          </span>
        </Button>
      }
    >
      {highlights.map((h) => (
        <MenuItem key={h.address} label={h.title || wordOf(h).label} leading={<span className={`flex ${wordOf(h).text}`}>{wordOf(h).icon(16)}</span>} onClick={() => open(h)} />
      ))}
    </Menu>
  )
}

import { useEffect, useMemo, useState } from 'react'
import type { Editor } from '@tiptap/core'
import { IconHighlight } from '@tabler/icons-react'
import { Button, IconButton, Menu, MenuItem } from '@estiva-app/ui'
import { BlockMargin, setPassageMarks, type BlockMarginItem } from '@estiva-app/ui/editor'
import { passageMarksOf, type PageHighlight } from './pageHighlights'
import { wordOf } from './MarkAs'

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

/**
 * The highlights marked from a page, drawn on its text: each passage takes the comment's wash and an edge in its
 * word's colour, and the block where it starts a button in the margin that opens it beside the page. A block where
 * several start has one button, the highlight icon and how many, whose menu names each. A passage cut from the page is
 * not drawn, and is again when an undo brings it back. An agent's mark the reader has not opened (`unopened`) is drawn
 * faint, its button at half strength, until it is opened.
 */
export function PageHighlights({
  editor,
  highlights,
  unopened,
  onOpen,
}: {
  editor: Editor | null
  highlights: readonly PageHighlight[]
  unopened: ReadonlySet<string>
  onOpen: (highlight: PageHighlight) => void
}) {
  const marks = useMemo(() => passageMarksOf(highlights, unopened), [highlights, unopened])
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
    return [...at].map(([blockId, here]) => ({
      key: blockId,
      blockId,
      node: <MarginMarks here={here} unopened={unopened} onOpen={onOpen} />,
    }))
  }, [highlights, present, unopened, onOpen])
  return <BlockMargin editor={editor} items={items} />
}

/**
 * The margin's button for the highlights starting on one line of a page: one highlight's own button, or the count of
 * several with a menu naming each. A Leaf document and an Artifact draw the same.
 */
export function MarginMarks({ here, unopened, onOpen }: { here: readonly PageHighlight[]; unopened: ReadonlySet<string>; onOpen: (highlight: PageHighlight) => void }) {
  return here.length === 1 ? <One highlight={here[0]!} faint={unopened.has(here[0]!.address)} onOpen={onOpen} /> : <Several highlights={here} onOpen={onOpen} />
}

/** One highlight's button: its word's icon, in its colour, at half strength while unopened; hover says the word. */
function One({ highlight, faint, onOpen }: { highlight: PageHighlight; faint: boolean; onOpen: (highlight: PageHighlight) => void }) {
  const word = wordOf(highlight.word)
  return (
    <IconButton variant="muted" tooltip={word.label} aria-label={`Open ${highlight.title || word.label}`} onClick={() => onOpen(highlight)}>
      <span className={`flex ${word.text} ${faint ? 'opacity-50' : ''}`}>{word.icon(16)}</span>
    </IconButton>
  )
}

/** Several highlights starting in one block: the highlight icon and how many; its menu names each, with its word's icon. */
function Several({ highlights, onOpen }: { highlights: readonly PageHighlight[]; onOpen: (highlight: PageHighlight) => void }) {
  return (
    <Menu
      className="w-72"
      trigger={
        <Button variant="muted" size="small" aria-label={`${highlights.length} signals`}>
          <span className="flex items-center gap-1 text-text-secondary">
            <IconHighlight size={16} stroke={1.5} />
            <span className="text-caption">{highlights.length}</span>
          </span>
        </Button>
      }
    >
      {highlights.map((h) => (
        <MenuItem key={h.address} label={h.title || wordOf(h.word).label} leading={<span className={`flex ${wordOf(h.word).text}`}>{wordOf(h.word).icon(16)}</span>} onClick={() => onOpen(h)} />
      ))}
    </Menu>
  )
}

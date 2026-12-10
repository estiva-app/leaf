import type { ReactNode } from 'react'
import { IconAlertTriangle, IconBarrierBlock, IconBulb, IconHelpCircle, IconHighlight, IconNotebook, IconSquareCheck, IconX } from '@tabler/icons-react'
import { Button, Card, EditableText, IconButton, MenuItem, MenuSeparator, MenuSub, type EditableTextAnswer } from '@estiva-app/ui'
import type { HighlightWord } from './pageHighlights'

/** Each word as a person reads it, its icon and its colour (Katerina's colours, 29 Nov; Miky, 16 Nov: Question and Blocker their own icons). */
export const WORD: Record<HighlightWord | 'highlight', { label: string; icon: (size: number) => ReactNode; text: string }> = {
  insight: { label: 'Insight', icon: (s) => <IconBulb size={s} stroke={1.5} />, text: 'text-warning-default' },
  question: { label: 'Question', icon: (s) => <IconHelpCircle size={s} stroke={1.5} />, text: 'text-warning-default' },
  decision: { label: 'Decision', icon: (s) => <IconNotebook size={s} stroke={1.5} />, text: 'text-info-default' },
  update: { label: 'Update', icon: (s) => <IconNotebook size={s} stroke={1.5} />, text: 'text-info-default' },
  concern: { label: 'Concern', icon: (s) => <IconAlertTriangle size={s} stroke={1.5} />, text: 'text-error-default' },
  blocker: { label: 'Blocker', icon: (s) => <IconBarrierBlock size={s} stroke={1.5} />, text: 'text-error-default' },
  todo: { label: 'To-do', icon: (s) => <IconSquareCheck size={s} stroke={1.5} />, text: 'text-success-default' },
  // What every app called a highlight is called a signal; the key and code names keep `highlight` until the name underneath moves.
  // why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/what-every-app-called-a-highlight-is-called-a-signal.md
  highlight: { label: 'Signal', icon: (s) => <IconHighlight size={s} stroke={1.5} />, text: 'text-text-secondary' },
}

/** A word's label, icon and colour; `null` is a Signal not sorted yet. */
export const wordOf = (word: HighlightWord | null) => WORD[word ?? 'highlight']

/**
 * The seven words in Mark as…'s order, in their colours' groups (Miky, 18 Nov): what sparks thinking, what to do, what
 * happened, what to handle. Signal heads the menu, apart from them (Miky, 19 Nov; 9 Dec).
 */
export const MARK_ORDER: readonly HighlightWord[] = ['insight', 'question', 'todo', 'decision', 'update', 'concern', 'blocker']

/** One word's row: its icon in its colour, then its word. */
function WordRow({ word, onPick }: { word: HighlightWord | null; onPick: (word: HighlightWord | null) => void }) {
  const w = wordOf(word)
  return <MenuItem label={w.label} leading={<span className={`flex ${w.text}`}>{w.icon(16)}</span>} onClick={() => onPick(word)} />
}

/**
 * What Mark as… offers, as a menu's rows: Signal (a mark not sorted yet), then the seven words. Sort as… on a
 * Signal offers the seven only. No typed symbol beside a word: marking by typing is not built (Miky, 9 Dec).
 */
export function MarkWordRows({ onPick, sorting = false }: { onPick: (word: HighlightWord | null) => void; sorting?: boolean }) {
  return (
    <>
      {!sorting && (
        <>
          <WordRow word={null} onPick={onPick} />
          <MenuSeparator />
        </>
      )}
      {MARK_ORDER.map((word) => (
        <WordRow key={word} word={word} onPick={onPick} />
      ))}
    </>
  )
}

/** Mark as… in a block's menu, after Comment: a submenu of the words, marking at once. */
export function MarkAsSub({ onPick }: { onPick: (word: HighlightWord | null) => void }) {
  return (
    <MenuSub label="Mark as" leading={<IconHighlight size={16} stroke={1.5} className="text-text-secondary" />}>
      <MarkWordRows onPick={onPick} />
    </MenuSub>
  )
}

/** A passage just marked: what it was marked as and where, and its title, which the notice lets you change. */
export interface JustMarked {
  address: string
  word: HighlightWord | null
  /** The team's name it was filed in, or nothing while it is not known. */
  teamName?: string
  title: string
}

/**
 * The notice after Mark as… (the approved "Just marked" story): what it was marked as and in which team, Open, and its
 * title, started from the passage's words and editable right there. No project is named: Leaf never names one (Miky, 8
 * Dec); each app that reads a highlight decides where it belongs.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-highlight-is-made-on-one-side-and-used-on-the-other-and-only-the-using-app-answers-for-itself.md
 */
export function MarkedNotice({ marked, onTitle, onOpen, onClose }: { marked: JustMarked; onTitle: (title: string) => Promise<EditableTextAnswer>; onOpen: () => void; onClose: () => void }) {
  const w = wordOf(marked.word)
  // An unsorted signal reads "Marked in Design" (Miky, 10 Dec: the lean is built, Katerina reviews it after the release).
  const what = marked.word ? `Marked as ${w.label}` : 'Marked'
  const line = marked.teamName ? `${what} in ${marked.teamName}` : what
  return (
    <div className="fixed bottom-4 left-4 z-50 w-96">
      <Card>
        <div className="flex flex-col gap-2 p-3">
          <div className="flex items-center gap-2">
            <span className={`flex shrink-0 ${w.text}`}>{w.icon(14)}</span>
            <span className="min-w-0 flex-1 truncate text-body-2 text-text-primary">{line}</span>
            <span className="flex shrink-0 items-center gap-1">
              <Button
                variant="outlined"
                size="small"
                onClick={() => {
                  onOpen()
                  onClose()
                }}
              >
                Open
              </Button>
              <IconButton tooltip="Close" aria-label="Close" onClick={onClose}>
                <IconX size={16} stroke={1.5} />
              </IconButton>
            </span>
          </div>
          <span className="text-body-2">
            <EditableText label="Title" value={marked.title} placeholder="Title" onCommit={(t) => onTitle(t.trim() || marked.title)} />
          </span>
        </div>
      </Card>
    </div>
  )
}

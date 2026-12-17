import { useState, type ReactNode, type RefObject } from 'react'
import type { Editor } from '@tiptap/core'
import { IconTrash, IconX } from '@tabler/icons-react'
import { Button, Chip, Divider, EditableText, IconButton, Link, Menu, Panel, QuotedLine, type ChipType, type EditableTextAnswer } from '@estiva-app/ui'
import { passagePlace, quoteText } from '@estiva-app/ui/editor'
import type { Passage } from '@estiva-app/protocol'
import { CommentsColumn } from '../comments/CommentsColumn'
import { MarkWordRows, wordOf } from './MarkAs'
import { whenOf } from '../home/recent'
import { toneOf, type HighlightWord, type PageHighlight } from './pageHighlights'
import type { SignalUse } from './signalUses'

/** Names joined as a sentence says them: "A", "A and B", "A, B and C". */
function joined(parts: ReactNode[]): ReactNode[] {
  return parts.flatMap((part, i) => (i === 0 ? [part] : [i === parts.length - 1 ? ' and ' : ', ', part]))
}

/** One use as a link to it in Ship, or its name alone when its app gives no web address. */
function UseLink({ use }: { use: SignalUse }) {
  return use.openUrl ? (
    <Link href={use.openUrl} target="_blank" rel="noreferrer" variant="quiet">
      {use.title}
    </Link>
  ) : (
    <>{use.title}</>
  )
}

/**
 * Where a signal was used in Ship (HIGH-8; Miky, 8 and 11 Dec): "Added to <projects> in Ship · made into <issues>",
 * naming only what the reader can read, under who marked it.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/an-app-that-uses-a-signal-lists-it-on-its-own-file-and-the-add-counts-for-that-files-readers.md
 */
function UsedInShip({ uses }: { uses: readonly SignalUse[] }) {
  const projects = uses.filter((u) => u.kind === 'project')
  const issues = uses.filter((u) => u.kind === 'issue')
  return (
    <span className="text-caption text-text-muted" data-signal-uses>
      {projects.length > 0 && (
        <>
          {'Added to '}
          {joined(projects.map((u) => <UseLink key={u.address} use={u} />))}
          {' in Ship'}
        </>
      )}
      {projects.length > 0 && issues.length > 0 && ' · '}
      {issues.length > 0 && (
        <>
          {projects.length > 0 ? 'made into ' : 'Made into '}
          {joined(issues.map((u) => <UseLink key={u.address} use={u} />))}
          {projects.length > 0 ? '' : ' in Ship'}
        </>
      )}
    </span>
  )
}

/** Each tone as the kit's Chip types it: the word's chip in the panel's title, as the comment wears it. */
const CHIP: Record<ReturnType<typeof toneOf>, ChipType> = { neutral: 'neutral', info: 'info', warning: 'warning', success: 'success', error: 'error' }

/** A passage of the page's text, not one on a comment. */
export type TextPassage = Extract<Passage, { blocks: string[] }>

/** Where a passage stands in the page now, and the words it is shown by. */
export interface Standing {
  words: string
  state: 'here' | 'reworded' | 'gone'
}

/**
 * A page drawn without an editor (an Artifact, 45633f3d): how a mark's panel and Mark as read its parts. The words of
 * a whole part, where a passage stands now, and bringing it into view.
 */
export interface PageParts {
  words: (blocks: readonly string[]) => string
  standing: (passage: TextPassage) => Standing
  scrollTo: (passage: TextPassage) => void
}

/** The words a passage holds in the text now: its blocks' text, joined, a line break read as a space between words. */
function wordsNow(editor: Editor, blocks: readonly string[]): string {
  const out: string[] = []
  editor.state.doc.descendants((node) => {
    if (blocks.includes(node.attrs.blockId as string)) {
      out.push(node.textBetween(0, node.content.size, ' ', (leaf) => (leaf.type.name === 'hardBreak' ? ' ' : '')))
      return false
    }
    return true
  })
  return out.join(' ').trim()
}

/**
 * Where a passage stands in the page now, as its words are shown: still there, reworded since it was marked, or cut
 * from the page. A passage of whole blocks has no words kept, so it is shown by its blocks' words while any is there.
 */
function standing(editor: Editor | null, passage: TextPassage, parts?: PageParts): Standing {
  const kept = passage.quote ? quoteText(passage.quote) : ''
  if (parts) return parts.standing(passage)
  if (!editor || editor.isDestroyed) return { words: kept, state: 'here' }
  const place = passagePlace(editor, passage)
  if (place.state === 'detached') return { words: kept, state: 'gone' }
  if (place.state === 'reworded') return { words: kept, state: 'reworded' }
  return { words: kept || wordsNow(editor, passage.blocks), state: 'here' }
}

/** Bring a passage's first block still in the text into view. */
function scrollTo(editor: Editor | null, passage: TextPassage, parts?: PageParts): void {
  if (parts) return parts.scrollTo(passage)
  if (!editor || editor.isDestroyed) return
  for (const id of passage.blocks) {
    const block = editor.view.dom.querySelector(`[data-block-id="${CSS.escape(id)}"]`)
    if (block) {
      block.scrollIntoView({ block: 'center', behavior: 'smooth' })
      return
    }
  }
}

/**
 * A highlight opened beside its page, in the comments' place (the approved "Open beside the page" story): its word as
 * the title's chip, its title (editable), who marked it, the words as marked and where they stand now, Sort as… for a
 * Highlight not sorted yet, its comments, and Delete. Nothing asks for an Accept and nothing names a project: a page
 * is where highlights are made, and each app that uses one answers for itself.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-highlight-is-made-on-one-side-and-used-on-the-other-and-only-the-using-app-answers-for-itself.md
 */
export function HighlightPanel({
  highlight,
  editor,
  markedBy,
  usedIn,
  readOnly,
  commentsClosed = readOnly,
  parts,
  onTitle,
  onSort,
  onDelete,
  onClose,
}: {
  highlight: PageHighlight
  editor: Editor | null
  /** Who marked it, by name; nothing while their name is not known. */
  markedBy?: string
  /** The projects in Ship that added it and the issues made from it, those the reader can read (HIGH-8). */
  usedIn?: readonly SignalUse[]
  /** The page is archived or not this person's to change: the highlight only shows. */
  readOnly: boolean
  /** No comment can be written on it (an archived page). Someone outside a private team comments on what it shares. */
  commentsClosed?: boolean
  /** A page with no editor (an Artifact): where its passages stand and how one is brought into view. */
  parts?: PageParts
  onTitle: (title: string) => Promise<EditableTextAnswer>
  onSort: (word: HighlightWord) => void
  onDelete: () => void
  onClose: () => void
}) {
  const word = wordOf(highlight.word)
  const passages = highlight.passages.filter((p): p is TextPassage => !('comment' in p))
  const [at, setAt] = useState(0)
  const passage = passages[Math.min(at, passages.length - 1)]
  // When it was marked is said against the moment the panel opened, as the comments column says its times.
  const [openedAt] = useState(() => Date.now())
  const now = passage ? standing(editor, passage, parts) : null
  // The comments column wants the page's body to scroll a chosen comment into; a highlight's comments are on no text.
  const [noBody] = useState<RefObject<HTMLDivElement | null>>(() => ({ current: null }))
  return (
    <div className="flex min-h-0 w-96 flex-1 flex-col" data-highlight-panel>
      <Panel
        className="max-h-96 flex-none"
        title={<Chip size="small" type={CHIP[toneOf(highlight.word)]} label={word.label} leadingIcon={word.icon(12)} />}
        actions={
          <span className="flex items-center gap-1">
            {!readOnly && (
              <IconButton variant="muted" tooltip="Delete" aria-label="Delete" onClick={onDelete}>
                <IconTrash size={16} stroke={1.5} />
              </IconButton>
            )}
            <IconButton variant="muted" tooltip="Close" aria-label="Close" onClick={onClose}>
              <IconX size={16} stroke={1.5} />
            </IconButton>
          </span>
        }
        bodyClassName="flex flex-col gap-6 px-4 pb-6 pt-4"
      >
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <span className="text-h4 text-text-primary">
              {readOnly ? highlight.title : <EditableText key={highlight.address} label="Title" placeholder="Title" value={highlight.title} onCommit={(t) => onTitle(t.trim() || highlight.title)} />}
            </span>
            {markedBy && (
              <span className="truncate text-caption text-text-muted">
                Marked by {markedBy} · {whenOf(highlight.createdAt * 1000, openedAt)}
              </span>
            )}
            {usedIn && usedIn.length > 0 && <UsedInShip uses={usedIn} />}
          </div>
          {!highlight.word && !readOnly && (
            <span className="flex">
              <Menu trigger={<Button variant="outlined" size="small">Sort as…</Button>}>
                <MarkWordRows sorting onPick={(w) => w && onSort(w)} />
              </Menu>
            </span>
          )}
        </div>
        {passage && now && (
          <section className="flex flex-col gap-2">
            {now.state === 'here' ? <QuotedLine words={now.words || highlight.title} /> : <QuotedLine label={now.words || highlight.title} />}
            <span className="flex items-center gap-2">
              <span className="flex-1 text-caption text-text-muted">
                {now.state === 'gone' ? 'This passage is no longer on the page.' : now.state === 'reworded' ? 'Edited since marked.' : 'As marked'}
              </span>
              {passages.length > 1 && (
                <>
                  <span className="text-caption text-text-muted">
                    {at + 1} of {passages.length}
                  </span>
                  <Button
                    variant="muted"
                    size="small"
                    onClick={() => {
                      const next = (at + 1) % passages.length
                      setAt(next)
                      scrollTo(editor, passages[next]!, parts)
                    }}
                  >
                    Next
                  </Button>
                </>
              )}
            </span>
          </section>
        )}
      </Panel>
      <Divider />
      <CommentsColumn
        key={highlight.address}
        doc={{ address: highlight.address, ...(highlight.team ? { folder: highlight.team } : {}) }}
        addressable={false}
        highlight
        editor={null}
        docBody={noBody}
        draft={null}
        onDraft={() => {}}
        {...(commentsClosed ? { closed: '' } : {})}
      />
    </div>
  )
}

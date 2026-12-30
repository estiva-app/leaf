import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import type { Editor } from '@tiptap/core'
import { useToast, type EditableTextAnswer } from '@estiva-app/ui'
import { quoteText, type SelectionAnchor } from '@estiva-app/ui/editor'
import { knownName, useAgentOwners, useDirectory } from '../comments/people'
import { dOf } from '../route'
import { HighlightPanel, type PageParts } from './HighlightPanel'
import { blockWords, changeHighlight, deleteHighlight, markPassage, titleFrom } from './highlightWrites'
import { MarkedNotice, wordOf, type JustMarked } from './MarkAs'
import type { HighlightWord, PageHighlight } from './pageHighlights'
import { PageHighlights } from './PageHighlights'
import { savedTextId } from './save'
import { readSignalUses, type SignalUse } from './signalUses'
import { useReadOnAppsChanged } from '../relay/followApps'
import { usePageHighlights } from './usePageHighlights'
import { useUnopened } from './useUnopened'

/**
 * Where the opened signal is used in Ship, read once each time a signal opens (HIGH-8): one `#o` read and its
 * projects' and issues' roots, none on the page's own load. Nothing until it answers, and nothing when it fails.
 * Read again when an app changes (ANE-4), whose links these are.
 */
export function useSignalUses(address: string | undefined): readonly SignalUse[] | undefined {
  const [uses, setUses] = useState<{ address: string; uses: readonly SignalUse[] } | null>(null)
  const newest = useRef(0)
  const read = useCallback(async () => {
    if (!address) return
    const mine = ++newest.current
    const found = await readSignalUses(dOf(address))
    if (mine === newest.current) setUses({ address, uses: found })
  }, [address])
  useEffect(() => {
    void read().catch(() => undefined)
    return () => {
      newest.current += 1
    }
  }, [read])
  useReadOnAppsChanged(read)
  return uses && uses.address === address ? uses.uses : undefined
}

/** A link to a highlight on its page: `#highlight-<its d>`, which opens it beside the page. */
export const HIGHLIGHT_HASH = '#highlight-'

/** What the page needs from it. */
export interface PageForHighlights {
  /** The page's address: its highlights are read by its id. */
  address: string | undefined
  /** The team the page is filed in, where a mark made on it is filed (`restricted: source-readers`). */
  team: string
  /** That team's name, for the notice; nothing while it is not known. */
  teamName?: string
  /** The page's saved text now: the save a mark is pinned to. */
  savedText: string
  /** Archived, or not this person's to change: marks only show. */
  readOnly: boolean
  /** Archived: no comment can be written. Someone outside a private team still comments on what it shares. */
  commentsClosed: boolean
  /** A page drawn without an editor (an Artifact): its parts' words and places, for Mark as and the panel. */
  parts?: PageParts
}

/**
 * The page's highlights, made and opened here (HIGH-4): drawn on its text, Mark as… for its editor, the notice after a
 * mark, and the highlight opened beside the page in the comments' place. An agent's marks the reader has not opened
 * are drawn fainter until opened. Deleting one removes it for everyone at once, names whoever marked it (an agent's
 * owner for an agent's mark) so they can be told, and offers Undo.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-delete-names-the-people-it-tells-and-places-them-on-nothing.md
 */
export function useHighlightsBeside(
  page: PageForHighlights,
  editor: Editor | null,
): {
  /** The highlight open beside the page, if any: the comments and the Overview give way to it. */
  open: PageHighlight | null
  close: () => void
  markAs: (anchor: SelectionAnchor, word: HighlightWord | null) => void
  /** Drawn in the page, under its text: the marks and their margin buttons. Nothing on a page with no editor. */
  drawn: ReactNode
  /** The page's highlights, those an agent marked that the reader has not opened, and opening one beside the page:
   *  what a page with no editor (an Artifact) draws itself. */
  highlights: readonly PageHighlight[]
  unopened: ReadonlySet<string>
  show: (highlight: PageHighlight) => void
  /** Drawn beside the page while one is open. */
  panel: ReactNode
  /** The notice after a mark. */
  notice: ReactNode
} {
  const highlights = usePageHighlights(page.address)
  const owners = useAgentOwners()
  const directory = useDirectory()
  const isAgent = useCallback((pubkey: string) => !!owners(pubkey), [owners])
  const { unopened, opened } = useUnopened(highlights, isAgent)
  const { showToast } = useToast()
  // Opened at `#highlight-<d>` (a highlight's link, or Leaf's search): open once the page's highlights are read.
  const [asked, setAsked] = useState<string | null>(() => (window.location.hash.startsWith(HIGHLIGHT_HASH) ? window.location.hash.slice(HIGHLIGHT_HASH.length) : null))
  const [openAddress, setOpenAddress] = useState<string | null>(null)
  const show = useCallback((h: PageHighlight) => setOpenAddress(h.address), [])
  // During render, as React asks of state that follows other state: the asked one once the page's highlights hold it.
  const found = asked ? highlights.find((h) => dOf(h.address) === asked) : undefined
  if (found) {
    setAsked(null)
    setOpenAddress(found.address)
  }
  // Opening one, however it was opened, marks it read: an agent's mark is drawn fainter no more.
  useEffect(() => {
    if (openAddress) opened(openAddress)
  }, [openAddress, opened])
  // Deleted by anyone, here or elsewhere: it goes from beside the page as it goes from the text.
  const open = (openAddress && highlights.find((h) => h.address === openAddress)) || null
  const close = useCallback(() => setOpenAddress(null), [])
  const [justMarked, setJustMarked] = useState<(JustMarked & { id: string; team: string }) | null>(null)

  const markAs = useCallback(
    (anchor: SelectionAnchor, word: HighlightWord | null) => {
      if (!page.address || !page.team || page.commentsClosed) return
      const pageAddress = page.address
      const words = anchor.quote ? quoteText(anchor.quote) : editor ? blockWords(editor, anchor.blocks) : (page.parts?.words(anchor.blocks) ?? '')
      const title = titleFrom(words) || wordOf(word).label
      // The editor saves on blur: words typed just now are saved first, and the passage is pinned to that save.
      if (editor?.isFocused) editor.commands.blur()
      void (async () => {
        const pin = await savedTextId(pageAddress, page.savedText)
        if (!pin) {
          showToast({ label: 'Could not mark it. Try again.', type: 'error', failure: 'not-marked' })
          return
        }
        const result = await markPassage({ pageId: dOf(pageAddress), team: page.team, title, word, passage: { blocks: anchor.blocks, pin, ...(anchor.quote ? { quote: anchor.quote } : {}) } })
        if (!result.ok) {
          showToast({ label: 'Could not mark it. Try again.', type: 'error', failure: 'not-marked' })
          return
        }
        setJustMarked({ address: result.address, id: result.id, team: result.team, word, title, ...(page.teamName ? { teamName: page.teamName } : {}) })
      })()
    },
    [editor, page.address, page.commentsClosed, page.parts, page.savedText, page.team, page.teamName, showToast],
  )

  // Its title, from the notice or the panel: set again after a newer change, the later stands.
  async function retitle(h: Pick<PageHighlight, 'address' | 'team' | 'prevs'>, title: string): Promise<EditableTextAnswer> {
    const result = await changeHighlight(h, 'title', title)
    return result.ok ? true : { kind: 'error', message: 'Could not rename it. Try again.' }
  }
  async function sort(h: PageHighlight, word: HighlightWord) {
    const result = await changeHighlight(h, 'word', word)
    if (!result.ok) showToast({ label: 'Could not sort it. Try again.', type: 'error', failure: 'not-sorted' })
  }
  async function remove(h: PageHighlight) {
    // Whoever marked it is told, an agent's mark its owner, never the one deleting it.
    const result = await deleteHighlight(h)
    if (!result.ok) {
      showToast({ label: 'Could not delete it. Try again.', type: 'error', failure: 'not-deleted' })
      return
    }
    setOpenAddress(null)
    const deletedAt = result.id
    showToast({
      label: `Deleted “${h.title}”`,
      actionLabel: 'Undo',
      onAction: () => {
        void changeHighlight({ ...h, prevs: { ...h.prevs, deleted: deletedAt } }, 'deleted', '').then((back) => {
          if (!back.ok) showToast({ label: 'Could not bring it back. Try again.', type: 'error', failure: 'not-restored' })
        })
      },
    })
  }

  const markedBy = open ? (directory[open.author]?.displayName ?? knownName(open.author)) : undefined
  const usedIn = useSignalUses(open?.address)
  const panel = open ? (
    <HighlightPanel
      highlight={open}
      editor={editor}
      {...(markedBy ? { markedBy } : {})}
      {...(usedIn ? { usedIn } : {})}
      readOnly={page.readOnly}
      commentsClosed={page.commentsClosed}
      {...(page.parts ? { parts: page.parts } : {})}
      onTitle={(t) => retitle(open, t)}
      onSort={(w) => void sort(open, w)}
      onDelete={() => void remove(open)}
      onClose={close}
    />
  ) : null
  const listed = justMarked ? highlights.find((h) => h.address === justMarked.address) : undefined
  const notice = justMarked ? (
    <MarkedNotice
      key={justMarked.address}
      marked={{ ...justMarked, title: listed?.title ?? justMarked.title }}
      onTitle={(t) => retitle(listed ?? { address: justMarked.address, team: justMarked.team, prevs: { title: justMarked.id, word: justMarked.id, deleted: justMarked.id } }, t)}
      onOpen={() => {
        if (listed) show(listed)
        else setAsked(dOf(justMarked.address))
      }}
      onClose={() => setJustMarked(null)}
    />
  ) : null
  const drawn = page.parts ? null : <PageHighlights editor={editor} highlights={highlights} unopened={unopened} onOpen={show} />
  return { open, close, markAs, drawn, panel, notice, highlights, unopened, show }
}

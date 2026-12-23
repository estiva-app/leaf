import type { Editor } from '@tiptap/core'
import { openFile, type WriteChangeResult } from '@estiva-app/interop'
import { highlightChangeEvent, markHighlightEvent, type Passage } from '@estiva-app/protocol'
import { agentOwners } from '../comments/people'
import { changeWriter, publish, viewerPubkey } from '../relay/bridge'
import { writeChange } from '../relay/writeChange'
import { resolveQuery as query } from '../relay/manifests'
import type { HighlightWord, PageHighlight } from './pageHighlights'

/** The longest title a mark starts with: the passage's first words, which the notice lets you change. */
const TITLE_MAX = 80

/** A title from a passage's words: its first line, cut at a word under {@link TITLE_MAX}, with an ellipsis when cut. */
export function titleFrom(words: string): string {
  const line = words.trim().split('\n')[0]!.replace(/\s+/g, ' ').trim()
  if (line.length <= TITLE_MAX) return line
  const cut = line.slice(0, TITLE_MAX)
  const at = cut.lastIndexOf(' ')
  return `${(at > TITLE_MAX / 2 ? cut.slice(0, at) : cut).trimEnd()}…`
}

/**
 * The words a block holds now, for a title started from a block marked whole: its lines apart, so a list item's
 * paragraphs or a line break never run two lines together ("applicationsTarget:", Miky, 15 Dec).
 */
export function blockWords(editor: Editor, blocks: readonly string[]): string {
  let words = ''
  editor.state.doc.descendants((node) => {
    if (words) return false
    if (blocks.includes(node.attrs.blockId as string)) {
      // Only a line break is a break: a mention or a file chip reads as nothing, as it did, never cutting the title.
      words = node.textBetween(0, node.content.size, '\n', (leaf) => (leaf.type.name === 'hardBreak' ? '\n' : ''))
      return false
    }
    return true
  })
  return words
}

/** A mark made: its address, its team, and its first record's id, which its first change follows. */
export type MarkResult = { ok: true; address: string; team: string; id: string } | { ok: false; reason: string }

/**
 * Mark a passage of a page: a highlight's first record (`osnova.highlight`, SPEC §6.1), signed by whoever marks it,
 * filed in the page's own team, with its word (none for a Highlight not sorted yet), a title from its words, and the
 * passage pinned to the page's save it was marked on. It counts at once: no status, nothing to accept.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-highlight-is-made-on-one-side-and-used-on-the-other-and-only-the-using-app-answers-for-itself.md
 */
export async function markPassage(mark: { pageId: string; team: string; title: string; word: HighlightWord | null; passage: Passage }): Promise<MarkResult> {
  const pubkey = viewerPubkey()
  if (!pubkey) return { ok: false, reason: 'Sign in to mark it.' }
  const d = crypto.randomUUID()
  let event
  try {
    event = markHighlightEvent(
      { d, team: mark.team, title: mark.title || 'Signal', ...(mark.word ? { word: mark.word } : {}), sources: { file: mark.pageId, passages: [mark.passage] } },
      Date.now(),
    )
  } catch (error) {
    // The shared package's own words are for developers (and still say highlight); a person reads Leaf's.
    console.debug('[signals] mark refused before sending', error)
    return { ok: false, reason: 'It was not marked. Try again.' }
  }
  const result = await publish({ ...event, pubkey })
  if (!result.ok) return { ok: false, reason: result.reason ?? 'It was not marked. Try again.' }
  return { ok: true, address: `30852:${pubkey}:${d}`, team: mark.team, id: result.eventId ?? '' }
}

/**
 * Delete a highlight, naming whoever marked it so they can be told: for an agent's mark, the owner its profile names;
 * never the one deleting. Who an author works for is read from the profiles first, so a cold tab never names an
 * agent's own key in its owner's place; with no profiles to read, it refuses rather than guess.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-delete-names-the-people-it-tells-and-places-them-on-nothing.md
 */
export async function deleteHighlight(highlight: Pick<PageHighlight, 'address' | 'team' | 'prevs' | 'author'>): Promise<WriteChangeResult> {
  const ownerOf = await agentOwners().catch(() => null)
  if (!ownerOf) return { ok: false, refused: 'Could not delete it. Try again.' }
  const me = viewerPubkey()
  const tell = [ownerOf(highlight.author) ?? highlight.author].filter((p) => p !== me)
  return changeHighlight(highlight, 'deleted', 'true', tell)
}

/** A highlight's file, as `openFile` is asked for it. */
function pointerOf(address: string): { kind: number; pubkey: string; d: string } {
  const [kind, pubkey, ...d] = address.split(':')
  return { kind: Number(kind), pubkey: pubkey!, d: d.join(':') }
}

/**
 * One field of a highlight marked from a page, after the change it follows (SPEC §6.2): its title, its word (Sort
 * as…), or `deleted`. Set again after a newer change, the later stands. A delete names `tell`, the people it is a line
 * for, and places them on nothing.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-delete-names-the-people-it-tells-and-places-them-on-nothing.md
 */
export async function changeHighlight(
  highlight: Pick<PageHighlight, 'address' | 'team' | 'prevs'>,
  field: 'title' | 'word' | 'deleted',
  value: string,
  tell: readonly string[] = [],
): Promise<WriteChangeResult> {
  const pubkey = viewerPubkey()
  if (!pubkey) return { ok: false, refused: 'Sign in to change it.' }
  if (!highlight.team) return { ok: false, refused: 'This signal can’t be changed from here.' }
  const team = highlight.team
  const pointer = pointerOf(highlight.address)
  try {
    return await writeChange({
      field,
      value,
      prev: highlight.prevs[field],
      build: (input) => ({
        pubkey,
        ...highlightChangeEvent(
          { address: highlight.address, d: pointer.d, team, field, value: input.value, prev: input.prev, ...(field === 'deleted' && tell.length ? { tell } : {}) },
          input.createdAtMs,
        ),
      }),
      sign: changeWriter.sign,
      publish: changeWriter.publish,
      query,
      current: async (asked) => (await openFile(query, pointer, { text: false }))?.fields[asked]?.event,
    })
  } catch (error) {
    return { ok: false, refused: error instanceof Error ? error.message : String(error) }
  }
}

import { DELETED_FIELD, fieldsSetBy, listFiles, type FileFields, type QueryFn } from '@estiva-app/interop'
import { SOURCES_FIELD, highlightSourceOf, highlightsMarkedFromFilter, passagesOf, type Passage } from '@estiva-app/protocol'
import type { PassageMark, PassageTone } from '@estiva-app/ui/editor'
import { resolveQuery as query } from '../relay/manifests'

/** A highlight's word (TYPES `osnova.highlight`); `null` for none, or one this reader does not know: a plain highlight. */
export type HighlightWord = 'decision' | 'update' | 'insight' | 'concern' | 'question' | 'blocker' | 'todo'

const WORDS: readonly HighlightWord[] = ['decision', 'update', 'insight', 'concern', 'question', 'blocker', 'todo']

/** A highlight marked from a page: what it is called, its word, and its passages in the order they were added. */
export interface PageHighlight {
  address: string
  /** The team it is filed in, which may be another than its page's. */
  team?: string
  title: string
  word: HighlightWord | null
  passages: Passage[]
  /** Who marked it: its first record's signer, an agent's for a run's mark. */
  author: string
  /** When it was marked, in unix seconds: what a reader's marker for it is compared with (§11.1). */
  createdAt: number
  /** The change each field's next change follows: its current change, else the first record (SPEC §6.2). */
  prevs: Record<'title' | 'word' | 'deleted', string>
}

/** A field's value now: its current change's, else what the first record set. */
function valueOf(file: FileFields, field: string): string | undefined {
  return file.fields[field]?.value ?? fieldsSetBy(file.root).find((set) => set.field === field)?.value
}

/**
 * The highlights a list read holds that are marked from the page whose id is `pageId`, as a reader draws them: only a
 * delete takes one off its page; an archived one is still drawn, as it was marked.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-highlight-is-made-on-one-side-and-used-on-the-other-and-only-the-using-app-answers-for-itself.md
 */
export function highlightsOf(files: readonly FileFields[], pageId: string): PageHighlight[] {
  return files.flatMap((file) => {
    const source = highlightSourceOf(file.root)
    if (!source || source.file !== pageId) return []
    if (valueOf(file, DELETED_FIELD) === 'true') return []
    // Passages added since are the `sources` field's current value; a malformed one leaves the first record's.
    const added = file.fields[SOURCES_FIELD]?.value
    const passages = (added !== undefined ? passagesOf(added) : undefined) ?? source.passages
    const word = valueOf(file, 'word') ?? ''
    const team = file.root.tags.find((t) => t[0] === 'h')?.[1]
    return [
      {
        address: file.address,
        ...(team ? { team } : {}),
        title: valueOf(file, 'title') ?? '',
        word: (WORDS as readonly string[]).includes(word) ? (word as HighlightWord) : null,
        passages,
        author: file.root.pubkey,
        createdAt: file.root.created_at,
        prevs: {
          title: file.fields.title?.id ?? file.root.id,
          word: file.fields.word?.id ?? file.root.id,
          deleted: file.fields[DELETED_FIELD]?.id ?? file.root.id,
        },
      },
    ]
  })
}

/** The highlights marked from a page, read once: its id in a list read (`#o`), wherever each highlight is filed. */
export async function readPageHighlights(pageId: string, from: QueryFn = query): Promise<PageHighlight[]> {
  return highlightsOf(await listFiles(from, highlightsMarkedFromFilter([pageId])), pageId)
}

/** Each word's tone: Katerina's colours (29 Nov), as the comment's wash and Ship's chips draw them. */
const TONE: Record<HighlightWord, PassageTone> = {
  insight: 'warning',
  question: 'warning',
  decision: 'info',
  update: 'info',
  concern: 'error',
  blocker: 'error',
  todo: 'success',
}

export const toneOf = (word: HighlightWord | null): PassageTone => (word ? TONE[word] : 'neutral')

/**
 * The marks a page draws: one at each passage of the page's text, keyed `<highlight>#<n>`. A passage on a comment is
 * not in the text. An agent's mark the reader has not opened (`unopened`) is drawn faint: a dotted underline, no wash.
 */
export function passageMarksOf(highlights: readonly PageHighlight[], unopened: ReadonlySet<string> = new Set()): PassageMark[] {
  return highlights.flatMap((h) =>
    h.passages.flatMap((p, i) =>
      'comment' in p ? [] : [{ id: `${h.address}#${i}`, blocks: p.blocks, ...(p.quote ? { quote: p.quote } : {}), tone: toneOf(h.word), ...(unopened.has(h.address) ? { faint: true } : {}) }],
    ),
  )
}

import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import type { Editor } from '@tiptap/react'
import { mocked, userEvent, waitFor, within } from 'storybook/test'
import { IconTrash } from '@tabler/icons-react'
import { BODY_SLOT, type FolderSummary, type ForeignObject } from '@estiva-app/interop'
import { serializeBlockDocument, type SignedEvent } from '@estiva-app/protocol'
import { AppProvider, MenuItem, MenuSeparator, ToastProvider, useToast } from '@estiva-app/ui'
import { ConceptComment } from '../../comments/CommentsColumn'
import type { CommentItem, Thread } from '../../comments/comments'
import { useThreads } from '../../comments/useThreads'
import { ConceptBlockRows } from '../../document/LiveDocument'
import { whenOf } from '../../home/recent'
import { query, viewerPubkey } from '../../relay/bridge'
import { ConceptSide, FilePage } from '../../pages/FilePage'
import { answer, factsOf } from '../../pages/fixtures/relay'
import { KATERINA, MIKY, threadsOn } from '../../pages/fixtures/shipFiles'
import { BlockMarkButtons, blockWashCss } from './BlockMarks'
import { ItemPanel } from './ItemPanel'
import { LeafFrame, leafPage, type StoryInitiative, type StoryTeam } from './LeafFrame'
import { InHeader, MarkedLines, tipOf, type MarkedReply } from './LeafComments'
import { MarkAfterRows, MarkAsRows, MarkChip, MarkedNotice, TYPE_OF, drawsLine, type ItemType, type Mark, type MarkWord } from './MarkAs'
import { ITEMS, KATERINA as KATERINA_P, MIKY as MIKY_P, PROJECT, TEAM, type Item, type Person } from './fixtures'
import { SURE, suggestFor, useTypedMark } from './TypedMark'
import katerinaPhoto from './assets/katerina.png'
import mikyPhoto from './assets/miky.png'

/*
  CONCEPT — Insights, Journal and Risks in Leaf (prototype issue 009bc509), on today's Leaf (main merged in, kit
  0.128.1) and in Leaf's whole frame, as the app draws it (Katerina, 29 Nov, point 7). Leaf's real FilePage, with the
  block menu's Mark as… (through ConceptBlockRows), a comment's and a reply's ⋯ Mark as…, their chip after the time and
  a thread's marked replies inside its comment (through ConceptComment), as Peek's messages have them (point 6). The
  menus, the panel, the chip, the notice and the toasts are the same files as Peek's (MarkAs, ItemDetail, ItemParts).
  Marking is at once: the title starts as the block's or comment's first line and is edited in the notice, which offers Open.
*/

const FOLDER = '05ed05b2-0687-4be9-a096-7ab21d79fad4'
const DESIGN = '05ed05b2-0687-4be9-a096-7ab21d79fad5'
const SALES = '05ed05b2-0687-4be9-a096-7ab21d79fad6'
const ROOT = 'e'.repeat(63) + '1'
const item = (id: string) => ITEMS.find((i) => i.id === id)!

/** The two people of these stories, with a face each (Katerina, 29 Nov, Peek's: photos, not initials). */
const NAMES: Record<string, string> = { [MIKY]: 'Miky', [KATERINA]: 'Katerina' }
const PERSON: Record<string, Person> = { [MIKY]: MIKY_P, [KATERINA]: KATERINA_P }
const PICTURES: Record<string, string> = { Miky: mikyPhoto, Katerina: katerinaPhoto }
const profile = (pubkey: string): SignedEvent => ({ id: pubkey.slice(0, 63) + '0', sig: '0'.repeat(128), pubkey, kind: 0, created_at: 1_763_000_000, tags: [], content: JSON.stringify({ name: NAMES[pubkey], picture: PICTURES[NAMES[pubkey]] }) })
const PROFILES = [profile(MIKY), profile(KATERINA)]

/*
  Katerina's "Navigation notes" as a real page holds them (Miky, 16 Nov: "whole paragraph, a table, a bullet list,
  a checklist, a note or warning"): a paragraph, a list, a table, a checklist, two callouts, a last paragraph. The
  words come from the fixtures' sources; the table and the checklist say where each app's sidebar stood.
*/
const text = (t: string) => [{ type: 'text', text: t }]
const para = (t: string) => ({ type: 'paragraph', content: text(t) })
const item_ = (t: string, checked?: boolean) => ({ type: 'listItem', ...(checked === undefined ? {} : { attrs: { checked } }), content: text(t) })
const cell = (t: string, header = false) => ({ type: header ? 'tableHeader' : 'tableCell', content: [para(t)] })
const row = (cells: string[], header = false) => ({ type: 'tableRow', content: cells.map((c) => cell(c, header)) })
const BLOCKS: { id: string; words: string; node: Record<string, unknown> }[] = [
  { id: 'n1', words: 'One search for everything', node: para(`${item('i4').source!.quote} Katerina looks for a thing, not for an app: she does not want to know whether it is a message, an issue or a page before she finds it.`) },
  {
    id: 'n2',
    words: 'What we keep hitting',
    node: { type: 'bulletList', content: [item_(item('i1').source!.quote), item_('Ship’s and Leaf’s sidebars work differently from Peek’s; a first-time reader sees it at once.'), item_('Being a member of many Ship issues is noisy.')] },
  },
  {
    id: 'n3',
    words: 'Where each sidebar starts',
    node: { type: 'table', content: [row(['App', 'Top of the sidebar', 'Folders'], true), row(['Peek', 'Teams and Topics', 'Gone']), row(['Ship', 'Projects and Issues', 'Listed']), row(['Leaf', 'Documents', 'Listed'])] },
  },
  {
    id: 'n4',
    words: 'Same sidebar everywhere',
    node: { type: 'bulletList', content: [item_('Teams and Topics at the top in Peek', true), item_('The same sidebar in Ship', false), item_('The same sidebar in Leaf', false), item_('An open file selects its team and topic', false)] },
  },
  { id: 'n5', words: item('r3').source!.quote, node: { type: 'blockquote', attrs: { tone: 'warning' }, content: text(item('r3').source!.quote) } },
  { id: 'n6', words: item('j1').source!.quote, node: { type: 'blockquote', attrs: { tone: 'note' }, content: text(item('j1').source!.quote) } },
  { id: 'n7', words: item('r5').source!.quote, node: para(item('r5').source!.quote) },
]
const textOf = Object.fromEntries(BLOCKS.map((b) => [b.id, b.words]))

/** The page as blocks with ids, so a block's menu can mark it and a story can draw its label by id. */
const blocksDoc = () => serializeBlockDocument({ type: 'doc', content: BLOCKS.map((b) => withIds(b.node, b.id)) } as unknown as Parameters<typeof serializeBlockDocument>[0])
/** Every block has an id, nested ones too (§13.3): a list's items, a table's rows and cells, a callout's paragraph. */
function withIds(node: Record<string, unknown>, id: string): Record<string, unknown> {
  const content = node.content as Record<string, unknown>[] | undefined
  const blocks = content && content.length && content[0].type !== 'text' ? content.map((c, i) => withIds(c, `${id}-${i}`)) : content
  return { ...node, id, ...(blocks ? { content: blocks } : {}) }
}

/** Items for the blocks that are not among the fixtures' sources: the table and the checklist. */
const TABLE_INSIGHT: Item = { ...item('i2'), id: 't1', category: 'Product', title: 'Each app’s sidebar starts somewhere else', summary: 'Peek starts with Teams and Topics; Ship with Projects and Issues; Leaf with Documents.', source: { app: 'Leaf', what: 'block', place: 'Navigation notes', author: KATERINA_P, quote: 'App · Top of the sidebar · Folders — Peek: Teams and Topics, gone; Ship: Projects and Issues, listed; Leaf: Documents, listed.' } }
const CHECKLIST_UPDATE: Item = { ...item('j3'), id: 'u1', title: 'Same sidebar everywhere: Peek done, Ship and Leaf next', summary: 'One of four done.', details: undefined, source: { app: 'Leaf', what: 'block', place: 'Navigation notes', author: KATERINA_P, quote: '☑ Teams and Topics at the top in Peek · ☐ The same sidebar in Ship · ☐ The same sidebar in Leaf · ☐ An open file selects its team and topic' } }
/** The item a marked block opens. */
// The Decision opened beside this document comes from this document's own callout, not from a Ship comment (review, 17 Nov).
const CALLOUT_DECISION: Item = { ...item('j1'), source: { app: 'Leaf', what: 'block', place: 'Navigation notes', author: KATERINA_P, quote: textOf.n6 ?? '' } }
const ITEM_OF: Record<string, Item> = { n1: item('i4'), n2: item('i1'), n3: TABLE_INSIGHT, n4: CHECKLIST_UPDATE, n5: item('r3'), n6: CALLOUT_DECISION, n7: item('r5') }

/** The Leaf page "Navigation notes", Katerina's. */
function navigationNotes(): ForeignObject {
  return {
    kind: 30842,
    ref: `30842:${KATERINA}:navigation-notes`,
    address: `30842:${KATERINA}:navigation-notes`,
    folder: FOLDER,
    naddr: 'naddr1navigationnotes',
    eventId: ROOT,
    meta: [],
    actions: [],
    slots: {
      title: { value: 'Navigation notes' },
      subtitle: { value: 'What we keep hitting in the sidebar, in Peek, Ship and Leaf.' },
      [BODY_SLOT]: { value: blocksDoc(), format: 'blocks' },
    },
  } as unknown as ForeignObject
}

/** The page's team, as the app hands FilePage its teams: its one chip after the name says Estiva HQ. */
const FOLDERS = [{ id: FOLDER, name: TEAM, hasState: true, addresses: [`30842:${KATERINA}:navigation-notes`] }] as unknown as FolderSummary[]

/** Leaf's sidebar for these stories: your two teams, one other, and three initiatives, the first listing this page. */
const TEAMS: StoryTeam[] = [
  { id: FOLDER, name: TEAM, pages: [navigationNotes(), leafPage(KATERINA, 'cross-app-navigation-concepts', 'Cross-app navigation concepts', FOLDER), leafPage(MIKY, 'weekly-notes', 'Weekly notes', FOLDER)] },
  { id: DESIGN, name: 'Design', pages: [leafPage(KATERINA, 'type-scale-notes', 'Type scale notes', DESIGN)] },
  { id: SALES, name: 'Sales', pages: [leafPage(MIKY, 'pricing-questions', 'Pricing questions', SALES)] },
]
const INITIATIVES: StoryInitiative[] = [
  { address: `30840:${KATERINA}:universal-navigation`, title: 'Universal Navigation', files: [navigationNotes()] },
  { address: `30840:${MIKY}:friday-meetings`, title: 'Friday Meetings', files: [] },
  { address: `30840:${MIKY}:release-notes`, title: 'Release notes', files: [] },
]

/** A whole-page comment as the column holds it, with its own id. */
function comment(id: string, by: string, body: string, minutesAgo: number): CommentItem {
  const at = Math.floor(Date.now() / 1000) - minutesAgo * 60
  const event: SignedEvent = { id, sig: '0'.repeat(128), pubkey: by, kind: 1111, created_at: at, tags: [], content: body }
  return { id, by, at: at * 1000, body, edited: false, files: [], cards: [], reactions: [], event }
}

const SIDEBAR = 'd'.repeat(62) + '01'
const BELONGS = 'd'.repeat(62) + '02'
const reply = (n: number) => 'd'.repeat(61) + `r${n}`
// threadsOn's own comment (Katerina's question, 42 minutes ago) has the id 'c'×62 + '42' and stays unmarked here.

/**
 * The thread under Miky's comment, in the words Peek's thread has (point 6: the same in both apps): Katerina's
 * decision and Miky's concern in it are marked; the plain replies between are not.
 */
const SIDEBAR_REPLIES: CommentItem[] = [
  comment(reply(1), KATERINA, 'Topics is fine. Initiatives feels big for a two-week project.', 85),
  comment(reply(2), MIKY, 'An initiative holds several projects; a project stays a project.', 80),
  comment(reply(3), KATERINA, 'Let’s go with Teams and Topics at the top and drop Folders from the sidebar completely.', 50),
  comment(reply(4), MIKY, 'Agreed.', 45),
  comment(reply(5), MIKY, 'What is new in Ship and Leaf needs more thinking before we build it.', 30),
]
const REPLY_MARKS = (): Record<string, Mark> => ({
  [reply(3)]: marked('journal', 'Decision', 'The sidebar shows Teams and Topics, never Folders'),
  [reply(5)]: marked('risk', 'Concern', 'Ship and Leaf “what is new” needs more thinking', 'accepted'),
})

/** The page's comments: threadsOn's thread, and two more with real words — Miky's on the sidebar, Katerina's on where a file belongs. */
function threads(file: ForeignObject, replies = false) {
  const state = threadsOn(file)
  const more: Thread[] = [
    { id: SIDEBAR, root: comment(SIDEBAR, MIKY, item('i2').source!.quote, 90), replies: replies ? SIDEBAR_REPLIES : [], resolved: false },
    { id: BELONGS, root: comment(BELONGS, KATERINA, item('i1').source!.quote, 60), replies: [], resolved: false },
  ]
  return { ...state, threads: [...more, ...(state.threads ?? [])] }
}
/** Every comment and reply of the page, by id: what a mark on one opens, and who wrote it. */
const COMMENTS: Record<string, CommentItem> = Object.fromEntries(threads(navigationNotes(), true).threads.flatMap((t) => (t.root ? [t.root, ...t.replies] : t.replies)).map((c) => [c.id, c]))

const firstLine = (text: string) => text.split(/(?<=[.!?])\s/)[0].slice(0, 80)
const marked = (type: ItemType, word: MarkWord, title: string, status: Mark['status'] = 'accepted'): Mark => ({ type, word, title, href: '#', status })

/**
 * The item a mark opens: a block's own, else the fixture of its title, else one made from the mark as Mark as… makes
 * it — its source the block, comment or reply it was made from, in this page.
 */
function itemFor(id: string, mark: Mark, words: string, what: 'block' | 'comment', author: Person, markedBy: Person = MIKY_P): Item {
  if (ITEM_OF[id] && what === 'block') return ITEM_OF[id]
  const source = { app: 'Leaf' as const, what, place: 'Navigation notes', author, quote: words }
  const known = ITEMS.find((i) => i.title === mark.title)
  if (known) return { ...known, status: mark.status, source }
  return { id: `leaf-${id}`, type: mark.type, word: mark.word, title: mark.title, status: mark.status, at: 'Today', day: '2026-11-19', team: TEAM, about: { kind: 'project', title: PROJECT }, markedBy, source }
}

/**
 * The concept hooks around the real page: Mark as… in the block menu and in a comment's or reply's ⋯; a marked block's
 * button in its right margin; a comment's chip after its time and its thread's marked replies; the item beside the
 * page, in the comments' place; the notice and the toasts, bottom-left where Leaf's own stand.
 */
function Marking({ children, blocks = {}, comments = {}, changed = [], open: open0, viewer }: { children: ReactNode; blocks?: Record<string, Mark>; comments?: Record<string, Mark>; changed?: string[]; open?: string; viewer: string }) {
  const [marks, setMarks] = useState<Record<string, Mark | undefined>>({ ...blocks, ...comments })
  const marksNow = useRef(marks)
  marksNow.current = marks
  const page = useRef<HTMLDivElement>(null)
  const [typed, setTyped] = useState<Record<string, string>>({})
  const [notice, setNotice] = useState<{ word: MarkWord; id: string }>()
  const { showToast } = useToast()
  // What a block's or comment's mark opens, and whom it is by.
  const sourceOf = (id: string): { words: string; what: 'block' | 'comment'; author: Person } => {
    const c = COMMENTS[id]
    if (c) return { words: c.body, what: 'comment', author: PERSON[c.by] ?? MIKY_P }
    // A line written here by whoever reads (marked as they wrote it) is theirs; the page's own blocks are Katerina's.
    const words = page.current?.querySelector(`[data-block-id="${id}"]`)?.textContent || typed[id] || textOf[id] || ''
    return { words, what: 'block', author: textOf[id] ? KATERINA_P : (PERSON[viewer] ?? MIKY_P) }
  }
  const [opened, setOpened] = useState<Item | undefined>(() => (open0 && marks[open0] ? itemFor(open0, marks[open0]!, textOf[open0] ?? '', 'block', KATERINA_P) : undefined))
  const openItem = (id: string) => {
    const m = marksNow.current[id]
    if (!m) return
    const s = sourceOf(id)
    setOpened(itemFor(id, m, s.words, s.what, s.author, PERSON[viewer] ?? MIKY_P))
  }
  // The title starts from the block's first line and is edited in the notice (record: an item shows its source as marked).
  const mark = (id: string, words: string, word: MarkWord, quiet = false) => {
    setMarks((m) => ({ ...m, [id]: marked(TYPE_OF[word], word, firstLine(words)) }))
    if (!quiet) setNotice({ word, id })
  }
  const retitle = (id: string, title: string) => setMarks((m) => (m[id] ? { ...m, [id]: { ...m[id], title } } : m))
  const unmark = (id: string) => setMarks((m) => ({ ...m, [id]: undefined }))
  const markerOf = () => (viewer === MIKY ? 'you' : 'Miky')

  // Marking as you write (trial, Miky 19 Nov): a symbol alone in a block and Enter, or Ctrl/⌘ + . and a symbol, marks
  // the block the caret is in, a new one included.
  const picker = useTypedMark(page, {
    block: '[data-block-id]',
    onMark: (w, el) => {
      const id = el.dataset.blockId
      if (!id) return
      setTyped((t) => ({ ...t, [id]: el.textContent ?? '' }))
      mark(id, el.textContent || 'A new block', w)
    },
    onUnmark: (el) => {
      const id = el.dataset.blockId
      if (!id || !marksNow.current[id]) return false
      unmark(id)
      return true
    },
  })
  // The model's suggestion when you pause in a block (Miky, 19 Nov; a document has no send): sure marks the block at
  // once, with Undo; unsure is only offered, and goes when you ignore it. A block is offered once. Both are the kit's
  // neutral toast, bottom-left (Katerina, 29 Nov, point 4), never over the words being written.
  const offered = useRef<string[]>([])
  useEffect(() => {
    const root = page.current
    if (!root) return
    let t: ReturnType<typeof setTimeout>
    const read = () => {
      clearTimeout(t)
      const n = window.getSelection()?.anchorNode
      const el = (n?.nodeType === Node.ELEMENT_NODE ? (n as Element) : n?.parentElement)?.closest('[data-block-id]') as HTMLElement | null
      const id = el?.dataset.blockId
      t = setTimeout(() => {
        const words = el?.textContent ?? ''
        const s = suggestFor(words)
        if (!id || !s || marksNow.current[id] || offered.current.includes(id)) return
        offered.current.push(id)
        setTyped((all) => ({ ...all, [id]: words }))
        if (s.confidence >= SURE) {
          mark(id, words, s.word, true)
          showToast({ label: `Suggested: this block is marked as ${s.word}.`, type: 'neutral', actionLabel: 'Undo', onAction: () => unmark(id), durationMs: 0 })
        } else showToast({ label: `Mark this block as ${s.word}?`, type: 'neutral', actionLabel: 'Mark', onAction: () => mark(id, words, s.word), durationMs: 10_000 })
      }, 900)
    }
    root.addEventListener('input', read)
    return () => (root.removeEventListener('input', read), clearTimeout(t))
  })

  const labels = Object.fromEntries(Object.entries(marks).flatMap(([id, m]) => (m && drawsLine(m) && (textOf[id] || id in typed) ? [[id, m.word]] : [])))
  // A block's menu: Mark as…, or Open and, apart and last, Delete highlight in the look of that menu's own Delete
  // (Katerina, 29 Nov, Q3: red, its bin icon, after a line; the kit adds Leaf's rows only after Comment).
  const blockRows = (id: string) => (
    <>
      <MarkAsRows mark={marks[id]} onMark={(w) => mark(id, sourceOf(id).words, w)} onOpen={() => openItem(id)} />
      {drawsLine(marks[id]) && (
        <>
          <MenuSeparator />
          <MenuItem label="Delete highlight" destructive leading={<IconTrash size={16} stroke={1.5} />} onClick={() => unmark(id)} />
        </>
      )}
    </>
  )
  // A comment's and a reply's, as Peek's message: the rows in its ⋯, Delete highlight before Delete, the chip after the
  // time; a thread's marked replies inside its comment.
  const commentHooks = {
    menu: (id: string, body: string) => <MarkAsRows mark={marks[id]} onMark={(w) => mark(id, body, w)} onOpen={() => openItem(id)} />,
    // Only a marked comment or reply has it: an element that draws nothing still counts as rows to the kit's menu, which
    // then draws a divider with nothing under it (Katerina, 29 Nov; Peek's the same).
    menuAfter: (id: string) => (drawsLine(marks[id]) ? <MarkAfterRows mark={marks[id]} onUnmark={() => unmark(id)} /> : null),
    below: (id: string) => {
      const lines: MarkedReply[] = SIDEBAR_REPLIES.filter(() => id === SIDEBAR).flatMap((r) => {
        const m = marks[r.id]
        return m && drawsLine(m) ? [{ id: r.id, name: NAMES[r.by] ?? 'Someone', picture: PICTURES[NAMES[r.by] ?? ''], text: r.body, time: whenOf(r.at, Date.now()), mark: m, by: markerOf() }] : []
      })
      return lines.length ? <MarkedLines replies={lines} onOpenItem={(r) => openItem(r.id)} /> : null
    },
    wrap: (id: string, card: ReactNode) => {
      const m = marks[id]
      return <InHeader label={m && drawsLine(m) ? <MarkChip word={m.word} tooltip={tipOf(m, markerOf())} onOpen={() => openItem(id)} /> : null}>{card}</InHeader>
    },
  }
  return (
    <ConceptBlockRows.Provider value={blockRows}>
      <ConceptComment.Provider value={commentHooks}>
        <ConceptSide.Provider value={opened ? <ItemPanel key={opened.id} item={opened} me={viewer === KATERINA ? 'katerina' : 'miky'} onClose={() => setOpened(undefined)} /> : null}>
          <style>{blockWashCss(labels, changed)}</style>
          <div ref={page} className="contents">
            {children}
          </div>
          <BlockMarkButtons root={page} marks={labels} changed={changed} onOpen={openItem} />
          {picker}
          {notice && (
            <MarkedNotice
              key={`${notice.id}-${notice.word}`}
              word={notice.word}
              team={TEAM}
              title={marks[notice.id]?.title}
              onTitle={(t) => retitle(notice.id, t)}
              onOpen={() => openItem(notice.id)}
              onClose={() => setNotice(undefined)}
            />
          )}
        </ConceptSide.Provider>
      </ConceptComment.Provider>
    </ConceptBlockRows.Provider>
  )
}

const meta = {
  title: 'Concept/Insights, Journal and Risks',
  component: FilePage,
  parameters: { layout: 'fullscreen' },
  args: { file: navigationNotes(), loading: false, folders: FOLDERS },
  // The relay's answers, handed in as Pages/File page does. Miky is reading, unless a story says Katerina.
  beforeEach: ({ args, parameters }) => {
    const file = args.file
    if (file) mocked(useThreads).mockReturnValue(threads(file, !!parameters.replies))
    mocked(viewerPubkey).mockReturnValue(parameters.viewer ?? MIKY)
    mocked(query).mockImplementation(async (filters) =>
      filters.some((f) => Array.isArray(f.kinds) && f.kinds.includes(0)) ? PROFILES : file ? answer(factsOf(file), filters) : [],
    )
  },
  decorators: [
    (Story) => (
      <AppProvider navigate={() => undefined} pictureFor={(name) => PICTURES[name]}>
        <ToastProvider>
          <div className="flex h-screen flex-col">
            <Story />
          </div>
        </ToastProvider>
      </AppProvider>
    ),
  ],
} satisfies Meta<typeof FilePage>

export default meta
type Story = StoryObj<typeof meta>

/** The page in Leaf's frame, the concept's hooks around it; `viewer` is who reads it. */
const page =
  (blocks: Record<string, Mark>, more: Omit<Parameters<typeof Marking>[0], 'children' | 'blocks' | 'viewer'> = {}) =>
  (args: Story['args'], { parameters }: { parameters: { viewer?: string } }) => {
    const viewer = parameters.viewer ?? MIKY
    return (
      <LeafFrame teams={TEAMS} yours={[FOLDER, DESIGN]} initiatives={INITIATIVES} open={navigationNotes()} me={NAMES[viewer]} picture={PICTURES[NAMES[viewer]]}>
        <Marking blocks={blocks} viewer={viewer} {...more}>
          <FilePage {...(args as Parameters<typeof FilePage>[0])} />
        </Marking>
      </LeafFrame>
    )
  }

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms))

/** A story whose marked block sits low on the page scrolls it into view as it opens, the page in Leaf's frame being shorter. */
const showBlock =
  (id: string) =>
  async ({ canvasElement }: { canvasElement: HTMLElement }) => {
    const block = await waitFor(
      () => {
        const el = canvasElement.querySelector(`[data-block-id="${id}"]`)
        if (!el) throw new Error('the page is not drawn yet')
        return el
      },
      { timeout: 8000 },
    )
    await pause(300)
    block.scrollIntoView({ block: 'center' })
  }

/** A whole paragraph marked as an Insight: its button sits in the right margin, level with its first line, clear of the ⠿ handle. */
export const MarkedParagraph: Story = { render: page({ n1: marked('insight', 'Insight', item('i4').title, 'accepted') }) }

/** A bullet list and a checklist, each marked whole: an Insight on the list, an Update on the checklist. */
export const MarkedLists: Story = {
  render: page({ n2: marked('insight', 'Insight', item('i1').title, 'proposed'), n4: marked('journal', 'Update', CHECKLIST_UPDATE.title, 'accepted') }),
}

/** A table marked as an Insight. */
export const MarkedTable: Story = { render: page({ n3: marked('insight', 'Insight', TABLE_INSIGHT.title, 'proposed') }) }

/** Two callouts: the warning marked as a Question (a Risk), the note as a Decision (a Journal entry). */
export const MarkedCallouts: Story = {
  render: page({ n5: marked('risk', 'Question', item('r3').title, 'open'), n6: marked('journal', 'Decision', item('j1').title, 'proposed') }),
  play: showBlock('n5'),
}

/**
 * The block menu's Mark as, opened: Highlight first, then the seven words, each with the symbol that marks it as you
 * write, in the kit's key; the row's own key, Ctrl ., beside its arrow (as Peek's message menu).
 */
export const MarkAsMenu: Story = {
  render: page({}),
  play: async ({ canvasElement }) => {
    const block = await waitFor(() => {
      const el = canvasElement.querySelector('[data-block-id="n2"]')
      if (!el) throw new Error('the page is not drawn yet')
      return el as HTMLElement
    }, { timeout: 8000 })
    await pause(600)
    await userEvent.hover(block)
    await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Block menu' }))
    await userEvent.hover(await within(document.body).findByText('Mark as', { exact: true }))
  },
}

/**
 * Trial (Miky, 19 Nov): mark as you write. The story writes it itself as it opens: a new line after the last paragraph,
 * `?` alone on it and Enter — the `?` goes, the line wears Question in the margin and the notice opens — then the
 * line's words. To try it by hand: click at the end of any paragraph, press Enter for a new block, type `?` alone and
 * press Enter. Or press Ctrl/⌘ + . in any block and type a symbol (`!` `*` `?` `[]` `=` `:` `~` `!!`) or pick a row.
 */
export const MarkAsYouWrite: Story = {
  render: page({}),
  play: async ({ canvasElement }) => {
    const el = await waitFor(() => {
      // The body's editor: the one holding the blocks (the title is an editor of its own).
      const pm = canvasElement.querySelector('[data-block-id="n7"]')?.closest('.ProseMirror') as (HTMLElement & { editor?: Editor }) | null
      if (!pm?.editor) throw new Error('the page is not drawn yet')
      return pm
    }, { timeout: 8000 })
    await pause(600)
    const editor = el.editor!
    editor.chain().focus('end').splitBlock().insertContent('?').run()
    await pause(300)
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    await pause(400)
    editor.chain().focus('end').insertContent('Who moves the files once Folders are gone?').run()
  },
}

/**
 * Trial (Miky, 19 Nov): the list highlighted, not sorted yet (grey: its block menu offers Sort as…), and the checklist
 * marked as a To-do (green), which Ship then lists under the project's Scope to decide.
 */
export const MarkedHighlightAndToDo: Story = {
  render: page({ n2: marked('highlight', 'Highlight', 'Are there highlights the seven words don’t cover?', 'proposed'), n4: marked('todo', 'To-do', 'Finish the checklist before the prototype review', 'open') }),
  play: showBlock('n3'),
}

/** A marked callout above a paragraph changed since your last visit: Question in its colour, the change in grey, both in the margin. */
export const MarkedBesideChanged: Story = { render: page({ n5: marked('risk', 'Question', item('r3').title, 'open') }, { changed: ['n7'] }), play: showBlock('n6') }

/** The label opened: the Decision beside the page, in the comments' place; ✕ brings the comments back. */
export const MarkOpenBeside: Story = { render: page({ n6: marked('journal', 'Decision', item('j1').title, 'proposed'), n3: marked('insight', 'Insight', TABLE_INSIGHT.title, 'proposed') }, { open: 'n6' }) }

/** A comment marked as an Insight: its chip after the time, as Peek's message wears it; the others offer Mark as… in their ⋯. */
export const MarkedComment: Story = { render: page({}, { comments: { [SIDEBAR]: marked('insight', 'Insight', item('i2').title, 'proposed') } }) }

/**
 * Bubble up, as Peek's thread (Katerina, 29 Nov, point 6): Katerina's decision and Miky's concern in the thread under
 * Miky's comment were marked, so they show inside his comment, one line each, with the thread's replies row under them.
 */
export const MarkedReplies: Story = { parameters: { replies: true }, render: page({}, { comments: REPLY_MARKS() }) }

/** The thread opened under its comment, as Leaf opens one: every reply, the marked ones with their chips after the time; the lines step aside. */
export const MarkedRepliesOpen: Story = {
  parameters: { replies: true },
  render: page({}, { comments: REPLY_MARKS() }),
  play: async ({ canvasElement }) => {
    await pause(600)
    await userEvent.click(await within(canvasElement).findByRole('button', { name: /^5 replies/ }))
  },
}

/** The last paragraph was marked as a Concern and that Risk was Rejected: drawn unmarked, no label, and its menu offers Mark as… again. */
export const RejectedLeavesNoLabel: Story = { render: page({ n7: marked('risk', 'Concern', item('r5').title, 'rejected') }), play: showBlock('n7') }

/** Katerina reading her own page: the list Miky marked as an Insight shows the same label to her, Delete highlight in its menu. */
export const KaterinasView: Story = { parameters: { viewer: KATERINA }, render: page({ n2: marked('insight', 'Insight', item('i1').title, 'proposed') }) }

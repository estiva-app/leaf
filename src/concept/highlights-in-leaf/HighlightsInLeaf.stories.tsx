import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { mocked, userEvent, waitFor, within } from 'storybook/test'
import { IconBold, IconCode, IconHighlight, IconItalic, IconLink, IconMessagePlus, IconTrash, IconUnderline } from '@tabler/icons-react'
import { BODY_SLOT, type FolderSummary, type ForeignObject } from '@estiva-app/interop'
import { serializeBlockDocument, type SignedEvent } from '@estiva-app/protocol'
import { AppProvider, Avatar, Card, Divider, IconButton, MenuItem, MenuSeparator, ToastProvider } from '@estiva-app/ui'
import { useThreads } from '../../comments/useThreads'
import { ConceptBlockRows } from '../../document/LiveDocument'
import { query, viewerPubkey } from '../../relay/bridge'
import { ConceptSide, FilePage } from '../../pages/FilePage'
import { answer, factsOf } from '../../pages/fixtures/relay'
import { KATERINA, MIKY, threadsOn } from '../../pages/fixtures/shipFiles'
import { BlockMarkButtons } from './BlockMarks'
import { ItemPanel } from './ItemPanel'
import { LeafFrame, leafPage, type StoryInitiative, type StoryTeam } from './LeafFrame'
import { MarkAsRows, MarkedNotice, TYPE_OF, wordColour, type MarkWord } from './MarkAs'
import { CLAUDE, KATERINA as KATERINA_P, MIKY as MIKY_P, TEAM, type Item, type Person, type Source } from './fixtures'
import { acceptedStatus } from './ItemParts'
import katerinaPhoto from './assets/katerina.png'
import mikyPhoto from './assets/miky.png'

/*
  CONCEPT — Highlights marked in a Leaf document (Ship issue cccd9607), on today's Leaf (origin/main, 8 Dec) and in
  Leaf's whole frame. Leaf's real FilePage; the concept adds Mark as… to the block menu (ConceptBlockRows), the marks on
  the page, and the highlight beside the page in the comments' place (ConceptSide). Starts from the 29 November stories
  (concept/insights-journal-risks), with this project's calls (8 Dec):
  - a highlight points at the exact words, as a comment does: a sentence, or a whole block;
  - the mark is the comment's wash on the words, plus the side edge in the word's colour (Katerina, 29 Nov);
  - Leaf makes highlights and never answers for them (Miky, 8 Dec): readers edit, comment on or delete one; no status,
    no Accept, no project. Claude's highlights you have not opened yet are a hint: a dotted line and a half-strength
    button, never a wash (`waiting` in the code means "unopened by you");
  - a highlight keeps the words it quotes, and opens on the passage as it read when marked.
  The page is made up for these stories. Never merged.
*/

const FOLDER = '05ed05b2-0687-4be9-a096-7ab21d79fad4'
const DESIGN = '05ed05b2-0687-4be9-a096-7ab21d79fad5'
const ROOT = 'e'.repeat(63) + '1'
const PAGE_TITLE = 'Call about navigation, 3 Dec'

const NAMES: Record<string, string> = { [MIKY]: 'Miky', [KATERINA]: 'Katerina' }
const PICTURES: Record<string, string> = { Miky: mikyPhoto, Katerina: katerinaPhoto }
const profile = (pubkey: string): SignedEvent => ({ id: pubkey.slice(0, 63) + '0', sig: '0'.repeat(128), pubkey, kind: 0, created_at: 1_763_000_000, tags: [], content: JSON.stringify({ name: NAMES[pubkey], picture: PICTURES[NAMES[pubkey]] }) })
const PROFILES = [profile(MIKY), profile(KATERINA)]

/*
  The meeting page as a transcript page holds one: who took part, the summary a model wrote, then what was said, one
  block per turn. Claude marks only the turns, never the summary.
*/
const text = (t: string) => [{ type: 'text', text: t }]
const para = (t: string) => ({ type: 'paragraph', content: text(t) })
const heading = (t: string) => ({ type: 'heading', attrs: { level: 2 }, content: text(t) })
const TURN: Record<string, { by: Person; words: string }> = {
  t1: { by: MIKY_P, words: 'Me: Let’s start with the sidebar. I opened Ship this morning and went looking for the design topic in the wrong place twice.' },
  t2: { by: KATERINA_P, words: 'Them: Same for me. I look for a thing, not for an app. I don’t want to know whether it is a message or a page before I find it. Can we have one search for everything?' },
  t3: { by: MIKY_P, words: 'Me: Okay. Then we keep Teams and Topics at the top in every app and drop Folders from the sidebar completely.' },
  t4: { by: KATERINA_P, words: 'Them: Fine with me. My worry is the people who live in Ship all day: being a member of many issues is already noisy, and this could make it worse.' },
  t5: { by: MIKY_P, words: 'Me: Fair. I’ll write down what Ship shows by default before we build it.' },
  t6: { by: KATERINA_P, words: 'Them: And who looks at the Leaf sidebar? Nobody has opened it since October.' },
  t7: { by: MIKY_P, words: 'Me: I’ll take Leaf. Let’s show the new sidebar to each other on Friday.' },
  t8: { by: KATERINA_P, words: 'Them: Good. Unrelated, but the pricing page still says “folders” everywhere.' },
}
const REWORDED_T3 = 'Me: Okay. Then we keep Teams and Topics at the top in every app, and Folders leave the sidebar.'
const blocksOf = (turns: Record<string, string>) => [
  { id: 'p0', node: para('Miky (Me), Katerina (Them) · 3 December, 25 minutes') },
  { id: 'h1', node: heading('Summary') },
  { id: 's1', node: { type: 'bulletList', content: [{ type: 'listItem', content: text('The sidebar shows Teams and Topics in every app; Folders leave it.') }, { type: 'listItem', content: text('Ship’s defaults to be written down first; Leaf’s sidebar reviewed on Friday.') }] } },
  { id: 'h2', node: heading('Transcript') },
  ...Object.entries(turns).map(([id, words]) => ({ id, node: para(words) })),
]
const TURNS = Object.fromEntries(Object.entries(TURN).map(([id, t]) => [id, t.words]))

/** Every block has an id, nested ones too (§13.3). */
function withIds(node: Record<string, unknown>, id: string): Record<string, unknown> {
  const content = node.content as Record<string, unknown>[] | undefined
  const blocks = content && content.length && content[0].type !== 'text' ? content.map((c, i) => withIds(c, `${id}-${i}`)) : content
  return { ...node, id, ...(blocks ? { content: blocks } : {}) }
}
const docOf = (turns: Record<string, string>) =>
  serializeBlockDocument({ type: 'doc', content: blocksOf(turns).map((b) => withIds(b.node, b.id)) } as unknown as Parameters<typeof serializeBlockDocument>[0])

/** The meeting page, Miky's, filed in Estiva HQ. */
function meetingPage(turns: Record<string, string> = TURNS): ForeignObject {
  return {
    kind: 30842,
    ref: `30842:${MIKY}:call-about-navigation`,
    address: `30842:${MIKY}:call-about-navigation`,
    folder: FOLDER,
    naddr: 'naddr1callaboutnavigation',
    eventId: ROOT,
    meta: [],
    actions: [],
    slots: { title: { value: PAGE_TITLE }, [BODY_SLOT]: { value: docOf(turns), format: 'blocks' } },
  } as unknown as ForeignObject
}
const FOLDERS = [{ id: FOLDER, name: TEAM, hasState: true, addresses: [`30842:${MIKY}:call-about-navigation`] }] as unknown as FolderSummary[]
const TEAMS: StoryTeam[] = [
  { id: FOLDER, name: TEAM, pages: [meetingPage(), leafPage(KATERINA, 'cross-app-navigation-concepts', 'Cross-app navigation concepts', FOLDER), leafPage(MIKY, 'weekly-notes', 'Weekly notes', FOLDER)] },
  { id: DESIGN, name: 'Design', pages: [leafPage(KATERINA, 'type-scale-notes', 'Type scale notes', DESIGN)] },
]
const INITIATIVES: StoryInitiative[] = [{ address: `30840:${MIKY}:friday-meetings`, title: 'Meeting notes', files: [meetingPage()] }]

/** A highlight on the page: a sentence of a block (`quote`), or the whole block; Claude's or a person's; unopened by you or opened. */
interface Hl {
  id: string
  block: string
  quote?: string
  word: MarkWord
  title: string
  by: Person
  waiting?: boolean
  source?: Partial<Source>
  /** 14 Dec, A+C: the note Claude drafts under the title when it marks; a mark by hand starts without one. */
  note?: string
  review?: Item['review']
}
const hl = (id: string, block: string, word: MarkWord, title: string, more: Partial<Hl> = {}): Hl => ({ id, block, word, title, by: CLAUDE, ...more })

/** Claude's run on the page: one Decision from last week's run you already opened, the rest unopened. */
const KEPT_DECISION = hl('a', 't3', 'Decision', 'The sidebar shows Teams and Topics in every app, never Folders', { quote: 'we keep Teams and Topics at the top in every app and drop Folders from the sidebar completely' })
const RUN: Hl[] = [
  KEPT_DECISION,
  hl('c', 't2', 'Insight', 'People look for a thing, not for the app it is in', { quote: 'I look for a thing, not for an app.', waiting: true }),
  hl('d', 't2', 'Question', 'One search for everything?', { quote: 'Can we have one search for everything?', waiting: true }),
  hl('b', 't4', 'Concern', 'Being a member of many issues is already noisy in Ship', { quote: 'being a member of many issues is already noisy, and this could make it worse', waiting: true, note: 'Katerina, who lives in Ship all day, expects the new sidebar to add to the noise of the issues she is a member of. Worth checking Ship’s default view before the sidebar ships.' }),
  hl('e', 't5', 'To-do', 'Write down what Ship shows by default before building it', { waiting: true }),
  hl('f', 't6', 'Question', 'Who looks at the Leaf sidebar?', { quote: 'who looks at the Leaf sidebar?', waiting: true }),
  hl('g', 't7', 'Decision', 'Show each other the new sidebar on Friday', { quote: 'Let’s show the new sidebar to each other on Friday.', waiting: true }),
]
const byHand = (h: Hl, who: Person = MIKY_P): Hl => ({ ...h, by: who, waiting: false, note: undefined })

/** The highlight a mark opens, as the panel beside the page draws it. */
function itemOf(h: Hl, turns: Record<string, string>): Item {
  const type = TYPE_OF[h.word]
  const quote = h.quote ?? TURN[h.block]?.words ?? ''
  return {
    id: h.id,
    type,
    word: h.word,
    title: h.title,
    status: acceptedStatus({ type }), // Leaf keeps no status: one value so the shared panel draws; `waiting` is only "unopened by you"
    at: 'Today',
    day: '2026-12-03',
    team: TEAM,
    markedBy: h.by,
    ...(h.note ? { summary: h.note } : {}),
    ...(h.review ? { review: h.review } : {}),
    ...(h.by.bot ? { why: 'Marked in a run Miky started on this page.' } : {}),
    source: { app: 'Leaf', what: 'block', place: PAGE_TITLE, author: TURN[h.block]?.by ?? MIKY_P, quote, ...(turns[h.block] && turns[h.block] !== TURNS[h.block] ? { now: turns[h.block] } : {}), ...h.source },
  }
}

/** The ranges of the words each highlight points at, found in the editor's text of its block. */
function rangeOf(root: HTMLElement, block: string, quote: string): Range | null {
  const el = root.querySelector(`[data-block-id="${block}"]`)
  if (!el) return null
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const at = (n.textContent ?? '').indexOf(quote)
    if (at < 0) continue
    const r = document.createRange()
    r.setStart(n, at)
    r.setEnd(n, at + quote.length)
    return r
  }
  return null
}

const WORDS_ALL: MarkWord[] = ['Insight', 'Decision', 'Update', 'Concern', 'Question', 'Blocker', 'To-do']
/** The wash and dotted line of every word, drawn by the browser's own text highlights so the editor's DOM is left alone. */
const highlightCss = WORDS_ALL.map((w) => {
  const c = wordColour(w)
  const k = w.replace(/\W/g, '')
  return `::highlight(hl-${k}){background-color:color-mix(in srgb, ${c} 16%, transparent)}::highlight(hl-${k}-wait){text-decoration:underline dotted color-mix(in srgb, ${c} 80%, transparent) 2px;text-underline-offset:4px}`
}).join('\n')

/** The side edge on each block a highlight points into, and the wash on a whole block; faint while only waiting ones. */
function edgeCss(hls: Hl[]): string {
  const blocks = [...new Set(hls.map((h) => h.block))]
  return blocks
    .map((b) => {
      const here = hls.filter((h) => h.block === b)
      const first = here.find((h) => !h.waiting) ?? here[0]
      const c = wordColour(first.word)
      const strong = here.some((h) => !h.waiting)
      const whole = here.find((h) => !h.quote && !h.waiting)
      return (
        `[data-block-id="${b}"]{position:relative}` +
        (whole ? `[data-block-id="${b}"]{background:linear-gradient(to left, color-mix(in srgb, ${c} 7%, transparent), transparent 45%)}` : '') +
        `[data-block-id="${b}"]::before{content:"";position:absolute;top:0;bottom:0;right:-4px;width:2px;border-radius:1px;pointer-events:none;background:${
          strong ? `linear-gradient(to bottom, color-mix(in srgb, ${c} 70%, transparent), transparent)` : `repeating-linear-gradient(to bottom, color-mix(in srgb, ${c} 50%, transparent) 0 4px, transparent 4px 8px)`
        }}` +
        (here.some((h) => !h.quote && h.waiting) ? `[data-block-id="${b}"]{text-decoration:underline dotted color-mix(in srgb, ${c} 80%, transparent) 2px;text-underline-offset:4px}` : '')
      )
    })
    .join('\n')
}

/**
 * The concept around the real page: the marks drawn on the words, a button per highlight in the right margin (a second
 * in one block stands beside the first), Mark as… in the block menu, the highlight beside the page, the notice after a
 * mark by hand, and, for one story, the selection's strip with Mark as… in it.
 */
function Marking({ children, hls: hls0, viewer, open, notice: notice0, strip, turns }: { children: ReactNode; hls: Hl[]; viewer: string; open?: string; notice?: string; strip?: { block: string; quote: string }; turns: Record<string, string> }) {
  const [hls, setHls] = useState(hls0)
  const page = useRef<HTMLDivElement>(null)
  const [opened, setOpened] = useState<string | undefined>(open)
  const [notice, setNotice] = useState<string | undefined>(notice0)
  const [found, setFound] = useState(0)
  const [stripAt, setStripAt] = useState<{ top: number; left: number }>()
  // Wait for the editor to draw the blocks, then draw the words' highlights and the strip.
  useLayoutEffect(() => {
    const root = page.current
    if (!root) return
    if (root.querySelector('[data-block-id="t1"]')) return setFound((n) => n + 1)
    const wait = new MutationObserver(() => root.querySelector('[data-block-id="t1"]') && (wait.disconnect(), setFound((n) => n + 1)))
    wait.observe(root, { childList: true, subtree: true })
    return () => wait.disconnect()
  }, [])
  useEffect(() => {
    const root = page.current
    if (!root || !found || !('highlights' in CSS)) return
    const sets: Record<string, Range[]> = {}
    for (const h of hls) {
      if (!h.quote) continue
      const r = rangeOf(root, h.block, h.quote)
      if (!r) continue
      const key = `hl-${h.word.replace(/\W/g, '')}${h.waiting ? '-wait' : ''}`
      ;(sets[key] ??= []).push(r)
    }
    if (strip) {
      const r = rangeOf(root, strip.block, strip.quote)
      if (r) {
        sets['hl-select'] = [r]
        const box = r.getBoundingClientRect()
        setStripAt({ top: box.top - 48, left: box.left })
      }
    }
    for (const [k, ranges] of Object.entries(sets)) CSS.highlights.set(k, new Highlight(...ranges))
    return () => Object.keys(sets).forEach((k) => CSS.highlights.delete(k))
  }, [found, hls, strip])

  const keyOf: Record<string, Hl> = {}
  const count: Record<string, number> = {}
  for (const h of hls) {
    const n = count[h.block] ?? 0
    count[h.block] = n + 1
    keyOf[n ? `${h.block}#${n}` : h.block] = h
  }
  const buttons = Object.fromEntries(Object.entries(keyOf).map(([k, h]) => [k, h.word]))
  const titles = Object.fromEntries(Object.entries(keyOf).map(([k, h]) => [k, h.title]))
  const waiting = Object.entries(keyOf).flatMap(([k, h]) => (h.waiting ? [k] : []))
  const openHl = hls.find((h) => h.id === opened)
  const blockRows = (id: string) => {
    const here = hls.filter((h) => h.block === id)
    return (
      <>
        <MarkAsRows
          onMark={(w) => {
            const h = byHand(hl(`m-${id}`, id, w, (TURNS[id] ?? '').replace(/^(Me|Them): /, '').split(/(?<=[.!?])\s/)[0]), viewer === KATERINA ? KATERINA_P : MIKY_P)
            setHls((all) => [...all, h])
            setNotice(h.id)
          }}
        />
        {here.length > 0 && (
          <>
            <MenuSeparator />
            {here.map((h) => (
              <MenuItem key={h.id} label={here.length > 1 ? `Delete ${h.word}` : 'Delete highlight'} destructive leading={<IconTrash size={16} stroke={1.5} />} onClick={() => setHls((all) => all.filter((x) => x.id !== h.id))} />
            ))}
          </>
        )}
      </>
    )
  }
  const noticed = hls.find((h) => h.id === notice)
  return (
    <ConceptBlockRows.Provider value={blockRows}>
      <ConceptSide.Provider value={openHl ? <ItemPanel key={openHl.id} item={itemOf(openHl, turns)} me={viewer === KATERINA ? 'katerina' : 'miky'} onClose={() => setOpened(undefined)} onDelete={() => (setHls((all) => all.filter((h) => h.id !== openHl.id)), setOpened(undefined))} /> : null}>
        <style>{`${highlightCss}\n::highlight(hl-select){background-color:Highlight;color:HighlightText}\n${edgeCss(hls)}`}</style>
        <div ref={page} className="contents">
          {children}
        </div>
        <BlockMarkButtons root={page} marks={buttons} titles={titles} waiting={waiting} onOpen={(k) => setOpened(keyOf[k]?.id)} />
        {strip && stripAt && <SelectionStrip at={stripAt} />}
        {noticed && <MarkedNotice word={noticed.word} team={TEAM} title={noticed.title} onTitle={(t) => setHls((all) => all.map((h) => (h.id === noticed.id ? { ...h, title: t } : h)))} onOpen={() => setOpened(noticed.id)} onClose={() => setNotice(undefined)} />}
      </ConceptSide.Provider>
    </ConceptBlockRows.Provider>
  )
}

/**
 * The selection's strip as the kit draws it (its marks, Link, then the app's actions past a separator), with Mark as…
 * after Comment. Drawn here from the kit's buttons: the editor takes only Comment today, so the build adds a way for an
 * app to hand it more actions.
 */
function SelectionStrip({ at }: { at: { top: number; left: number } }) {
  return (
    // @estiva-escape(no-rebuilt-behaviour): concept only, a picture of the kit's strip with one more action; the build extends the kit's
    <div className="fixed z-[60]" style={{ top: at.top, left: at.left }}>
      <Card className="flex items-center gap-0.5 p-1">
        {[IconBold, IconItalic, IconUnderline, IconCode, IconLink].map((I, i) => (
          <IconButton key={i} variant="muted" tooltip="" aria-label="">
            <I size={16} stroke={1.5} />
          </IconButton>
        ))}
        <Divider orientation="vertical" />
        <IconButton variant="muted" tooltip="Comment" aria-label="Comment">
          <IconMessagePlus size={16} stroke={1.5} />
        </IconButton>
        <IconButton variant="muted" tooltip="Mark as…" aria-label="Mark as…">
          <IconHighlight size={16} stroke={1.5} />
        </IconButton>
      </Card>
    </div>
  )
}

const meta = {
  title: 'Concept/Highlights in Leaf',
  component: FilePage,
  parameters: { layout: 'fullscreen' },
  args: { file: meetingPage(), loading: false, folders: FOLDERS },
  beforeEach: ({ args, parameters }) => {
    const file = args.file
    if (file) mocked(useThreads).mockReturnValue(threadsOn(file))
    mocked(viewerPubkey).mockReturnValue(parameters.viewer ?? MIKY)
    mocked(query).mockImplementation(async (filters) => (filters.some((f) => Array.isArray(f.kinds) && f.kinds.includes(0)) ? PROFILES : file ? answer(factsOf(file), filters) : []))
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

/** The meeting page in Leaf's frame, with these highlights; `turns` replaces the page's words (a reworded or cut passage). */
const page =
  (hls: Hl[], more: { open?: string; notice?: string; strip?: { block: string; quote: string }; turns?: Record<string, string> } = {}) =>
  (args: Story['args'], { parameters }: { parameters: { viewer?: string } }) => {
    const viewer = parameters.viewer ?? MIKY
    const turns = more.turns ?? TURNS
    const file = meetingPage(turns)
    return (
      <LeafFrame teams={TEAMS} yours={[FOLDER, DESIGN]} initiatives={INITIATIVES} open={file} me={NAMES[viewer]} picture={PICTURES[NAMES[viewer]]}>
        <Marking hls={hls} viewer={viewer} turns={turns} {...more}>
          <FilePage {...(args as Parameters<typeof FilePage>[0])} file={file} />
        </Marking>
      </LeafFrame>
    )
  }

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms))
const blockAt = (canvas: HTMLElement, id: string) =>
  waitFor(
    () => {
      const el = canvas.querySelector(`[data-block-id="${id}"]`)
      if (!el) throw new Error('the page is not drawn yet')
      return el as HTMLElement
    },
    { timeout: 8000 },
  )

// ——— Marking by hand ———

/** A block's menu: Mark as… after Comment, with the seven words. Marking opens the notice, where the title is set. */
export const MarkAsFromTheBlockMenu: Story = {
  render: page([]),
  play: async ({ canvasElement }) => {
    const block = await blockAt(canvasElement, 't5')
    await pause(600)
    await userEvent.hover(block)
    await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Block menu' }))
    await userEvent.hover(await within(document.body).findByText('Mark as', { exact: true }))
  },
}

/** A sentence selected: the strip offers Mark as… after Comment, so a mark can point at the exact words, as a comment does. */
export const MarkAsFromASelection: Story = { render: page([], { strip: { block: 't4', quote: 'being a member of many issues is already noisy, and this could make it worse' } }) }

/** Just marked by hand: the notice holds the title, taken from the words and editable. No project: Leaf never names one. */
export const JustMarked: Story = { render: page([byHand({ ...RUN[3], id: 'n' })], { notice: 'n' }) }

/** A whole turn marked as a To-do by hand: the wash and the side edge on the block, the word's button in the margin. */
export const MarkedBlock: Story = { render: page([byHand(RUN[4])]) }

/** One sentence marked as a Decision: the wash only on its words, the edge on its block. */
export const MarkedSentence: Story = { render: page([byHand(KEPT_DECISION)]) }

/** Two highlights in one turn, an Insight and a Question: each on its own words, and one button in the margin, the highlight's icon and their count. */
export const TwoInOneBlock: Story = { render: page([byHand(RUN[1]), byHand(RUN[2])]) }

/** The same turn with its button pressed: a menu of the two, each by its word and title; picking one opens it beside the page. */
export const TwoInOneBlockPicking: Story = {
  render: page([byHand(RUN[1]), byHand(RUN[2])]),
  play: async ({ canvasElement }) => {
    // The margin's buttons are placed once the editor has drawn its blocks.
    for (let i = 0; i < 40 && !canvasElement.querySelector('[aria-label$=" highlights"]'); i++) await new Promise((r) => setTimeout(r, 100))
    canvasElement.querySelector<HTMLElement>('[aria-label$=" highlights"]')?.click()
  },
}

/** A highlight opened from its button: beside the page, in the comments' place, with its passage as marked. */
export const MarkedOpenBeside: Story = { render: page([byHand(KEPT_DECISION)], { open: 'a' }) }

// ——— Claude's run ———

/**
 * After Miky asked Claude to go through the page. Claude's highlights you have not opened yet are drawn as a hint: a
 * dotted line under the words and a half-strength button, no wash. That is your own unopened state, not a status. The
 * Decision from last week's run, which you opened, is drawn in full. The summary is never marked, and nothing is told
 * in Activity: Miky started the run, and the page shows it. A second run skips every passage that already carries a
 * highlight (the Decision).
 */
export const AfterARun: Story = { render: page(RUN) }

/**
 * One of Claude's highlights opened: its title to edit, its words, comments, and Delete. No Accept or ✕ in Leaf, which
 * makes highlights; each app that uses them answers for itself (Miky, 8 Dec).
 */
export const AfterARunOpened: Story = { render: page(RUN, { open: 'b' }) }
/**
 * 14 Dec, after Miky chose B: the same Concern opened where it was made, as a review of the signal itself — how it was
 * made (correctable here), whether readers find it right, and every place that uses it, each with its own answer.
 */
const REVIEWED: Item['review'] = {
  right: 2,
  wrong: [{ by: 'Petra', what: 'Only for people in more than 20 issues', ago: '2 days ago' }],
  uses: [
    {
      place: 'Teams and Topics navigation', app: 'Ship', noun: 'Project', values: 'Severity: High', talk: 3, outcome: 'helped',
      verdict: 'Claude at the close, 20 Dec, on what was known when it was marked: the sidebar shipped with muting',
      evidence: { what: 'Issues muted per person 0 → 4; noise reports 6 → 0 in 3 weeks', from: 'PostHog' },
    },
    {
      place: 'Weekly digest email', app: 'Marketing', noun: 'Campaign', outcome: 'helped',
      evidence: { what: 'Unsubscribes 3.1% → 1.2% after it left out issues you only belong to', from: 'Mailchimp' },
    },
    {
      place: 'Onboarding interviews', app: 'Research', noun: 'Study', outcome: 'helped',
      evidence: { what: '4 of 6 people named the noise unprompted', from: 'Interview notes' },
    },
    {
      place: 'Customer pilots', app: 'Ship', noun: 'Project', values: 'Severity: Low', outcome: 'not',
      verdict: 'Claude at the close, 2 Dec: pilot teams were small, noise never came up',
      evidence: { what: 'No pilot team was in more than 8 issues', from: 'Ship' },
    },
    { place: 'Notifications', app: 'Ship', noun: 'Project', values: 'Severity: Medium · Later' },
  ],
  sessions: [0, 1, 0, 0, 2, 1, 0, 0, 0, 1, 3, 2, 0, 0, 1, 0, 0, 2, 4, 3, 1, 0, 0, 2, 5, 3, 2, 1, 4, 6],
  history: [
    { by: 'Claude', what: 'drafted the note', ago: 'Today' },
    { by: 'Claude', what: 'marked it in a run Miky started', ago: 'Today' },
  ],
}
export const SignalReviewWhereMade: Story = { render: page(RUN.map((h) => (h.id === 'b' ? { ...h, review: REVIEWED } : h)), { open: 'b' }) }

/** The same page as Katerina reads it: the same marks, the same buttons. */
export const KaterinasView: Story = { parameters: { viewer: KATERINA }, render: page(RUN) }

/**
 * Miky deleted the Concern on Katerina's worry last week; a later run marked the same passage again, with other words
 * (Miky, 8 Dec: a deleted highlight is not a firm no). Leaf has no other no: there is no turn-down where highlights are made.
 */
export const DeletedThenMarkedAgain: Story = { render: page([KEPT_DECISION, hl('b2', 't4', 'Concern', 'Ship’s issue lists may get noisier with the new sidebar', { quote: 'this could make it worse', waiting: true })]) }

// ——— When the page changes ———

/** The marked passage was reworded after Miky marked it: the highlight stays, and opens on its words as marked, "edited since marked". */
export const PassageReworded: Story = { render: page([byHand(KEPT_DECISION, MIKY_P)], { open: 'a', turns: { ...TURNS, t3: REWORDED_T3 } }) }

/**
 * The turns with the Decision and the Concern were cut. Claude marked the Concern and no app added it, so it went with
 * its passage (it comes back if the cut is undone). Ship added the Decision to a project, so it stays: opened, it shows its words and says its
 * passage is no longer in the page.
 */
export const PassageCut: Story = {
  render: page([{ ...byHand(KEPT_DECISION), block: 'gone', source: { gone: true } }], {
    open: 'a',
    turns: Object.fromEntries(Object.entries(TURNS).filter(([id]) => id !== 't3' && id !== 't4')),
  }),
}

// ——— Somebody else's page ———

/**
 * When Miky's Claude marks a page Katerina wrote, she is told in Activity (a run you started tells you nothing; anyone
 * else whose page it marks is told). One row per run, opening the page. Drawn here as the row's words; Activity itself
 * is Peek's and is not redrawn in this project.
 */
export const KaterinasActivityRow: Story = {
  render: () => (
    <div className="flex max-w-md flex-col gap-2 p-6">
      <Card className="flex items-start gap-3 p-3">
        <Avatar name="Miky" size={24} />
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="text-body-2 text-text-primary">Miky’s Claude marked 6 passages in your page “Weekly notes”</span>
          <span className="text-caption text-text-muted">Estiva HQ · 2 min ago</span>
        </span>
      </Card>
    </div>
  ),
}

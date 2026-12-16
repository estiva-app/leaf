import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, mocked, userEvent, waitFor, within } from 'storybook/test'
import { IconHome } from '@tabler/icons-react'
import type { FolderSummary } from '@estiva-app/interop'
import { AppShell, InlineChip, KindIcon, LinkCard, LinkRow, NavItem, Sidebar, ToastProvider, type NavTreeGroup } from '@estiva-app/ui'
import { useThreads } from '../../comments/useThreads'
import { query, viewerPubkey } from '../../relay/bridge'
import { TeamsTree } from '../../folders/TeamsTree'
import { FilePage } from '../../pages/FilePage'
import { answer, factsOf } from '../../pages/fixtures/relay'
import { KATERINA } from '../../pages/fixtures/shipFiles'
import { ArtifactIcon } from './ArtifactIcon'
import type { ArtifactConcept } from './useArtifactPage'
import { ARTIFACT_PROFILES, launchWeekArtifact, ownPages, PROTOCOL_TEAM, threadsState, UX_TEAM, uxReviewArtifact, type ArtifactFixture } from './model'

/*
  Concept (CLAUD-1): Claude's pages in Leaf as Artifacts, drawn on today's Leaf: the app's frame, its Teams in the
  sidebar, and FilePage itself, with only the relay's reads handed in. Ravi Mehta is reading; Ana Duarte's Claude saved
  the pages. Invented names, as in every Leaf story.
*/

const REVIEW = uxReviewArtifact()
const [FIELD_GUIDE, ACROSS_APPS, WORDS, ACTIONS] = ownPages() as [ArtifactFixture, ArtifactFixture, ArtifactFixture, ArtifactFixture]
const LAUNCH = launchWeekArtifact()
const page = (id: string, label: string) => ({ id, label, href: `#${id}`, icon: <KindIcon kind="file" /> })
const artifactRow = (f: ArtifactFixture) => ({ id: f.file.naddr!, label: f.file.slots.title!.value, href: `#${f.file.naddr}`, icon: <ArtifactIcon /> })

/** The sidebar's teams: Artifacts listed among documents, each with its own icon (Miky, 16 Dec). */
const TEAMS: NavTreeGroup[] = [
  { id: UX_TEAM, title: 'UX team', nodes: [page('sharing', 'Sharing: what we heard'), artifactRow(REVIEW), artifactRow(LAUNCH), page('tokens', 'Tokens')] },
  { id: PROTOCOL_TEAM, title: 'Protocol', nodes: [artifactRow(FIELD_GUIDE), artifactRow(ACROSS_APPS), artifactRow(WORDS), artifactRow(ACTIONS), page('spec-notes', 'SPEC notes')] },
]
const FOLDERS = [
  { id: UX_TEAM, name: 'UX team', hasState: true, addresses: [REVIEW.file.address, LAUNCH.file.address] },
  { id: PROTOCOL_TEAM, name: 'Protocol', hasState: true, addresses: [FIELD_GUIDE, ACROSS_APPS, WORDS, ACTIONS].map((a) => a.file.address) },
] as unknown as FolderSummary[]

/** The bar's line and the page, for one of the fixtures. */
function concept(f: ArtifactFixture, more: Partial<ArtifactConcept> = {}): ArtifactConcept {
  return { html: f.html, signals: f.signals, savedFor: 'Ana Duarte', agentName: 'Claude (steered by Ana Duarte)', savedAt: Math.floor(Date.now() / 1000) - 2 * 3600, ...more }
}

/** Ravi's Leaf: the frame, the sidebar with its teams, and the page open in it. */
function Frame({ children, selected, navClosed = false }: { children: React.ReactNode; selected?: string; navClosed?: boolean }) {
  const [navOpen, setNavOpen] = useState(!navClosed)
  return (
    <ToastProvider>
      <div className="h-screen">
        <AppShell
          variant="inset"
          logo="Leaf"
          navOpen={navOpen}
          onNavOpenChange={setNavOpen}
          nav={
            <Sidebar>
              <NavItem href="#" label="Home" icon={<IconHome size={16} stroke={1.5} />} />
              <TeamsTree groups={TEAMS} yours={new Set([UX_TEAM, PROTOCOL_TEAM])} failed={false} {...(selected ? { selected, openTeam: TEAMS.find((t) => t.nodes?.some((n) => n.id === selected))?.id ?? UX_TEAM } : {})} />
            </Sidebar>
          }
        >
          {children}
        </AppShell>
      </div>
    </ToastProvider>
  )
}

/** Leaf drawn in the kit's dark tokens for a story: Leaf has no dark theme today (light only), so this borrows Peek's. */
function inDark(Story: () => React.ReactElement) {
  document.documentElement.dataset.theme = 'dark'
  return Story()
}

const meta = {
  title: 'Concept/Artifacts',
  component: FilePage,
  parameters: { layout: 'fullscreen' },
  args: { file: REVIEW.file, loading: false, folders: FOLDERS, artifact: concept(REVIEW) },
  beforeEach: ({ args }) => {
    document.documentElement.dataset.theme = 'leaf'
    const file = args.file
    const threads = file?.address === REVIEW.file.address ? REVIEW.threads : []
    mocked(useThreads).mockImplementation((doc) => threadsState(doc.address && doc.address === file?.address ? threads : []))
    mocked(viewerPubkey).mockReturnValue(KATERINA)
    mocked(query).mockImplementation(async (filters) =>
      filters.some((f) => Array.isArray(f.kinds) && f.kinds.includes(0)) ? ARTIFACT_PROFILES : file ? answer(factsOf(file), filters) : [],
    )
    return () => {
      document.documentElement.dataset.theme = 'leaf'
    }
  },
  render: (args, { parameters }) => (
    <Frame selected={args.file?.naddr} navClosed={!!parameters.navClosed}>
      <FilePage {...args} />
    </Frame>
  ),
} satisfies Meta<typeof FilePage>

export default meta
type Story = StoryObj<typeof meta>

/** The shadow root a story's page is drawn in. */
async function pageRoot(canvasElement: HTMLElement): Promise<ShadowRoot> {
  let root: ShadowRoot | null = null
  await waitFor(() => {
    root = canvasElement.querySelector('[data-artifact] > div')?.shadowRoot ?? null
    expect(root?.querySelector('[data-block]')).toBeTruthy()
  })
  return root!
}

/**
 * 1. The UX review Claude saved to the UX team, opened from the team's list: the page in its own look, read-only, in
 * Leaf's reading column. Claude's five marks are dotted until someone opens them, each with its button in the margin;
 * its comment and Ravi's sit on their words; Ana's comment on a paragraph a later version dropped is under "On deleted
 * blocks" with what it quoted.
 */
export const UxReview: Story = {
  name: '1. A review Claude saved',
  play: async ({ canvasElement }) => {
    const root = await pageRoot(canvasElement)
    await expect(root.textContent).toContain('Sharing a page in Leaf takes four decisions')
    await expect(await within(canvasElement).findByText(/Saved 2 hours ago by/)).toBeVisible()
  },
}

/** 2. One of Claude's marks opened beside the page, in the comments' place: its word, its title, the words it marks. Opened, it is drawn whole. */
export const SignalOpen: Story = {
  name: '2. A mark opened',
  args: { artifact: concept(REVIEW, { openSignal: REVIEW.signals[0]!.address }) },
}

/** 3. Ravi selects words and marks them himself: the strip a Leaf document offers on a selection, Comment and Mark as. */
export const MarkByHand: Story = {
  name: '3. Mark as… by hand',
  play: async ({ canvasElement }) => {
    const root = await pageRoot(canvasElement)
    const block = root.querySelector('[data-block="a9da062d4aa7"] [data-block="d7ce20a1bdd3"]')!
    const text = [...block.childNodes].find((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').includes('Viewer'))!
    const range = document.createRange()
    range.setStart(text, (text.textContent ?? '').indexOf('Viewer'))
    range.setEnd(text, (text.textContent ?? '').indexOf('Viewer') + 'Viewer, commenter, editor'.length)
    const selection = document.getSelection()!
    selection.removeAllRanges()
    selection.addRange(range)
    const strip = await within(canvasElement).findByRole('toolbar', { name: 'Selection' })
    await userEvent.click(within(strip).getByRole('button', { name: 'Mark as' }))
  },
}

/** Turns Point mode on from the bar and puts the pointer on a part of the page. */
async function pointAt(canvasElement: HTMLElement, block: string): Promise<Element> {
  const root = await pageRoot(canvasElement)
  await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Point at a part' }))
  const part = root.querySelector(`[data-block="${block}"]`)!
  await userEvent.hover(part)
  return part
}

/**
 * 17. Point mode (Miky, 16 Dec: "Try 3"): the pointer button in the bar. The part under the pointer is outlined,
 * the innermost one: here one step of the four, not the whole list. Esc leaves.
 */
export const Pointing: Story = {
  name: '17. Point at a part',
  play: async ({ canvasElement }) => {
    await pointAt(canvasElement, 'f73c7fce96f5')
  },
}

/** 18. A click picks the part and brings up the strip words get: Comment, or Mark as. Here Ravi marks one step. */
export const PartPicked: Story = {
  name: '18. A part picked, then Mark as',
  play: async ({ canvasElement }) => {
    const part = await pointAt(canvasElement, 'b871d3650e9f')
    await userEvent.click(part)
    const strip = await within(canvasElement).findByRole('toolbar', { name: 'Selection' })
    await userEvent.click(within(strip).getByRole('button', { name: 'Mark as' }))
  },
}

/**
 * 19. A, linked on hover (Miky, 16 Dec, to compare with B): the pointer on Ravi's comment in the side outlines the card
 * it is about, one of the three side by side. A margin button's hover does the same for its mark.
 */
export const LinkedFromSide: Story = {
  name: '19. A: hover a comment, its part lights',
  args: { artifact: concept(REVIEW, { markers: 'hover' }) },
  play: async ({ canvasElement }) => {
    await pageRoot(canvasElement)
    await userEvent.hover(await within(canvasElement).findByText(/It should be the same Share/))
  },
}

/** 20. A, the other way: the pointer on a commented part of the page outlines it and lights its comment in the side. */
export const LinkedFromPage: Story = {
  name: '20. A: hover a part, its comment lights',
  args: { artifact: concept(REVIEW, { markers: 'hover' }) },
  play: async ({ canvasElement }) => {
    const root = await pageRoot(canvasElement)
    const part = root.querySelector('[data-block="90e8301769e8"]')!
    part.scrollIntoView({ block: 'center' })
    await userEvent.hover(part)
  },
}

/** 21. B, pinned on the part: each mark and comment sits on its part's top right corner, in place of the margin. */
export const PinnedOnPart: Story = {
  name: '21. B: marks and comments pinned on their part',
  args: { artifact: concept(REVIEW, { markers: 'pins' }) },
  play: async ({ canvasElement }) => {
    const root = await pageRoot(canvasElement)
    root.querySelector('[data-block="ec96dc37d47b"]')!.scrollIntoView({ block: 'center' })
  },
}

/** 4. A comment on a paragraph Claude's new version no longer has: kept, with the words it quoted, "On deleted blocks". */
export const PassageNoLongerHere: Story = {
  name: '4. A comment on a passage no longer here',
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('button', { name: /On deleted blocks/i }))
    await expect(await canvas.findByText('Where does this number come from?')).toBeVisible()
  },
}

/** 5. A page whose drawing needed a script: one quiet line in its place, and the rest of the page as it was. */
export const PartNotKept: Story = {
  name: '5. A part that needed a script',
  args: { file: LAUNCH.file, artifact: concept(LAUNCH) },
  play: async ({ canvasElement }) => {
    await expect(await within(canvasElement).findByText("This part needed a script, so it wasn't kept.")).toBeVisible()
  },
}

/** 6. Estiva's own Claude pages, saved as Artifacts: the Nostr for Business field guide. */
export const FieldGuide: Story = { name: '6. Own page: field guide', args: { file: FIELD_GUIDE.file, artifact: concept(FIELD_GUIDE) } }
/** 7. Designing across apps, with its diagrams. */
export const AcrossApps: Story = { name: '7. Own page: designing across apps', args: { file: ACROSS_APPS.file, artifact: concept(ACROSS_APPS) } }
/** 8. Workspace, team, file, block. */
export const TeamFileBlock: Story = { name: '8. Own page: workspace, team, file, block', args: { file: WORDS.file, artifact: concept(WORDS) } }
/** 9. What an action may create, with its tables. */
export const ActionMayCreate: Story = { name: '9. Own page: what an action may create', args: { file: ACTIONS.file, artifact: concept(ACTIONS) } }

/** 10. Dark, the page's own colours: its `light-dark()` colours follow Leaf's scheme, its ground included. */
export const DarkPageColours: Story = {
  name: "10. Dark: the page's own colours",
  decorators: [inDark],
  args: { file: ACROSS_APPS.file, artifact: concept(ACROSS_APPS, { scheme: 'dark' }) },
}

/** 11. Dark, Leaf's text and background: the page's ground and text are Leaf's; its diagrams and boxes keep their colours. */
export const DarkLeafColours: Story = {
  name: "11. Dark: Leaf's text and background",
  decorators: [inDark],
  args: { file: ACROSS_APPS.file, artifact: concept(ACROSS_APPS, { scheme: 'dark', tint: true }) },
}

/** 12. The review in dark, with Claude's marks and the comments: the wash and edges read on the page's own dark colours. */
export const DarkReview: Story = {
  name: '12. Dark: marks and comments',
  decorators: [inDark],
  args: { artifact: concept(REVIEW, { scheme: 'dark', openSignal: REVIEW.signals[3]!.address }) },
}

/** 13. A page at phone width: it wraps to the screen, and its wide table scrolls inside its own block. */
export const PhoneWidth: Story = {
  name: '13. Phone width',
  parameters: { navClosed: true },
  globals: { viewport: { value: 'mobile1', isRotated: false } },
  args: { file: LAUNCH.file, artifact: concept(LAUNCH) },
}

/** 14. While it is read: the same page shape every Leaf page has. */
export const Loading: Story = { name: '14. Loading', args: { file: null, loading: true } }

/** 15. Not Ravi's to read, or gone: the notice every Leaf page shows, with no title. */
export const NoAccess: Story = { name: '15. No access', args: { file: null, loading: false } }

/** 16. In Ship and Peek: the Artifact's chip in a sentence, its row and its card, as a document's, with its own icon and the word Artifact. */
export const ChipAndCard: Story = {
  name: '16. Chip and card in Ship and Peek',
  parameters: { layout: 'padded' },
  render: () => {
    const linked = { id: REVIEW.file.address!, kind: 'page' as const, title: 'UX review: sharing a page in Leaf', href: '#', noun: 'Artifact', subtitle: 'UX team', summary: 'Sharing takes four decisions where one would do.' }
    return (
      <ToastProvider>
        <div className="flex max-w-xl flex-col gap-4 text-body-1 text-text-primary">
          <p>
            Ravi in a Peek message: see{' '}
            <InlineChip icon={<ArtifactIcon />} href="#">
              UX review: sharing a page in Leaf
            </InlineChip>{' '}
            before Thursday.
          </p>
          <LinkRow link={{ state: 'ready', linked }} />
          <LinkCard link={{ state: 'ready', linked }} readOnly />
        </div>
      </ToastProvider>
    )
  },
}

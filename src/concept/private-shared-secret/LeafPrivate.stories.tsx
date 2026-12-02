import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, mocked, userEvent, within } from 'storybook/test'
import { AppProvider, AppShell, NavItem, NavTree, Sidebar, ToastProvider, type NavTreeGroup } from '@estiva-app/ui'
import { IconDoorEnter, IconEyeOff, IconFilePlus, IconHome, IconLock, IconUsers } from '@tabler/icons-react'
import { useThreads } from '../../comments/useThreads'
import { query, viewerPubkey } from '../../relay/bridge'
import { FilePage } from '../../pages/FilePage'
import { ANA, PAGES, PROFILES, answer, factsOf } from './fixtures'
/*
  Private, Shared, Secret in Leaf, drawn on Leaf as it ships (origin/main 3ec325b): the frame is App.tsx's AppShell
  and Sidebar, the page is Leaf's own FilePage with its comments column, fed fixtures. What the brainstorm changes:
  - the sidebar's Private section (Only me, and a group shared with Ravi) above Teams, and each team's lock or eye;
  - the header's chip says who reads the page, in the team chip's place;
  - Private note beside Comment, in the selection's toolbar and a block's menu, and `$` then Enter in the comment box;
  - a private note drawn in place for you alone, with Post as comment;
  - Publish on a private draft.
*/

const link = (id: string) => `/p/${id}`
const node = (id: string) => ({ id, label: PAGES[id].file.slots.title?.value ?? id, href: link(id) })

const PRIVATE: NavTreeGroup[] = [
  { id: 'only-me', title: 'Only me', icon: <IconLock size={16} stroke={1.5} />, nodes: [node('q1-plan')] },
  { id: 'ravi', title: 'Ravi Mehta', icon: <IconUsers size={16} stroke={1.5} />, nodes: [node('onboarding-copy')] },
]

const TEAMS: NavTreeGroup[] = [
  { id: 'product', title: 'Product', nodes: [node('launch-plan'), node('pricing-page')] },
  { id: 'leadership', title: 'Leadership', icon: <IconEyeOff size={16} stroke={1.5} />, nodes: [node('team-changes')] },
]

const OTHER_TEAMS: NavTreeGroup[] = [
  {
    id: 'hr',
    title: 'HR',
    icon: <IconLock size={16} stroke={1.5} />,
    nodes: [node('hiring-guidelines')],
    actions: [{ icon: <IconDoorEnter size={16} stroke={1.5} />, tooltip: 'Ask to join HR', onClick: () => {} }],
  },
]

/** The prototype's Leaf: its sidebar and one page open. */
function LeafPrivate({ start }: { start: string }) {
  const [open, setOpen] = useState(start)
  const page = PAGES[open]
  mocked(useThreads).mockImplementation((doc) => Object.values(PAGES).find((p) => p.file.address === doc.address)?.threads ?? PAGES[start].threads)
  return (
    <AppProvider navigate={(href) => setOpen(href.replace('/p/', ''))}>
      <ToastProvider>
        <div className="flex h-screen flex-col">
          <AppShell
            variant="inset"
            logo="Leaf"
            nav={
              <Sidebar>
                <NavItem href="/" label="Home" icon={<IconHome size={16} stroke={1.5} />} />
                <NavTree title="Mine" titleActions={[{ icon: <IconFilePlus size={16} stroke={1.5} />, tooltip: 'New page, only you', onClick: () => {} }]} groups={PRIVATE} selected={open} />
                <NavTree title="Teams" groups={TEAMS} selected={open} />
                <NavTree title="Other teams" groups={OTHER_TEAMS} selected={open} />
              </Sidebar>
            }
          >
            <FilePage key={open} file={page.file} loading={false} privacy={page.privacy} />
          </AppShell>
        </div>
      </ToastProvider>
    </AppProvider>
  )
}

const meta = {
  title: 'Prototype/Private, Shared, Secret/Leaf',
  component: LeafPrivate,
  parameters: { layout: 'fullscreen' },
  beforeEach: () => {
    mocked(viewerPubkey).mockReturnValue(ANA)
    mocked(query).mockImplementation(async (filters) => {
      if (filters.some((f) => Array.isArray(f.kinds) && f.kinds.includes(0))) return PROFILES
      const held = Object.values(PAGES).flatMap(factsOf)
      return answer(held, filters)
    })
  },
} satisfies Meta<typeof LeafPrivate>

export default meta
type Story = StoryObj<typeof meta>

/**
 * Only me: your own draft. The chip says "Only you"; your two private notes sit on the paragraphs they are about;
 * Publish is the one way it reaches more people.
 */
export const OnlyMeDraft: Story = { name: 'Only me: a draft', args: { start: 'q1-plan' } }

/** Publish: pick the team. The page keeps its link and history; your private notes stay with you. */
export const Publish: Story = {
  name: 'Only me: Publish to a team',
  args: { start: 'q1-plan' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('button', { name: 'Publish' }))
    await expect(await within(canvasElement.ownerDocument.body).findByText('Publish to a team')).toBeVisible()
  },
}

/**
 * A team's page: Ravi's comment everyone sees, and your private note beside it, which only you see: "Private note" with
 * 🔒 in the face's place, its words lined up with the comment's. ⋯ on it: Post as comment.
 */
export const NoteOnTeamPage: Story = { name: 'Team page: your private note', args: { start: 'launch-plan' } }

/** Select words: Private note sits beside Comment (Miky's "dedicated icon"). */
export const SelectionToolbar: Story = {
  name: 'Team page: Private note beside Comment',
  args: { start: 'launch-plan' },
  play: async ({ canvasElement }) => {
    const words = await within(canvasElement).findByText(/The menu has five items/)
    const range = canvasElement.ownerDocument.createRange()
    range.selectNodeContents(words)
    const editor = words.closest('[contenteditable]') as HTMLElement | null
    editor?.focus()
    const selection = canvasElement.ownerDocument.getSelection()
    selection?.removeAllRanges()
    selection?.addRange(range)
    await expect(await within(canvasElement.ownerDocument.body).findByRole('button', { name: 'Private note (only you)' })).toBeVisible()
  },
}

/** `$` then Enter in the comment box: it becomes a private note in the note's colour, as `!` then Enter marks a highlight; Send ▾ switches back. */
export const DollarNote: Story = {
  name: 'Team page: $ then Enter',
  args: { start: 'launch-plan' },
  play: async ({ canvasElement }) => {
    const box = await within(canvasElement).findByRole('textbox', { name: 'Comment on this document…' })
    await userEvent.click(box)
    await userEvent.keyboard('$')
    await userEvent.keyboard('{Enter}')
    await expect(await within(canvasElement).findByRole('textbox', { name: 'A private note only you see…' })).toBeVisible()
  },
}

/** Send ▾ beside Send: Comment or Private note, the other way to switch (Miky, 2 December). */
export const SendMenu: Story = {
  name: 'Team page: Send ▾ to switch',
  args: { start: 'launch-plan' },
  play: async ({ canvasElement }) => {
    await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Send as' }))
    await expect(await within(document.body).findByRole('menuitem', { name: /Private note/ })).toBeVisible()
  },
}

/**
 * Your bot answers where you wrote (Miky, 2 December). On the first paragraph, your comment and its answer, which the
 * team reads. On the second, your private note and its answer, which only you and your bot read, in the note's colour.
 */
export const BotAnswers: Story = { name: 'Team page: your bot answers', args: { start: 'pricing-page' } }

/** The private note's thread open: your bot's answer under your note, only the two of you. */
export const BotAnswersNote: Story = {
  name: 'Team page: your bot answers your private note',
  args: { start: 'pricing-page' },
  play: async ({ canvasElement }) => {
    await userEvent.click(await within(canvasElement).findByText(/feels like hiding/))
    await expect(await within(canvasElement).findByText(/Worth asking what changed/)).toBeVisible()
  },
}

/** Shared with Ravi:the two of you, no team. The chip names you both; Publish takes it to a team. */
export const Shared: Story = { name: 'Shared: with Ravi', args: { start: 'onboarding-copy' } }

/** A private team you are not in: HR. You see its name and its front (this page), not its inside; Ask to join is beside its name. */
export const PrivateTeamFront: Story = { name: 'Private team: its front, from outside', args: { start: 'hiring-guidelines' } }

/** A secret team you are in: Leadership. Nobody outside it sees it in their sidebar, search or mentions. */
export const SecretTeam: Story = { name: 'Secret team: from inside', args: { start: 'team-changes' } }

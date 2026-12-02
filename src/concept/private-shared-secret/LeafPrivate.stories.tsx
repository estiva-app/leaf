import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, mocked, userEvent, within } from 'storybook/test'
import { AppProvider, AppShell, CommandPalette, CommandPaletteSearch, NavItem, NavTree, NavTreeSection, Sidebar, ToastProvider, type NavTreeGroup } from '@estiva-app/ui'
import { createDraftStore, draftKeys } from '@estiva-app/conversation'
import { IconDoorEnter, IconEyeOff, IconFilePlus, IconFileText, IconSparkles, IconHome, IconLock, IconUsers } from '@tabler/icons-react'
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

/** Mine is Only me (Miky, 2 December): your private pages straight under it, then each group you share with. */
function Mine({ open }: { open: string }) {
  return (
    <NavTree title="Mine" titleActions={[{ icon: <IconFilePlus size={16} stroke={1.5} />, tooltip: 'New page, only you', onClick: () => {} }]}>
      <NavItem href={link('q1-plan')} label={node('q1-plan').label} icon={<IconFileText size={16} stroke={1.5} />} active={open === 'q1-plan'} />
      <NavTreeSection id="ravi" title="Ravi Mehta" icon={<IconUsers size={16} stroke={1.5} />} defaultOpen>
        <NavItem href={link('onboarding-copy')} label={node('onboarding-copy').label} active={open === 'onboarding-copy'} />
      </NavTreeSection>
    </NavTree>
  )
}

/** The feedback your bot drafts from your three notes on the Launch plan: one comment, for you to edit before it goes. */
const FEEDBACK =
  'Three things before Monday. QA ends Friday, so Monday is tight: could the beta go Tuesday? Five menu items feel like too many; could we cut to three before the review? And Ravi has the press notes and the newsletter that week. Should someone take one of them?'

/**
 * ⌘K, Write feedback (Miky, 2 December: "it should go through Cmd + K"): your bot turns your private notes on this
 * page into one comment, which lands in the comment box for you to edit. Nothing is sent until you send it.
 */
function WriteFeedback({ open, onOpenChange, onWrite }: { open: boolean; onOpenChange: (open: boolean) => void; onWrite: () => void }) {
  const [q, setQ] = useState('feedback')
  return (
    <CommandPalette open={open} onOpenChange={onOpenChange} label="Leaf" where="Launch plan">
      <CommandPaletteSearch
        query={q}
        onQueryChange={setQ}
        placeholder="Search or ask…"
        groups={[
          {
            label: 'This page',
            rows: [
              { id: 'feedback', label: 'Write feedback', description: 'From your 3 private notes here. Claude drafts it, you edit it.', icon: <IconSparkles size={16} stroke={1.5} />, onSelect: onWrite },
              { id: 'notes', label: 'Show my private notes', icon: <IconLock size={16} stroke={1.5} />, onSelect: () => onOpenChange(false) },
            ],
          },
        ]}
      />
    </CommandPalette>
  )
}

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
function LeafPrivate({ start, palette = false }: { start: string; palette?: boolean }) {
  const [open, setOpen] = useState(start)
  const [asking, setAsking] = useState(palette)
  const [written, setWritten] = useState(0)
  const page = PAGES[open]
  const write = () => {
    // The draft goes where the page's own box keeps it, so the box opens with it.
    createDraftStore(window.localStorage).write(draftKeys.object(page.file.address ?? ''), FEEDBACK)
    setAsking(false)
    setWritten((n) => n + 1)
  }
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
                <Mine open={open} />
                <NavTree title="Teams" groups={TEAMS} selected={open} />
                <NavTree title="Other teams" groups={OTHER_TEAMS} selected={open} />
              </Sidebar>
            }
          >
            <FilePage key={`${open}|${written}`} file={page.file} loading={false} privacy={page.privacy} />
          </AppShell>
          <WriteFeedback open={asking} onOpenChange={setAsking} onWrite={write} />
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
    // A drafted feedback stays in this browser's drafts; every story opens without it.
    createDraftStore(window.localStorage).clear(draftKeys.object(PAGES['launch-plan'].file.address ?? ''))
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

/** Publish: pick the team. The page keeps its link; the team reads its history from here on (Miky, 2 December); your private notes stay with you. */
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

/** ⌘K on a page where you left three private notes: Write feedback, from them (Miky, 2 December). */
export const WriteFeedbackPalette: Story = { name: 'Team page: ⌘K Write feedback', args: { start: 'launch-plan', palette: true } }

/** …and its draft: one comment in the box, for you to edit and send. Your notes stay as they were. */
export const FeedbackDraft: Story = {
  name: 'Team page: the feedback draft',
  args: { start: 'launch-plan', palette: true },
  play: async ({ canvasElement }) => {
    await userEvent.click(await within(document.body).findByRole('option', { name: /Write feedback/ }))
    await expect(await within(canvasElement).findByText(/Three things before Monday/)).toBeVisible()
  },
}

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

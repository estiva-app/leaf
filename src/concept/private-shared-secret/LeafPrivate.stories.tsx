import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fireEvent, mocked, userEvent, waitFor, within } from 'storybook/test'
import { AppProvider, AppShell, Checkbox, CommandPalette, CommandPaletteSearch, MembersDialog, NavItem, NavTree, NavTreeSection, NoAccessNotice, Sidebar, ToastProvider, useToast, WithTooltip, type NavTreeGroup } from '@estiva-app/ui'
import type { FolderSummary } from '@estiva-app/interop'
import { createDraftStore, draftKeys } from '@estiva-app/conversation'
import { NewDocumentDialog } from '../../folders/NewDocumentDialog'
import { IconEyeOff, IconFilePlus, IconFileText, IconSparkles, IconHome, IconLock, IconUsers } from '@tabler/icons-react'
import { useThreads } from '../../comments/useThreads'
import { query, viewerPubkey } from '../../relay/bridge'
import { FilePage } from '../../pages/FilePage'
import { ANA, MIA, PAGES, PROFILES, TEAMS, answer, factsOf } from './fixtures'
import type { NotesAs } from './notes'
import { PRIVATE_TEAM } from './privacy'
/*
  Private, Shared, Secret in Leaf, drawn on Leaf as it ships (origin/main 3ec325b): the frame is App.tsx's AppShell
  and Sidebar, the page is Leaf's own FilePage with its comments column, fed fixtures. What the brainstorm changes:
  - the sidebar's Private section (Only me, and a group shared with Ravi) above Teams, and each team's lock or eye;
  - the header's chip says who reads the page, in the team chip's place;
  - Private note beside Comment, in the selection's toolbar and a block's menu (the only ways to start one, since
    7 December: `$` then Enter and Send ▾ are gone);
  - a private note drawn in place for you alone, with Post as comment, or in one of three places apart from the
    comments (meeting with Katerina, 7 December);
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

/** A private team's lock, saying what it means (Katerina asked, 7 December). */
const lock = (
  <WithTooltip inline label={PRIVATE_TEAM}>
    <IconLock size={16} stroke={1.5} aria-label="Private team" />
  </WithTooltip>
)

/**
 * Where Ana stands with Leadership, a private team: outside it (its front; its member list; nothing shared yet; a link
 * to something inside), or inside it (making a page there, and when that fails); and Board, a secret team she is in.
 */
type PrivateAt = 'outside' | 'members' | 'nothing-shared' | 'link-inside' | 'inside' | 'new-page' | 'new-page-fails' | 'board'
const INSIDE: readonly PrivateAt[] = ['inside', 'new-page', 'new-page-fails']

/** Leadership's members, as anyone in the company sees them. */
const LEADERSHIP_MEMBERS = [
  { id: MIA, name: 'Mia Chen', caption: 'Owner' },
  { id: 'tom', name: 'Tom Reyes' },
]

/** Your teams: Leadership when you are in it, and Board, a secret team, only in its own story (not now, 7 December). */
function teams(at: PrivateAt | undefined, onNew: () => void): NavTreeGroup[] {
  return [
    { id: 'product', title: 'Product', nodes: [node('launch-plan'), node('pricing-page')] },
    ...(at && INSIDE.includes(at)
      ? [{ id: 'leadership', title: 'Leadership', icon: lock, nodes: [node('guidelines'), node('budget')], actions: [{ icon: <IconFilePlus size={16} stroke={1.5} />, tooltip: 'New document in Leadership', onClick: onNew }] }]
      : []),
    ...(at === 'board' ? [{ id: 'board', title: 'Board', icon: <IconEyeOff size={16} stroke={1.5} />, nodes: [node('team-changes')] }] : []),
  ]
}

/** Teams you are not in: Leadership's front, which the whole company reads, and its member list in place of Ask to join. */
function otherTeams(at: PrivateAt | undefined, onMembers: () => void): NavTreeGroup[] {
  return [
    {
      id: 'leadership',
      title: 'Leadership',
      icon: lock,
      defaultOpen: true,
      ...(at === 'nothing-shared' ? { nodes: [], message: 'Leadership shares nothing with the company yet.' } : { nodes: [node('guidelines')] }),
      actions: [{ icon: <IconUsers size={16} stroke={1.5} />, tooltip: 'Members', onClick: onMembers }],
    },
  ]
}

/** New document in Leadership: Whole company reads, under the team, off by default; the line says what it means. */
function NewPage({ fails, onClose }: { fails: boolean; onClose: () => void }) {
  const [front, setFront] = useState(false)
  const { showToast } = useToast()
  return (
    <NewDocumentDialog
      folders={[{ id: TEAMS.product, name: 'Product' }, { id: TEAMS.leadership, name: 'Leadership' }] as unknown as FolderSummary[]}
      defaultFolder={TEAMS.leadership}
      onCreate={async (title) => {
        if (fails) showToast({ label: `Couldn't create ${title}: the server didn't answer. Try again.`, type: 'error' })
        return !fails
      }}
      onClose={onClose}
      conceptFields={(folder) =>
        folder === TEAMS.leadership && (
          <>
            <Checkbox label="Whole company reads" checked={front} onChange={setFront} />
            {front && <p className="text-body-2 text-text-secondary">Anyone in the company reads it and comments; only Leadership edits it.</p>}
          </>
        )
      }
    />
  )
}

/** The prototype's Leaf: its sidebar and one page open. */
function LeafPrivate({ start, palette = false, notesAs = 'panel', at }: { start: string; palette?: boolean; notesAs?: NotesAs | 'among'; at?: PrivateAt }) {
  const [open, setOpen] = useState(start)
  const [asking, setAsking] = useState(palette)
  const [written, setWritten] = useState(0)
  const [members, setMembers] = useState(at === 'members')
  const [making, setMaking] = useState(at === 'new-page' || at === 'new-page-fails')
  const page = PAGES[open]
  const member = !!at && INSIDE.includes(at)
  // D, 🔒 in the top bar, is Miky's pick (7 December); "among" draws the notes among the comments, as first drawn.
  const shown = notesAs !== 'among' && page.privacy ? { ...page.privacy, notesAs } : page.privacy
  const privacy = shown.audience.level === 'private-team' && !member ? { ...shown, outside: true } : shown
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
                <NavTree title="Teams" groups={teams(at, () => setMaking(true))} selected={open} />
                {!member && <NavTree title="Other teams" groups={otherTeams(at, () => setMembers(true))} selected={open} />}
              </Sidebar>
            }
          >
            {/* A link to Budget 2027, opened by someone outside Leadership: the page says they have no access, and nothing of it. */}
            {at === 'link-inside' ? <NoAccessNotice what="document" /> : <FilePage key={`${open}|${written}`} file={page.file} loading={false} privacy={privacy} />}
          </AppShell>
          <WriteFeedback open={asking} onOpenChange={setAsking} onWrite={write} />
          {members && <MembersDialog members={LEADERSHIP_MEMBERS} note="Only a member adds someone to Leadership. Ask one of them." onClose={() => setMembers(false)} />}
          {making && <NewPage fails={at === 'new-page-fails'} onClose={() => setMaking(false)} />}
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
export const NoteOnTeamPage: Story = { name: 'Not chosen: notes among comments', args: { start: 'launch-plan', notesAs: 'among' } }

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

/**
 * Notes apart, option A: their own list. The column's tabs: Comments (Ravi's, everyone's) and Your notes. On Comments,
 * no note shows and only commented words are marked.
 */
export const NotesTab: Story = { name: 'Not chosen: A, a tab beside Comments', args: { start: 'launch-plan', notesAs: 'tab' } }

/** …Your notes open: your three notes, their words in the note's colour; the box writes a note here, a comment on Comments. */
export const NotesTabOpen: Story = {
  name: 'Not chosen: A, Your notes open',
  args: { start: 'launch-plan', notesAs: 'tab' },
  play: async ({ canvasElement }) => {
    await userEvent.click(await within(canvasElement).findByRole('tab', { name: /Your notes/ }))
    await expect(await within(canvasElement).findByText(/Monday is tight/)).toBeVisible()
  },
}

/**
 * Notes apart, option B: on the page. The column holds only comments; your notes are the words in the note's colour,
 * and a press on them opens the note over the page, with its thread (your bot's answers).
 */
export const NotesOnPage: Story = {
  name: 'Not chosen: B, on the page',
  args: { start: 'launch-plan', notesAs: 'page' },
  play: async ({ canvasElement }) => {
    // The note's words, as the editor marks them once the notes are read: a press on them opens the note.
    const words = await waitFor(() => {
      const marked = canvasElement.querySelectorAll<HTMLElement>('[data-comment-id]')
      if (marked.length < 3) throw new Error('the notes are not marked yet')
      return marked[1]
    })
    // The editor reads where the press lands, so the press carries the words' place.
    const box = words.getBoundingClientRect()
    const at = { clientX: box.left + 20, clientY: box.top + box.height / 2, bubbles: true }
    fireEvent.mouseDown(words, at)
    fireEvent.mouseUp(words, at)
    fireEvent.click(words, at)
    await expect(await within(document.body).findByText(/Five is too many/)).toBeVisible()
  },
}

/**
 * Notes apart, option D (Miky, 7 December): 🔒 in the page's top bar, beside the comments' button. The column shows
 * the comments; your notes are one press away.
 */
export const NotesPanel: Story = { name: 'Team page: 🔒 your private notes', args: { start: 'launch-plan', notesAs: 'panel' } }

/** Parked with notes on conversations (Miky, 7 December): your note about Ravi's comment, on that comment's card. */
export const NotesOnComment: Story = { name: 'Parked: a note on a comment', args: { start: 'launch-plan', notesAs: 'comment' } }

/** …pressed: your private notes in the comments' place, their words in the note's colour; the box writes a note. */
export const NotesPanelOpen: Story = {
  name: 'Team page: your private notes open',
  args: { start: 'launch-plan', notesAs: 'panel' },
  play: async ({ canvasElement }) => {
    await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Your private notes' }))
    await expect(await within(canvasElement).findByText(/Monday is tight/)).toBeVisible()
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
    await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Your private notes' }))
    await userEvent.click(await within(canvasElement).findByText(/feels like hiding/))
    await expect(await within(canvasElement).findByText(/Worth asking what changed/)).toBeVisible()
  },
}

/** Shared with Ravi:the two of you, no team. The chip names you both; Publish takes it to a team. */
export const Shared: Story = { name: 'Shared: with Ravi', args: { start: 'onboarding-copy' } }

/**
 * A private team you are not in: Leadership. You see its name and what it shares, the Company guidelines the whole
 * company reads, not its inside. You read the page and comment, and change nothing but your own comment. Members,
 * beside its name, is where Ask to join was. The lock's tooltip says what it means.
 */
export const PrivateTeamFront: Story = { name: 'Private team: what it shares, from outside', args: { start: 'guidelines', at: 'outside' } }

/** Its members, from outside: who to ask. Only a member adds someone. */
export const PrivateTeamMembers: Story = { name: 'Private team: its members, from outside', args: { start: 'guidelines', at: 'members' } }

/** A private team that shares nothing yet: its name and its members, and one line in its rows' place. */
export const PrivateTeamNothingShared: Story = { name: 'Private team: nothing shared yet', args: { start: 'launch-plan', at: 'nothing-shared' } }

/** A link to Budget 2027, opened by someone outside Leadership: no access, and nothing of the page. */
export const PrivateTeamLinkFromOutside: Story = { name: 'Private team: a link to its inside, from outside', args: { start: 'launch-plan', at: 'link-inside' } }

/** …and from inside, as a member: the guidelines, and Budget 2027, which only Leadership reads. */
export const PrivateTeamInside: Story = { name: 'Private team: from inside', args: { start: 'budget', at: 'inside' } }

/** New document in Leadership: Whole company reads is off, so it is Leadership's only until you tick it. */
export const PrivateTeamNewPage: Story = { name: 'Private team: a new document', args: { start: 'budget', at: 'new-page' } }

/** …and when it fails: the dialog stays with what you typed, and says why. */
export const PrivateTeamNewPageFails: Story = {
  name: 'Private team: a new document that fails',
  args: { start: 'budget', at: 'new-page-fails' },
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body)
    await userEvent.type(await body.findByLabelText('Document title'), 'Offsite')
    await userEvent.click(body.getByRole('button', { name: 'Create' }))
    await expect(await body.findByText(/Couldn't create Offsite/)).toBeVisible()
  },
}

/** A secret team you are in: Board. Nobody outside it sees it in their sidebar, search or mentions. */
export const SecretTeam: Story = { name: 'Secret team: from inside', args: { start: 'team-changes', at: 'board' } }

import { useState, type ReactNode } from 'react'
import { IconEyeOff, IconLock, IconUsers } from '@tabler/icons-react'
import { Chip, Field, FormDialog, Select, TeamChip, WithTooltip } from '@estiva-app/ui'
import type { NotesAs } from './notes'

/*
  Concept (Private, Shared, Secret), never merged: who can read a page, said where its team chip is today, and the
  one way a private draft reaches more people: Publish to a team, which keeps its link, starts the history the team reads, and leaves your
  private notes with you (brainstorm 2B). It only ever widens who reads it.
*/

/** Who reads the page, as the header's chip says it. */
export type Audience =
  | { level: 'only-me' }
  | { level: 'shared'; names: string[] }
  | { level: 'team'; name: string }
  | { level: 'private-team'; name: string; front?: boolean }
  | { level: 'secret-team'; name: string }

/** The page's concept settings: who reads it, whether you can leave private notes, and Publish for a private draft. */
export interface PagePrivacy {
  audience: Audience
  /** You can leave private notes on it (every page you can read). */
  notes?: boolean
  /** Where the notes are drawn, apart from the comments: one of the options after the meeting of 7 December. */
  notesAs?: NotesAs
  /** A private draft (Only me, or shared with people): Publish to one of these teams. */
  publish?: { teams: { id: string; name: string }[]; notes: number }
  /** You are not in the page's private team: you read it and comment, and change nothing but your own words. */
  outside?: boolean
}

/** What a private team's lock means, wherever it is drawn: the same words in every app. */
export const PRIVATE_TEAM = 'Private team: everyone sees the team and what it shares; only members see the rest'

/** Who reads a private team's page, in the one set of words every app uses. */
export const readsLabel = (team: string, front?: boolean) => (front ? 'Whole company reads' : `${team} only`)

/** The header's chip: who reads this page, in the words a person uses. */
export function AudienceChip({ audience }: { audience: Audience }) {
  switch (audience.level) {
    case 'only-me':
      return <Chip type="neutral" leadingIcon={<IconLock size={12} stroke={1.5} />} label="Only you" />
    case 'shared':
      return <Chip type="neutral" leadingIcon={<IconUsers size={12} stroke={1.5} />} label={['You', ...audience.names].join(', ')} />
    case 'team':
      return <TeamChip name={audience.name} />
    case 'private-team':
      // Who reads this page, in the words every app uses, in the team chip's place; the lock stays on the team in the sidebar.
      return <TeamChip name={audience.front ? `${audience.name} · ${readsLabel(audience.name, true)}` : readsLabel(audience.name)} />
    case 'secret-team':
      return <Chip type="neutral" leadingIcon={<IconEyeOff size={12} stroke={1.5} />} label={audience.name} />
  }
}

/** Publish to team: pick the team; it says what goes with the page and what stays with you. */
export function PublishDialog({ teams, notes, onPublish, onClose }: { teams: { id: string; name: string }[]; notes: number; onPublish: (team: { id: string; name: string }) => void; onClose: () => void }) {
  const [team, setTeam] = useState(teams[0]?.id ?? '')
  const chosen = teams.find((t) => t.id === team)
  return (
    <FormDialog
      title="Publish to a team"
      submitLabel="Publish"
      ready={!!chosen}
      onSubmit={() => {
        if (chosen) onPublish(chosen)
        return true
      }}
      onClose={onClose}
    >
      <Field label="Team">
        <Select ariaLabel="Team" value={team} onChange={setTeam} options={teams.map((t) => ({ value: t.id, label: t.name }))} />
      </Field>
      <Line>Everyone in {chosen?.name ?? 'the team'} can read it from now on. Its link stays the same; its history starts here, so your drafts before stay yours.</Line>
      {notes > 0 && <Line>{notes === 1 ? 'Your private note stays with you.' : `Your ${notes} private notes stay with you.`} Post any of them as a comment when you want.</Line>}
      <Line muted>This can't be made private again: whoever has read it has read it.</Line>
    </FormDialog>
  )
}

/** One sentence in the dialog. */
function Line({ children, muted = false }: { children: ReactNode; muted?: boolean }) {
  return <p className={muted ? 'text-body-2 text-text-muted' : 'text-body-2 text-text-secondary'}>{children}</p>
}

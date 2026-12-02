import { createContext, useContext, type ReactNode } from 'react'
import { Extension } from '@tiptap/core'
import { IconDots, IconLock, IconNote, IconMessage } from '@tabler/icons-react'
import { Card, Chip, Menu, MenuItem, MetaText, Tabs, Toolbar, ToolbarButton, WithTooltip } from '@estiva-app/ui'
import type { Thread } from '../../comments/comments'
import { NOTE_SURFACE } from './noteColours'

/*
  Concept (Private, Shared, Secret), never merged: a private note is a comment only you see. It is stored in your own
  "Only me" space and points at the paragraph it is about (brainstorm 3A), so the column draws it in place for you
  alone, beside the comments everyone sees. Post as comment turns it into an ordinary comment; nothing else ever moves it.
*/

/** A thread the column draws as your private note: `private` marks it (the story's fixtures and a note just written). */
export type NoteThread = Thread & { private?: boolean }

/** Whether a thread is a private note that has not been posted. */
export function isNote(thread: Thread): boolean {
  return !!(thread as NoteThread).private
}

/** What a note's card can do: post it as a comment everyone sees. */
export interface NoteActs {
  posted: ReadonlySet<string>
  post: (id: string) => void
}

/** The column's note actions, for each note's card. */
export const NoteActsContext = createContext<NoteActs>({ posted: new Set(), post: () => {} })

/** The notes' actions, read by a thread's card. */
export function useNoteActs(): NoteActs {
  return useContext(NoteActsContext)
}

/**
 * A private note's own background, in the note's colour, so it never reads as a comment (Miky, 2 December: "I would
 * change the background completely"). The kit's card has no fill of its own, so this shows through it.
 */
export function NoteSurface({ children }: { children: ReactNode }) {
  return <div className={NOTE_SURFACE}>{children}</div>
}

/**
 * How a note's card heads it, for Miky to compare (2 December: "it will always say your name … the main focus is on
 * the note itself"). None has your name or face: every note is yours.
 * - `meta`: one quiet line above the words, a lock and when;
 * - `footer`: the words first, then what it is about and when, under them;
 * - `bare`: the words alone, with a lock beside the ⋯ ("Only you" on hover) and no time.
 */
export type NoteLook = 'meta' | 'footer' | 'bare'

/** Which head the notes in a story draw. */
export const NoteLookContext = createContext<NoteLook>('meta')

/** A private note's card: the words, with the head `NoteLookContext` picks, and ⋯ → Post as comment. */
export function NoteCard({ time, about, onPost, children }: { time: ReactNode; about?: ReactNode; onPost: () => void; children: ReactNode }) {
  const look = useContext(NoteLookContext)
  const more = (
    <Toolbar aria-label="Note actions" surface={false}>
      <Menu
        align="right"
        trigger={
          <ToolbarButton tooltip="More actions" aria-label="More actions">
            <IconDots size={16} stroke={1.5} />
          </ToolbarButton>
        }
      >
        <MenuItem label="Post as comment" leading={<IconMessage size={16} stroke={1.5} />} onClick={onPost} />
      </Menu>
    </Toolbar>
  )
  const when = (
    <MetaText>
      <span className="inline-flex items-center gap-1">
        <IconLock size={12} stroke={1.5} aria-hidden />
        {time}
      </span>
    </MetaText>
  )
  return (
    <Card fill="none" hover="fill" quietUntilHover>
      <div className="flex flex-col gap-1 px-3 py-2">
        {look === 'meta' && (
          <div className="flex items-center justify-between gap-2">
            {when}
            {more}
          </div>
        )}
        {look === 'bare' ? (
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">{children}</div>
            <WithTooltip label="Only you">
              <span className="mt-1 text-text-muted">
                <IconLock size={14} stroke={1.5} aria-label="Only you" />
              </span>
            </WithTooltip>
            {more}
          </div>
        ) : (
          children
        )}
        {look === 'footer' && (
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              {when}
              {about}
            </div>
            {more}
          </div>
        )}
      </div>
    </Card>
  )
}

/** The line at the top of a note's card: it is yours alone. */
export function NoteHeading() {
  return <Chip size="small" type="neutral" leadingIcon={<IconLock size={10} stroke={1.5} />} label="Private note · only you" />
}

/** The comment box's top row in note mode: Comment or Private note, as the kit's `top` chooses what is written. */
export function NoteTabs({ note, onNote }: { note: boolean; onNote: (note: boolean) => void }) {
  return (
    <Tabs
      size="small"
      aria-label="What you write"
      tabs={[
        { id: 'comment', label: 'Comment', icon: <IconMessage size={14} stroke={1.5} /> },
        { id: 'note', label: 'Private note', icon: <IconNote size={14} stroke={1.5} /> },
      ]}
      active={note ? 'note' : 'comment'}
      onChange={(id) => onNote(id === 'note')}
    />
  )
}

/** `$` then Enter, alone in the box: the box turns into a private note, as `!` then Enter marks a highlight. */
export function dollarNote(onNote: () => void) {
  return Extension.create({
    name: 'conceptDollarNote',
    addKeyboardShortcuts() {
      return {
        Enter: ({ editor }) => {
          if (editor.getText().trim() !== '$') return false
          editor.commands.clearContent()
          onNote()
          return true
        },
      }
    },
  })
}

import { createContext, useContext, type ReactNode } from 'react'
import { Extension } from '@tiptap/core'
import { IconLock, IconNote, IconMessage } from '@tabler/icons-react'
import { Chip, Tabs } from '@estiva-app/ui'
import type { Thread } from '../../comments/comments'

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
 * A private note's own background, a sticky note's, so it never reads as a comment (Miky, 2 December: "I would change
 * the background completely"). The kit's card has no fill of its own, so this shows through it.
 */
export function NoteSurface({ children }: { children: ReactNode }) {
  return <div className="rounded-lg border border-warning-outline bg-warning-muted">{children}</div>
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

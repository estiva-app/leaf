import { createContext, useContext, type ReactNode } from 'react'
import { IconLock, IconMessage } from '@tabler/icons-react'
import { Chip, MenuItem } from '@estiva-app/ui'
import type { Thread } from '../../comments/comments'
import { NOTE_SURFACE } from './noteColours'

/*
  Concept (Private, Shared, Secret), never merged: a private note is a comment only you see. It is stored in your own
  "Only me" space and points at the paragraph it is about (brainstorm 3A), so the column draws it in place for you
  alone, beside the comments everyone sees. Post as comment turns it into an ordinary comment; nothing else ever moves it.
*/

/** A thread the column draws as your private note: `private` marks it (the story's fixtures and a note just written). */
export type NoteThread = Thread & { private?: boolean; on?: string }

/**
 * Where your notes are drawn, kept apart from the comments (meeting with Katerina, 7 December): their own tab beside
 * the comments; on the page, opened from their words; or, besides that, on the comment a note is about.
 */
export type NotesAs = 'tab' | 'page' | 'comment' | 'panel'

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

/** An emoji drawn as a picture, for the avatar's place: the kit's avatar shows a picture as an image. */
function emojiPicture(emoji: string): string {
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><text x="16" y="17" dominant-baseline="middle" text-anchor="middle" font-size="22">${emoji}</text></svg>`)}`
}

/**
 * Who a private note's card names: "Private note" with 🔒 in the face's place, never your own name, since every note is
 * yours; the words then line up with every comment's (Miky, 2 December).
 */
export const NOTE_AUTHOR = { name: 'Private note', picture: emojiPicture('🔒') }

/** A note's ⋯: Post as comment, which makes it an ordinary comment everyone sees. */
export function PostNoteItem({ label = 'Post as comment', onPost }: { label?: string; onPost: () => void }) {
  return <MenuItem label={label} leading={<IconMessage size={16} stroke={1.5} />} onClick={onPost} />
}

/** The line at the top of a note's card: it is yours alone. */
export function NoteHeading() {
  return <Chip size="small" type="neutral" leadingIcon={<IconLock size={10} stroke={1.5} />} label="Private note · only you" />
}

/** Your note about a comment, on that comment's card, for you alone: it never joins the conversation. */
export function NoteOnComment({ text }: { text: string }) {
  return (
    <NoteSurface>
      <div className="mt-2 flex flex-col items-start gap-1 px-3 py-2">
        <NoteHeading />
        <p className="text-body-2 text-text-primary">{text}</p>
      </div>
    </NoteSurface>
  )
}

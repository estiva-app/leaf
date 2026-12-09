import type { FolderSummary } from '@estiva-app/interop'
import { EmptyState, Field, FormDialog, RadioGroup, Select, Textarea, TextInput } from '@estiva-app/ui'
import { useState } from 'react'
import { heldFields, releaseHeld, useHeldTyping } from '../auth/heldTyping'
import { SummaryCount } from '../document/SummaryCount'
import { SUMMARY_LIMIT, summaryLength, summaryText } from '../document/summary'

/** The page a new document is made under: its address and `ref`, its own Folder, its title, the Folder listing it (LFB-8). */
export interface NewDocumentUnder {
  address: string
  ref: string
  folder: string
  title: string
  listedIn: string
}

/** Who reads a new page in a private team: its members, or everyone. */
type Readers = 'team' | 'everyone'

/** The page a held New document was open under, if its fields are all there: held text is read back from storage. */
export function heldUnder(key: string): NewDocumentUnder | undefined {
  const under: unknown = heldFields<{ under: unknown }>(key)?.under
  if (!under || typeof under !== 'object') return undefined
  const fields = under as Record<keyof NewDocumentUnder, unknown>
  const named = (['address', 'ref', 'folder', 'title', 'listedIn'] as const).every((k) => typeof fields[k] === 'string' && fields[k] !== '')
  return named ? (under as NewDocumentUnder) : undefined
}

/**
 * New document: a title, an optional summary and the Folder it goes in, as Peek's New topic asks.
 * Only Folders that take a new document are offered (`takesNewDocuments`).
 * Everyone in the chosen Folder can read it. Opened from a page's "New document inside" (`under`), it goes under
 * that page, in the Folder listing it, with no Folder to pick, and the page's readers read it — as Peek's
 * "Start a topic under …" (Miky, LFB-8 kickoff). The kit's `FormDialog` asks it and waits while it is made.
 */
export function NewDocumentDialog({
  folders,
  defaultFolder,
  under,
  onCreate,
  onClose,
  holdKey,
}: {
  /** Where its unsaved fields are held when the sign-in ends while it is open (AUT-5); the app reopens it from there. */
  holdKey?: string
  /** The Folders a document can go in. */
  folders: FolderSummary[]
  /** Which one starts chosen: the Folder of the file open in the tree, when there is one. Under a page, the Folder listing it. */
  defaultFolder?: string
  /** The page it is made under, held with the fields so the app reopens it there after a passkey trip. */
  under?: NewDocumentUnder
  /**
   * Resolves `true` when the dialog should close. `summary` is on one line, '' for none. `everyone`: a private team's
   * page the whole company reads, made on the team's front.
   */
  onCreate: (title: string, folder: string, summary: string, everyone: boolean) => Promise<boolean>
  onClose: () => void
}) {
  // What was typed here when the sign-in last ended, back after the passkey tap (AUT-5).
  const [held] = useState(() => heldFields<{ title: string; summary: string; folder: string; readers?: string }>(holdKey))
  // Who reads it in a private team (PRI-8), held with the rest so a passkey trip never turns Everyone back.
  const [readers, setReaders] = useState<Readers>(held?.readers === 'everyone' ? 'everyone' : 'team')
  const [title, setTitle] = useState(held?.title ?? '')
  const [summary, setSummary] = useState(held?.summary ?? '')
  const long = summaryLength(summary) > SUMMARY_LIMIT
  const [folder, setFolder] = useState(() => {
    // Under a page, the Folder listing it and no other: anywhere else the new page would not draw beneath it.
    if (under) return under.listedIn
    const first = held?.folder ?? defaultFolder
    return first && folders.some((f) => f.id === first) ? first : (folders[0]?.id ?? '')
  })
  useHeldTyping(holdKey, () => (title.trim() || summary.trim() ? JSON.stringify({ title, summary, folder, under, readers }) : undefined))
  // Every way out lets go of what was held: Cancel, Escape, the ✕, and a create that went through.
  const close = () => {
    if (holdKey) releaseHeld(holdKey)
    onClose()
  }
  const trimmed = title.trim()
  const ready = !!trimmed && !!folder
  const where = folders.find((f) => f.id === folder)
  /*
    In a private team, who reads it: its members only, already chosen, or Everyone, on the team's front (PRI-8). Under a
    page it asks nothing: the new page is in its parent's room, and its chip says which.
    why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-private-team-has-a-front-room-and-an-inside-room.md
  */
  const asks = !under && !!where?.private && !!where.front

  return (
    <FormDialog
      title={under ? `New document under ${under.title}` : 'New document'}
      submitLabel="Create"
      busyLabel="Creating…"
      ready={ready}
      onSubmit={() => onCreate(trimmed, folder, summaryText(summary), asks && readers === 'everyone')}
      onClose={close}
    >
      {folders.length === 0 ? (
        <EmptyState scope="section" message="There is no team to put a document in yet." />
      ) : (
        <>
          <Field label="Title">
            <TextInput value={title} onChange={(event) => setTitle(event.target.value)} placeholder="What is it about?" aria-label="Document title" autoFocus />
          </Field>
          {/* Optional: the count and a taller box once the text runs past 240. No helper line: create dialogs explain nothing (PRI-1). */}
          <Field label="Summary">
            <Textarea value={summary} onChange={(event) => setSummary(event.target.value)} placeholder="What is it for, in a sentence?" aria-label="Summary" className={long ? 'h-20' : 'h-16'} />
            <SummaryCount text={summary} />
          </Field>
          {!under && (
            <Field label="Team">
              <Select
                value={folder}
                onChange={setFolder}
                ariaLabel="Team"
                options={folders.map((f) => ({ value: f.id, label: f.name ?? f.id }))}
              />
            </Field>
          )}
          {asks && where && (
            <Field label="Who can see it">
              <RadioGroup value={readers} onChange={setReaders} options={readersChoices(where.name ?? 'Team')} />
            </Field>
          )}
        </>
      )}
    </FormDialog>
  )
}

/** PRI-1's words, as Ship's New project and Peek's Start a topic say them: the team's members only, already chosen, or Everyone. */
const readersChoices = (team: string): { value: Readers; label: string; description: string }[] => [
  { value: 'team', label: `${team} only`, description: 'Only members see it.' },
  { value: 'everyone', label: 'Everyone', description: 'Anyone can see it and comment.' },
]

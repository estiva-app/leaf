import { useState } from 'react'
import type { Listed, Membership } from '@estiva-app/conversation'
import { MembersDialog, MembersPill, type MembersDialogCandidate, type MembersDialogMember } from '@estiva-app/ui'
import type { DirectoryPerson } from '../comments/people'

/** How many faces the pill draws; the count says the rest. */
const PILL_FACES = 3

/**
 * Who is in a file: the members pill in the page's header and the Members dialog it opens, with Join or Leave for
 * you and "Add members" once you are in, as Peek and Ship have them (Miky, LED-6's kickoff). Nothing is drawn until
 * the members are read, rather than a wrong count.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/anyone-may-add-a-person-to-a-file.md
 */
export function Members({
  members,
  me,
  directory,
  readOnly,
  roles = [],
  onSetMine,
  onAdd,
}: {
  /** The file's members by key (SPEC §11.8), or an initiative's listing by key; `undefined` until the first read. */
  members: ReadonlyMap<string, Membership | Listed> | undefined
  /** The viewer's key. */
  me: string | null
  /** The workspace's people: names and faces (an agent's is the robot), and whom "Add members" offers. */
  directory: Record<string, DirectoryPerson>
  /** No Join, Leave or Add: the file is archived. */
  readOnly?: boolean
  /**
   * Who holds a part in it — "Author" — drawn as the row's second line, and listed "· not following" once they have
   * left, as Ship's Members draws an initiative's (TOPI-8). None: the rows as a document's.
   */
  roles?: { pubkey: string; role: string }[]
  /** Join (`true`) or leave (`false`). Resolves `true` once the relay took it. */
  onSetMine: (member: boolean) => Promise<boolean>
  /** Add these people. Resolves `true` once the relay took every one. */
  onAdd: (pubkeys: string[]) => Promise<boolean>
}) {
  const [open, setOpen] = useState(false)
  if (!members) return null

  // The em dash for someone with no profile, as a comment's author is drawn — never the key.
  const named = (pubkey: string) => (pubkey === me ? 'You' : (directory[pubkey]?.displayName ?? '—'))
  // You first, then by name.
  const keys = [...members.keys()].sort((a, b) => Number(b === me) - Number(a === me) || named(a).localeCompare(named(b)))
  const rolesOf = (pubkey: string) => roles.filter((r) => r.pubkey === pubkey).map((r) => r.role)
  // Whoever holds a part but has left, after the rest, so a missed message has its reason on screen (as Ship's).
  // An agent holding a part is never a row: its person stands for it in Members (NOA-4).
  // why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-persons-agent-is-with-them-wherever-they-are-and-is-never-a-member-beside-them.md
  const left = [...new Set(roles.map((r) => r.pubkey))].filter((pubkey) => !members.has(pubkey) && !directory[pubkey]?.bot).sort((a, b) => named(a).localeCompare(named(b)))
  const rows: MembersDialogMember[] = [
    ...keys.map((pubkey) => ({
      id: pubkey,
      name: named(pubkey),
      picture: directory[pubkey]?.picture,
      bot: directory[pubkey]?.bot,
      caption: rolesOf(pubkey).join(' · ') || undefined,
    })),
    // Their own id, so the picker (which leaves out rows by id) still offers them: anyone may add back somebody who left.
    ...left.map((pubkey) => ({
      id: `left:${pubkey}`,
      name: named(pubkey),
      picture: directory[pubkey]?.picture,
      bot: directory[pubkey]?.bot,
      caption: `${rolesOf(pubkey).join(' · ')} · not following`,
    })),
  ]
  // People only: a person's agent is never a member beside its person, and the relay refuses its Add (Miky, CLAU-7).
  // why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/naming-a-persons-agent-places-its-person.md
  const candidates: MembersDialogCandidate[] = Object.entries(directory).filter(([, person]) => !person.bot).map(([pubkey, person]) => ({
    id: pubkey,
    label: pubkey === me ? 'You' : person.displayName,
    picture: person.picture,
  }))
  const isMember = !!me && members.has(me)
  const canChange = !readOnly && !!me

  return (
    <>
      <MembersPill
        members={keys.slice(0, PILL_FACES).map((pubkey) => ({
          name: named(pubkey),
          picture: directory[pubkey]?.picture,
          bot: directory[pubkey]?.bot,
        }))}
        count={members.size}
        onClick={() => setOpen(true)}
      />
      {open && (
        <MembersDialog
          members={rows}
          count={members.size}
          self={
            canChange && me
              ? {
                  action: isMember ? 'leave' : 'join',
                  onToggle: () => onSetMine(!isMember),
                  id: me,
                }
              : undefined
          }
          candidates={candidates}
          onAdd={canChange && isMember ? (chosen) => onAdd(chosen.map((c) => c.id)) : undefined}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  )
}

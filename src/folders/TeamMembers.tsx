import type { TeamMember } from '@estiva-app/conversation'
import { MembersDialog } from '@estiva-app/ui'
import { useDirectory, useStanding } from '../comments/people'

/**
 * A private team's members, for someone outside it (PRI-5, PRI-1's story "its members"): whom to ask, its owners
 * marked, and no Join or Add, as only a member adds someone (Journal, 7 December). Read with the sidebar's rosters, so
 * opening it reads nothing. People only, as Peek's team Members lists them (NOA-7): a row the relay still holds for a
 * person's agent, or for an agent that is nobody's, is neither drawn nor counted.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-persons-agent-is-with-them-wherever-they-are-and-is-never-a-member-beside-them.md
 */
export function TeamMembers({ members, owners, onClose }: {
  members: readonly TeamMember[]
  /** The team's owners and admins (interop's `admins`): each says Owner. */
  owners?: readonly string[]
  onClose: () => void
}) {
  const directory = useDirectory()
  const standing = useStanding()
  const people = members.filter((member) => standing(member.pubkey) === member.pubkey)
  return (
    <MembersDialog
      members={people.map((member) => ({
        id: member.pubkey,
        name: directory[member.pubkey]?.displayName ?? 'Someone',
        ...(directory[member.pubkey]?.picture ? { picture: directory[member.pubkey]!.picture } : {}),
        ...(owners?.includes(member.pubkey) ? { caption: 'Owner' } : {}),
      }))}
      count={people.length}
      note="Ask a member to add you."
      onClose={onClose}
    />
  )
}

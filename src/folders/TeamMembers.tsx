import type { TeamMember } from '@estiva-app/conversation'
import { MembersDialog } from '@estiva-app/ui'
import { useDirectory } from '../comments/people'

/**
 * A private team's members, for someone outside it (PRI-5, PRI-1's story "its members"): whom to ask, its owners
 * marked, and no Join or Add, as only a member adds someone (Journal, 7 December). Read with the sidebar's rosters, so
 * opening it reads nothing.
 */
export function TeamMembers({ members, owners, onClose }: {
  members: readonly TeamMember[]
  /** The team's owners and admins (interop's `admins`): each says Owner. */
  owners?: readonly string[]
  onClose: () => void
}) {
  const directory = useDirectory()
  return (
    <MembersDialog
      members={members.map((member) => ({
        id: member.pubkey,
        name: directory[member.pubkey]?.displayName ?? 'Someone',
        ...(directory[member.pubkey]?.picture ? { picture: directory[member.pubkey]!.picture } : {}),
        ...(directory[member.pubkey]?.bot ? { bot: true } : {}),
        ...(owners?.includes(member.pubkey) ? { caption: 'Owner' } : {}),
      }))}
      count={members.length}
      note="Ask a member to add you."
      onClose={onClose}
    />
  )
}

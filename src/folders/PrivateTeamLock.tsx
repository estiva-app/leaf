import { IconLock } from '@tabler/icons-react'
import { WithTooltip } from '@estiva-app/ui'

/*
  A lock on a private team that says what it means, in the same words in every app (Katerina asked, 7 December; Peek's
  and Ship's `TeamIcon`): on the team only, never what is inside it, whether you are in it or not.

  why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-private-team-has-a-front-room-and-an-inside-room.md
*/
/** A private team's lock, before its name in the sidebar, with "Private: only members see inside" on hover. */
export function PrivateTeamLock() {
  return (
    <WithTooltip inline label="Private: only members see inside">
      <IconLock size={16} stroke={1.5} aria-label="Private team" />
    </WithTooltip>
  )
}

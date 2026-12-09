/*
  A private team's two rooms, as Leaf draws them (PRI-8), Ship's `privateTeams.ts` in Leaf: the team's own id is its
  inside, which only its members read; its front (`FolderSummary.front`) is what the whole company reads. A page is
  stored in one of them by its `h` (`folder`, `scopedTo`) and stays there; a page made under another takes its room.

  why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-private-team-has-a-front-room-and-an-inside-room.md
  why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/on-a-private-teams-front-anyone-adds-and-only-its-members-change.md
*/

/** A team as the private-team rules need it: its id, name, lock and front. */
export interface RoomTeam {
  id: string
  name?: string
  private?: boolean
  front?: string
}

/** The private team `room` is a room of, and whether it is the front; none for an open team's, or no team's. */
export function privateRoomOf<T extends RoomTeam>(teams: readonly T[] | undefined, room: string | undefined): { team: T; front: boolean } | undefined {
  if (!room || !teams) return undefined
  const team = teams.find((candidate) => candidate.private && (candidate.id === room || (!!candidate.front && candidate.front === room)))
  return team && { team, front: team.front === room }
}

/** Who reads a private team's page, in the approved story's words (PRI-1): "Leadership · Everyone" or "Leadership only". */
export function readsLabel(team: string | undefined, front: boolean): string {
  const name = team ?? 'Team'
  return front ? `${name} · Everyone` : `${name} only`
}

/**
 * The private team whose front holds `room`, when the viewer is known to be outside it: they comment there and change
 * only their own words. None while the teams you are in are read, so a member is never drawn shut; the relay refuses
 * the rest from someone outside either way.
 */
export function outsideOf<T extends RoomTeam>(teams: readonly T[] | undefined, yours: ReadonlySet<string> | undefined, room: string | undefined): T | undefined {
  const at = privateRoomOf(teams, room)
  return at && yours && !yours.has(at.team.id) ? at.team : undefined
}

/**
 * Whether New document may offer this team to the viewer: an open one, or a private one they are in. Starting a page,
 * on the front or inside, is a member's (the front record); while the teams you are in are read, it is offered.
 */
export function mayStartIn(team: RoomTeam, yours: ReadonlySet<string> | undefined): boolean {
  return !team.private || !yours || yours.has(team.id)
}

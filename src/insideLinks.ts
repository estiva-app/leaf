/** A file's `d`: the address's third part (`kind:pubkey:d`, the `d` may hold colons), or the `d` itself. */
const dOf = (addressOrD: string) => (/^\d+:[0-9a-f]{64}:/.test(addressOrD) ? addressOrD.replace(/^\d+:[0-9a-f]{64}:/, '') : addressOrD)

/*
  Which files are inside a private team, for every link Leaf hands out (PRI-5). A link to a file only a team's members
  read carries no title (SPEC §7.7, interop's `inside`): its words would tell anyone it reaches what the file is called.
  Peek's `isInsidePrivateTeam` (objectUrl.ts), fed the same way: the teams' listing says which teams are private, and
  each read that hands Leaf a file says which team it is in, before anything draws it.

  why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-private-team-has-a-front-room-and-an-inside-room.md
*/

/** Each file's teams (its `h`, or a project's `buzz-channel`), by its `d`: every one seen, since two authors may hold one `d`. */
const teamOfFile = new Map<string, Set<string>>()
/**
 * The teams a listing has shown, by id, open or private. A team in neither counts as private: one past the listing's
 * limit, one you were added to since, or one not listed yet loses its files' titles rather than leak them.
 */
const openTeams = new Set<string>()
const privateTeams = new Set<string>()

/** The teams as read: which are open and which private. Added to what was read before, as a team never changes between the two (SPEC §3.3). */
export function rememberPrivateTeams(teams: readonly { id: string; private?: boolean; front?: string }[]): void {
  for (const team of teams) {
    ;(team.private ? privateTeams : openTeams).add(team.id)
    // A private team's front is read by everyone (PRI-8): a page on it keeps its title.
    if (team.front) openTeams.add(team.front)
  }
}

/** Files as read, each with its team: by address (`kind:pubkey:d`) or `d`. A file with no team is skipped. */
export function rememberFileTeams(files: Iterable<{ address: string; team?: string | undefined }>): void {
  for (const { address, team } of files) {
    const d = dOf(address)
    if (!d || !team) continue
    const teams = teamOfFile.get(d) ?? new Set<string>()
    teams.add(team)
    teamOfFile.set(d, teams)
  }
}

/** For tests that are not about private teams: a team no listing shows counts as open. */
let unlistedOpen = false

/** A team is private, or not known to be open: until a listing shows it open, it counts as private (a link loses its title, never leaks it). */
export function isPrivateTeam(team: string | undefined): boolean {
  return !!team && (privateTeams.has(team) || (!openTeams.has(team) && !unlistedOpen))
}

/**
 * Whether a file, by address or `d`, is inside a private team, so its link carries no title. A file Leaf has not read is
 * not. A `d` another author also holds in an open team still counts: a link is written by `d`, so the private one wins.
 */
export function isInside(addressOrD: string): boolean {
  return [...(teamOfFile.get(dOf(addressOrD)) ?? [])].some(isPrivateTeam)
}

/** For tests: forget everything. */
export function forgetInside(): void {
  teamOfFile.clear()
  openTeams.clear()
  privateTeams.clear()
  unlistedOpen = false
}

/** For tests that are not about private teams: every team no listing shows counts as open, until `forgetInside`. */
export function assumeTeamsOpenForTests(): void {
  unlistedOpen = true
}

/** A file's `d`: the address's third part (`kind:pubkey:d`, the `d` may hold colons), or the `d` itself. */
const dOf = (addressOrD: string) => (/^\d+:[0-9a-f]{64}:/.test(addressOrD) ? addressOrD.replace(/^\d+:[0-9a-f]{64}:/, '') : addressOrD)

/*
  Which files are inside a private team, for every link Ship hands out (PRI-5). A link to a file only a team's members
  read carries no title (SPEC §7.7, interop's `inside`): its words would tell anyone it reaches what the file is called.
  Peek's `isInsidePrivateTeam` (objectUrl.ts), fed the same way: the teams' listing says which teams are private, and
  each read that hands Ship a file says which team it is in, before anything draws it.

  why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-private-team-has-a-front-room-and-an-inside-room.md
*/

/** Each file's team (its `h`, or a project's `buzz-channel`), by its `d`. */
const teamOfFile = new Map<string, string>()
/** The private teams, by id; `null` until the teams' listing has been read. */
let privateTeams: ReadonlySet<string> | null = null

/** The teams as read: which of them are private. */
export function rememberPrivateTeams(teams: readonly { id: string; private?: boolean }[]): void {
  privateTeams = new Set(teams.filter((team) => team.private).map((team) => team.id))
}

/** Files as read, each with its team: by address (`kind:pubkey:d`) or `d`. A file with no team is skipped. */
export function rememberFileTeams(files: Iterable<{ address: string; team?: string | undefined }>): void {
  for (const { address, team } of files) {
    const d = dOf(address)
    if (d && team) teamOfFile.set(d, team)
  }
}

/** A team is private, or not known yet: until the listing is read, every team counts as private (a link loses its title, never leaks it). */
export function isPrivateTeam(team: string | undefined): boolean {
  return !!team && (privateTeams === null || privateTeams.has(team))
}

/** Whether a file, by address or `d`, is inside a private team, so its link carries no title. A file Ship has not read is not. */
export function isInside(addressOrD: string): boolean {
  return isPrivateTeam(teamOfFile.get(dOf(addressOrD)))
}

/** For tests: forget everything. */
export function forgetInside(): void {
  teamOfFile.clear()
  privateTeams = null
}

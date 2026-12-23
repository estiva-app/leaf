import { useEffect, useState } from 'react'
import { teamMembersOf, type TeamMember } from '@estiva-app/conversation'
import type { QueryFn } from '@estiva-app/interop'
import type { SignedEvent } from '@estiva-app/protocol'
import { queryAll, viewerPubkey } from '../relay/bridge'

const KIND_ROSTER = 39002
const ROSTER_COMMANDS: readonly number[] = [9000, 9001, 9021, 9022, 9007]
/** Buzz's ceiling per filter; a team's commands over its whole life stay far below it, as Peek's teams read says. */
const ROSTER_COMMANDS_LIMIT = 1_000

/** Which teams the viewer is in, and who is in each: what one read of the teams' rosters says. */
export interface TeamsRosters {
  yours: ReadonlySet<string>
  /** Each team's members, in the order they joined; never a follower (§11.8). */
  members: ReadonlyMap<string, readonly TeamMember[]>
}

/**
 * The teams the viewer is in, for the sidebar's Other teams (Katerina, 23 November: "as Peek's Teams column"): every
 * team's `kind:39002` and the stored commands naming it, in one read, as Peek's teams read asks for them, and
 * conversation's `teamMembersOf` for each. The same read names each team's members, which a private team's Members
 * shows someone outside (PRI-5), so that costs no read of its own. **Throws when the read failed**: a failed read is
 * not "in no team".
 */
export async function readTeamsRosters(teams: readonly string[], viewer: string, read: QueryFn = queryAll): Promise<TeamsRosters> {
  if (teams.length === 0) return { yours: new Set(), members: new Map() }
  const events: SignedEvent[] = await read([
    { kinds: [KIND_ROSTER], '#d': [...teams] },
    { kinds: [...ROSTER_COMMANDS], '#h': [...teams], limit: ROSTER_COMMANDS_LIMIT },
  ])
  const members = new Map(teams.map((team) => [team, teamMembersOf(team, events)] as const))
  return { yours: new Set(teams.filter((team) => members.get(team)?.some((member) => member.pubkey === viewer))), members }
}

/** The teams the viewer is in: {@link readTeamsRosters}'s `yours`. */
export async function readTeamsYouAreIn(teams: readonly string[], viewer: string): Promise<ReadonlySet<string>> {
  return (await readTeamsRosters(teams, viewer)).yours
}

/** The last answer and the teams it was for: the sidebar drawn again for the same teams does not wait for a read. */
let held: { key: string; value: TeamsRosters } | undefined

/**
 * Which of these teams the viewer is in, and who is in each, read once per set of teams. `undefined` until read,
 * signed out, and when the read failed, so the sidebar lists every team in one list, as before, rather than guess who
 * is in what.
 */
export function useTeamsRosters(teams: readonly string[] | undefined): TeamsRosters | undefined {
  const key = teams ? [...teams].sort().join(' ') : undefined
  const [answer, setAnswer] = useState<{ key: string; value: TeamsRosters } | undefined>(() => (held && held.key === key ? held : undefined))
  useEffect(() => {
    const viewer = viewerPubkey()
    if (key === undefined || !viewer) return
    // The teams are asked about by their key: a new array of the same teams is not a new question.
    const ids = key ? key.split(' ') : []
    let live = true
    readTeamsRosters(ids, viewer)
      .then((value) => {
        held = { key, value }
        if (live) setAnswer(held)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [key])
  return answer && answer.key === key ? answer.value : held && held.key === key ? held.value : undefined
}

/** Which of these teams the viewer is in: {@link useTeamsRosters}'s `yours`. */
export function useTeamsYouAreIn(teams: readonly string[] | undefined): ReadonlySet<string> | undefined {
  return useTeamsRosters(teams)?.yours
}

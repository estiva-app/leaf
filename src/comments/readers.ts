import { createContext, useContext, useMemo } from 'react'
import { privateRoomOf, type RoomTeam } from '../folders/privateRooms'

/*
  Who reads what is written in a page's comment boxes, when only a private team's members do (PRI-12, as Peek's box
  since PRI-6): the Comments column works it out from the page's team, and each of its boxes hands it to the kit's
  `CommentBox` (`readers`), which warns of a mention of anyone else. Nothing is refused: it still sends. The members
  come from the one read of the teams' rosters the sidebar already makes (`useTeamsRosters`): no read of their own.

  why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-private-team-has-a-front-room-and-an-inside-room.md
*/

/** The teams as read, and each one's members once its roster is: what the app hands every page. */
export interface TeamsRead {
  teams?: readonly RoomTeam[]
  members?: ReadonlyMap<string, readonly { pubkey: string }[]>
}

export const TeamsReadContext = createContext<TeamsRead>({})

/** The team's name and, once read, its members' keys: what `CommentBox`'s `readers` takes. */
export interface BoxReaders {
  name: string
  members?: ReadonlySet<string>
}

/**
 * Who reads what is written on a page stored in `folder`: a private team's members when it is the team's inside;
 * none on its front, in an open team or outside any team.
 */
export function useBoxReaders(folder: string | undefined): BoxReaders | undefined {
  const { teams, members } = useContext(TeamsReadContext)
  const room = privateRoomOf(teams, folder)
  const team = room && !room.front ? room.team : undefined
  const listed = team ? members?.get(team.id) : undefined
  const name = team ? (team.name ?? 'the team') : undefined
  return useMemo(() => (name === undefined ? undefined : { name, ...(listed ? { members: new Set(listed.map((member) => member.pubkey)) } : {}) }), [name, listed])
}

/** The readers of the boxes under it; none where the whole company reads them. */
export const BoxReadersContext = createContext<BoxReaders | undefined>(undefined)

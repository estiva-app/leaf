import { useSyncExternalStore } from 'react'

/**
 * The private teams whose roster no longer names this person, as a reopen found (LEAFO-7), on this page load. What was
 * read from the device's copy before that is still on screen: nothing of theirs is drawn from it from here on, about two
 * seconds before the relay has refused each one (production, 30 Dec). The relay's own rows are never held back.
 *
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/someone-you-remove-loses-access-at-once.md
 */
let out: ReadonlySet<string> = new Set()
const listeners = new Set<() => void>()

/** The whole list each time: a team no longer on it is drawn again. */
export function outOfTeams(teams: readonly string[]): void {
  out = new Set(teams)
  for (const listener of [...listeners]) listener()
}

export const isOutOf = (team: string | undefined): boolean => team !== undefined && out.has(team)

export function subscribeOutOfTeams(listener: () => void): () => void {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

export function useOutOfTeams(): ReadonlySet<string> {
  return useSyncExternalStore(subscribeOutOfTeams, () => out)
}

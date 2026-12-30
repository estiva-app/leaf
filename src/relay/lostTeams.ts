import { useSyncExternalStore } from 'react'

/**
 * The private teams a reopen found the person out of (LEAFO-7), on this page load. Their pages have left the device's
 * copy, but what was read from it before is still on screen: nothing of theirs is drawn from here on, about a second
 * before the relay has listed the teams (measured on production, 30 Dec: 1 s against 2.7 s).
 */
let lost: ReadonlySet<string> = new Set()
const listeners = new Set<() => void>()

export function teamsLost(teams: readonly string[]): void {
  lost = new Set([...lost, ...teams])
  for (const listener of [...listeners]) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

export function useLostTeams(): ReadonlySet<string> {
  return useSyncExternalStore(subscribe, () => lost)
}

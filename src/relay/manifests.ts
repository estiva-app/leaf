import { createProjectionCache, readAllManifests, type QueryFn } from '@estiva-app/interop'
import type { SignedEvent } from '@estiva-app/protocol'
import { query } from './bridge'
import { setLinkWords } from '../linkWords'

/**
 * Every resolve's manifest cache, one per tab: the tree, the page and its references open together, so one cache
 * asks a manifest once while it is in flight instead of once per reader (APP-2). The tab's one read of every manifest
 * is kept in it too, and each resolve is answered from that (APP-3).
 */
export const projections = createProjectionCache()

/** The query interop's resolves are handed, always beside {@link projections}. */
export const resolveQuery: QueryFn = query

/** The manifests the link words were last read from. */
let worded: readonly SignedEvent[] | null = null
/** One more each time the apps changed while the tab was open: a read asked before then is out of date. */
let changes = 0
let hearing: ((manifests: readonly SignedEvent[]) => void) | null = null

/** Tell `heard` of every read of the manifests, the last one at once (`followApps`). Returns how to stop. */
export function onManifestsRead(heard: (manifests: readonly SignedEvent[]) => void): () => void {
  hearing = heard
  if (worded) heard(worded)
  return () => {
    if (hearing === heard) hearing = null
  }
}

/** The apps changed (`followApps`): every link Leaf writes takes its words from these, also when no app is left. */
export function takeManifests(manifests: readonly SignedEvent[]): void {
  changes += 1
  worded = manifests
  setLinkWords(manifests)
}

/**
 * The manifests of the apps the workspace added (`kind:31990`, SPEC §2.1), newest first, from the read every resolve
 * shares. A change to them is heard while the tab is open (`followApps`); they are also asked again after as long as the
 * projection cache keeps a manifest. A failed read, an empty one, and one that came without the workspace's list are
 * asked again next time.
 */
// why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/an-app-counts-only-once-the-workspace-adds-it.md
export async function declaredManifests(): Promise<SignedEvent[]> {
  const asked = changes
  const found = await readAllManifests(query, projections)
  if (asked !== changes) return declaredManifests()
  // Every link Leaf writes takes its words from this read (LIN-5); an empty one keeps the last words.
  if (found.length && found !== worded) {
    worded = found
    setLinkWords(found)
    hearing?.(found)
  }
  return [...found].sort((a, b) => b.created_at - a.created_at)
}

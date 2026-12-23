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

/**
 * The manifests of the apps the workspace added (`kind:31990`, SPEC §2.1), newest first, from the read every resolve
 * shares. Asked again after as long as the projection cache keeps a manifest; a resolve that cache keeps may have been
 * answered from a read that old, so a republished manifest is seen within twice that, ten minutes. A failed read, an
 * empty one, and one that came without the workspace's list are asked again next time.
 */
// why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/an-app-counts-only-once-the-workspace-adds-it.md
export async function declaredManifests(): Promise<SignedEvent[]> {
  const found = await readAllManifests(query, projections)
  // Every link Leaf writes takes its words from this read (LIN-5); an empty one keeps the last words.
  if (found.length && found !== worded) {
    worded = found
    setLinkWords(found)
  }
  return [...found].sort((a, b) => b.created_at - a.created_at)
}

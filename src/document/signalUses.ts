import { listingsOfFile, resolveForeignRoots, type ForeignObject } from '@estiva-app/interop'
import { projections as manifests, resolveQuery as query } from '../relay/manifests'

/** A project or an issue in Ship that lists a signal: where the signal was added, or the issue made from it. */
export interface SignalUse {
  address: string
  title: string
  /** A project's add, or an issue made from the signal (a To-do). */
  kind: 'project' | 'issue'
  /** Where it opens: Ship, as its manifest says; a web address only. */
  openUrl?: string
}

const KIND_PROJECT = 30850
const KIND_ISSUE = 30851

/**
 * Where a signal is used in Ship (HIGH-8, SPEC §6.14): the projects that added it and the issues made from it, read
 * by `#o` on its id. The relay serves only entries filed in teams the reader can read, so a project the reader cannot
 * read is never named; a deleted or unreadable one drops out here. A–Z.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/an-app-that-uses-a-signal-lists-it-on-its-own-file-and-the-add-counts-for-that-files-readers.md
 */
export async function readSignalUses(signal: string): Promise<SignalUse[]> {
  const listing = await listingsOfFile(query, signal, [KIND_PROJECT, KIND_ISSUE])
  if (listing.length === 0) return []
  const objects = await resolveForeignRoots(
    listing.map((l) => l.address),
    query,
    manifests,
    { archivedWith: true },
  )
  return usesOf(objects)
}

/** The objects read, as uses: readable, not deleted, titled; https links only; A–Z. */
export function usesOf(objects: readonly ForeignObject[]): SignalUse[] {
  return objects
    .flatMap((object) => {
      if (!object.address || object.unreachable || object.deleted) return []
      // An issue made from a To-do is titled just after it lists it: untitled, it is not named yet.
      const title = object.slots.title?.value?.trim()
      if (!title) return []
      // https only: the link comes from a manifest anyone may publish.
      const openUrl = object.openUrl && /^https:\/\//i.test(object.openUrl) ? object.openUrl : undefined
      const kind = object.address.startsWith(`${KIND_PROJECT}:`) ? ('project' as const) : ('issue' as const)
      return [{ address: object.address, title, kind, ...(openUrl ? { openUrl } : {}) }]
    })
    .sort((a, b) => a.title.localeCompare(b.title))
}

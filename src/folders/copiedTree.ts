import { createLoadQuery, isArchived, listFolders, resolveFolderContents, resolveForeignRoots, topLevelFolders, type ForeignObject, type QueryFn } from '@estiva-app/interop'
import { useEffect, useMemo, useRef } from 'react'
import { rememberFileTeams, rememberPrivateTeams } from '../insideLinks'
import { noteListedTeams, savedScreen } from '../lib/savedScreen'
import { viewerPubkey } from '../relay/bridge'
import { copied, fromCopy, pageDrawn, timesHeld, useCopied } from '../relay/copyReads'
import { isFileKind } from '../relay/fileReads'
import { useOutOfTeams } from '../relay/lostTeams'
import { useRemoved } from '../relay/removed'
import { markRowOnly } from '../relay/rowOnly'
import { readTeamsRosters, type TeamsRosters } from './teamsYouAreIn'
import { isDocument } from './tree'
import { keptOpen, type Workspace, type WorkspaceFolder } from './useWorkspace'
import { heldFolders } from './workspace'

/** The teams' tree as the copy on this device has it: what the sidebar draws until the relay has answered. */
export interface CopiedTree {
  folders: WorkspaceFolder[]
  /** What each row kept open lists under it, by its `ref`. */
  children: Record<string, ForeignObject[]>
  rosters?: TeamsRosters
}

/** Each file's team, before anything draws a link to it (PRI-5), and which rows hold no text (ALL-4). */
function noted(files: readonly ForeignObject[]): void {
  markRowOnly(files.filter((file) => isFileKind(file.address)))
  rememberFileTeams(files.flatMap((file) => (file.address ? [{ address: file.address, team: file.scopedTo }] : [])))
}

/**
 * The copy's answers for the tree. A page filed under one that is gone asks when that one last changed, and this device
 * keeps only so many of those answers: one it lost must not cost the whole team its rows (LEAFO-7). The page is drawn
 * as if it had no parent until the relay answers.
 */
const keptQuery: QueryFn = Object.assign((filters: Parameters<QueryFn>[0]) => fromCopy.query(filters), { times: timesHeld })

/**
 * The tree read from the copy, once per page load: the same interop calls as the relay's (`workspace.ts`), answered by
 * the copy. A team whose files the copy cannot give has `contents: null`, as one still being read. Every file of every
 * team is a lot of work, so the page a person opened is drawn first.
 */
export const copiedTree = copied(async (): Promise<CopiedTree> => {
  await pageDrawn()
  const read = createLoadQuery(keptQuery)
  const every = await listFolders(read)
  // Which teams are private, before anything draws a link into one (PRI-5).
  rememberPrivateTeams(every)
  const listing = topLevelFolders(every)
  const peopleOf = fromCopy.people.viaRelay(read)
  // A name the copy does not hold is drawn as one still being read, and does not cost the team its files.
  const people = (pubkeys: Parameters<typeof peopleOf>[0]) => peopleOf(pubkeys).catch(() => ({}))
  const folders = await Promise.all(
    listing.map(async (folder): Promise<WorkspaceFolder> => {
      const all = await resolveFolderContents(folder.id, read, people, fromCopy.manifests, { includeArchived: true }).catch(() => null)
      if (!all) return { folder, contents: null }
      noted(all.files)
      return { folder, contents: { ...all, files: all.files.filter((file) => !isArchived(file)) }, archived: all.files.filter(isArchived) }
    }),
  )
  const open = new Set(keptOpen())
  const parents = folders.flatMap(({ contents }) => (contents?.files ?? []).filter((file) => file.address && file.listsChildren && !isDocument(file) && open.has(file.ref)))
  const [children, rosters] = await Promise.all([
    Promise.all(
      parents.map(async (parent) => {
        const [file] = await resolveForeignRoots([parent.address!], keptQuery, fromCopy.manifests, { children: true }).catch(() => [])
        if (!file) return []
        noted(file.children ?? [])
        return [[parent.ref, file.children ?? []] as const]
      }),
    ),
    readTeamsRosters(listing.map((folder) => folder.id), viewerPubkey() ?? '', fromCopy.queryAll).catch(() => undefined),
  ])
  return { folders, children: Object.fromEntries(children.flat()), ...(rosters ? { rosters } : {}) }
})

/** Whether what the copy holds of a team (its id, or its front's) may still be drawn. */
export type StillRead = (team: string | undefined) => boolean

/**
 * What of the copy may still be drawn, by the relay's answers so far: all of it until the relay has listed the teams,
 * then only what is in a team it listed and did not refuse; and never what is in a team whose roster no longer names
 * this person (LEAFO-7). Nothing once it refused the listing or this person was removed from the workspace. A read that
 * failed on the way says nothing of who may read, and takes nothing away.
 *
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/someone-you-remove-loses-access-at-once.md
 */
export function useStillRead({ folders, failed, retrying }: Pick<Workspace, 'folders' | 'failed' | 'retrying'>): StillRead {
  const removed = useRemoved()
  const refused = removed || (failed && !retrying)
  const lost = useOutOfTeams()
  return useMemo(() => (refused ? () => false : readTeamsOf(folders, lost)), [folders, refused, lost])
}

function readTeamsOf(folders: WorkspaceFolder[] | null, lost: ReadonlySet<string>): StillRead {
  // The first listing can still name a lost team: added back meanwhile, the relay's own rows are drawn, not these.
  const read = folders && teamsRead(folders)
  return (team) => team === undefined || (!lost.has(team) && (!read || read.has(team)))
}

/** The teams the relay listed and did not refuse, each with its front. */
function teamsRead(folders: WorkspaceFolder[]): Set<string> {
  const refused = new Set(folders.filter((f) => f.failed && !f.retrying && !f.contents).map((f) => f.folder.id))
  // Every team the reader can read, one another team lists included: the tree draws only the top ones.
  const every = heldFolders() ?? folders.map((f) => f.folder)
  return new Set(every.filter((folder) => !refused.has(folder.id)).flatMap((folder) => [folder.id, ...(folder.front ? [folder.front] : [])]))
}

/** The tree as it is drawn: what the relay answered, and the copy's in the place of what it has not. */
export type ShownTree = Pick<Workspace, 'folders' | 'children' | 'failed' | 'retrying'> & { rosters?: TeamsRosters }

/**
 * The relay's tree with the copy's rows where the relay's are not read yet, or failed on the way and are read again.
 * Only for drawing: a page opens, and a write is made, from the relay's own answers.
 */
export function useShownTree(workspace: Pick<Workspace, 'folders' | 'children' | 'failed' | 'retrying'>, rosters: TeamsRosters | undefined, stillRead: StillRead, on: boolean): ShownTree {
  const copy = useCopied(copiedTree, on)
  const { folders, children, failed, retrying } = workspace
  // Losing a team, or the workspace, takes every saved screen: each shows it in the sidebar, Home its pages too (LEAFO-5).
  // why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/someone-you-remove-loses-access-at-once.md
  const toldOf = useRef<CopiedTree>(undefined)
  useEffect(() => {
    // Refused altogether: nothing is read any more, a file in no team included.
    if (!stillRead(undefined)) return savedScreen.clear()
    if (!folders) return
    if (copy && toldOf.current !== copy && copy.folders.some((f) => !stillRead(f.folder.id))) {
      toldOf.current = copy
      savedScreen.clear()
    }
    noteListedTeams([...teamsRead(folders)])
  }, [copy, folders, stillRead])
  return useMemo(() => {
    const kept = copy?.folders.filter((f) => stillRead(f.folder.id))
    if (!copy || !kept?.length) return { folders, children, failed, retrying, ...(rosters ? { rosters } : {}) }
    const contentsOf = new Map(kept.map((f) => [f.folder.id, f]))
    const shown = folders
      ? folders.map((f) => {
          const held = f.contents || (f.failed && !f.retrying) ? undefined : contentsOf.get(f.folder.id)
          if (!held?.contents) return f
          const files = held.contents.files.filter((file) => stillRead(file.folder))
          return { ...f, contents: { ...held.contents, files }, ...(held.archived ? { archived: held.archived } : {}) }
        })
      : kept
    const waiting = (of: Workspace['children'][string] | undefined) => of === undefined || of === null || of === 'retrying'
    const under = { ...children }
    for (const [ref, files] of Object.entries(copy.children)) if (waiting(children[ref])) under[ref] = files.filter((file) => stillRead(file.scopedTo))
    const who = rosters ?? copy.rosters
    // With rows to draw, a listing that failed on the way is not said in their place: it is read again on its own.
    return { folders: shown, children: under, failed: false, retrying: false, ...(who ? { rosters: who } : {}) }
  }, [copy, folders, children, failed, retrying, rosters, stillRead])
}

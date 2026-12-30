import { isArchived, type FolderContents, type FolderSummary, type ForeignObject, type QueryFn } from '@estiva-app/interop'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createReadAgain, keepsWhatWasRead } from '../relay/readAgain'
import { useReadOnAppsChanged } from '../relay/followApps'
import { isDocument } from './tree'
import { loadQuery, readChildren, readFolder, readFolders } from './workspace'
import { subscribeCaughtUpLater } from '../relay/caughtUpLater'
import { rememberFileTeams, rememberPrivateTeams } from '../insideLinks'

/**
 * Where this browser keeps which Folders and rows are open, so a reload or a new tab — every card in another app opens
 * one — draws the tree as the person left it (Katerina, 30 October). The open file's own place still opens on top.
 */
const OPENED_KEY = 'leaf.tree.open'

export function keptOpen(): string[] {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(OPENED_KEY) ?? '[]')
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

/** One Folder in the tree: its contents once read, or why they could not be. */
export interface WorkspaceFolder {
  folder: FolderSummary
  /** `null` while being read. */
  contents: FolderContents | null
  /** The files it lists that are archived, read with its contents and not drawn: so Topics need not read them again. */
  archived?: ForeignObject[]
  failed?: boolean
  /** It failed on the way and is read again on its own (c8260d1f): the sidebar says so rather than asking for a reload. */
  retrying?: boolean
}

export interface Workspace {
  /** `null` while the listing is read. */
  folders: WorkspaceFolder[] | null
  /** The listing itself could not be read. */
  failed: boolean
  /** The listing failed on the way and is read again on its own. */
  retrying: boolean
  /** Read everything again. */
  reload(): Promise<void>
  /** Read one Folder's files again: after a new document went in it. */
  reloadFolder(id: string): Promise<void>
  /** What each opened file lists under it, by its `ref`: absent until opened, `null` while read; `'retrying'` when read again on its own. */
  children: Record<string, ForeignObject[] | null | 'failed' | 'retrying'>
  /** The rows open in the tree, by `ref`, and the Folders, by id: kept on this browser. Leaf owns them, so opening one is always when its rows are read. */
  opened: ReadonlySet<string>
  /** Open or close `file`'s row; opening reads what it lists under it, once. */
  setOpen(file: ForeignObject, open: boolean): void
  /** Open or close a Folder's group, by its id — in the same set as the rows. */
  setFolderOpen(id: string, open: boolean): void
}

/** What a team's read does to the tree once it lands. */
type Landed = (now: WorkspaceFolder[] | null) => WorkspaceFolder[] | null

/**
 * The workspace as the tree draws it: the Folders, then each one's files, read
 * side by side so one slow Folder does not hold up the rest. Read on mount and
 * on {@link Workspace.reload}; live updates come with LEAF-3.
 */
export function useWorkspace(): Workspace {
  const [folders, setFolders] = useState<WorkspaceFolder[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [retrying, setRetrying] = useState(false)

  // A read that failed on the way is asked again on its own, so the tree fills once the network is back (c8260d1f).
  const [again] = useState(createReadAgain)
  useEffect(() => () => again.stop(), [again])
  // The reads below, for a wait that ends after they were made: kept current by the effect after them.
  const retry = useRef<{ readInto(folder: FolderSummary): void; reload(): void }>({ readInto: () => {}, reload: () => {} })

  // Each Folder's latest read, so an older read that lands late never replaces a newer one.
  const latest = useRef(new Map<string, number>())
  const readInto = useCallback(async (folder: FolderSummary, read: QueryFn = loadQuery(), land: (update: Landed) => void = setFolders): Promise<void> => {
    const turn = (latest.current.get(folder.id) ?? 0) + 1
    latest.current.set(folder.id, turn)
    let next: WorkspaceFolder
    let keeps = false
    try {
      // The archived files are kept aside, not drawn: Topics would otherwise read each again, every change of it, only
      // to leave it out (LTN-2: three finished projects, 6 MB of every one of Miky's opens).
      const all = await readFolder(folder.id, read, { includeArchived: true })
      // Each file's team, before its row draws its link (PRI-5).
      rememberFileTeams(all.files.flatMap((file) => (file.address ? [{ address: file.address, team: file.scopedTo }] : [])))
      next = { folder, contents: { ...all, files: all.files.filter((f) => !isArchived(f)) }, archived: all.files.filter(isArchived) }
      again.answered(`folder:${folder.id}`)
    } catch (error) {
      keeps = keepsWhatWasRead(error)
      if (latest.current.get(folder.id) !== turn) return
      const willRetry = again.failed(`folder:${folder.id}`, error, () => retry.current.readInto(folder))
      next = { folder, contents: null, failed: true, ...(willRetry ? { retrying: true } : {}) }
    }
    if (latest.current.get(folder.id) !== turn) return
    /*
      A relay still busy after its quiet retries does not blank a Folder already read: the tree keeps its files
      (APP-9), and a signer that did not answer never asked the relay (PEEKS-26). Any other failure drops them, since a
      refusal can mean this person was just removed from the Folder.
      why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/someone-you-remove-loses-access-at-once.md
    */
    land((now) =>
      latest.current.get(folder.id) !== turn
        ? now
        : (now?.map((f) => (f.folder.id !== folder.id ? f : keeps && f.contents ? { ...f, failed: true, retrying: next.retrying } : next)) ?? null),
    )
  }, [again])

  // Whether a listing has landed: a busy relay after that keeps the tree drawn rather than saying it could not be read.
  const listed = useRef(false)

  const readAll = useCallback(async (together: boolean): Promise<void> => {
    // One load: the listing and every Folder's read share what they have read.
    const read = loadQuery()
    let listing: FolderSummary[]
    try {
      listing = await readFolders(read)
      // Which teams are private, before the tree draws a link into one (PRI-5).
      rememberPrivateTeams(listing)
    } catch (error) {
      const willRetry = again.failed('listing', error, () => retry.current.reload())
      // Busy once the tree is drawn: keep it, as a Folder's re-read does (APP-9). Only a first read says it failed.
      if (!(keepsWhatWasRead(error) && listed.current)) {
        setFailed(true)
        setRetrying(willRetry)
      }
      return
    }
    again.answered('listing')
    listed.current = true
    setFailed(false)
    setRetrying(false)
    // Keep what was read until its new read lands, so a reload does not blank the tree.
    setFolders((before) =>
      listing.map((folder) => {
        const was = before?.find((f) => f.folder.id === folder.id)
        return { folder, contents: was?.contents ?? null, archived: was?.archived }
      }),
    )
    const landed: Landed[] = []
    await Promise.all(listing.map((folder) => readInto(folder, read, together ? (update) => landed.push(update) : undefined)))
    if (landed.length) setFolders((now) => landed.reduce((was, update) => update(was), now))
  }, [again, readInto])
  const reload = useCallback(() => readAll(false), [readAll])
  useEffect(() => {
    retry.current = { readInto: (folder) => void readInto(folder), reload: () => void reload() }
  }, [readInto, reload])

  // The comparison after a reopen found a file deleted or changed that the quick answer could not say (LEAFO-7).
  useEffect(() => subscribeCaughtUpLater(() => retry.current.reload()), [])

  /** Read one Folder again — the one a new document went in — leaving the rest as read. */
  const reloadFolder = useCallback(
    async (id: string) => {
      const folder = folders?.find((f) => f.folder.id === id)?.folder
      if (folder) await readInto(folder)
    },
    [folders, readInto],
  )

  useEffect(() => {
    // The first read; a later one comes from `reload`. Every state it sets lands
    // after the relay answers, never during the effect.
    void Promise.resolve().then(reload)
  }, [reload])

  // An app changed (ANE-4): each row's type and what it lists come from its app. A read that fails keeps the tree and is made again on its own.
  // Drawn in one step: Home reads its rows again for each new tree, and would once per team.
  useReadOnAppsChanged(() => readAll(true))

  const [children, setChildren] = useState<Workspace['children']>({})
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set(keptOpen()))
  useEffect(() => {
    try {
      window.localStorage.setItem(OPENED_KEY, JSON.stringify([...opened]))
    } catch {
      // Storage refused (private mode, full): the tree is kept for this visit only.
    }
  }, [opened])
  // What has been asked for, so opening a row twice reads it once. A failed read may be asked again.
  const asked = useRef(new Map<string, ForeignObject>())
  // One more each time an app changes: what was read with it as it was is no answer.
  const childrenTurn = useRef(0)
  // One more each time a row's read that failed on the way has waited: the effect below then reads it again.
  const [childrenTries, setChildrenTries] = useState(0)
  const setOpen = useCallback((file: ForeignObject, open: boolean) => {
    const { naddr, ref } = file
    setOpened((now) => {
      const next = new Set(now)
      if (open) next.add(ref)
      else next.delete(ref)
      return next
    })
    if (!open || !naddr || asked.current.has(ref)) return
    asked.current.set(ref, file)
    const turn = childrenTurn.current
    // What it listed before stays while it is read again.
    setChildren((now) => ({ ...now, [ref]: Array.isArray(now[ref]) ? now[ref] : null }))
    void readChildren(naddr, file.address).then(
      (read) => {
        if (turn !== childrenTurn.current) return
        again.answered(`children:${ref}`)
        setChildren((now) => ({ ...now, [ref]: read }))
      },
      (error: unknown) => {
        if (turn !== childrenTurn.current) return
        asked.current.delete(ref)
        // Asked again by the effect below, which reads a row still open and not asked: closing it ends the wait.
        const willRetry = again.failed(`children:${ref}`, error, () => setChildrenTries((n) => n + 1))
        setChildren((now) => ({ ...now, [ref]: !willRetry ? 'failed' : Array.isArray(now[ref]) ? now[ref] : 'retrying' }))
      },
    )
  }, [again])

  // The same for the rows under each open one (ANE-4); a closed one reads them when it is next opened.
  useReadOnAppsChanged(async () => {
    childrenTurn.current += 1
    const rows = [...asked.current.values()]
    asked.current.clear()
    for (const file of rows) if (opened.has(file.ref)) setOpen(file, true)
  })

  // A row kept open that lists its own children — a Ship project — reads them once it is listed, as opening it does,
  // and again once a read of them that failed on the way has waited (`childrenTries`).
  useEffect(() => {
    for (const folder of folders ?? [])
      for (const file of folder.contents?.files ?? [])
        if (file.listsChildren && !isDocument(file) && opened.has(file.ref) && !asked.current.has(file.ref)) setOpen(file, true)
  }, [folders, opened, setOpen, childrenTries])

  const setFolderOpen = useCallback((id: string, open: boolean) => {
    setOpened((now) => {
      if (now.has(id) === open) return now
      const next = new Set(now)
      if (open) next.add(id)
      else next.delete(id)
      return next
    })
  }, [])

  return { folders, failed, retrying, reload, reloadFolder, children, opened, setOpen, setFolderOpen }
}

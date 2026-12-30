import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from 'react'
import type { Editor } from '@tiptap/react'
import { TextSelection } from '@tiptap/pm/state'
import { BODY_SLOT, isArchived, type FolderSummary, type ForeignObject } from '@estiva-app/interop'
import { IconLayoutSidebarRight, IconMessage, IconMessageOff, IconPointer } from '@tabler/icons-react'
import { ArchivedNotice, Banner, Chip, DeletedNotice, Divider, EmptyState, FieldLine, KindIcon, NameWithAgent, NoAccessNotice, PageHeader, Panel, TeamChip, thingKindOf, Toolbar, ToolbarButton, useShortcut, useToast } from '@estiva-app/ui'
import { blockLinkOf, copyLink, useLinkedBlock } from '../document/blockLink'
import { InlineText, type InlineTextHandle } from '@estiva-app/ui/editor'
import { CommentsColumn, heldComments, holdCommentDraft, type CommentsColumnProps, type Where } from '../comments/CommentsColumn'
import { insertBlock, useOpenPage } from '../launcher/openPage'
import type { Anchor } from '../comments/comments'
import { LiveDocument } from '../document/LiveDocument'
import { PageSummary } from '../document/PageSummary'
import { keepsTextOf, textHoldKey } from '../document/keptText'
import { archivedAbove, readDocument, readSummary, saveField, saveText, setDeleted, textSaveLanded } from '../document/save'
import { isFileKind } from '../relay/fileReads'
import { archivedLine, loadFailure, WAITING_LINE, type FileText } from '@estiva-app/conversation'
import { knownName } from '../comments/people'
import { useLiveDocument } from '../document/useLiveDocument'
import { useHighlightsBeside } from '../document/useHighlightsBeside'
import { HighlightOnItsPage } from './HighlightOnItsPage'
import { writableFields, sharesText } from '../document/writable'
import { outsideOf, privateRoomOf, readsLabel } from '../folders/privateRooms'
import { isArtifact, isDocument, titleOf, typeOf } from '../folders/tree'
import { ArtifactPage, artifactPage, artifactParts, type PageComment } from '../document/ArtifactPage'
import { partsLine, placeOnPage } from '../document/artifactAnchor'
import { FileKey, OpenIn, OwnerRow, openerOf } from './OwnerRow'
import { useFileByAddress } from './useFileByAddress'
import { WaitingLine } from './WaitingLine'
import { isFromCopy } from '../document/references'
import { useOwnerBlockLinker } from './usePathAddress'
import { useNarrow } from '../frame/folds'
import { OverviewPanel } from './OverviewPanel'
import { PageSkeleton } from './PageSkeleton'
import { useSideColumn, type Shown } from './sideColumn'
import { DocumentMenu, listedInOf, useSetArchived } from './DocumentMenu'
import { FileTopicsOf, takesInitiatives } from './FileTopics'
import { archivedNoticeOf, deletedNoticeOf } from './archive'
import { navigate } from '../route'
import { Members } from './Members'
import { editedWhen, lastEditLine, setMember, useFileFacts, whoEdited } from '../document/fileFacts'
import { useDirectory, useShownAs, useStanding } from '../comments/people'
import { exactly } from '../home/recent'
import { viewerPubkey } from '../relay/bridge'
import { useAppsVersion } from '../relay/followApps'
import { onReadsWaiting, readsWaiting } from '../relay/readsWaiting'

/**
 * One file, opened from the tree or by its address. A document is written in place, and so is any file whose own
 * app shares its text — a Ship project or issue — with that app's row under its title. Any other file, such as a
 * Peek topic, says what it is and offers `"Open in <its app>"`, the only place that app's name appears (PRO-24), with
 * no editor.
 *
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-card-changes-what-a-files-app-shares.md
 */
export function FilePage({
  file: listed,
  loading,
  again = false,
  failed,
  folders,
  yours,
  onChanged,
  onNewInside,
}: {
  file: ForeignObject | null
  loading: boolean
  /** `file` is the copy's on this device, the relay's read of it failed on the way, and it is made again. */
  again?: boolean
  /** Its own read gave up, with why and how to read it again; absent while it reads and once it answered. */
  failed?: { reason: unknown; retry: () => void }
  /** The Folders the sidebar read: where Move may put a page. */
  folders?: readonly FolderSummary[]
  /** The teams the viewer is in, once read: someone outside a private team only comments on what it shares (PRI-8). */
  yours?: ReadonlySet<string>
  /** A page was archived, unarchived or deleted from its menu: read its Folder again. */
  onChanged?: (folder: string) => void | Promise<void>
  /** Its menu's "New document inside": a new page under this one, listed in `listedIn` (LFB-8). */
  onNewInside?: (page: ForeignObject, listedIn: string) => void
}) {
  // Above the document, so it holds from one document to the next (LED-3): the comments, or the Overview in their place.
  const side = useSideColumn()
  // A project's issues come from its row's read, which carries no actions: such a file is read on its own before it
  // is taken for one Leaf cannot write.
  const recheck = listed && !listed.unreachable && listed.naddr && !sharesText(listed) && !listed.unclaimed ? listed.naddr : null
  const reread = useFileByAddress(recheck)
  const file = reread.file && !reread.file.unreachable ? reread.file : listed
  // While it is read: the page in the shape it arrives in, with what the column beside it will hold (ONE-5, step 5).
  // A read waiting out the per-minute limit says so above it, as Ship's and Peek's do (37b768b1): the page still comes.
  const waiting = useSyncExternalStore(onReadsWaiting, readsWaiting)
  const shape = <PageSkeleton comments={side.comments.open} overview={side.overview.open} />
  const skeleton = waiting ? (
    <div className="flex min-h-0 flex-1 flex-col">
      <Banner tone="info">{WAITING_LINE}</Banner>
      {shape}
    </div>
  ) : (
    shape
  )
  if (!file || file.unreachable) {
    // Its read gave up: why, in the words every app says, and Try again, which can help (SHIPP-7). Not the notice
    // below, which told a busy server's page that it was not this person's to open.
    if (failed) return <EmptyState scope="page" message={loadFailure(failed.reason)} action={{ label: 'Try again', onClick: failed.retry }} />
    // Gone, not yours to read, or never there: the link says nothing about which, and no title (the kit's notice).
    return loading ? skeleton : <NoAccessNotice what="page" />
  }
  // No app the workspace added opens it (fb6e45f8): its title and type, and one line that says so.
  if (file.unclaimed) return <PlainPage key={file.address ?? file.ref} file={file} comments={side.comments} />
  // An Artifact shares no text to write, and Leaf draws its whole page all the same: the document app is its reader.
  if (!sharesText(file) && !isArtifact(file)) {
    if (reread.loading) return skeleton
    const opener = openerOf(file)
    // Commented on here too (Miky, 27 December); a topic is not: its conversation is its messages, in Peek.
    // why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/every-file-takes-comments-whether-or-not-its-app-offers-them.md
    const shown = isFileKind(file.address) && thingKindOf(file.kind) !== 'topic' ? (
      <PlainPage file={file} comments={side.comments} opener={opener} />
    ) : (
      <EmptyState
        scope="page"
        icon={<KindIcon kind={thingKindOf(file.kind)} />}
        message={`${typeOf(file)}: ${titleOf(file)}`}
        action={opener && file.appName ? { label: `Open in ${file.appName}`, onClick: () => window.open(opener, '_blank', 'noopener,noreferrer') } : undefined}
      />
    )
    // A highlight marked from a Leaf page opens on it, beside its words (HIGH-4).
    return file.kind === 30852 && file.address ? <HighlightOnItsPage key={file.address} address={file.address} fallback={shown} /> : shown
  }
  return <DocumentView key={file.address ?? file.ref} opened={file} again={again} comments={side.comments} overview={side.overview} folders={folders} yours={yours} onChanged={onChanged} onNewInside={onNewInside} />
}

/** A page with no text has nothing for a comment to point at. */
const noBody: RefObject<HTMLDivElement | null> = { current: null }
const noDraft = () => {}

/**
 * The page of a file Leaf does not open: its title and type, one line that says so, a way to the app that does when
 * it has an address (none may: fb6e45f8), and its comments beside it, read and answered as on any file. No action on the file itself: an archived or a deleted one
 * says so, with no way back offered here.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-file-no-app-opens-is-shown-plainly-and-still-takes-comments.md
 */
function PlainPage({ file, comments, opener }: { file: ForeignObject; comments: Shown; opener?: string }) {
  const directory = useDirectory()
  const nameOf = (pubkey: string) => directory[pubkey]?.displayName
  const { comment: archivedComment, above } = useArchivedLines(file, false)
  const archive = file.archived
  const icon = <KindIcon kind={thingKindOf(file.kind, file.namedType)} tone="inherit" />
  const notice = file.deleted ? (
    <DeletedNotice {...deletedNoticeOf(file.deleted, nameOf, viewerPubkey())} />
  ) : archive && (!archive.with || above) ? (
    <ArchivedNotice {...archivedNoticeOf(archive, nameOf, above)} />
  ) : null
  return (
    <div className="flex min-h-0 flex-1 [contain:size]">
      <div className="flex min-w-0 flex-1 flex-col">
        <PageHeader
          title={titleOf(file)}
          leading={icon}
          after={<Chip label={typeOf(file)} />}
          actions={
            <Toolbar aria-label="Page actions" surface={false}>
              <ToolbarButton
                tooltip={comments.open ? 'Hide comments' : 'Show comments'}
                aria-label={comments.open ? 'Hide comments' : 'Show comments'}
                onClick={() => comments.onOpenChange(!comments.open)}
              >
                {comments.open ? <IconMessageOff size={16} stroke={1.5} /> : <IconMessage size={16} stroke={1.5} />}
              </ToolbarButton>
            </Toolbar>
          }
        />
        {notice && <div className="shrink-0 px-4 pt-4">{notice}</div>}
        <EmptyState
          scope="page"
          icon={icon}
          message={file.unclaimed ? 'No app here opens this file.' : 'This file can’t be opened here.'}
          action={opener && file.appName ? { label: `Open in ${file.appName}`, onClick: () => window.open(opener, '_blank', 'noopener,noreferrer') } : undefined}
        />
      </div>
      <div className={comments.open ? 'contents' : 'hidden'} hidden={!comments.open}>
        <Divider orientation="vertical" />
        <div className="flex flex-none flex-col">
          <CommentsColumn
            doc={{ address: file.address, folder: file.folder, ...(file.forms ? { forms: file.forms } : {}) }}
            plain
            addressable={false}
            editor={null}
            docBody={noBody}
            draft={null}
            onDraft={noDraft}
            closed={archive || file.deleted ? (archivedComment ?? '') : undefined}
            hidden={!comments.open}
          />
        </div>
      </div>
    </div>
  )
}

/** Now, in ms, moved on each minute: what "Edited 2 minutes ago" counts from. */
function useMinute(): number {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(timer)
  }, [])
  return now
}

/**
 * The file to write to, or why nothing can be written, once the relay has said what it is now: a page the copy drew may
 * have been archived or deleted while Leaf was closed (LEAFO-6). What is written waits for that answer, text kept on the
 * device meanwhile (`keptText.ts`). A page left before then is read once more: nothing is written on the copy's word.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/an-archived-file-is-read-only-in-every-app.md
 */
function useToWrite(file: ForeignObject, archivedWhy: string | undefined): () => Promise<ForeignObject | string> {
  const waiting = isFromCopy(file)
  const last = useRef({ file, archivedWhy, waiting })
  const waits = useRef<(() => void)[]>([])
  useEffect(() => {
    last.current = { file, archivedWhy, waiting }
    if (!waiting) for (const go of waits.current.splice(0)) go()
  }, [file, archivedWhy, waiting])
  // Left: the editor's last save comes after this, and does not wait for an answer the page will not hear.
  const gone = useRef(false)
  useEffect(() => {
    const left = waits.current
    gone.current = false
    return () => {
      gone.current = true
      for (const go of left.splice(0)) go()
    }
  }, [])
  return useCallback(async () => {
    if (last.current.waiting && !gone.current) await new Promise<void>((go) => void waits.current.push(go))
    const { file: shown, archivedWhy: why, waiting: left } = last.current
    const now = left ? await (shown.naddr ? readDocument(shown.naddr) : Promise.resolve(null)).catch(() => null) : shown
    if (!now || now.unreachable) return 'Leaf could not reach the server.'
    if (now.deleted) return 'It was deleted.'
    if (!isArchived(now)) return now
    return why ?? (now.archived?.with ? 'The file above it was archived.' : 'It was archived.')
  }, [])
}

/**
 * A document, written in place: its title at the top and its text below,
 * each saved when you leave it, and someone else's save drawn as it arrives
 * (LEAF-3). Keyed by the document, so opening another one starts afresh and
 * the one you left saves on the way out.
 */
function DocumentView({
  opened,
  again,
  comments: commentsColumn,
  overview: overviewColumn,
  folders,
  yours,
  onChanged,
  onNewInside,
}: {
  opened: ForeignObject
  again: boolean
  /** Whether the comments column is shown, and its button. */
  comments: Shown
  /** Whether the Overview is shown in the comments' place, and its button. */
  overview: Shown
  folders?: readonly FolderSummary[]
  yours?: ReadonlySet<string>
  onChanged?: (folder: string) => void | Promise<void>
  onNewInside?: (page: ForeignObject, listedIn: string) => void
}) {
  const { file, changedBy, merges } = useLiveDocument(opened)
  const { showToast } = useToast()
  const facts = useFileFacts(file)
  const directory = useDirectory()
  const standing = useStanding()
  const narrow = useNarrow()
  const now = useMinute()
  const me = viewerPubkey()
  const shownAs = useShownAs()
  // An Artifact is drawn as Leaf's own page: its bar, its menu, no key or owner row (the approved prototype).
  const artifact = isArtifact(file)
  const own = isDocument(file) || artifact
  const writes = writableFields(file)
  // Any file archived, itself or with the closest archived file above it at any depth (interop's walk, PEEKM-2), Leaf's
  // own pages included: its fields and its comments wait for it to be unarchived (SPEC §6.5), from the ⋯ menu (LED-4).
  // A deleted project or issue (SPEC §6.5) is read-only too: its link still opens, on the kit's notice of who deleted it
  // and its Restore (ALO-6, ISS-6).
  const locked = isArchived(file) || !!file.deleted
  const { field: fieldLine, comment: commentLine, above } = useArchivedLines(file, own)
  const listedIn = listedInOf(file, folders)
  const setArchived = useSetArchived(file, listedIn, onChanged)
  // The team whose list holds it: the one chip after its name, as Peek draws a Ship or Leaf file (Katerina, 18 November, D7).
  const team = listedIn ? folders?.find((folder) => folder.id === listedIn)?.name : undefined
  /*
    In a private team the chip says who reads it, "Leadership · Everyone" or "Leadership only", by the room it is stored
    in (PRI-1's stories). Someone outside the team, on what it shares, comments and resolves, and changes nothing of
    the page itself: its title, summary, text, members and menu are a member's. Their own words stay theirs: a Ship
    issue they filed keeps its title and text (the front record).
    why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/on-a-private-teams-front-anyone-adds-and-only-its-members-change.md
  */
  const room = privateRoomOf(folders, file.folder)
  const chip = room ? readsLabel(room.team.name, room.front) : team
  const outside = !!outsideOf(folders, yours, file.folder)
  // Their own words: another app's file they wrote (a Ship issue they filed). A Leaf page is the team's, its author's or not.
  const shut = outside && (own || !(!!me && file.address?.split(':')[1] === me))
  // Every archived file shows the kit's notice, Peek's and Ship's, in the line's place (a3257366), once the file above
  // it is read. Another app's file too, with no Unarchive and no Open (Katerina, 4 November): the same card in every
  // app, and Leaf cannot unarchive another app's file. A Leaf page's offers Unarchive, or opens the page above it is
  // archived with.
  const archive = file.archived
  const aboveHref = own ? above?.href : undefined
  const notice = archive && (!archive.with || above) && (
    <ArchivedNotice
      {...archivedNoticeOf(archive, (pubkey) => directory[pubkey]?.displayName, above)}
      onUnarchive={own && !artifact && !archive.with ? () => setArchived(false) : undefined}
      onOpenParent={aboveHref ? () => openAbove(aboveHref) : undefined}
    />
  )
  // Restore for anyone its own app lets delete it: Leaf's own Delete, and another app's declared Delete, write the
  // `deleted` field, so its Restore sets it back to empty (ALL-8).
  const restorable = !!file.deleted && ((own && !artifact) || file.actions.some((action) => !action.declaredBy && action.field === 'deleted'))
  const deletedNotice = file.deleted && (
    <DeletedNotice
      {...deletedNoticeOf(file.deleted, (pubkey) => directory[pubkey]?.displayName, me)}
      onRestore={
        restorable
          ? async () => {
              const result = await setDeleted(file, false)
              if (!result.ok) showToast({ label: 'Could not restore it. Try again.', type: 'error', failure: 'not-restored' })
              // The team that lists it is read again, as a delete reads it, so its tree draws it with the pages under it
              // back beneath it (ALL-4).
              else {
                const listedIn = listedInOf(file, folders)
                if (listedIn) void onChanged?.(listedIn)
              }
            }
          : undefined
      }
    />
  )
  const title = titleOf(file)
  // Another app's file: "Open" into that app, after the title in the bar.
  const opener = own ? undefined : openerOf(file)
  const body = file.slots[BODY_SLOT]
  const toWrite = useToWrite(file, fieldLine)
  // Turned read-only with words in its text that were not saved: said once, or they look saved (LEAFO-6). A save that was
  // waiting says it under the text itself.
  const typable = useRef(!locked)
  const refusedText = useRef(false)
  const whyLocked = !locked ? undefined : file.deleted ? 'It was deleted.' : file.archived?.with ? fieldLine : (fieldLine ?? 'It was archived.')
  const { address: textOf } = file
  useEffect(() => {
    if (!locked) typable.current = true
    if (!whyLocked || !typable.current || !textOf) return
    typable.current = false
    // A save already on its way is let land first, and the editor to keep its last words.
    void textSaveLanded(textOf).then(() =>
      setTimeout(() => {
        if (!refusedText.current && keepsTextOf(textOf)) showToast({ label: `Not saved. ${whyLocked}`, type: 'error', failure: 'not-saved' })
      }),
    )
  }, [locked, whyLocked, textOf, showToast])
  const summaryEditor = useRef<InlineTextHandle>(null)
  // The text, and an Add for each person it names anew; someone who could not be added is told, and tried again on the next save.
  const unadded = useRef<string[]>([])
  const commitText = useCallback(
    async (saved: FileText & { content: string }, editedFrom: FileText) => {
      const to = await toWrite()
      // Archived or deleted meanwhile: nothing is written, and the words stay on this device.
      refusedText.current = typeof to === 'string'
      if (typeof to === 'string') return `Not saved. ${to}`
      const result = await saveText(to, saved, editedFrom, unadded.current)
      // Not saved: what asks, or why, said under the text ("Server busy. Try again in a moment.", Miky, 8 Dec).
      if (!result.ok) return result.asks ?? result.reason
      unadded.current = result.refused
      if (result.refused.length > 0) {
        const names = result.refused.map((pubkey) => knownName(pubkey) ?? 'someone').join(', ')
        showToast({ label: `Could not add ${names}. Leaf tries again when you next save.`, type: 'error', failure: 'not-added' })
      }
      return true
    },
    [showToast, toWrite],
  )
  // The title now, for a toast after the page is gone.
  const named = useRef(title)
  useEffect(() => {
    named.current = title
  }, [title])
  // The words are kept on this device (`keptText.ts`): the page opens with them, and saves them then.
  const leftUnsaved = useCallback(() => showToast({ label: `Couldn't save ${named.current}. Open it again to retry.`, type: 'error', failure: 'not-saved' }), [showToast])
  async function rename(value: string): Promise<boolean> {
    const next = value.trim()
    if (!next || next === title) return true
    // Archived while it was being typed: read-only now, nothing is written, and it says so (PEEKM-8).
    const to = await toWrite()
    if (typeof to === 'string') {
      showToast({ label: `Not renamed. ${to}`, type: 'error', failure: 'not-renamed' })
      return false
    }
    const result = await saveField(to, 'title', next)
    if (!result.ok) showToast({ label: 'Could not rename it. Try again.', type: 'error', failure: 'not-renamed' })
    return result.ok
  }
  // The summary: the folded `summary` field, which interop draws as `subtitle` (SPEC §6.12, §7.2). A slot cut at
  // 280 with an "…" is read whole before it can be edited, so a save never writes the cut text back.
  const slot = file.slots.subtitle?.value ?? ''
  const cut = slot.endsWith('…')
  // Read again with every read of the page (each is a new `file`), so a change past the cut — yours or someone
  // else's — is what the line shows; a read that fails is tried again a few times, 3 s apart.
  const [whole, setWhole] = useState<string | null>(null)
  useEffect(() => {
    if (!cut) return
    let live = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const read = (left: number) => {
      void readSummary(file).then((value) => {
        if (!live) return
        if (value !== null) setWhole(value)
        else if (left > 0) timer = setTimeout(() => read(left - 1), 3000)
      })
    }
    read(3)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [cut, file])
  // The last whole read stays up while the next one runs: the line is never cut, and never drawn afresh under your caret.
  const wholeNow = cut ? whole : null
  const summary = wholeNow ?? slot
  async function summarize(value: string): Promise<true | string> {
    const to = await toWrite()
    if (typeof to === 'string') return to
    const result = await saveField(to, 'summary', value)
    return result.ok ? true : result.reason
  }
  // The comments column (LEAF-5): it draws in the editor, and a block's handle starts a comment in it.
  const [editor, setEditor] = useState<Editor | null>(null)
  // An Artifact has no editor: its parts give a mark's words and place (45633f3d).
  const artifactValue = artifact ? (body?.value ?? '') : null
  const parts = useMemo(() => (artifactValue === null ? undefined : artifactParts(artifactValue)), [artifactValue])
  // Its highlights (HIGH-4): drawn on the text, marked from it, and one opened beside it in the comments' place.
  const marks = useHighlightsBeside(
    {
      address: file.address,
      team: file.folder ?? '',
      ...(folders?.find((folder) => folder.id === file.folder)?.name ? { teamName: folders.find((folder) => folder.id === file.folder)!.name } : {}),
      savedText: body?.value ?? '',
      readOnly: locked || shut,
      commentsClosed: locked,
      ...(parts ? { parts } : {}),
    },
    editor,
  )
  // A highlight open beside the page holds the column: the comments and the Overview give way to it, and showing either
  // puts it away (the approved "Open beside the page" story). Their own state stays as it was behind it.
  const beside = !!marks.open
  // On an Artifact, the mark opened beside the page is brought into view: its first passage's blocks.
  const openPassage = marks.open?.passages.find((p) => !('comment' in p))
  const openMarkBlocks = openPassage && !('comment' in openPassage) ? openPassage.blocks : null
  const comments: Shown = {
    open: commentsColumn.open && !beside,
    onOpenChange: (open) => {
      if (open) marks.close()
      commentsColumn.onOpenChange(open)
    },
  }
  const overview: Shown = {
    open: overviewColumn.open && !beside,
    onOpenChange: (open) => {
      if (open) marks.close()
      overviewColumn.onOpenChange(open)
    },
  }
  // Enter in the summary goes on into the text, on its first line: 'start' can be a selection, which opens the
  // format toolbar over the whole page when it is empty (Ship's HeaderEditing, ship#307).
  function toText() {
    if (!editor) return
    editor.commands.focus('start')
    if (editor.state.selection.empty) return
    const caret = TextSelection.findFrom(editor.state.doc.resolve(0), 1, true)
    if (caret) editor.view.dispatch(editor.state.tr.setSelection(caret))
  }
  // A comment being written on words or blocks when the sign-in ended is back on them after the tap (AUT-5).
  const [draft, setDraft] = useState<Anchor | null>(() => heldComments(opened.address)?.draft ?? null)
  const docBody = useRef<HTMLDivElement | null>(null)
  // A block is found only in a block document (SPEC §13.6); an empty page becomes one with its first save.
  // An Artifact's HTML has blocks too (§13.7), found on the page Leaf draws from it.
  const addressable = artifact || !body?.value || body.format === 'blocks'
  // Another app's file: Leaf's address for its block, from the block shape its own app declares (LTX-6); none for an app that declares none.
  const ownerBlockLink = useOwnerBlockLinker(own ? null : file)
  const linksBlocks = own || !!ownerBlockLink
  function copyBlockLink(block: string) {
    const link = own ? blockLinkOf(file, block) : ownerBlockLink?.(block, file.slots.title?.value)
    if (link) void copyLink(link, (label) => showToast({ label }))
  }
  // Opened at `#block-<id>`: scrolled to it, or told it is gone (Ship's issue page says the same).
  const [missing, dismissMissing] = useLinkedBlock(body?.value ?? '', body?.format ?? 'marker')
  // Commenting on a block brings a hidden comments column back, where the comment is written, the Overview put away.
  function commentOn(anchor: Anchor | null) {
    setDraft(anchor)
    if (anchor && !comments.open) comments.onOpenChange(true)
  }
  /*
    An Artifact (fbf58b31, the approved stories): its comments drawn on its page, placed in the side by its blocks, and
    hover linking between the two. Point mode, from the bar's button, picks a whole part; Esc or a pick leaves it.
  */
  const artifactHtml = artifact ? (body?.value ?? '') : ''
  const [pageComments, setPageComments] = useState<readonly PageComment[]>([])
  const [litBlocks, setLitBlocks] = useState<readonly string[] | null>(null)
  const [litThread, setLitThread] = useState<string | null>(null)
  const [pointing, setPointing] = useState(false)
  useShortcut('Escape', () => setPointing(false), pointing)
  const placeOnArtifact = useCallback(
    (anchor: Parameters<NonNullable<CommentsColumnProps['placeOf']>>[0]): Where => {
      const page = artifactPage(artifactHtml)
      const at = placeOnPage(page.doc, page.blocks, anchor)
      if (!at) return null
      return at.place.state === 'detached' ? at.place : { ...at.place, line: partsLine(page.blocks, anchor.blocks) }
    },
    [artifactHtml],
  )
  /*
    ⌘K about this page (KIN-5): it reads the editor's blocks, and turns an answer into a new comment (the box holding
    the words, unsent) or a block where the cursor was, else under the passage it cites first (Miky, KIN-5 kickoff and
    the approved story). An archived or read-only page is offered neither.
  */
  const [draftNonce, setDraftNonce] = useState(0)
  // A page whose blocks have no ids still takes a comment on the whole document.
  const commentable = !locked
  const address = opened.address
  useOpenPage(
    address
      ? {
          address,
          title,
          editor,
          canComment: commentable,
          canEdit: !locked && !shut && !!editor?.isEditable,
          showComments: () => {
            if (!comments.open) comments.onOpenChange(true)
          },
          draftComment: (text: string, blocks: string[] | null) => {
            if (!commentable) return false
            // A comment already started keeps its place too: only an empty box moves to the cited block.
            const held = holdCommentDraft(address, text)
            if (!held) return false
            setDraftNonce((n) => n + 1)
            if (held === 'new') setDraft(blocks && addressable ? { blocks } : null)
            if (!comments.open) comments.onOpenChange(true)
            return true
          },
          insert: (text: string, after: string | null) => insertBlock(editor, locked || shut, text, after),
        }
      : null,
  )
  // Who is in it and its last edit (LED-6), in Leaf's words, the exact time in its tooltip. In a narrow window the last
  // edit heads the ⋯ menu; a file with no menu keeps it in the bar.
  const nameOf = (pubkey: string) => directory[pubkey]?.displayName
  // A last edit by someone's Claude names its person, with the sparkles naming the agent (WHA-8).
  const editedBy = facts.lastEdit ? shownAs(facts.lastEdit.by) : undefined
  // An Artifact's last change is its last save: "Artifact · Saved 2h ago by Ana ✦" (the approved prototype's bar).
  const editedWords = (at: number) => (artifact ? `Artifact · ${editedWhen(at, now).replace(/^Edited/, 'Saved')}` : editedWhen(at, now))
  const edited =
    facts.lastEdit === undefined ? undefined : facts.lastEdit && editedBy ? (
      <>
        {editedWords(facts.lastEdit.at)} by <NameWithAgent name={whoEdited(editedBy.person, me, (pubkey) => nameOf(pubkey) ?? editedBy.name)} agent={editedBy.agent} />
      </>
    ) : (
      lastEditLine(facts.lastEdit, me, nameOf, now)
    )
  const editedInMenu = narrow && own
  const time = edited && !editedInMenu ? { label: edited, exact: facts.lastEdit ? exactly(facts.lastEdit.at) : lastEditLine(null, me, nameOf, now) } : undefined
  async function addMembers(people: string[]): Promise<boolean> {
    const to = await toWrite()
    if (typeof to === 'string') {
      showToast({ label: `Not added. ${to}`, type: 'error', failure: 'not-added' })
      return false
    }
    const answers = await Promise.all(people.map((person) => setMember(file, person, true)))
    facts.reread()
    if (answers.every(Boolean)) return true
    showToast({ label: 'Could not add everyone. Try again.', type: 'error', failure: 'not-added' })
    return false
  }
  async function setMine(member: boolean): Promise<boolean> {
    const ok = !!me && (await setMember(file, me, member))
    facts.reread()
    if (!ok) showToast({ label: member ? 'Could not join. Try again.' : 'Could not leave. Try again.', type: 'error', failure: member ? 'not-joined' : 'not-left' })
    return ok
  }
  // The page's bar is the kit's PageHeader (ONE-5, step 5), in the panel's own bar's place, so the bar and the
  // scrolling text are one panel as before: the name, cut to one line; its team's chip, then, for another app's file, "Open";
  // then its last edit, who is in it, and the page's own buttons, each where the kit puts it (Katerina, 3 November).
  // A Leaf page's ⋯ menu is last (LED-4).
  const header = (
    <PageHeader
      title={title}
      after={
        chip || (opener && file.appName) ? (
          <>
            {/* Its team, the one chip, then Open, in Peek's order (Katerina, 17 November). The kit's TeamChip with no
                link: Leaf has no team page (18 November). */}
            {chip && <TeamChip name={chip} />}
            {opener && file.appName && <OpenIn opener={opener} appName={file.appName} />}
          </>
        ) : undefined
      }
      time={time}
      members={<Members members={facts.members} me={me} directory={directory} standing={standing} readOnly={locked || outside} onSetMine={setMine} onAdd={addMembers} />}
      actions={
        <Toolbar aria-label="Page actions" surface={false}>
          {/* Point mode (Miky, 16 Dec: "Try 3"): comment on a whole part of an Artifact, a card, a step or a chart. */}
          {artifact && !locked && (
            <ToolbarButton tooltip="Point at a part" aria-label="Point at a part" pressed={pointing} onClick={() => setPointing((on) => !on)}>
              <IconPointer size={16} stroke={1.5} />
            </ToolbarButton>
          )}
          <ToolbarButton
            tooltip={comments.open ? 'Hide comments' : 'Show comments'}
            aria-label={comments.open ? 'Hide comments' : 'Show comments'}
            onClick={() => comments.onOpenChange(!comments.open)}
          >
            {comments.open ? <IconMessageOff size={16} stroke={1.5} /> : <IconMessage size={16} stroke={1.5} />}
          </ToolbarButton>
          {/* Ship's side-panel button, its icon and its words, pressed while the Overview is shown, to everyone, on every
              file (Katerina, 3 November). */}
          <ToolbarButton
            tooltip={overview.open ? 'Hide side panel' : 'Show side panel'}
            aria-label={overview.open ? 'Hide side panel' : 'Show side panel'}
            pressed={overview.open}
            onClick={() => overview.onOpenChange(!overview.open)}
          >
            <IconLayoutSidebarRight size={16} stroke={1.5} />
          </ToolbarButton>
          {own && (
            <DocumentMenu
              // Leaf's Move, Archive and Delete are its documents' actions: an Artifact, which no app claims, gets
              // Copy link only, so nothing is offered that the relay would refuse.
              outside={shut || artifact}
              file={file}
              folders={folders}
              onChanged={onChanged}
              // An Artifact holds no documents: its menu has no "New document inside".
              onNewInside={onNewInside && !artifact ? (listedIn) => onNewInside(file, listedIn) : undefined}
              heading={editedInMenu ? edited : undefined}
            />
          )}
        </Toolbar>
      }
    />
  )
  return (
    <div className="flex min-h-0 flex-1 [contain:size]">
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Over the copy's page, as an initiative's and Home say it, until the relay has answered. */}
        <WaitingLine loading={isFromCopy(file)} again={again && isFromCopy(file)} />
        <Panel title={title} header={header} bodyRef={docBody} bodyClassName="px-12 pt-10 pb-24">
          <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
            {missing && (
              <Banner tone="info" onDismiss={dismissMissing}>
                {missing === 'detached' ? 'That part of the page was removed.' : 'That link is to a part of the page, which is no longer written in parts.'}
              </Banner>
            )}
            {/* The page's heading, as Katerina's prototype draws it, and its summary 4px under it (the short-summary story's LeafFilePage);
                another app's file has its key 8px above the title (Katerina, 30 Oct). */}
            {/* An Artifact is its own page, its own heading included: nothing of Leaf's above it (the approved prototype). */}
            {!artifact && (
            <div className="flex flex-col gap-2">
              {!own && <FileKey file={file} />}
              <div className="flex flex-col gap-1">
              <h1 className="text-h1 text-text-primary">
                {/* In place, as Ship's title (ui InlineText, ship#306), at a document's heading size (ui 0.91.0's variant="heading"); Enter goes on into the summary. */}
                <InlineText
                  variant="heading"
                  value={title}
                  placeholder="Untitled"
                  label="Title"
                  readOnly={locked || shut || !writes.has('title')}
                  onCommit={rename}
                  onEnter={() => summaryEditor.current?.focus('start')}
                />
              </h1>
              {/* Drawn afresh once the whole of a cut summary is in, so the editor's saved text is the whole one. */}
              <PageSummary
                key={wholeNow === null ? 'slot' : 'whole'}
                ref={summaryEditor}
                value={summary}
                onCommit={summarize}
                onEnter={toText}
                readOnly={locked || shut || !writes.has('summary') || (cut && wholeNow === null)}
              />
              </div>
            </div>
            )}
            {!own && <OwnerRow file={file} />}
            {deletedNotice || notice}
            {/* A page whose file above has no address to open keeps its line, so the way back is still named. */}
            {own && archive?.with && !aboveHref && fieldLine && <FieldLine tone="helper">{fieldLine}</FieldLine>}
            {artifact ? (
              <ArtifactPage
                html={artifactHtml}
                comments={pageComments}
                lit={litBlocks}
                onHoverComment={setLitThread}
                onCommentOn={!locked ? commentOn : undefined}
                pointing={pointing}
                onPointingChange={setPointing}
                marks={marks.highlights}
                unopened={marks.unopened}
                onOpenMark={marks.show}
                shown={openMarkBlocks}
                onMarkAs={!locked && file.address && file.folder ? marks.markAs : undefined}
              />
            ) : (
            <LiveDocument
              readOnly={locked || shut}
              value={body?.value ?? ''}
              holdKey={opened.address ? textHoldKey(opened.address) : undefined}
              format={body?.format ?? 'marker'}
              changedBy={changedBy}
              merges={merges}
              onCommit={commitText}
              onLeftUnsaved={leftUnsaved}
              onEditor={setEditor}
              onCommentOn={addressable && !locked ? commentOn : undefined}
              onCopyLink={addressable && linksBlocks ? copyBlockLink : undefined}
              onMarkAs={addressable && !locked && file.address && file.folder ? marks.markAs : undefined}
            />
            )}
            {marks.drawn}
            {marks.notice}
          </div>
        </Panel>
      </div>
      {/* Hidden, not taken away: an edit open in it is still there when it comes back. By the class too: Tailwind 3's
          `[hidden]` loses to `.contents`, and the column stayed drawn (LED-3, found on production). */}
      <div className={comments.open ? 'contents' : 'hidden'} hidden={!comments.open}>
        <Divider orientation="vertical" />
        {/* The kit's one column, 384px (ONE-5, step 4), the page's full height: placed as Ship places it. */}
        <div className="flex flex-none flex-col">
          <CommentsColumn
            doc={{ address: file.address, folder: file.folder, ...(file.forms ? { forms: file.forms } : {}) }}
            addressable={addressable}
            editor={editor}
            docBody={docBody}
            draft={locked ? null : draft}
            onDraft={setDraft}
            closed={locked ? (commentLine ?? '') : undefined}
            takesWrites={async () => typeof (await toWrite()) !== 'string'}
            hidden={!comments.open}
            draftNonce={draftNonce}
            {...(artifact ? { placeOf: placeOnArtifact, onAnchors: setPageComments, onHoverAnchor: setLitBlocks, litThread } : {})}
          />
        </div>
      </div>
      {/* Its Overview, in the comments' place (ONE-5, step 5), as Ship's: drawn only while it is shown; the comments
          stay as they were behind it. */}
      {marks.panel && (
        <>
          <Divider orientation="vertical" />
          <div className="flex flex-none flex-col">{marks.panel}</div>
        </>
      )}
      {overview.open && (
        <>
          <Divider orientation="vertical" />
          <div className="flex flex-none flex-col" data-overview-column>
            {/* Its Initiatives in it, as Ship's Overview holds a project's (Katerina, 23 November); none for a file no initiative can list. */}
            <OverviewPanel topics={takesInitiatives(file.address) ? <FileTopicsOf address={file.address} /> : undefined} />
          </div>
        </>
      )}
    </div>
  )
}

/**
 * The two lines on an archived file (PEEKM-8). In the comment box's place, the words every app shows ("Archived.
 * Unarchive it to comment.", "Unarchive the project to comment."), with no "in Peek" on a Leaf page now that its menu
 * has Unarchive (LED-4). The file to unarchive and where, "Unarchive the project in Estiva Ship to edit.": what a
 * refused rename or summary says, and the line over the locked text of a page whose file above has no address to open
 * (the kit's card is everywhere else, Katerina, 4 November). The closest archived file above is named once its
 * manifest is read; until then no line, never "the parent".
 *
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-file-is-archived-with-the-closest-archived-file-above-it.md
 */
function useArchivedLines(file: ForeignObject, own: boolean): { field?: string; comment?: string; above?: { noun?: string; href?: string; title?: string } } {
  const archive = file.archived
  const withAddress = archive?.with
  const [above, setAbove] = useState<{ of: string; noun?: string; app?: string; href?: string; title?: string } | null>(null)
  const apps = useAppsVersion()
  useEffect(() => {
    if (!withAddress) return
    let live = true
    // The file above read too, on every file: the card names it by its title, as Ship's own card does (Katerina,
    // 4 November). Where it opens is read with it; only a Leaf page's card opens it.
    void archivedAbove(withAddress, true).then((found) => {
      // Read again when an app changes (ANE-4): a title that read could not bring is the one already shown.
      if (live) setAbove((was) => ({ of: withAddress, ...found, title: found.title ?? (was?.of === withAddress ? was.title : undefined) }))
    })
    return () => {
      live = false
    }
  }, [withAddress, apps])
  if (!archive) return {}
  if (!withAddress) {
    const where = own ? undefined : (file.appName ?? 'its app')
    return { field: archivedLine(archive, undefined, { in: where, to: 'edit' }), comment: archivedLine(archive) }
  }
  if (above?.of !== withAddress) return {}
  return { field: archivedLine(archive, above.noun, { in: above.app, to: 'edit' }), comment: archivedLine(archive, above.noun), above }
}

/**
 * Open the file a page is archived with (a3257366): a Leaf page here, anything else at its own app's address, where
 * it can be unarchived (Miky, 2026-10-29): a Leaf page in this tab, another app in a new one.
 */
function openAbove(href: string): void {
  if (href.startsWith('/')) navigate(href)
  // Another app's address comes from a manifest any member may publish until WOR-2: a new tab, as Open in does, so
  // a planted one never takes this signed-in tab.
  else window.open(href, '_blank', 'noopener,noreferrer')
}

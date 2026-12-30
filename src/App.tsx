import { identifierFromRef, type ForeignObject } from '@estiva-app/interop'
import {
  AppProvider,
  AppShell,
  EmptyState,
  ErrorBoundary,
  IdentityMenu,
  NavItem,
  Sidebar,
  ToastProvider,
  TooltipProvider,
  useToast,
  type Identity,
} from '@estiva-app/ui'
import { CrashOnPurpose, ScreenSteps } from '@/lib/errorReports'
import { IconHome } from '@tabler/icons-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { beginSignOut, heldToken, whoAmI } from './auth/estivaId'
import { forgetKeyAnswered } from './auth/deviceKeys'

/** Sign-out from the identity menu: the key is expected to go with it, so a later lock on this browser is no loss (PEEKS-7). */
function signOutHere(): void {
  forgetKeyAnswered()
  beginSignOut()
}
import { useReopenHeld } from './auth/heldTyping'
import { APP_TITLE, ID_CONFIG, RELAY_URL } from './config'
import { heldUnder, NewDocumentDialog, type NewDocumentUnder } from './folders/NewDocumentDialog'
import { dOfNaddr, naddrOf } from './fileAddress'
import { fileKey, findArchivedAt, findDocument, findFile, findFileAt, groupsOf, isDocument, titleOf } from './folders/tree'
import { mayStartIn, privateRoomOf } from './folders/privateRooms'
import { useTeamsRosters } from './folders/teamsYouAreIn'
import { TeamMembers } from './folders/TeamMembers'
import { rememberFileTeams } from './insideLinks'
import { TeamsTree } from './folders/TeamsTree'
import { useWorkspace } from './folders/useWorkspace'
import { createDocument, listDocument, takesNewDocuments } from './folders/workspace'
import { isRowOnly } from './relay/rowOnly'
import { useReferencePage } from './document/referencePicker'
import { sendKeptTexts } from './document/keptText'
import { profileOf } from './document/save'
import { useHomeRows } from './home/useRecent'
import { FilePage } from './pages/FilePage'
import { useSidebarFold } from './frame/folds'
import { useFileByAddress } from './pages/useFileByAddress'
import { useCopiedPage } from './pages/useCopiedFile'
import { rememberPath, usePathAddress } from './pages/usePathAddress'
import { useLinkWords } from './linkWords'
import { ExploreTopicsPage } from './pages/ExploreTopicsPage'
import { HomePage } from './pages/HomePage'
import { TopicPage } from './pages/TopicPage'
import { viewerPubkey } from './relay/bridge'
import { followApps } from './relay/followApps'
import { declaredManifests } from './relay/manifests'
import { useRemoved } from './relay/removed'
import { useAskWhenRefused } from './relay/useAskWhenRefused'
import { useRelayState } from './relay/useRelayState'
import { documentPath, dOf, navigate, newDocumentFolderOf, pagePath, replace, routeOf, usePathname, type Route } from './route'
import { useKeptLauncher } from '@estiva-app/launcher'
import { LeafLauncher } from './launcher/LeafLauncher'
import { captureOpenPage } from './launcher/openPage'
import { useTabTitle } from './tabTitle'
import { TopicsSection } from './topics/TopicsSection'
import { useInitiativeLitUnder } from './topics/openedFrom'
import { useSidebarTopics } from './topics/useSidebarTopics'
import { useShownTree, useStillRead } from './folders/copiedTree'
import { useReportFailure } from '@/lib/failureReports'
import { refusalCause, type RefusalCause } from '@estiva-app/conversation'
import { TeamsReadContext } from './comments/readers'

/** A document that was made but its Folder does not list yet: shown in its place until the listing is retried. */
type Unlisted = { address: string; folder: string; folderName: string }

/** The app, with what the package's parts need around them: tooltips and toasts. */
export function App() {
  return (
    <TooltipProvider>
      <ToastProvider>
        <Frame />
      </ToastProvider>
    </TooltipProvider>
  )
}

/** Where New document holds its fields through a passkey trip (AUT-5). */
const NEW_DOCUMENT_HOLD = 'new-document'

/**
 * Which page is open, as the page boundary's key: the kind of page and the
 * object it shows, never the address (a rename changes the slug, and must not
 * draw the open document again). A file's `/o/` link and its app's path take the
 * readable address once its title is read, while words may already be typed in it:
 * all three are one page (LFB-31).
 */
function pageKey(route: Route): string {
  if (route.page === 'file') return `file:${dOfNaddr(route.naddr) ?? route.naddr}`
  if (route.page === 'path') return `file:${identifierFromRef(route.ref) ?? route.ref}`
  if (route.page === 'document') return `file:${route.d}`
  return `${route.page}:${'d' in route ? route.d : ''}`
}

/** The frame: the package's AppShell in its inset manner, the Folders tree in the sidebar, and the page open. */
/** What a page's read that threw came to when the server answered for good: no access, gone, or nobody signed in. */
const ANSWERED: ReadonlySet<RefusalCause> = new Set(['no-access', 'gone', 'signed-out'])

function Frame() {
  const signedIn = heldToken() !== null
  const [me, setMe] = useState<Identity>({})
  const relayState = useRelayState()
  const route = routeOf(usePathname())
  const workspace = useWorkspace()
  // Until the relay has answered, the sidebar, Home and an initiative's page are drawn from the copy (LEAFO-5).
  const stillRead = useStillRead(workspace)
  const home = useHomeRows(workspace, route.page === 'home', stillRead)
  const { showToast } = useToast()
  // New document open: `true` from the sidebar or Home; a page's "New document inside", under it (LFB-8).
  const [making, setMaking] = useState<boolean | NewDocumentUnder>(false)
  const inside = typeof making === 'object' ? making : undefined
  const [sidebarOpen, setSidebarOpen] = useSidebarFold()
  const [unlisted, setUnlisted] = useState<Unlisted | null>(null)
  /*
    New document on one Folder, from a link another app offered it by
    (`newDocumentPath`): Leaf writes the document, the app that linked here
    signs nothing (Miky, 2026-10-16). Read once, as the tab opens on it.
  */
  const [handoff, setHandoff] = useState(() => newDocumentFolderOf(window.location.pathname, window.location.search))

  useEffect(() => (signedIn ? followApps() : undefined), [signedIn])

  useEffect(() => {
    if (!signedIn) return
    let live = true
    // The tab's manifests, read beside the tree's listing: an opened page's resolve is answered from them (APP-3).
    void declaredManifests().catch(() => null)
    // Words a tab closed on before they were saved, when Leaf was last open here (LFB-31).
    void sendKeptTexts()
    void whoAmI().then((who) => {
      if (live && who) setMe((was) => ({ ...was, ...who }))
    })
    // The face is the profile's, as Peek's and Ship's menus draw it: Estiva ID's directory answers no picture.
    const viewer = viewerPubkey()
    if (viewer)
      void profileOf(viewer)
        .catch(() => null)
        .then((profile) => {
          const picture = profile?.picture
          if (live && picture) setMe((was) => ({ ...was, picture }))
        })
    return () => {
      live = false
    }
  }, [signedIn])

  const { folders, children, opened, setOpen, setFolderOpen } = workspace
  const linkWords = useLinkWords()
  // Which teams you are in: those first, the rest folded under Other teams (Katerina, 23 November, as Peek's Teams column).
  const rosters = useTeamsRosters(useMemo(() => folders?.map(({ folder }) => folder.id), [folders]))
  const yours = rosters?.yours
  const drawn = useShownTree(workspace, rosters, stillRead, signedIn)
  const groups = useMemo(
    // Drawn again when the manifests are read: a row's link takes its word from them (LIN-5).
    () => groupsOf(drawn.folders, { children: drawn.children, opened, setOpen, setFolderOpen }, linkWords.words),
    [drawn, opened, setOpen, setFolderOpen, linkWords.words],
  )
  // Every page's comment boxes: which teams are private, and who is in each (PRI-12).
  const teamsRead = useMemo(() => ({ teams: folders?.map(({ folder }) => folder), members: rosters?.members }), [folders, rosters])
  // Private teams (PRI-5): one you are not in offers its members, whom to ask.
  const privateTeams = useMemo(() => new Set((drawn.folders ?? []).filter(({ folder }) => folder.private).map(({ folder }) => folder.id)), [drawn.folders])
  const [membersOf, setMembersOf] = useState<string>()
  const reading = workspace.folders === null || workspace.folders.some((f) => f.contents === null && !f.failed)
  // Your topics, read once the Folders are, so the page's text is not behind them (LTN-2).
  const inTree = (address: string) => findFileAt(folders, children, address)?.file ?? null
  // Topics also takes the files the tree read archived, so it does not read them again only to leave them out.
  const readByTree = (address: string) => inTree(address) ?? findArchivedAt(folders, address)
  // Removed from the workspace, the teams and their files go as the initiatives do (LFB-39).
  const removed = useRemoved()
  useAskWhenRefused(signedIn)
  // Explore topics and a topic's page read every topic themselves; every other page, only yours (ALO-20).
  const topics = useSidebarTopics(signedIn && (!reading || workspace.failed), readByTree, route.page === 'topics' || route.page === 'topic', stillRead)
  const listedDocument = route.page === 'document' ? findDocument(folders, children, route.d) : null
  // Another app's address for a file, with Leaf's host (`/issue/<slug>-<d>`): the manifests say which file it names.
  // A document's own link is read by its `d` at once, beside the tree, so its text shows before the tree is read
  // (APP-3) — and an archived page, which every listing drops, still opens by its link (LED-4).
  const named = usePathAddress(
    // A page the tree read for its row only (ALL-4) is read by its `d` too: the tree's copy has no text to open.
    route.page === 'path' ? route : route.page === 'document' && (!listedDocument || isRowOnly(listedDocument.file)) ? { word: 'document', ref: route.d } : null,
  )
  const found =
    route.page === 'file'
      ? findFile(folders, children, route.naddr)
      : route.page === 'document'
        ? listedDocument
        : route.page === 'path' && named.address
          ? findFileAt(folders, children, named.address)
          : null
  // A project or issue the tree read for its row only (ISS-6) has no text or actions: the page reads it by its address.
  const open = found && isRowOnly(found.file) ? null : found
  // `[` on the open page offers its Folder's files, as the tree read them.
  // The tree's copy names the Folder even when the page reads the file again by address.
  useReferencePage({ address: found?.file.address, folder: found?.folder.contents?.files })
  // The file opened by its address, read on its own while the tree is still read and until the tree lists it (APP-3):
  // the tree's copy takes over then, keyed the same, so the open editor stays.
  const naddr = route.page === 'file' ? route.naddr : named.address ? naddrOf(named.address) : null
  const byAddress = useFileByAddress(naddr && !open ? naddr : null)
  // Until the relay has answered, the page is the copy's on this device, its text ready to type in (LEAFO-6).
  const openD = route.page === 'file' ? dOfNaddr(route.naddr) : route.page === 'path' ? identifierFromRef(route.ref) : route.page === 'document' ? route.d : null
  const pageRead = {
    loading: named.loading || byAddress.loading,
    failed: (byAddress.failed ?? named.failed)?.reason,
    retry: () => {
      named.retry()
      byAddress.retry()
    },
  }
  const copied = useCopiedPage(openD, pageRead, stillRead)
  const onPage = open?.file ?? byAddress.file ?? copied.file ?? null
  /*
    The address bar holds the link every app reads (SPEC §7.7). A document opened by its `/o/<naddr>` gets its own
    link, block included; another app's file gets its own app's path on Leaf's host, slug refreshed, so swapping the
    host opens it there (RFC 0.5 §7.7 rule 4).
  */
  const shown = route.page === 'file' || route.page === 'path' ? (open?.file ?? byAddress.file) : null
  const readable = shown && !shown.unreachable ? shown : null
  // Another app's file waits for the manifests, which name its word: until then the writer could only give its `/o/`.
  // A startup read that failed is asked again here, as the page's own read of them once did.
  const waitsForWords = Boolean(readable && !isDocument(readable) && !linkWords.read)
  useEffect(() => {
    if (waitsForWords) void declaredManifests().catch(() => null)
  }, [waitsForWords])
  const relink = readable && (isDocument(readable) || linkWords.read) ? pagePath({ ...readable, title: readable.slots.title?.value }, linkWords.words) : null
  useEffect(() => {
    // `/` is `pagePath`'s answer for an address no file can have (TES-4): stay on the page it is open at.
    if (!relink || relink === '/' || relink === window.location.pathname) return
    // A kind with no word keeps the address it was reached at (SPEC §7.7 rule 4).
    if (relink.startsWith('/o/')) return
    if (shown?.address) rememberPath(relink, shown.address)
    replace(`${relink}${window.location.hash}`)
  }, [relink, shown])
  // The page's own read gave up (busy past the wait, no network): the page says so with Try again, never that it
  // cannot be opened, which is for a page that is gone or not this person's (SHIPP-7). The tree may still list it.
  // A refusal for access, a page gone, or nobody signed in keep the notice as before: trying again cannot help them.
  const gaveUp = !open && !pageRead.loading ? pageRead.failed : undefined
  const pageFailed = gaveUp !== undefined && !ANSWERED.has(refusalCause(gaveUp)) ? { reason: gaveUp, retry: pageRead.retry } : null
  /*
    The sidebar shows where the open file lives (LFB-9): the package's tree opens its Folder and every row above it,
    once per file, and scrolls to it (ui 0.94). A file the tree does not draw yet opens onto the row it is under, which
    then reads it: a Ship issue, or a page filed under a Ship project, both drawn only once the project has read its
    issues. The tree goes by the row it is under only while it cannot find the file's own.
  */
  const current = open ? fileKey(open.file) : onPage ? fileKey(onPage) : route.page === 'file' ? route.naddr : undefined
  const under = onPage?.parentRef ? findFileAt(folders, children, onPage.parentRef) : null
  // One place is lit (Katerina, 23 November: "you have 2 selections in the sidebar"): a file clicked under an initiative is
  // lit there, and the teams' tree neither lights nor opens for it, as Peek lights a row only in the column it was opened
  // from; opened any other way, it is lit in its team.
  const fileNow = (file: ForeignObject) => (file.address && inTree(file.address)) || file
  const litUnder = useInitiativeLitUnder(topics, current, fileNow)
  useTabTitle(route.page === 'home' ? 'Home' : route.page === 'topics' ? 'Explore initiatives' : route.page === 'topic' ? null : onPage && !onPage.unreachable ? titleOf(onPage) : undefined)
  const summaries = (workspace.folders ?? []).map((f) => f.folder)
  // A private team you are outside of takes no new page from you, on its front or inside (PRI-8): it is not offered.
  const takers = summaries.filter((f) => takesNewDocuments(f) && mayStartIn(f, yours))
  // ⌘K (KIN-5): one box for the whole app, about the page open when it was opened, hidden rather than thrown away while
  // it holds a sentence or an answer; the top bar's search opens it and carries its dot. New document, where a team takes one.
  // The story's "In Launch team": said when there is one team it can go in; with more, the dialog asks which.
  const newDocument = takers.length ? { onNewDocument: () => setMaking(true), ...(takers.length === 1 ? { newDocumentIn: takers[0].name } : {}) } : {}
  const kept = useKeptLauncher(captureOpenPage, (box) => <LeafLauncher {...box} {...newDocument} />)
  // New document open with text in it when the sign-in ended: open again after the tap, once its Folders are read.
  // Under the page it was opened under, when it was, as the dialog held it.
  useReopenHeld(takers.length ? NEW_DOCUMENT_HOLD : undefined, () => setMaking(heldUnder(NEW_DOCUMENT_HOLD) ?? true))
  /*
    Once the Folders are read: the linked one, if a document can go in it here. A read that failed refuses
    nothing: Home says the Folders could not be read, and the link stays in the address bar until they are read again.
  */
  const settled = workspace.folders !== null && !workspace.failed
  // Drawn rather than toasted: the sidebar's "could not be read", and a document made but not listed (PROD-5).
  useReportFailure(workspace.failed || pageFailed ? 'not-loaded' : unlisted ? 'not-added' : undefined)
  // A private team waits for the teams you are in too, so New document never opens there and then closes on a refusal.
  const handoffSettled = settled && (!summaries.find((f) => f.id === handoff)?.private || !!yours)
  const handoffFolder = handoff && handoffSettled ? takers.find((f) => f.id === handoff) : undefined
  const refused = !!handoff && handoffSettled && !handoffFolder

  const toldRefused = useRef(false)
  useEffect(() => {
    if (!refused || toldRefused.current) return
    toldRefused.current = true
    // A Folder this person cannot read, or one that takes no document: nothing is written.
    showToast({ label: 'You can’t add a document to that team.', type: 'error', failure: 'not-created' })
    replace('/')
  }, [refused, showToast])

  function closeNew() {
    setMaking(false)
    if (!handoff) return
    setHandoff(null)
    // Still on the link: it has done its job. A document made from it has already opened its page.
    if (newDocumentFolderOf(window.location.pathname, window.location.search)) replace('/')
  }

  async function make(title: string, folder: string, summary: string, everyone: boolean): Promise<boolean> {
    // Made from a link: the document's page takes the link's place, so Back does not offer New document again.
    const go = handoff ? replace : navigate
    /*
      The room it is made in and listed in (PRI-8): a private team's page for Everyone on the team's front, else the team.
      Under a page on a front, the front's list too, so everyone who reads the page above finds it beneath it.
    */
    const team = summaries.find((f) => f.id === folder)
    const room = inside ? (privateRoomOf(summaries, inside.folder)?.front ? inside.folder : folder) : everyone && team?.front ? team.front : folder
    const result = await createDocument({ folder: room, title, summary, parent: inside && { address: inside.address, folder: inside.folder } })
    if (!result.ok && !result.made) {
      // A private team's refusal in the story's few words (PRI-1); elsewhere what Leaf has always said.
      showToast({ label: team?.private ? `Couldn't create ${title}. Try again.` : result.reason, type: 'error', failure: 'not-created' })
      return false
    }
    // Its team known before its page opens, so a document made inside a private team opens at a link with no title (PRI-5).
    rememberFileTeams([{ address: result.address, team: inside ? inside.folder : room }])
    if (!result.ok) {
      const folderName = team?.name ?? 'its team'
      setUnlisted({ address: result.address, folder: room, folderName })
      go(documentPath(dOf(result.address), title))
      return true
    }
    // Read the Folder first, so the document is in hand when it opens rather than "not found" for a moment,
    // and open its group, so the new row is there to see.
    await workspace.reloadFolder(folder)
    setFolderOpen(folder, true)
    // Made under a page: that page's row opens on it too.
    if (inside) setFolderOpen(inside.ref, true)
    go(documentPath(dOf(result.address), title))
    return true
  }

  async function relist(made: Unlisted) {
    const result = await listDocument({ folder: made.folder, address: made.address })
    if (!result.ok) {
      showToast({ label: result.reason, type: 'error', failure: 'not-added' })
      return
    }
    // Listed on a private team's front: the tree reads it with the team (PRI-8).
    await workspace.reloadFolder(summaries.find((f) => f.front === made.folder)?.id ?? made.folder)
    setUnlisted(null)
  }

  const main =
    route.page === 'home' ? (
      <HomePage
        relay={RELAY_URL}
        state={relayState}
        name={me.name}
        {...home}
        onNew={takers.length ? () => setMaking(true) : undefined}
      />
    ) : route.page === 'topics' ? (
      <ExploreTopicsPage folders={workspace.folders || workspace.failed ? summaries : undefined} />
    ) : route.page === 'topic' ? (
      <TopicPage
        key={route.d}
        d={route.d}
        folders={drawn.folders ? drawn.folders.map((f) => f.folder) : workspace.failed ? [] : undefined}
        inTree={readByTree}
        treeRead={!reading || workspace.failed}
        stillRead={stillRead}
      />
    ) : unlisted && route.page === 'document' && dOf(unlisted.address) === route.d && !open ? (
      <EmptyState
        scope="page"
        message={`This document was made, but ${unlisted.folderName} does not list it yet.`}
        action={{ label: 'Try again', onClick: () => void relist(unlisted) }}
      />
    ) : (
      <FilePage
        file={onPage}
        loading={reading || pageRead.loading}
        again={copied.again && onPage === copied.file}
        {...(pageFailed ? { failed: pageFailed } : {})}
        folders={drawn.folders ? drawn.folders.map((f) => f.folder) : workspace.failed ? [] : undefined}
        {...(drawn.rosters?.yours ? { yours: drawn.rosters.yours } : {})}
        onChanged={workspace.reloadFolder}
        onNewInside={(page, listedIn) =>
          page.address && page.folder && setMaking({ address: page.address, ref: page.ref, folder: page.folder, title: titleOf(page), listedIn })
        }
      />
    )

  return (
    <AppProvider navigate={navigate}>
      <TeamsReadContext.Provider value={teamsRead}>
      <AppShell
        variant="inset"
        logo={APP_TITLE}
        onSearch={signedIn ? kept.toggle : undefined}
        searchPlaceholder="Search Leaf..."
        searchStatus={kept.searchStatus}
        searchStatusLabel={kept.searchStatusLabel}
        navOpen={sidebarOpen}
        onNavOpenChange={setSidebarOpen}
        identity={<IdentityMenu me={me} signedIn={signedIn} idBase={ID_CONFIG?.base} onSignOut={signedIn ? signOutHere : undefined} />}
        nav={
          <Sidebar>
            <NavItem href="/" label="Home" icon={<IconHome size={16} stroke={1.5} />} active={route.page === 'home'} />
            {signedIn && (
              <TopicsSection
                topics={topics}
                {...(litUnder && current ? { lit: { topic: litUnder, file: current } } : {})}
                topicNow={route.page === 'topic' ? route.d : undefined}
                exploreNow={route.page === 'topics'}
                fileNow={fileNow}
              />
            )}
            <TeamsTree
              groups={groups}
              {...(drawn.rosters ? { yours: drawn.rosters.yours } : {})}
              failed={drawn.failed || removed}
              retrying={drawn.retrying && !removed}
              selected={litUnder ? undefined : current}
              selectedParent={!litUnder && under ? fileKey(under.file) : undefined}
              openTeam={litUnder ? undefined : open?.folder.folder.id}
              {...(takers.length ? { onNewDocument: () => setMaking(true) } : {})}
              privateTeams={privateTeams}
              onMembers={setMembersOf}
            />
          </Sidebar>
        }
      >
        <ScreenSteps />
        {/* A page that crashes shows "Something went wrong … try again" in
            its place, and the sidebar keeps working (PROD-4). Keyed by the
            page and the object it shows, never the address: a rename changes
            the slug, and must not draw the open document again. */}
        <ErrorBoundary key={pageKey(route)}>
          <CrashOnPurpose />
          {main}
        </ErrorBoundary>
      </AppShell>
      {kept.launcher}
      {membersOf && rosters?.members.get(membersOf) && (
        <TeamMembers
          members={rosters.members.get(membersOf)!}
          owners={folders?.find(({ folder }) => folder.id === membersOf)?.folder.admins}
          onClose={() => setMembersOf(undefined)}
        />
      )}
      {(making || handoffFolder) && (
        <NewDocumentDialog
          folders={takers}
          defaultFolder={inside?.listedIn ?? handoffFolder?.id ?? open?.folder.folder.id}
          under={inside}
          onCreate={make}
          onClose={closeNew}
          holdKey={NEW_DOCUMENT_HOLD}
        />
      )}
      </TeamsReadContext.Provider>
    </AppProvider>
  )
}

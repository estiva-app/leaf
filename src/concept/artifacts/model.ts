import { BODY_SLOT, type ForeignObject } from '@estiva-app/interop'
import type { CommentItem, Thread } from '../../comments/comments'
import type { PageHighlight } from '../../document/pageHighlights'
import type { ThreadsState } from '../../comments/useThreads'
import type { SignedEvent } from '@estiva-app/protocol'
import { KATERINA, MIKY, PROFILES } from '../../pages/fixtures/shipFiles'
import uxReview from './pages/ux-review.html?raw'
import fieldGuide from './pages/nostr-for-business-field-guide.html?raw'
import acrossApps from './pages/designing-across-apps.html?raw'
import workspaceWords from './pages/workspace-team-file-block.html?raw'
import actionMayCreate from './pages/what-an-action-may-create.html?raw'
import launchWeek from './pages/launch-week.html?raw'

/*
  Concept (CLAUD-1, Miky 16 Dec): an Artifact as Leaf would hold it, for the prototype only. The pages are Estiva's own
  Claude pages as the save rule (CLAUD-2) stored them, plus the UX review Claude saved on production and one sample
  page with a drawing the save could not keep. Ana Duarte stands for the person whose Claude saved them, Ravi Mehta for
  a teammate reviewing; invented names, as in every Leaf story.
*/

/** Ana's Claude: the key that signs an Artifact's save, its marks and its comments. */
export const CLAUDE = '8'.repeat(64)

let serial = 0x5000
/** A signed event as the relay would hand it over. */
function event(kind: number, pubkey: string, tags: string[][], content = '', at = Math.floor(Date.now() / 1000)): SignedEvent {
  serial += 1
  return { id: serial.toString(16).padStart(64, '0'), sig: '0'.repeat(128), pubkey, kind, created_at: at, tags, content }
}
/** The team the pages are saved in. */
export const UX_TEAM = '7a1f7c1e-4d0b-4f3c-9a55-2c8e0f6b1d42'
export const PROTOCOL_TEAM = '3c9e2b70-5f1a-4e8d-b6c4-91d7a0e2f358'

/** The names the column reads: Ana, Ravi, and Ana's Claude, a bot (NIP-24), so its face is the robot. */
export const ARTIFACT_PROFILES = [...PROFILES, event(0, CLAUDE, [], JSON.stringify({ name: 'Claude (steered by Ana Duarte)', bot: true }))]

/** One of the pages, as a file Leaf lists and opens. */
export interface ArtifactFixture {
  file: ForeignObject
  /** The stored page: its styles, then its blocks, each with its `data-block` id. */
  html: string
  /** Claude's marks and any made by hand, as Leaf reads them for a page. */
  signals: PageHighlight[]
  threads: Thread[]
}

/** An Artifact as interop would hand it over: a `30852` named `osnova.artifact`, its body `estiva-html-1`. */
function artifactFile(d: string, title: string, summary: string, html: string, folder = UX_TEAM): ForeignObject {
  return {
    kind: 30852,
    ref: `30852:${CLAUDE}:${d}`,
    address: `30852:${CLAUDE}:${d}`,
    folder,
    naddr: `naddr1${d.replace(/-/g, '')}`,
    eventId: 'd'.repeat(64),
    meta: [],
    actions: [],
    slots: {
      title: { value: title },
      subtitle: { value: summary },
      [BODY_SLOT]: { value: html, format: 'estiva-html-1' },
    },
  } as unknown as ForeignObject
}

const nowSeconds = () => Math.floor(Date.now() / 1000)

/** One of Claude's marks: no status, as a mark in a Leaf document has none (Journal, 15 Dec: signals have two sides). */
function mark(n: number, word: PageHighlight['word'], title: string, blocks: string[], words?: string, by = CLAUDE): PageHighlight {
  return {
    address: `30852:${by}:mark-${n}`,
    team: UX_TEAM,
    title,
    word,
    passages: [{ blocks, pin: 'e'.repeat(64), ...(words ? { quote: { start: words } } : {}) }],
    author: by,
    createdAt: nowSeconds() - 2 * 3600,
    prevs: { title: '', word: '', deleted: '' },
  }
}

/** A comment as the column holds it, with an id of its own. */
function comment(n: number, by: string, body: string, minutesAgo: number): CommentItem {
  const at = nowSeconds() - minutesAgo * 60
  return { id: `${'c'.repeat(60)}${String(n).padStart(4, '0')}`, by, at: at * 1000, body, edited: false, files: [], cards: [], reactions: [], event: event(1111, by, [], body, at) }
}

/** The UX review Claude saved to Leaf on production (16 Dec), with what that save made of its marks and comment. */
export function uxReviewArtifact(): ArtifactFixture {
  const html = uxReview
  const claudes = comment(1, CLAUDE, 'Worth checking against last week: two of the three shares we watched were sent to someone by name.', 120)
  const ravis = comment(2, KATERINA, 'Agreed. It should be the same Share button as on a Ship issue, in the same place.', 35)
  const gone = comment(3, MIKY, 'Where does this number come from?', 300)
  return {
    file: artifactFile('ux-review-sharing', 'UX review: sharing a page in Leaf', 'Sharing takes four decisions where one would do.', html),
    html,
    signals: [
      mark(1, 'decision', 'Drop the role picker', ['aa17b145e8ae']),
      mark(2, 'decision', "The page's team comes first", ['bb0d3e90c68a']),
      mark(3, 'insight', 'Nobody we watched changed the role from the default', ['d7ce20a1bdd3'], 'Nobody we watched changed it from the default.'),
      mark(4, 'concern', 'The share dialog and Members disagree on who is in', ['14d5314ac75c'], 'the two disagree on who is already in'),
      mark(5, 'question', 'Ask first, or warn after, when sharing outside the team?', ['b2185a1db3c2']),
    ],
    threads: [
      { id: claudes.id, root: claudes, replies: [], resolved: false, blocks: ['90e8301769e8'], quote: { start: 'wrong in a meeting' } },
      { id: ravis.id, root: ravis, replies: [comment(4, MIKY, 'Yes, the kit already has it.', 20)], resolved: false, blocks: ['ec96dc37d47b'], quote: { start: 'Move it out of the menu.' } },
      // On a paragraph an earlier version had and Claude's new version dropped: the comment stays, with what it quoted.
      { id: gone.id, root: gone, replies: [], resolved: false, blocks: ['5d0c2b7e9a11'], quote: { start: 'Sharing is used about twice a week per person.' } },
    ],
  }
}

/** Estiva's own Claude pages, as saved: no marks and no comments yet. */
export function ownPages(): ArtifactFixture[] {
  const page = (d: string, title: string, summary: string, html: string): ArtifactFixture => ({ file: artifactFile(d, title, summary, html, PROTOCOL_TEAM), html, signals: [], threads: [] })
  return [
    page('nostr-for-business-field-guide', 'Nostr for Business: a field guide', 'What the protocol gives a company, and what it asks of an app.', fieldGuide),
    page('designing-across-apps', 'Designing across apps', 'One object, drawn the same way in Peek, Ship and Leaf.', acrossApps),
    page('workspace-team-file-block', 'Workspace, team, file, block', 'The four words, and what each one holds.', workspaceWords),
    page('what-an-action-may-create', 'What an action may create', 'Which files an app action can make, and where they land.', actionMayCreate),
  ]
}

/** The sample page whose drawing needed a script: the save kept a placeholder in its place. */
export function launchWeekArtifact(): ArtifactFixture {
  return { file: artifactFile('launch-week', 'Launch week, day by day', 'What ships each day, and who owns it.', launchWeek), html: launchWeek, signals: [], threads: [] }
}

/** The column's read of a page's comments, handed in. */
export function threadsState(threads: Thread[]): ThreadsState {
  return { threads, reactionsOmitted: 0, reactionsCut: false, failed: false, readAt: Date.now(), reread: () => {} }
}

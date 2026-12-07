import { BODY_SLOT, type ForeignObject } from '@estiva-app/interop'
import { blockIds, descriptionTextToBlockDocument, serializeBlockDocument, type SignedEvent } from '@estiva-app/protocol'
import type { CommentItem } from '../../comments/comments'
import type { ThreadsState } from '../../comments/useThreads'
import type { NoteThread } from './notes'
import type { PagePrivacy } from './privacy'

/*
  Concept (Private, Shared, Secret): the pages the prototype opens, one for each level, with invented people. Ana is
  reading. Every page is a real Leaf page (kind 30842) fed to FilePage; who reads it is the story's `privacy`.
*/

export const ANA = 'a'.repeat(64)
export const RAVI = 'c'.repeat(64)
export const MIA = 'd'.repeat(64)
/** Ana's own bot: it reads what she reads, and her private notes. */
export const CLAUDE = 'f'.repeat(64)
const NOW = Date.now()
const MIN = 60_000

let serial = 0
function event(kind: number, pubkey: string, at: number, tags: string[][], content = ''): SignedEvent {
  serial += 1
  return { id: serial.toString(16).padStart(64, 'e'), sig: '', kind, pubkey, created_at: Math.floor(at / 1000), tags, content }
}

/** The names on the pages, the comments and `@`. */
export const PROFILES: SignedEvent[] = [
  event(0, ANA, NOW, [], JSON.stringify({ name: 'Ana Duarte' })),
  event(0, RAVI, NOW, [], JSON.stringify({ name: 'Ravi Mehta' })),
  event(0, MIA, NOW, [], JSON.stringify({ name: 'Mia Chen' })),
  event(0, CLAUDE, NOW, [], JSON.stringify({ name: 'Claude', bot: true })),
]

export const TEAMS = { product: 'b1b1b1b1-0000-4000-8000-000000000001', design: 'b1b1b1b1-0000-4000-8000-000000000002', board: 'b1b1b1b1-0000-4000-8000-000000000003', leadership: 'b1b1b1b1-0000-4000-8000-000000000004', me: 'b1b1b1b1-0000-4000-8000-000000000005', ravi: 'b1b1b1b1-0000-4000-8000-000000000006' }

/** The teams Publish offers: the ones Ana is in. */
export const PUBLISH_TO = [
  { id: TEAMS.product, name: 'Product' },
  { id: TEAMS.design, name: 'Design' },
]

/** A page as the prototype opens it: the file, who reads it, its comments and notes, and who is in it. */
export interface ConceptPage {
  id: string
  file: ForeignObject
  privacy: PagePrivacy
  threads: ThreadsState
  /** Who is on the page besides its author. */
  members: string[]
  /** Who made it; Ana when absent. */
  author?: string
}

let commentSerial = 0
function comment(by: string, body: string, minutesAgo: number): CommentItem {
  commentSerial += 1
  const at = NOW - minutesAgo * MIN
  const id = commentSerial.toString(16).padStart(64, 'c')
  return { id, by, at, body, edited: false, files: [], cards: [], reactions: [], event: { ...event(1111, by, at, [], body), id } }
}

function threadOf(by: string, body: string, minutesAgo: number, blocks: string[] | undefined, extra: Partial<NoteThread> = {}): NoteThread {
  const root = comment(by, body, minutesAgo)
  return { id: root.id, root, replies: [], resolved: false, ...(blocks ? { blocks } : {}), ...extra }
}

/** A reply under a thread's comment. */
function reply(by: string, body: string, minutesAgo: number): CommentItem {
  return comment(by, body, minutesAgo)
}

function page(id: string, team: string, title: string, summary: string, paragraphs: string[], make: (blocks: string[]) => { privacy: PagePrivacy; threads: NoteThread[]; members?: string[]; author?: string }): ConceptPage {
  const doc = descriptionTextToBlockDocument(paragraphs.join('\n\n'))
  const ids = blockIds(doc)
  const address = `30842:${ANA}:${id}`
  const file = {
    kind: 30842,
    ref: address,
    address,
    folder: team,
    naddr: `naddr1${id}`,
    eventId: id.padEnd(64, '0').replace(/[^0-9a-f]/g, '0'),
    meta: [],
    actions: [],
    slots: { title: { value: title }, subtitle: { value: summary }, [BODY_SLOT]: { value: serializeBlockDocument(doc), format: 'blocks' } },
  } as unknown as ForeignObject
  const made = make(ids)
  return {
    id,
    file,
    privacy: made.privacy,
    members: made.members ?? [],
    author: made.author,
    threads: { threads: made.threads, reactionsOmitted: 0, reactionsCut: false, failed: false, readAt: NOW, reread: () => {} },
  }
}

/** Every page in the prototype, by id. */
export const PAGES: Record<string, ConceptPage> = Object.fromEntries(
  [
    page('q1-plan', TEAMS.me, 'Q1 plan', 'What we take on in January to March, and what waits.', [
      'Three goals for the quarter: the beta for ten teams, a pricing page, and the first outside app.',
      'The pricing page needs one owner. I think it is Ravi, but I have not asked him yet.',
      'The outside app is the one I am least sure about. It depends on the partner saying yes in December.',
    ], (b) => ({
      privacy: { audience: { level: 'only-me' }, notes: true, publish: { teams: PUBLISH_TO, notes: 2 } },
      threads: [
        threadOf(ANA, 'Ask Ravi before this goes out.', 90, [b[1]], { private: true }),
        threadOf(ANA, 'If the partner says no, swap this for the speed work.', 30, [b[2]], { private: true }),
      ],
    })),
    page('launch-plan', TEAMS.product, 'Launch plan', 'What ships on launch day, who does what, and the order we do it in.', [
      'We ship the beta to the first ten teams on Monday.',
      'The menu has five items: Home, Topics, Teams, People and Settings.',
      'Ravi owns the press notes and the launch post.',
    ], (b) => {
      const ravisAsk = threadOf(RAVI, 'Can the post go out at nine, not eight? The press list is in another time zone.', 120, [b[2]])
      return {
      privacy: { audience: { level: 'team', name: 'Product' }, notes: true },
      members: [RAVI],
      threads: [
        ravisAsk,
        // Your note about Ravi's comment, drawn on its card only where notes ride on comments (meeting, 7 December).
        threadOf(ANA, 'Nine is fine if the press list goes out the night before. Say yes tomorrow.', 5, undefined, { private: true, on: ravisAsk.id }),
        threadOf(ANA, 'Five is too many. Cut to three before the review? Check with Mia first.', 15, [b[1]], { private: true }),
        threadOf(ANA, 'Monday is tight, QA ends Friday.', 25, [b[0]], { private: true }),
        threadOf(ANA, 'Ravi has the newsletter that week too. Too much for one person?', 10, [b[2]], { private: true }),
      ],
      }
    }),
    page('pricing-page', TEAMS.product, 'Pricing page', 'What the pricing page says, and the three plans on it.', [
      'Three plans: Free for a team of five, Team at 8 euros a person, and Company with its own relay.',
      'Company is priced on a call. We show no number for it.',
      'The page goes live with the beta on Monday.',
    ], (b) => ({
      privacy: { audience: { level: 'team', name: 'Product' }, notes: true },
      members: [RAVI],
      threads: [
        threadOf(ANA, 'Is 8 euros in line with what the others charge? Who did we compare with?', 50, [b[0]], {
          // A public answer uses only what everyone here can read (Miky, 2 December), and says where it comes from.
          replies: [reply(CLAUDE, 'The Pricing research page compares Linear at 8 euros a person and Notion at 10. Ravi proposed 8 in #pricing.\n\nFrom: Pricing research · #pricing', 49)],
        }),
        threadOf(ANA, 'No number for Company feels like hiding. Do I push back on this?', 20, [b[1]], {
          private: true,
          replies: [
            // A private answer may use your own notes too, and names them.
            reply(CLAUDE, 'Mia argued for it in #pricing: big companies expect a call. Your note from last week says you agreed then. Worth asking what changed for you.\n\nFrom: #pricing · your note, 25 Nov 🔒', 19),
          ],
        }),
      ],
    })),
    page('onboarding-copy', TEAMS.ravi, 'Onboarding copy', 'The first three screens a new team reads, word for word.', [
      'Welcome to Estiva. Your team is ready.',
      'Invite the people you work with. They join the team you are in.',
    ], () => ({
      privacy: { audience: { level: 'shared', names: ['Ravi'] }, notes: true, publish: { teams: PUBLISH_TO, notes: 0 } },
      members: [RAVI],
      threads: [threadOf(RAVI, 'Second line reads a bit flat. Want me to try two versions?', 45, undefined)],
    })),
    page('guidelines', TEAMS.leadership, 'Company guidelines', 'Time off, expenses and how we hire, for everyone in the company.', [
      'Everyone has 25 days off a year, and the week between Christmas and New Year on top.',
      'Every hire has three stages: a first call, a work sample and a team day.',
    ], () => ({
      privacy: { audience: { level: 'private-team', name: 'Leadership', front: true }, notes: true },
      author: MIA,
      threads: [
        threadOf(RAVI, 'Does the week off at Christmas count against the 25 days?', 300, undefined, { replies: [reply(MIA, 'No, it comes on top.', 280)] }),
        // Someone outside adds and never changes, except their own words: Ana's own comment keeps its Edit and Delete.
        threadOf(ANA, 'Can new hires get a laptop on day one? They wait about a week now.', 60, undefined),
      ],
    })),
    page('budget', TEAMS.leadership, 'Budget 2027', 'Next year’s budget for each team, and the hiring line.', [
      'Platform gets the biggest share: two more engineers from March.',
      'The hiring line for Q2 is still open.',
    ], () => ({
      privacy: { audience: { level: 'private-team', name: 'Leadership' }, notes: true },
      author: MIA,
      threads: [threadOf(MIA, 'Hiring line looks low for Q2. Can we move one role from Q3?', 60, undefined)],
    })),
    page('team-changes', TEAMS.board, 'Team changes in Q1', 'Who moves where, and when each person is told.', [
      'Two people move from Support to Product in January.',
      'Each of them hears it from their lead first, before anything is written anywhere else.',
    ], () => ({
      privacy: { audience: { level: 'secret-team', name: 'Board' }, notes: true },
      members: [MIA],
      threads: [threadOf(MIA, 'Agreed on the order. I will talk to both of them on Tuesday.', 200, undefined)],
    })),
  ].map((p) => [p.id, p]),
)

/** What the relay holds for a page: Ana made it, and who else is in it. */
export function factsOf(p: ConceptPage): SignedEvent[] {
  const { address = '', folder = '' } = p.file
  const by = p.author ?? ANA
  return [
    { ...event(30842, by, NOW - 50 * 60 * MIN, [['d', p.id], ['h', folder]]), id: p.file.eventId },
    event(1851, by, NOW - 2 * 60 * MIN, [['a', address], ['field', 'description'], ['value', 'Edited'], ['h', folder]]),
    ...p.members.map((m) => event(1851, ANA, NOW - 60 * MIN, [['a', address], ['field', `member:${m}`], ['value', 'true'], ['h', folder], ['p', m]])),
  ]
}

/** The relay's answer to each filter, as it matches: by id, by kind, by `a` and by `A`. */
export function answer(held: readonly SignedEvent[], filters: Record<string, unknown>[]): SignedEvent[] {
  const has = (e: SignedEvent, tag: string, values: unknown) => !Array.isArray(values) || e.tags.some((t) => t[0] === tag && values.includes(t[1]))
  return held.filter((e) => filters.some((f) => (!Array.isArray(f.ids) || f.ids.includes(e.id)) && (!Array.isArray(f.kinds) || f.kinds.includes(e.kind)) && has(e, 'a', f['#a']) && has(e, 'A', f['#A'])))
}

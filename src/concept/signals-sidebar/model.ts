/**
 * Concept (project documents, Miky 15 Dec). The data the prototype draws: signals and the places that list them, and
 * a project's documents, whose blocks hold links to signals, never copies.
 */

export type Word = 'insight' | 'idea' | 'concern' | 'blocker' | 'question'

/** A project, an Initiative or a topic: anything that keeps its own list of signals. */
export interface Place {
  id: string
  title: string
  kind: 'project' | 'initiative' | 'topic'
}

export interface Signal {
  id: string
  word: Word
  title: string
  quote?: string
  by: string
  /** Where it was marked: the app and the file. */
  where: string
  /** The places that list it. Search adds one; Remove takes one away and the signal stays where it was made. */
  places: string[]
  /** The places it was removed from: their Removed view brings it back. */
  removed?: string[]
}

export type Block =
  | { id: string; kind: 'heading' | 'text'; text: string }
  /** A link to a signal, drawn as a live card: edit the signal and the card shows the new words. */
  | { id: string; kind: 'signal'; signal: string; size: 'small' | 'big' }

export interface Became {
  kind: 'issue' | 'decision'
  ref: string
  title: string
}

export interface Doc {
  id: string
  title: string
  by: string
  /** A page Claude made (the AI-made page record): people edit, comment and mark on it as on any page. */
  madeBy?: 'Claude'
  edited: string
  blocks: Block[]
  became?: Became[]
}

export const THIS = 'p-shaping'

export const PLACES: Place[] = [
  { id: THIS, title: 'Shaping in Ship', kind: 'project' },
  { id: 'i-osnova', title: 'Re-architecting Osnova protocol', kind: 'initiative' },
  { id: 't-navigation', title: 'Navigation', kind: 'topic' },
]

/** This session's own signals (15 Dec), and a few from neighbouring places that search finds. */
export const SIGNALS: Signal[] = [
  { id: 's1', word: 'concern', title: 'The To-dos on an issue page are hard to make sense of', quote: 'I have hard time on today’s issue page to go through the Todos and make sense of them.', by: 'Miky', where: 'a Claude session', places: [THIS] },
  { id: 's2', word: 'insight', title: 'A board doesn’t feel like a place to brainstorm', quote: 'Doesn’t feel like a place where I would do the brainstorming.', by: 'Miky', where: 'a Claude session', places: [THIS] },
  { id: 's3', word: 'idea', title: 'A Documents tab under the project', quote: 'Create Documents tab where you can add new documents under the project with your brainstorming.', by: 'Miky', where: 'a Claude session', places: [THIS] },
  { id: 's4', word: 'idea', title: 'Signals as a sidebar in any editor', quote: 'Even in Leaf you can open Signals as a sidebar and use it for inspiration.', by: 'Miky', where: 'a Claude session', places: [THIS, 'i-osnova'] },
  { id: 's5', word: 'insight', title: 'Linear keeps project documents beside the issues', by: 'Claude', where: 'Leaf · Brainstorm: where shaping happens', places: [THIS] },
  { id: 's6', word: 'concern', title: 'Thinking done with Claude gets lost in the chat', by: 'Claude', where: 'a Claude session', places: [THIS] },
  { id: 's7', word: 'question', title: 'Does Katerina join a brainstorm while it is still rough?', by: 'Miky', where: 'a Claude session', places: [THIS] },
  { id: 's8', word: 'blocker', title: 'Whose Claude runs in the app, and who pays for it, is not decided', by: 'Claude', where: 'a Claude session', places: [THIS] },
  { id: 's9', word: 'idea', title: 'Basecamp’s Card Table: Not now and Done beside the cards', by: 'Miky', where: 'a Claude session', places: [THIS], removed: [THIS] },
  { id: 's10', word: 'insight', title: 'A Leaf page and a Peek topic are different objects', by: 'Miky', where: 'Leaf · Protocol notes', places: ['i-osnova'] },
  { id: 's11', word: 'concern', title: 'Ship takes 5–10 seconds to open on a large workspace', by: 'Claude', where: 'Leaf · Speed plan', places: ['i-osnova'] },
  { id: 's12', word: 'idea', title: 'Teams and Topics at the top, no Folders', by: 'Miky', where: 'Leaf · Universal navigation', places: ['t-navigation'] },
  { id: 's13', word: 'question', title: 'Is a Topic the same thing in Peek, Ship and Leaf?', by: 'Katerina', where: 'Peek · Navigation', places: ['t-navigation'] },
]

let next = 0
const id = () => `b${++next}`
export const h = (text: string): Block => ({ id: id(), kind: 'heading', text })
export const p = (text: string): Block => ({ id: id(), kind: 'text', text })
export const s = (signal: string, size: 'small' | 'big' = 'small'): Block => ({ id: id(), kind: 'signal', signal, size })

export const DOCS: Doc[] = [
  {
    id: 'd1',
    title: 'Brainstorm: where shaping happens',
    by: 'Miky',
    edited: '2 hours ago',
    blocks: [
      p('Three prototypes sorted signals that were already made. None of them felt like the place to think. What does?'),
      s('s2', 'big'),
      h('A Documents tab'),
      p('Writing comes first. The signals are the material, beside the page, not the page itself.'),
      s('s3'),
      s('s5'),
      h('Who is in the room'),
      p('Katerina comments on the page. Claude reasons on its own pages, which land here too.'),
      s('s6'),
    ],
  },
  {
    id: 'd2',
    title: 'Four tabs for a project',
    by: 'Miky',
    madeBy: 'Claude',
    edited: 'yesterday',
    blocks: [
      p('Overview says what needs you now. Issues holds the work and its To-dos. Signals is what came in. The Journal is what was decided. Documents is where shaping happens.'),
      s('s1'),
      s('s8', 'big'),
    ],
  },
  {
    id: 'd3',
    title: 'The ideas board',
    by: 'Miky',
    edited: '15 Dec',
    blocks: [p('Triage, a grid and stacks. Tried as a board, a document and a canvas; none felt like a place to brainstorm.'), s('s9')],
    // A prototype's example of an ending, not a real issue.
    became: [{ kind: 'issue', ref: 'SHA-1', title: 'Sort the To-dos on an issue page' }],
  },
]

/** The documents that hold a link to a signal: what "Used in" reads. */
export const usedIn = (docs: Doc[], signal: string) => docs.filter((d) => d.blocks.some((b) => b.kind === 'signal' && b.signal === signal))

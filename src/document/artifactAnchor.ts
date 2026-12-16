import { blockRunTag, isHtmlBlock, quoteOf, quoteTag, resolveCommentAnchor, selectionAnchorTags, type BlockDocument, type Quote } from '@estiva-app/protocol'
import type { CommentPlace } from '@estiva-app/ui/editor'

/*
  Where a comment sits on an Artifact's drawn page, and what a selection on it would anchor (SPEC §13.6 on §13.7's
  blocks). The offsets are always into a block's text as §13.7 reads it from the stored tree, never the drawn text: the
  drawn page is walked by the same rules, so each character of that text knows where it is drawn, both ways.
*/

/** A place on the drawn page: a text node and an offset in it. */
interface DomPoint {
  node: Text
  offset: number
}

/** A block's §13.7 text, and where each of its characters is drawn (null: a break the reader adds, `\n` or `<br>`). */
export interface DrawnText {
  text: string
  at: (DomPoint | null)[]
}

const WHITESPACE = new Set([' ', '\t', '\n', '\r', '\f'])
/** SVG's text that is never read (§13.7: `title` and `desc`). */
const NO_TEXT = new Set(['title', 'desc'])

const SVG_NS = 'http://www.w3.org/2000/svg'

/** Whether an element on the drawn page is one of §13.7's blocks: by its name, as the protocol decides, never by an attribute. */
function isBlock(el: Element): boolean {
  return isHtmlBlock({ type: 'element', name: el.localName, ...(el.namespaceURI === SVG_NS ? { ns: 'svg' as const } : {}), attrs: {}, children: [] })
}

/** One run of a block's own text, read as the protocol's TextRun reads it (html.ts), with where each character is. */
class Run {
  text = ''
  at: (DomPoint | null)[] = []
  private pending: DomPoint | null = null
  private readonly pre: boolean
  constructor(pre: boolean) {
    this.pre = pre
  }
  private put(ch: string, at: DomPoint | null) {
    if (this.pending) {
      this.text += ' '
      this.at.push(this.pending)
      this.pending = null
    }
    for (let i = 0; i < ch.length; i++) {
      this.text += ch[i]
      this.at.push(at && { node: at.node, offset: at.offset + i })
    }
  }
  read(node: Text) {
    let offset = 0
    for (const ch of node.data) {
      if (!this.pre && WHITESPACE.has(ch)) {
        if (this.text !== '' && !this.text.endsWith('\n')) this.pending ??= { node, offset }
      } else this.put(ch, { node, offset })
      offset += ch.length
    }
  }
  br() {
    if (this.pre) return this.put('\n', null)
    this.pending = null
    if (this.text !== '') {
      this.text += '\n'
      this.at.push(null)
    }
  }
  finish(): DrawnText {
    if (this.pre) return { text: this.text, at: this.at }
    const text = this.text.replace(/\n+$/, '')
    return { text, at: this.at.slice(0, text.length) }
  }
}

/** A block's text (§13.7): its own runs and its child blocks' texts in document order, joined by `\n`. */
export function drawnText(block: Element, inPre = false): DrawnText {
  const pre = inPre || block.localName === 'pre'
  const parts: DrawnText[] = []
  let run = new Run(pre)
  const flush = () => {
    const done = run.finish()
    if (done.text !== '') parts.push(done)
    run = new Run(pre)
  }
  const inline = (nodes: NodeListOf<ChildNode>, inSvg: boolean) => {
    for (const node of nodes) {
      if (node.nodeType === Node.TEXT_NODE) run.read(node as Text)
      if (node.nodeType !== Node.ELEMENT_NODE) continue
      const el = node as Element
      if (!inSvg && isBlock(el)) {
        flush()
        parts.push(drawnText(el, pre))
      } else if (el.localName === 'br') run.br()
      else if (!(inSvg && NO_TEXT.has(el.localName))) inline(el.childNodes, inSvg || el.localName === 'svg')
    }
  }
  inline(block.childNodes, block.localName === 'svg')
  flush()
  const text = parts.map((p) => p.text).join('\n')
  const at = parts.flatMap((p, i) => (i === 0 ? p.at : [null, ...p.at]))
  return { text, at }
}

/** The block an element on the page is in: itself, or its nearest block above it. */
function blockOf(el: Element | null): Element | null {
  return el?.closest('[data-block]') ?? null
}

/** The block a block sits in, or null at the page's top. */
function parentBlock(block: Element): Element | null {
  return blockOf(block.parentElement)
}

/** The blocks from `first` to `last` on one level: both lifted to the children of the block holding them both. */
function runBetween(first: Element, last: Element): Element[] {
  if (first === last) return [first]
  const above = (el: Element) => {
    const out: (Element | null)[] = [el]
    for (let p = parentBlock(el); p; p = parentBlock(p)) out.push(p)
    out.push(null)
    return out
  }
  const lastChain = above(last)
  const firstChain = above(first)
  const common = firstChain.find((b) => lastChain.includes(b)) ?? null
  const start = firstChain[firstChain.indexOf(common) - 1]!
  const end = lastChain[lastChain.indexOf(common) - 1]!
  const scope: ParentNode = common ?? (start.getRootNode() as ParentNode)
  const level = [...scope.querySelectorAll('[data-block]')].filter((el) => parentBlock(el) === common)
  return level.slice(level.indexOf(start), level.indexOf(end) + 1)
}

/** The offset in a block's text where a range's selected characters start (`'start'`) or end (`'end'`). */
function offsetIn(text: DrawnText, range: Range, side: 'start' | 'end'): number {
  // A character is selected when the range holds it whole; the breaks the reader adds count with their neighbours.
  const inside = (i: number) => {
    const p = text.at[i]
    return !!p && range.comparePoint(p.node, p.offset) === 0 && range.comparePoint(p.node, p.offset + 1) === 0
  }
  if (side === 'start') {
    for (let i = 0; i < text.text.length; i++) if (inside(i)) return i
    return text.text.length
  }
  for (let i = text.text.length - 1; i >= 0; i--) if (inside(i)) return i + 1
  return 0
}

/** What a comment on a part, or on words, is on: its run, and its words unless it covers its blocks whole (§13.6). */
export interface PageAnchor {
  blocks: string[]
  quote?: Quote
}

/** The element a node is, or is in. */
function elementOf(node: Node | undefined | null): Element | null {
  if (!node) return null
  return node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement
}

/** The element a range's start is in: the node after the boundary when it falls between nodes. */
function startElement(range: Range): Element | null {
  const { startContainer: node, startOffset: offset } = range
  return node.nodeType === Node.ELEMENT_NODE ? elementOf(node.childNodes[offset] ?? node) : elementOf(node)
}

/** The element a range's end is in: the node before the boundary when it falls between nodes. */
function endElement(range: Range): Element | null {
  const { endContainer: node, endOffset: offset } = range
  return node.nodeType === Node.ELEMENT_NODE ? elementOf(node.childNodes[offset - 1] ?? node) : elementOf(node)
}

/**
 * What a comment on a selection of the drawn page anchors (§13.6): the run of blocks it spans, on one level, and the
 * words it starts and ends with, as `selectionAnchorTags` writes them for a Leaf document. Null when it holds no
 * block of the page, or the page as drawn is not the stored one.
 */
export function anchorOfRange(range: Range, doc: BlockDocument): PageAnchor | null {
  const first = blockOf(startElement(range))
  const last = blockOf(endElement(range))
  if (!first || !last) return null
  const run = runBetween(first, last)
  const startBlock = run[0]
  const endBlock = run.at(-1)
  if (!startBlock || !endBlock) return null
  const ids = run.map((el) => el.getAttribute('data-block') ?? '')
  const start = offsetIn(drawnText(startBlock), range, 'start')
  const end = offsetIn(drawnText(endBlock), range, 'end')
  try {
    const tags = selectionAnchorTags(doc, ids, { start: { block: ids[0]!, offset: start }, end: { block: ids.at(-1)!, offset: end } })
    const blocks = tags[0]!.slice(1)
    const quote = quoteOf({ tags })
    return { blocks, ...(quote ? { quote } : {}) }
  } catch {
    return null
  }
}

/** A whole part of the page, picked in Point mode: its block, no words. */
export function anchorOfPart(part: Element): PageAnchor | null {
  const id = part.getAttribute('data-block')
  return id ? { blocks: [id] } : null
}

/** The stored page's blocks: their ids in document order, where a comment's place is counted, and each one's element. */
export interface PageBlocks {
  order: string[]
  types: Map<string, string>
}

/** Every block of the stored page, in document order (§13.7: a block's type is its element's name). */
export function pageBlocks(doc: BlockDocument): PageBlocks {
  const order: string[] = []
  const types = new Map<string, string>()
  const walk = (blocks: unknown) => {
    if (!Array.isArray(blocks)) return
    for (const b of blocks as { id?: string; type?: string; content?: unknown }[]) {
      if (!b || b.type === 'text') continue
      if (b.id) {
        order.push(b.id)
        types.set(b.id, b.type ?? '')
      }
      walk(b.content)
    }
  }
  walk(doc.content)
  return { order, types }
}

/** The tags a stored comment carries for its anchor, as comments.ts writes them. */
function anchorTags(anchor: { blocks: readonly string[]; quote?: Quote }): string[][] {
  return [blockRunTag(anchor.blocks), ...(anchor.quote ? [quoteTag(anchor.quote)] : [])]
}

/** A comment's place on the page now, as the column places a Leaf document's (§13.6's states), counted in blocks. */
export interface PagePlace {
  place: CommentPlace
  /** Where its words are now, in block text offsets, when it is on words found on the page. */
  words?: { start: { block: string; offset: number }; end: { block: string; offset: number } }
}

/** Where a comment is on the stored page now: its words found exactly, its blocks only, or gone (§13.6). */
export function placeOnPage(doc: BlockDocument, { order }: PageBlocks, anchor: { blocks: readonly string[]; quote?: Quote }): PagePlace | null {
  const now = resolveCommentAnchor({ tags: anchorTags(anchor) }, doc, 'blocks')
  if (now.state === 'unanchored' || now.state === 'unaddressable') return null
  if (now.state === 'detached') return { place: { state: 'detached' } }
  const at = now.blocks.map((b) => order.indexOf(b.id)).filter((i) => i >= 0)
  if (at.length === 0) return { place: { state: 'detached' } }
  const from = Math.min(...at)
  const to = Math.max(...at) + 1
  if (now.state === 'reworded') return { place: { state: 'reworded', from, to } }
  return { place: { state: 'resolved', from, to, words: !!now.words }, ...(now.words ? { words: now.words } : {}) }
}

/** The drawn range of `words` on the page, from their block text offsets. Null when a block is not drawn. */
export function rangeOfWords(root: ParentNode, words: NonNullable<PagePlace['words']>): Range | null {
  const at = (id: string) => root.querySelector(`[data-block="${CSS.escape(id)}"]`)
  const first = at(words.start.block)
  const last = at(words.end.block)
  if (!first || !last) return null
  const a = drawnText(first).at.slice(words.start.offset).find((p) => p)
  const lastAt = drawnText(last).at.slice(0, words.end.offset)
  const b = lastAt.reverse().find((p) => p)
  if (!a || !b) return null
  const range = document.createRange()
  range.setStart(a.node, a.offset)
  range.setEnd(b.node, b.offset + 1)
  return range
}

/** What one part is called in a card's line: "On the paragraph", "On 2 items", "On 3 parts". */
const NOUNS: Record<string, [string, string]> = {
  p: ['paragraph', 'paragraphs'],
  h1: ['heading', 'headings'],
  h2: ['heading', 'headings'],
  h3: ['heading', 'headings'],
  h4: ['heading', 'headings'],
  h5: ['heading', 'headings'],
  h6: ['heading', 'headings'],
  li: ['item', 'items'],
  ul: ['list', 'lists'],
  ol: ['list', 'lists'],
  table: ['table', 'tables'],
  tr: ['row', 'rows'],
  td: ['cell', 'cells'],
  th: ['cell', 'cells'],
  pre: ['code block', 'code blocks'],
  figure: ['figure', 'figures'],
  svg: ['drawing', 'drawings'],
  img: ['picture', 'pictures'],
}

/** What a comment on whole parts says it is on, from the parts' kinds: "On the paragraph", "On 2 parts". */
export function partsLine({ types }: PageBlocks, blocks: readonly string[]): string {
  const names = blocks.map((id) => types.get(id)).filter((n): n is string => !!n)
  if (names.length === 0) return 'On whole blocks'
  const [one, more] = NOUNS[names[0]!] ?? ['part', 'parts']
  if (names.length === 1) return `On the ${one}`
  return `On ${names.length} ${names.every((n) => (NOUNS[n] ?? ['part'])[0] === one) ? more : 'parts'}`
}

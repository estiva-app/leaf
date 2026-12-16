import { describe, expect, it } from 'vitest'
import { htmlBlocks, htmlBlockText, htmlNodesFromDom, sanitizeHtml } from '@estiva-app/protocol'
import { anchorOfRange, drawnText, pageBlocks, placeOnPage } from './artifactAnchor'
import { artifactPage } from './ArtifactPage'

/*
  A comment's words are offsets into a block's text as §13.7 reads it from the stored tree, while a person selects them
  on the drawn page. These hold the two together: the drawn page read the reader's way gives the protocol's text, so
  a quote Leaf writes is found by every other app.
*/

// Whitespace to collapse, a <br>, a block with text of its own around a child block, a <pre>, an SVG's title.
const PAGE =
  '<h1 data-block="h1aaaaaaaaaa">  A   <b>bold</b>\n title </h1>' +
  '<p data-block="p1aaaaaaaaaa">Line one<br> line two<br><br></p>' +
  '<div data-block="divaaaaaaaa">Intro <p data-block="p2aaaaaaaaaa">inner  words</p> tail</div>' +
  '<pre data-block="preaaaaaaaa">  keep\n   as  is </pre>' +
  '<svg data-block="svgaaaaaaaa" viewBox="0 0 10 10"><title>Not read</title><text x="1" y="5">Drawn</text></svg>' +
  '<p data-block="p3aaaaaaaaaa">Keep the button on top. Keep the button on top of the list.</p>'

/** The page drawn as the reader draws it, outside any shadow root (jsdom selects in either the same way). */
function drawn(html: string): { root: HTMLElement; page: ReturnType<typeof artifactPage> } {
  const page = artifactPage(html)
  const root = document.createElement('div')
  root.innerHTML = page.body
  document.body.replaceChildren(root)
  return { root, page }
}
const at = (root: ParentNode, id: string) => root.querySelector(`[data-block="${id}"]`)!

describe("an Artifact's text, read off its drawn page", () => {
  it("reads every block's text as the protocol reads it from the stored tree (§13.7)", () => {
    const { root } = drawn(PAGE)
    const parsed = document.createElement('template')
    parsed.innerHTML = PAGE
    const stored = htmlBlocks(sanitizeHtml(htmlNodesFromDom(parsed.content.childNodes)).nodes)
    expect(stored.length).toBeGreaterThan(5)
    for (const block of stored) expect(drawnText(at(root, block.attrs['data-block']!)).text).toBe(htmlBlockText(block))
  })

  it('anchors words selected after collapsed whitespace at their offset in the stored text, not the drawn one', () => {
    const { root, page } = drawn(PAGE)
    const text = at(root, 'p2aaaaaaaaaa').firstChild as Text
    const range = document.createRange()
    // "words", after the double space the stored text reads as one.
    range.setStart(text, 7)
    range.setEnd(text, 12)
    expect(anchorOfRange(range, page.doc)).toEqual({ blocks: ['p2aaaaaaaaaa'], quote: { start: 'words' } })
  })

  it('anchors a whole paragraph selected with no words: the comment is on the paragraph', () => {
    const { root, page } = drawn(PAGE)
    const range = document.createRange()
    range.selectNodeContents(at(root, 'p3aaaaaaaaaa'))
    expect(anchorOfRange(range, page.doc)).toEqual({ blocks: ['p3aaaaaaaaaa'] })
  })

  it("places a comment by the page as it is now: its words found, its words reworded, or its block gone (§13.6)", () => {
    const quoted = { blocks: ['p3aaaaaaaaaa'], quote: { start: 'Keep the button on top', prefix: 'Keep the button on top. ' } }
    const now = artifactPage(PAGE)
    expect(placeOnPage(now.doc, now.blocks, quoted)?.words).toEqual({ start: { block: 'p3aaaaaaaaaa', offset: 24 }, end: { block: 'p3aaaaaaaaaa', offset: 46 } })
    const reworded = artifactPage(PAGE.replace('of the list', 'of the page').replace(/Keep the button on top\./, 'Put it first.').replace('Keep the button on top of', 'Move it to the top of'))
    expect(placeOnPage(reworded.doc, reworded.blocks, quoted)?.place.state).toBe('reworded')
    const dropped = artifactPage(PAGE.replace(/<p data-block="p3aaaaaaaaaa">.*<\/p>$/, ''))
    expect(placeOnPage(dropped.doc, pageBlocks(dropped.doc), quoted)?.place.state).toBe('detached')
  })
})

import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { ArtifactPage, artifactParts } from './ArtifactPage'
import { titleFrom } from './highlightWrites'
import type { PageHighlight } from './pageHighlights'

// Each page goes when its test ends, so nothing it measures runs after the test's DOM is gone.
afterEach(cleanup)

/** The page's own area, as the reader draws it. */
function areaOf(container: HTMLElement): ShadowRoot {
  const area = container.querySelector('[data-artifact]')?.shadowRoot
  if (!area) throw new Error('the page has no area of its own')
  return area
}

const REVIEW = `<!DOCTYPE html><html><head><title>UX review</title>
<style>:root{--ink:#123}body{color:var(--ink)}@media (prefers-color-scheme: dark){body{background:#000;color:#fff}}</style>
<link rel="stylesheet" href="https://cdn.example.com/site.css">
<script src="https://cdn.example.com/app.js"></script></head>
<body><h1>Sharing a page in Leaf</h1>
<table><tr><th>Step</th><th>Finding</th></tr><tr><td>1</td><td>Drop the role picker</td></tr></table>
<img src="https://tracker.example.com/pixel.gif" alt="pixel">
<div onclick="alert(1)">Click me</div>
<canvas id="chart"></canvas><script>draw()</script>
</body></html>`

describe('an Artifact drawn in Leaf', () => {
  it('shows its headings and tables in their own area', () => {
    const { container } = render(<ArtifactPage html={REVIEW} />)
    const area = areaOf(container)
    expect(area.querySelector('h1')?.textContent).toBe('Sharing a page in Leaf')
    expect([...area.querySelectorAll('td')].map((td) => td.textContent)).toEqual(['1', 'Drop the role picker'])
  })

  it('runs nothing and loads nothing from outside: no script, no handler, no outside stylesheet or picture', () => {
    const { container } = render(<ArtifactPage html={REVIEW} />)
    const area = areaOf(container)
    expect(area.querySelectorAll('script, link, iframe')).toHaveLength(0)
    expect(area.querySelector('[onclick]')).toBeNull()
    expect(area.innerHTML).not.toMatch(/cdn\.example\.com|tracker\.example\.com/)
  })

  it.each([
    ['a media list', '<style media="screen /* </style><img src=x onerror=alert(1)> */">p{color:red}</style><p>Hi</p>'],
    ['an svg stylesheet', '<svg><style>p{color:red /* &lt;/style&gt;&lt;img src=x onerror=alert(1)&gt; */}</style></svg><p>Hi</p>'],
  ])('a stylesheet that closes itself in a comment, in %s, stays a stylesheet: no part with a handler appears', (_, html) => {
    const { container } = render(<ArtifactPage html={html} />)
    const area = areaOf(container)
    expect(area.querySelector('img, [onerror]')).toBeNull()
    expect(area.querySelector('p')?.textContent).toBe('Hi')
  })

  it('shows one line where a part needed a script, in Leaf’s words', () => {
    const { container } = render(<ArtifactPage html={REVIEW} />)
    expect(within(container).getAllByText("This part needed a script, so it wasn't kept.")).toHaveLength(1)
  })

  it('draws in its light colours on a device set to dark: its dark rule never applies', () => {
    const { container } = render(<ArtifactPage html={REVIEW} />)
    const css = [...areaOf(container).querySelectorAll('style')].map((s) => s.textContent).join('\n')
    expect(css).not.toMatch(/prefers-color-scheme\s*:\s*dark/)
    expect(css).toMatch(/color-scheme:\s*light/)
  })

  it('gives what it says of the whole page to its own area, never to Leaf around it', () => {
    const { container } = render(<ArtifactPage html={REVIEW} />)
    const css = [...areaOf(container).querySelectorAll('style')].map((s) => s.textContent).join('\n')
    expect(css).toMatch(/\.estiva-root\s*\{\s*--ink/)
    expect(css).not.toMatch(/(^|[\s,}]):root\s*\{|(^|[\s,}])body\s*\{/)
  })
})

/** A saved review with block ids, as Claude's save stores it: a marked paragraph, and a card of three parts. */
const MARKED = `<h1 data-block="a00000000001">Sharing review</h1>
<p data-block="a00000000002"><b>Share from the bar.</b> We keep sharing in the page's bar.</p>
<div data-block="a00000000003"><h3 data-block="a00000000004">Option C</h3><p data-block="a00000000005">Share by link only.</p></div>`

const PIN = 'e'.repeat(64)
const mark = (address: string, title: string, blocks: string[], word: PageHighlight['word'] = 'decision'): PageHighlight => ({
  address,
  title,
  word,
  passages: [{ blocks, pin: PIN }],
  author: 'f'.repeat(64),
  createdAt: 1_765_000_000,
  prevs: { title: address, word: address, deleted: address },
})

/** jsdom lays nothing out: each block is given its own line, top to bottom, so the margin has rows to place. */
function layOutBlocks() {
  const order = ['a00000000001', 'a00000000002', 'a00000000003', 'a00000000004', 'a00000000005']
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const at = order.indexOf(this.getAttribute('data-block') ?? '')
    return at < 0 ? new DOMRect(0, 0, 600, 400) : new DOMRect(0, at * 40, 600, 30)
  })
}

describe("Claude's marks on an Artifact (45633f3d)", () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('puts a button in the margin for a mark on a part still on the page, none for one whose part is gone, and opens the mark', () => {
    vi.useFakeTimers()
    layOutBlocks()
    const onOpenMark = vi.fn()
    const kept = mark('30852:k:kept', 'Share from the bar.', ['a00000000002'])
    const gone = mark('30852:k:gone', 'A cut paragraph', ['b00000000009'], 'concern')
    render(<ArtifactPage html={MARKED} marks={[kept, gone]} unopened={new Set([kept.address])} onOpenMark={onOpenMark} />)
    act(() => void vi.advanceTimersByTime(50))
    expect(screen.queryByRole('button', { name: 'Open A cut paragraph' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Open Share from the bar.' }))
    expect(onOpenMark).toHaveBeenCalledWith(kept)
  })

  it('stays open when another mark opens beside it and when that mark closes, where a scroll answers with a Promise (Edge and Chrome 159; LFB-33)', () => {
    const scrolled: (string | null)[] = []
    // jsdom has no scrollIntoView: it is given one for this test only.
    Object.assign(Element.prototype, {
      scrollIntoView(this: Element) {
        scrolled.push(this.getAttribute('data-block'))
        return Promise.resolve()
      },
    })
    onTestFinished(() => {
      cleanup()
      Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
    })
    const { container, rerender } = render(<ArtifactPage html={MARKED} shown={['a00000000002']} />)
    expect(() => rerender(<ArtifactPage html={MARKED} shown={['a00000000005']} />)).not.toThrow()
    expect(() => rerender(<ArtifactPage html={MARKED} shown={null} />)).not.toThrow()
    expect(scrolled).toEqual(['a00000000002', 'a00000000005'])
    expect(areaOf(container).textContent).toContain('Share from the bar.')
  })

  it('marks a whole part picked in Point mode with the word chosen from Mark as', () => {
    const onMarkAs = vi.fn()
    const { container } = render(<ArtifactPage html={MARKED} pointing onMarkAs={onMarkAs} />)
    act(() => void fireEvent.click(areaOf(container).querySelector('[data-block="a00000000003"]')!))
    act(() => void fireEvent.click(screen.getByRole('button', { name: 'Mark as' })))
    act(() => void fireEvent.click(screen.getByRole('menuitem', { name: 'Decision' })))
    expect(onMarkAs).toHaveBeenCalledWith({ blocks: ['a00000000003'] }, 'decision')
  })

  it('offers no Comment where nobody may comment, and Mark as where they may mark', () => {
    const { container } = render(<ArtifactPage html={MARKED} pointing onMarkAs={vi.fn()} />)
    act(() => void fireEvent.click(areaOf(container).querySelector('[data-block="a00000000002"]')!))
    expect(screen.getByRole('button', { name: 'Mark as' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Comment' })).toBeNull()
  })

  it("titles a part marked whole by its first line, and says a mark's part is gone once a new version drops it", () => {
    render(<ArtifactPage html={MARKED} />)
    const parts = artifactParts(MARKED)
    expect(titleFrom(parts.words(['a00000000003']))).toBe('Option C')
    expect(parts.standing({ blocks: ['a00000000005'], pin: PIN })).toEqual({ words: 'Share by link only.', state: 'here' })
    expect(parts.standing({ blocks: ['b00000000009'], pin: PIN }).state).toBe('gone')
  })
})

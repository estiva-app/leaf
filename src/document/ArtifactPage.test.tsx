import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, within } from '@testing-library/react'
import { ArtifactPage } from './ArtifactPage'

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

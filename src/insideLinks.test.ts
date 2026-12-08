/**
 * A link Leaf hands out to a document inside a private team carries no title (PRI-5, SPEC §7.7): its page path (the
 * address bar, the sidebar row, Copy link), and a block's link. A document in an open team keeps its title.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { KIND } from '@estiva-app/protocol'
import { blockLinkOf } from './document/blockLink'
import { forgetInside, rememberFileTeams, rememberPrivateTeams } from './insideLinks'
import { documentPath, pagePath } from './route'

const PK = 'c'.repeat(64)
const BUDGET = '11111111-1111-4111-8111-111111111111'
const GUIDE = '22222222-2222-4222-8222-222222222222'
const doc = (d: string, title: string, scopedTo?: string) => ({ kind: KIND.DOCUMENT, address: `${KIND.DOCUMENT}:${PK}:${d}`, title, ...(scopedTo ? { scopedTo } : {}) })

beforeEach(() => {
  forgetInside()
  rememberPrivateTeams([{ id: 'leadership', private: true }, { id: 'product' }])
})

describe('a link to a document inside a private team carries no title', () => {
  it('its page path, from the team it carries', () => {
    expect(pagePath(doc(BUDGET, 'Budget 2027', 'leadership'))).not.toMatch(/budget/i)
    expect(pagePath(doc(GUIDE, 'Company guidelines', 'product'))).toContain('company-guidelines')
  })

  it('its page path by its `d` alone, once Leaf has read which team it is in (a new document, the address bar)', () => {
    rememberFileTeams([{ address: `${KIND.DOCUMENT}:${PK}:${BUDGET}`, team: 'leadership' }])
    expect(documentPath(BUDGET, 'Budget 2027')).toBe(`/document/${BUDGET}`)
    expect(documentPath(GUIDE, 'Company guidelines')).toContain('company-guidelines')
  })

  it('a block’s link', () => {
    const file = { kind: KIND.DOCUMENT, address: `${KIND.DOCUMENT}:${PK}:${BUDGET}`, scopedTo: 'leadership', slots: { title: { value: 'Budget 2027' } } }
    expect(blockLinkOf(file as never, 'b1', 'https://leaf.estiva.app')).not.toMatch(/budget/i)
  })
})

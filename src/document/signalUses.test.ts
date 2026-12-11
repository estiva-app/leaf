/**
 * Which projects and issues an opened signal's caption names (HIGH-8): only those the reader read, not deleted, already
 * titled, each linking to Ship by a web address only, A–Z.
 */
import { describe, expect, it } from 'vitest'
import type { ForeignObject } from '@estiva-app/interop'
import { usesOf } from './signalUses'

const K = 'b'.repeat(64)
const object = (address: string, title: string, more: Record<string, unknown> = {}) =>
  ({ address, openUrl: `https://ship.estiva.app/o/${address.split(':')[2]}`, slots: { title: { value: title } }, ...more }) as unknown as ForeignObject

describe('the caption’s projects and issues (HIGH-8)', () => {
  it('names each project and issue by its title, A–Z, a project as a project and an issue as an issue', () => {
    const uses = usesOf([object(`30851:${K}:i1`, 'Keep the list short'), object(`30850:${K}:p1`, 'Launch'), object(`30850:${K}:p2`, 'Access')])
    expect(uses.map((u) => [u.title, u.kind])).toEqual([
      ['Access', 'project'],
      ['Keep the list short', 'issue'],
      ['Launch', 'project'],
    ])
  })

  it('leaves out a deleted one, one the reader cannot read, and an issue not titled yet', () => {
    const uses = usesOf([
      object(`30850:${K}:p1`, 'Launch', { deleted: true }),
      object(`30850:${K}:p2`, 'Hidden', { unreachable: true }),
      object(`30851:${K}:i1`, ''),
      object(`30850:${K}:p3`, 'Access'),
    ])
    expect(uses.map((u) => u.title)).toEqual(['Access'])
  })

  it('links only to a web address, never another scheme a manifest names', () => {
    const uses = usesOf([object(`30850:${K}:p1`, 'Launch', { openUrl: 'javascript:alert(1)' }), object(`30850:${K}:p2`, 'Access')])
    expect(uses.map((u) => [u.title, u.openUrl])).toEqual([
      ['Access', 'https://ship.estiva.app/o/p2'],
      ['Launch', undefined],
    ])
  })
})

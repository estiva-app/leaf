import type { NavTreeGroup } from '@estiva-app/ui'
import { TooltipProvider } from '@estiva-app/ui'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { TeamsTree } from './TeamsTree'
import { groupsOf, type Expansion } from './tree'
import type { WorkspaceFolder } from './useWorkspace'

/* Katerina, 23 November: as Peek's Teams column, your teams first and the rest folded under "Other teams". */

const group = (id: string, title: string): NavTreeGroup => ({ id, title, nodes: [] })
const TEAMS = [group('hq', 'Estiva HQ'), group('leaf', 'Leaf'), group('peek', 'Peek')]

const show = (props: Partial<Parameters<typeof TeamsTree>[0]> = {}) =>
  render(
    <TooltipProvider>
      <TeamsTree groups={TEAMS} failed={false} {...props} />
    </TooltipProvider>,
  )

/** The team headings shown, in order: a shut fold's are not offered. */
const headings = () => TEAMS.map((team) => team.title).filter((title) => screen.queryByRole('button', { name: new RegExp(`^${title}`) }))

afterEach(cleanup)

describe('the sidebar’s teams', () => {
  it('lists your teams first and folds the others under Other teams, shut, with their count', () => {
    show({ yours: new Set(['leaf']) })
    expect(headings()).toEqual(['Leaf'])
    const other = screen.getByRole('button', { name: /Other teams/ })
    expect(other.textContent).toContain('2')
    expect(other.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(other)
    expect(headings()).toEqual(['Estiva HQ', 'Leaf', 'Peek'])
  })

  it('opens Other teams for a team in it whose page is open', () => {
    show({ yours: new Set(['leaf']), openTeam: 'hq' })
    expect(screen.getByRole('button', { name: /Other teams/ }).getAttribute('aria-expanded')).toBe('true')
  })

  it('lists every team in one list until it knows which you are in', () => {
    show()
    expect(headings()).toEqual(['Estiva HQ', 'Leaf', 'Peek'])
    expect(screen.queryByRole('button', { name: /Other teams/ })).toBeNull()
  })

  it('says No teams yet only when there is no team at all', () => {
    show({ yours: new Set() })
    expect(screen.queryByText('No teams yet.')).toBeNull()
    cleanup()
    show({ groups: [], yours: new Set() })
    expect(screen.getByText('No teams yet.')).toBeTruthy()
  })

  it('teams dropped on the way say Leaf is trying again, not to reload; refused, to reload (c8260d1f)', () => {
    show({ failed: true, retrying: true })
    expect(screen.getByText('Your teams could not be read. Trying again.')).toBeTruthy()
    cleanup()
    show({ failed: true })
    expect(screen.getByText('Your teams could not be read. Reload to try again.')).toBeTruthy()
  })
})

/* PRI-1's stories, approved 7 December: a private team you are not in shows its lock, whom to ask, and nothing inside. */
describe('a private team you are not in (PRI-5)', () => {
  const leadership = (over: Partial<WorkspaceFolder['folder']> = {}): WorkspaceFolder => ({
    folder: { id: 'lead', name: 'Leadership', hasState: true, private: true, ...over },
    contents: { id: 'lead', name: 'Leadership', hasState: true, files: [], source: 'state' } as WorkspaceFolder['contents'],
  })
  const none: Expansion = { children: {}, opened: new Set(['lead']), setOpen: () => {}, setFolderOpen: () => {} }
  const drawn = (folders: WorkspaceFolder[], props: Partial<Parameters<typeof TeamsTree>[0]> = {}) =>
    show({ groups: groupsOf(folders, none, { words: {} } as never), yours: new Set(), openTeam: 'lead', ...props })

  it('wears the lock, which says what it means', () => {
    drawn([leadership()], { privateTeams: new Set(['lead']) })
    expect(screen.getByLabelText('Private team')).toBeTruthy()
  })

  it('offers its Members, whom to ask, and says Nothing shared yet. when it shares nothing', () => {
    const asked: string[] = []
    drawn([leadership()], { privateTeams: new Set(['lead']), onMembers: (team) => asked.push(team) })
    expect(screen.getByText('Nothing shared yet.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Members' }))
    expect(asked).toEqual(['lead'])
  })

  it('an open team you are not in keeps its words, no lock and no Members', () => {
    drawn([leadership({ private: undefined })], { privateTeams: new Set(), onMembers: () => {} })
    expect(screen.queryByLabelText('Private team')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Members' })).toBeNull()
    expect(screen.getByText('Nothing in this yet.')).toBeTruthy()
  })
})

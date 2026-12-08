/**
 * CONCEPT — Leaf's whole frame around the page, as the app draws it today (`App.tsx` Frame; Katerina, 29 Nov, point 7:
 * "exactly like in Leaf today"): the kit's AppShell in its inset manner; the top bar with the sidebar's fold, "Leaf",
 * the search field and its Ctrl+K, and the face's menu; the sidebar with Home, Leaf's own Initiatives section and
 * Leaf's own Teams tree (yours first, the rest under Other teams), the open page lit in its team. Leaf's real parts
 * with the story's teams, initiatives and pages handed in; nothing is read from the relay. Never merged.
 */
import { useState, type ReactNode } from 'react'
import { IconHome } from '@tabler/icons-react'
import type { ForeignObject } from '@estiva-app/interop'
import { AppShell, IdentityMenu, NavItem, Sidebar, type NavTreeGroup } from '@estiva-app/ui'
import { TeamsTree } from '../../folders/TeamsTree'
import { fileKey, rowOf } from '../../folders/tree'
import { TopicsSection } from '../../topics/TopicsSection'

/** A Leaf page of the story's teams, as the tree lists one. */
export function leafPage(author: string, d: string, title: string, folder: string): ForeignObject {
  return {
    kind: 30842,
    ref: `30842:${author}:${d}`,
    address: `30842:${author}:${d}`,
    folder,
    naddr: `naddr1${d.replace(/-/g, '')}`,
    meta: [],
    actions: [],
    slots: { title: { value: title } },
  } as unknown as ForeignObject
}

/** A team of the story: its id, its name, its pages. */
export interface StoryTeam {
  id: string
  name: string
  pages: ForeignObject[]
}

/** An initiative of the story, as the sidebar lists one: its address, its name, the pages it lists. */
export interface StoryInitiative {
  address: string
  title: string
  files: ForeignObject[]
}

/** The page open inside Leaf's frame: `open` is lit in its team, `yours` the teams you are in, `me` the face's name. */
export function LeafFrame({ teams, yours, initiatives, open, me, picture, children }: { teams: StoryTeam[]; yours: string[]; initiatives: StoryInitiative[]; open: ForeignObject; me: string; picture?: string; children: ReactNode }) {
  const [navOpen, setNavOpen] = useState(true)
  const home = teams.find((t) => t.pages.some((p) => p.ref === open.ref))?.id
  // Your team holding the page opens; the rest stay as they were, each folding at its name, as the app's tree.
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(() => new Set(home ? [home] : []))
  const groups: NavTreeGroup[] = teams.map((t) => ({
    id: t.id,
    title: t.name,
    open: unfolded.has(t.id),
    onOpenChange: (on) => setUnfolded((was) => (on ? new Set([...was, t.id]) : new Set([...was].filter((id) => id !== t.id)))),
    nodes: t.pages.map((p) => rowOf(p)),
    ...(t.pages.length ? {} : { message: 'Nothing in this yet.' }),
  }))
  return (
    <AppShell
      variant="inset"
      logo="Leaf"
      onSearch={() => undefined}
      searchPlaceholder="Search Leaf..."
      navOpen={navOpen}
      onNavOpenChange={setNavOpen}
      identity={<IdentityMenu me={{ name: me, ...(picture ? { picture } : {}) }} signedIn onSignOut={() => undefined} />}
      nav={
        <Sidebar>
          <NavItem href="/" label="Home" icon={<IconHome size={16} stroke={1.5} />} />
          <TopicsSection topics={initiatives} fileNow={(file) => file} />
          <TeamsTree groups={groups} yours={new Set(yours)} failed={false} selected={fileKey(open)} openTeam={home} onNewDocument={() => undefined} />
        </Sidebar>
      }
    >
      {children}
    </AppShell>
  )
}

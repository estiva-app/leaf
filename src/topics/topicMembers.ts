import { personOfFrom, placeFilters, placeListing, type Listed, type PersonOf, type Place } from '@estiva-app/conversation'
import { listFolders, type FolderSummary, type QueryFn, type ReadTopic } from '@estiva-app/interop'
import { foldersUnderWay, heldFolders, readFolders } from '../folders/workspace'
import { parseProfile, type SignedEvent } from '@estiva-app/protocol'
import { useCallback, useEffect, useState } from 'react'
import { queryAll, viewerPubkey } from '../relay/bridge'
import { fromCopy, useCopiedHere } from '../relay/copyReads'

const KIND_ROSTER = 39002
const ROSTER_COMMANDS: readonly number[] = [9000, 9001, 9021, 9022, 9007]
const KIND_FOLDER_STATE = 30890
const KIND_FOLDER_COMMAND = 1852
/** The viewer's private teams list, which `placeFilters` asks for too. */
const KIND_APP_DATA = 30078

type Filter = Record<string, unknown>

/** How long the people directory is kept, as Peek's pickers keep theirs. */
const DIRECTORY_MS = 60_000
let directory: { at: number; keys: string[]; ownerOf: PersonOf } | undefined

/**
 * Everyone with a published profile, kept for a minute: what an initiative's members are read by (ALO-19, ALL-8), only
 * the changes naming one of them. A failed read rejects, never answers "nobody": the count would hold only the viewer.
 * With it, whom each key stands for (the shared `personOfFrom`): an initiative an agent made lists its owner (THEJ-2),
 * and neither a person's agent nor a bot that is nobody's is ever listed or counted (NOA-7).
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-membership-change-names-the-person-it-is-about.md
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/an-agents-owner-is-a-member-of-the-files-their-agent-writes.md
 */
async function readDirectory(): Promise<People> {
  if (directory && Date.now() - directory.at < DIRECTORY_MS) return directory
  directory = { at: Date.now(), ...peopleOf(await queryAll([{ kinds: [0] }])) }
  return directory
}

type People = { keys: string[]; ownerOf: PersonOf }

function peopleOf(profiles: readonly SignedEvent[]): People {
  return {
    keys: [...new Set(profiles.map((event) => event.pubkey))],
    ownerOf: personOfFrom(newestEach(profiles).map((event) => {
      const { bot, owner } = parseProfile(event)
      return { pubkey: event.pubkey, ...(bot ? { bot: true } : {}), ...(owner ? { owner } : {}) }
    })),
  }
}

/** Each key's newest profile: an owner tag taken off a later profile is gone (§6.5). */
function newestEach(profiles: readonly SignedEvent[]): SignedEvent[] {
  const newest = new Map<string, SignedEvent>()
  for (const event of profiles) {
    const had = newest.get(event.pubkey)
    if (!had || event.created_at > had.created_at) newest.set(event.pubkey, event)
  }
  return [...newest.values()]
}

/** Test seam: forget the people directory, as a new page would. */
export function resetPeopleForTests(): void {
  directory = undefined
}

/**
 * Filters asking the same kinds by the same tags, as one: each tag's values together. It asks for more than each alone
 * (an author with another's `d`), so every topic takes back only what its own filters answer.
 */
function mergedFilters(filters: readonly Filter[]): Filter[] {
  const groups = new Map<string, Filter>()
  for (const filter of filters) {
    const shape = JSON.stringify([filter.kinds, Object.keys(filter).sort()])
    const into = groups.get(shape)
    if (!into) {
      groups.set(shape, { ...filter })
      continue
    }
    for (const [key, value] of Object.entries(filter)) {
      if (key !== 'kinds' && Array.isArray(value)) into[key] = [...new Set([...(into[key] as unknown[]), ...value])]
    }
  }
  return [...groups.values()]
}

/** Whether an event answers a filter by its kinds, authors and `#x` tags, as NIP-01 reads them: the only parts `placeFilters` uses. */
function answersFilter(event: SignedEvent, filter: Filter): boolean {
  return Object.entries(filter).every(([key, value]) => {
    const wanted = value as unknown[]
    if (key === 'kinds') return wanted.includes(event.kind)
    if (key === 'authors') return wanted.includes(event.pubkey)
    if (key.startsWith('#')) return event.tags.some((tag) => tag[0] === key.slice(1) && wanted.includes(tag[1]))
    return true
  })
}

/**
 * Who each initiative lists, by key, in the listing's order, for Explore initiatives' Members (TOPI-4, as Ship's
 * `readTopicMembers`): conversation's `placeListing`, the rule Peek's people list draws — who chose a level, was added or
 * made it, and its team's members. The keys, not only the count, so the members pill draws up to three faces beside the
 * number, as Peek's `topicMembersAsViewer` does (Katerina, 17 November: "the members and their avatars is known already").
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-place-lists-who-chose-a-level-and-its-teams-members.md
 *
 * One paged read for every topic asked: each topic's `placeFilters` without the viewer's private teams list (a topic's
 * listing never needs it), merged by shape. A failed read rejects: a failed read is not "nobody".
 */
export async function readTopicMembers(topics: readonly ReadTopic[]): Promise<Map<string, string[] | undefined>> {
  if (topics.length === 0) return new Map()
  const me = viewerPubkey()
  if (!me) throw new Error('Sign in to read who is in an initiative.')
  const { keys: people, ownerOf } = await readDirectory()
  const fronts = await frontsOf(topics.map((topic) => topic.folder))
  const asked = topics.map((topic) => {
    const place = topicPlaceOf(topic, fronts)
    try {
      const filters = (placeFilters(place, me, people) as Filter[]).filter((filter) => !(filter.kinds as number[]).includes(KIND_APP_DATA))
      return { topic, place, filters }
    } catch {
      // A topic whose team is no team id cannot be read for its people: it draws no count, and the others still do.
      return { topic, place, filters: undefined }
    }
  })
  const events = await queryAll(mergedFilters(asked.flatMap(({ filters }) => filters ?? [])))
  return new Map(
    asked.map(({ topic, place, filters }): [string, string[] | undefined] => {
      if (!filters) return [topic.address, undefined]
      const mine = events.filter((event) => filters.some((filter) => answersFilter(event, filter)))
      const roster = mine.filter((event) => event.kind === KIND_ROSTER || ROSTER_COMMANDS.includes(event.kind))
      const listing = mine.filter((event) => event.kind === KIND_FOLDER_STATE || event.kind === KIND_FOLDER_COMMAND)
      const own = mine.filter((event) => !roster.includes(event) && !listing.includes(event))
      return [topic.address, placeListing(place, { events: own, roster, listing, ownerOf }).map((listed) => listed.pubkey)]
    }),
  )
}

/**
 * Each private team's front, mapped to its team: the pairing the relay signs on the team's `kind:39000` (SPEC §3), from
 * the team list Leaf already holds, or the sidebar's, on its way as the page opens; read again only when that names
 * none of these topics' teams (a team made since). A failed read maps nothing, and an Everyone topic then reads as before.
 */
async function frontsOf(folders: readonly string[]): Promise<ReadonlyMap<string, string>> {
  const knows = (list: readonly FolderSummary[]) => folders.every((id) => list.some((folder) => folder.id === id || folder.front === id))
  if (!heldFolders()) await foldersUnderWay()
  const held = heldFolders()
  return frontsIn(held && knows(held) ? held : await readFolders().then(() => heldFolders() ?? [], () => [] as FolderSummary[]))
}

function frontsIn(listed: readonly FolderSummary[]): ReadonlyMap<string, string> {
  return new Map(listed.flatMap((folder) => (folder.private && folder.front ? [[folder.front, folder.id] as const] : [])))
}

/**
 * A topic as a place: its team, and for an Everyone topic stored on a private team's front, the front too, so the
 * team's members and followers are listed among its people, as Peek and Ship list them (PRI-13; Miky, 9 Dec 2026).
 */
function topicPlaceOf(topic: { address: string; folder: string }, fronts: ReadonlyMap<string, string>): Place {
  const team = fronts.get(topic.folder)
  return team ? { address: topic.address, team, front: topic.folder } : { address: topic.address, team: topic.folder }
}

/**
 * Who one initiative lists, for its page's members pill, and its own events (as Ship's `readTopicPlace`, TOPI-8): the
 * same `placeListing` Explore counts with, and the events an Add needs to follow a leave. A failed read rejects.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-place-lists-who-chose-a-level-and-its-teams-members.md
 */
export async function readTopicPlace(topic: { address: string; folder: string }): Promise<TopicPlace> {
  return placeRead(topic, await frontsOf([topic.folder]), await readDirectory(), queryAll)
}

/** {@link readTopicPlace} as the copy on this device has it, for the pill until the relay answers (LEAFO-5). */
async function readCopiedPlace(topic: { address: string; folder: string }): Promise<TopicPlace> {
  const [teams, profiles] = await Promise.all([listFolders(fromCopy.query), fromCopy.queryAll([{ kinds: [0] }])])
  return placeRead(topic, frontsIn(teams), peopleOf(profiles), fromCopy.queryAll)
}

type TopicPlace = { listed: Listed[]; events: SignedEvent[] }

async function placeRead(topic: { address: string; folder: string }, fronts: ReadonlyMap<string, string>, { keys: people, ownerOf }: People, read: QueryFn): Promise<TopicPlace> {
  const me = viewerPubkey()
  if (!me) throw new Error('Sign in to read who is in an initiative.')
  const place = topicPlaceOf(topic, fronts)
  const filters = (placeFilters(place, me, people) as Filter[]).filter((filter) => !(filter.kinds as number[]).includes(KIND_APP_DATA))
  const events = await read(filters)
  const roster = events.filter((event) => event.kind === KIND_ROSTER || ROSTER_COMMANDS.includes(event.kind))
  const listing = events.filter((event) => event.kind === KIND_FOLDER_STATE || event.kind === KIND_FOLDER_COMMAND)
  const own = events.filter((event) => !roster.includes(event) && !listing.includes(event))
  return { listed: placeListing(place, { events: own, roster, listing, ownerOf }), events: own }
}

/**
 * One initiative's place, read when its page opens and again after a Join, Leave or Add (as Ship's `useTopicPlace`):
 * `undefined` until read, and while a read fails — the pill then draws nothing rather than a wrong count. `kept` is the
 * copy's until `place` is read: for drawing only.
 */
export function useTopicPlace(topic: { address: string; folder: string } | undefined): {
  place: TopicPlace | undefined
  kept: TopicPlace | undefined
  reload: () => Promise<void>
} {
  const [answer, setAnswer] = useState<{ key: string; value: TopicPlace }>()
  const address = topic?.address
  const folder = topic?.folder
  const key = address && folder ? `${address} ${folder}` : ''
  useEffect(() => {
    if (!address || !folder) return
    let live = true
    readTopicPlace({ address, folder }).then(
      (value) => {
        if (live) setAnswer({ key: `${address} ${folder}`, value })
      },
      (error: unknown) => console.warn('[topics] members:', error),
    )
    return () => {
      live = false
    }
  }, [address, folder])
  // After a Join, Leave or Add: read again and resolve once the answer is drawn, so the pill is right before the caller goes on.
  const reload = useCallback(async () => {
    if (!address || !folder) return
    try {
      const value = await readTopicPlace({ address, folder })
      setAnswer({ key: `${address} ${folder}`, value })
    } catch (error) {
      console.warn('[topics] members:', error)
    }
  }, [address, folder])
  const place = answer?.key === key ? answer.value : undefined
  const kept = useCopiedHere(topic && !place ? key : undefined, () => readCopiedPlace(topic!))
  return { place, kept: place ? undefined : kept, reload }
}

import { useEffect, useMemo, useState } from 'react'
import { KIND_MEMBERSHIP_LIST, mentionablePeople, namedProfilesOf, ownersOf, personOfFrom, rosterOf, type NamedProfile, type OwnerOf, type PersonOf } from '@estiva-app/conversation'
import { Avatar, type AgentOf } from '@estiva-app/ui'
import type { MentionPerson } from '@estiva-app/ui/editor'
import type { SignedEvent } from '@estiva-app/protocol'
import { query, viewerPubkey } from '../relay/bridge'
import { copied, fromCopy, useCopied } from '../relay/copyReads'

/**
 * Who `@` and `!@` offer in a comment: the workspace's people, by the rule
 * Peek and Ship use too (`mentionablePeople`, PEEKM-6) — the relay's roster
 * (NIP-43's `kind:13534`) narrowed to the keys with a named profile, agents
 * included, never the viewer, by name. Leaf reads the two itself; the package
 * maps them.
 */

/** One of the workspace's people as Leaf draws them: a name, a picture when they have one, and `bot` for an agent, whose face is the robot. */
export interface DirectoryPerson {
  displayName: string
  picture?: string
  /** NIP-24's `bot`: an agent's profile. */
  bot?: true
}

/**
 * Whom a card's owner picker offers (a lead, an assignee), as Peek's and
 * Ship's cards have their workspace's people: the named profiles on the
 * roster, the viewer included, since taking it yourself is a choice.
 */
export function directoryOf(profiles: ReadonlyMap<string, NamedProfile>, members: ReadonlySet<string> | null): Record<string, DirectoryPerson> {
  return Object.fromEntries(
    [...profiles.values()]
      .filter((p) => !members || members.has(p.pubkey))
      .map((p) => [p.pubkey, { displayName: p.name, ...(p.picture ? { picture: p.picture } : {}), ...(p.bot ? { bot: true as const } : {}) }]),
  )
}

interface Known {
  offered: NamedProfile[]
  profiles: ReadonlyMap<string, NamedProfile>
  members: ReadonlySet<string> | null
}

// The last answer, offered at once by the next page while its own read is out.
let known: Known = { offered: [], profiles: new Map(), members: null }

/** A person's name from the last answer: what a draft's `@` chips are drawn with as it opens. */
export function knownName(pubkey: string): string | undefined {
  return known.profiles.get(pubkey)?.name
}

// The read out now: the page's text and its comments column open together, and ask once between them.
let reading: Promise<void> | null = null

/** What the read of every profile and the roster says of the workspace's people. */
function knownFrom(events: SignedEvent[], members: ReadonlySet<string> | null): Known {
  const profiles = namedProfilesOf(events)
  return { offered: mentionablePeople(profiles.values(), members, viewerPubkey()), profiles, members }
}

const EVERY_PROFILE = { kinds: [0], limit: 500 }
const ROSTER = { kinds: [KIND_MEMBERSHIP_LIST], limit: 1 }

/** The same people as the copy on this device has them, for names and faces drawn before the relay answers (LEAFO-5). */
const copiedPeople = copied(async () => knownFrom(await fromCopy.query([EVERY_PROFILE]), rosterOf(await fromCopy.query([ROSTER]))))

/** Read the roster and every profile into `known`, or join the read already out. */
function readPeople(): Promise<void> {
  reading ??= Promise.all([query([EVERY_PROFILE]), query([ROSTER]).then(rosterOf, () => null)])
    .then(([events, members]) => {
      known = knownFrom(events, members)
    })
    .finally(() => {
      reading = null
    })
  return reading
}

/**
 * Who each agent works for, from the page's one read of every profile (the one its comments column makes, joined
 * when it is out; the last answer when there is one): a file an agent wrote has its owner in it from the start, for
 * whoever opens it (SPEC §11.8, THEJ-2).
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/an-agents-owner-is-a-member-of-the-files-their-agent-writes.md
 */
export async function agentOwners(): Promise<OwnerOf> {
  if (known.profiles.size === 0 || reading) await readPeople()
  return ownersOf(known.profiles.values())
}

/**
 * Whom each key stands for, from the same read — Leaf's one answer to "is this key a person's agent, and whose?", the
 * shared `personOfFrom` Peek and Ship ask too: a person stands for themselves, a person's agent for its person, and an
 * agent whose profile names nobody (a service's bot) for nobody (`null`). Every member list folds and draws by it, so
 * none holds an agent (NOA-7).
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-persons-agent-is-with-them-wherever-they-are-and-is-never-a-member-beside-them.md
 */
export async function standingOf(): Promise<PersonOf> {
  if (known.profiles.size === 0 || reading) await readPeople()
  return personOfFrom(known.profiles.values())
}

/**
 * The people `@` offers, as the box's list draws them, and the name of anyone
 * with a profile. Read once each time a page's column opens — the roster and
 * every profile, as Peek asks for them — so someone who joined since shows up
 * on the next page. The roster is its own read: a relay that will not give it
 * leaves every profile offered rather than nobody.
 */
export function useMentionPeople(): { people: MentionPerson[]; nameOf: (pubkey: string) => string | undefined } {
  const found = usePeople()
  return useMemo(
    () => ({
      people: found.offered.map((p) => ({ id: p.pubkey, name: p.name, pubkey: p.pubkey, avatar: <Avatar size={32} src={p.picture} bot={p.bot} name={p.name} /> })),
      nameOf: (pubkey: string) => found.profiles.get(pubkey)?.name,
    }),
    [found],
  )
}

/** Every person and agent this page's read of the profiles names, by key. */
export function useProfiles(): ReadonlyMap<string, NamedProfile> {
  return usePeople().profiles
}

/** Who each agent works for, from the page's read of every profile: `undefined` for a person, the owner for an agent. */
export function useAgentOwners(): OwnerOf {
  const found = usePeople()
  return useMemo(() => ownersOf(found.profiles.values()), [found])
}

/** {@link standingOf} from this page's read of every profile: a key not read yet stands for itself. */
export function useStanding(): PersonOf {
  const found = usePeople()
  return useMemo(() => personOfFrom(found.profiles.values()), [found])
}

/** Who a key's work is drawn as, when it is a person's agent: the person, with the agent on the mark. */
export interface ShownAs {
  name: string
  picture?: string
  agent: AgentOf
  /** The person's key, as the agent's profile names its owner: "you" when it is the viewer's. */
  person: string
}

/**
 * A person's agent drawn as its person, from the profiles one read gave: the owner its profile names by a verified
 * NIP-OA tag (SPEC §6.5), so no agent wears someone else's face. `undefined` for anyone who is not a person's agent,
 * who keeps today's look. Until the person's profile is read, the agent's own name with the mark, never a blank face.
 * As Peek's `authorShown` and Ship's `authorOf` draw it.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-persons-agent-is-with-them-wherever-they-are-and-is-never-a-member-beside-them.md
 */
export function shownAsOf(profiles: ReadonlyMap<string, NamedProfile>): (pubkey: string | undefined) => ShownAs | undefined {
  return (pubkey) => {
    const profile = pubkey ? profiles.get(pubkey) : undefined
    if (!profile?.owner) return undefined
    const agent: AgentOf = { name: profile.name }
    const person = profiles.get(profile.owner)
    if (!person) return { name: agent.name, agent, person: profile.owner }
    return { name: person.name, ...(person.picture ? { picture: person.picture } : {}), agent, person: profile.owner }
  }
}

/** {@link shownAsOf} from this page's read of every profile. */
export function useShownAs(): (pubkey: string | undefined) => ShownAs | undefined {
  const found = usePeople()
  return useMemo(() => shownAsOf(found.profiles), [found])
}

/** The workspace's people for a card's owner picker, read as `@` reads them. */
export function useDirectory(): Record<string, DirectoryPerson> {
  const found = usePeople()
  return useMemo(() => directoryOf(found.profiles, found.members), [found])
}

/** The last answer at once, or the copy's when there is none, then this page's own read of the roster and every profile. */
function usePeople(): Known {
  const [found, setFound] = useState<Known>(known)
  useEffect(() => {
    let live = true
    readPeople()
      .then(() => {
        if (live) setFound(known)
      })
      // A refused read keeps the last answer; the next page asks again.
      .catch(() => {})
    return () => {
      live = false
    }
  }, [])
  const none = found.profiles.size === 0
  const copy = useCopied(copiedPeople, none)
  return none && copy ? copy : found
}

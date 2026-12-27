import { readTopics, readYourTopics, type ForeignObject, type QueryFn, type ReadTopic } from '@estiva-app/interop'
import { NotInCopy } from '@estiva-app/platform'
import { KIND } from '@estiva-app/protocol'
import { withTopicTeams } from '../document/fileTopics'
import { copiedTree } from '../folders/copiedTree'
import { findArchivedAt, findFileAt } from '../folders/tree'
import { viewerPubkey } from '../relay/bridge'
import { copied, eventsHeld, fromCopy, listedFromCopy, pageDrawn, plaintextHeld, timesHeld } from '../relay/copyReads'
import { readSidebarTopics, TOPICS_SHOWN, type SidebarTopic } from './sidebarTopics'
import { readTopicFiles, topicOfD, type ListedFiles } from './topicFiles'

/** Who is signed in; nothing is read from the copy without one. */
function me(): string {
  const viewer = viewerPubkey()
  if (!viewer) throw new NotInCopy([])
  return viewer
}

/** A change to a file (SPEC §6.2): here, one that moved it in. */
const CHANGE = 1851
/** What only the order of initiatives is read from: messages on their files, and files moved into them. */
const ORDERING = new Set<number>([KIND.COMMENT, KIND.STREAM_MESSAGE, CHANGE])

/**
 * The copy's answers for ordering initiatives by what happened last in them ({@link ORDERING}): what it holds, whether or
 * not the relay was asked about this same list of files, which grows with every file listed. One not held leaves an
 * initiative lower for a moment, never the section empty. The same for when their files last changed.
 */
const orderingQuery: QueryFn = async (filters) => {
  const forOrder = (filter: Record<string, unknown>) =>
    (Array.isArray(filter['#A']) || Array.isArray(filter['#O'])) && Array.isArray(filter.kinds) && filter.kinds.every((kind) => ORDERING.has(kind as number))
  const ordering = filters.filter(forOrder)
  const rest = filters.filter((filter) => !forOrder(filter))
  const [held, asked] = await Promise.all([ordering.length ? eventsHeld(ordering) : [], rest.length ? fromCopy.query(rest) : []])
  return [...held, ...asked]
}
orderingQuery.times = timesHeld

/** A file as the copied tree holds it, archived ones too; none when the copy has no tree. */
async function inCopiedTree(): Promise<(address: string) => ForeignObject | null> {
  const tree = await copiedTree.read().catch(() => null)
  return (address) => (tree ? (findFileAt(tree.folders, tree.children, address)?.file ?? findArchivedAt(tree.folders, address)) : null)
}

/**
 * The sidebar's five as the copy has them, read once per page load. Not drawn when the mute list's words are not in the
 * copy: a muted topic would show, then go. After the page a person opened, as the tree is.
 */
export const copiedSidebarTopics = copied(async (): Promise<SidebarTopic[]> => {
  await pageDrawn()
  let sealed = false
  const decrypt = (ciphertext: string): Promise<string | undefined> => {
    try {
      return Promise.resolve(plaintextHeld(ciphertext))
    } catch {
      sealed = true
      return Promise.resolve(undefined)
    }
  }
  const read = withTopicTeams(await readYourTopics(orderingQuery, me(), { cache: fromCopy.manifests, decrypt, spaces: true, times: timesHeld }))
  if (sealed) throw new NotInCopy([])
  const five = read.topics.filter((topic) => !topic.space).slice(0, TOPICS_SHOWN)
  return readSidebarTopics(five, await inCopiedTree(), undefined, listedFromCopy)
})

/** One topic and what it lists, as the copy has them, for its page; throws when the copy cannot give the whole of it. */
export async function readCopiedTopic(d: string): Promise<{ topic: ReadTopic; files: ListedFiles }> {
  const topic = topicOfD(withTopicTeams(await readTopics(fromCopy.queryAll, me(), { cache: fromCopy.manifests })), d)
  if (!topic) throw new NotInCopy([])
  return { topic, files: await readTopicFiles(topic, await inCopiedTree(), undefined, listedFromCopy) }
}

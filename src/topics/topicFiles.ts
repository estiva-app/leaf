import { isArchived, type FileLook, type ForeignObject, type ReadTopic, type TopicsRead } from '@estiva-app/interop'
import { dOf } from '../route'
import { listedThatLeafOpens, readListedFiles, type FileSource, type ListedHere } from './sidebarTopics'

/** What a topic's page lists: the files Leaf opens, the archived ones apart, and the look chosen for each. */
export interface ListedFiles {
  live: ForeignObject[]
  archived: ForeignObject[]
  looks: ReadonlyMap<string, FileLook>
}

/** The one topic a `d` names in the read; none when two authors hold it, as a link names only one. */
export function topicOfD(read: TopicsRead, d: string): ReadTopic | undefined {
  const held = read.topics.filter((topic) => dOf(topic.address) === d)
  return held.length === 1 ? held[0] : undefined
}

/** What `topic` lists that Leaf opens, in the topic's one order: the tree's copy of a file when it holds one, the rest read. */
export async function readTopicFiles(topic: ReadTopic, inTree: (address: string) => ForeignObject | null, listedHere?: ListedHere, from?: FileSource): Promise<ListedFiles> {
  const addresses = listedThatLeafOpens(topic, listedHere)
  const fileAt = await readListedFiles(addresses, inTree, from)
  const all = addresses.flatMap((address) => fileAt(address) ?? [])
  const looks = new Map(topic.listed.flatMap((entry) => (entry.address && entry.look ? [[entry.address, entry.look] as const] : [])))
  return { live: all.filter((file) => !isArchived(file)), archived: all.filter(isArchived), looks }
}

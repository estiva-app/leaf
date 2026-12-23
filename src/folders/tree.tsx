import { ARTIFACT_TYPE, nestingOf, type FileLinkWords, type ForeignObject } from '@estiva-app/interop'
import { linkWords } from '../linkWords'
import { sharesText } from '../document/writable'
import { KIND } from '@estiva-app/protocol'
import { Chip, KindIcon, thingKindOf, type NavTreeGroup, type NavTreeNode } from '@estiva-app/ui'
import { dOf, pagePath } from '../route'
import type { Workspace, WorkspaceFolder } from './useWorkspace'
import { PrivateTeamLock } from './PrivateTeamLock'

/** What a team whose list is empty says. */
export const NOTHING_IN_IT = 'Nothing in this yet.'

/** What a file is called on screen: its title, or what a file with none is. */
export function titleOf(file: ForeignObject): string {
  return file.slots.title?.value?.trim() || 'Untitled'
}

/**
 * What kind of thing a file is, as a label: "Issue", "Project". Another app's
 * file is labelled by its type, and the app's name appears only in "Open in X"
 * (PRO-24, Miky 2 October).
 */
export function typeOf(file: ForeignObject): string {
  const noun = file.noun ?? thingKindOf(file.kind)
  return noun.charAt(0).toUpperCase() + noun.slice(1)
}

/** A document is Leaf's own file: `kind:30842`, the type Leaf owns through its manifest, drawn as a page. */
export function isDocument(file: ForeignObject): boolean {
  return file.kind === KIND.DOCUMENT
}

/**
 * Whether the tree lists a file: one Leaf writes the text of — its pages, and any file whose own app shares its text,
 * such as a Ship project or issue. A Peek topic has no text, so it is not listed (LTX-2), and a page filed under one
 * draws at its Folder's top level, its `parent` left as written.
 *
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-card-changes-what-a-files-app-shares.md
 */
export function isListed(file: ForeignObject): boolean {
  return !file.unreachable && (sharesText(file) || isArtifact(file) || !!file.unclaimed)
}

/**
 * An Artifact: a page an AI made, kept with its own look (TYPES.md `osnova.artifact`). No app owns it; Leaf, the app
 * that draws every file's text, draws its whole page and lists it beside the documents.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/an-artifact-is-shared-like-a-signal-and-the-document-app-draws-the-whole-page.md
 */
export function isArtifact(file: ForeignObject): boolean {
  return file.kind === KIND_NAMED_FILE && file.namedType === ARTIFACT_TYPE
}
const KIND_NAMED_FILE = 30852

/** The id the tree selects a file by, and finds it again by. */
export function fileKey(file: ForeignObject): string {
  return file.naddr ?? file.ref
}

/** What the tree needs besides the listings: the rows read on opening, and how to ask for them. */
export type Expansion = Pick<Workspace, 'children' | 'opened' | 'setOpen' | 'setFolderOpen'>

/** A file's row as every sidebar list draws it: its title, its link, its kind's icon and, for another app's file, its type. */
export function rowOf(file: ForeignObject, words: FileLinkWords = linkWords()): NavTreeNode {
  return {
    id: fileKey(file),
    label: titleOf(file),
    href: pagePath({ ...file, title: file.slots.title?.value }, words),
    icon: <KindIcon kind={isDocument(file) ? 'file' : thingKindOf(file.kind, file.namedType)} />,
    // An Artifact's spark already says what it is, beside the documents (the approved prototype's list).
    hint: isDocument(file) || isArtifact(file) ? undefined : <Chip type="neutral" label={typeOf(file)} />,
  }
}

function nodeOf(file: ForeignObject, nestedUnder: (f: ForeignObject) => ForeignObject[], expansion: Expansion, words: FileLinkWords): NavTreeNode {
  const node = rowOf(file, words)
  const nested = nestedUnder(file).map((c) => nodeOf(c, nestedUnder, expansion, words))
  // A file whose app lists its own children — a project its issues — reads them when the row opens,
  // and draws them after anything filed under it in the Folder. A page's children are pages filed in
  // its Folder, already nested above, so it opens only when there are some, and reads nothing (LFB-4).
  if (isDocument(file) && nested.length)
    return { ...node, children: nested, open: expansion.opened.has(file.ref), onOpenChange: (open) => expansion.setFolderOpen(file.ref, open) }
  if (!file.listsChildren || isDocument(file)) return nested.length ? { ...node, children: nested } : node
  const read = expansion.children[file.ref]
  const listed = Array.isArray(read) ? read.filter(isListed).map((c) => nodeOf(c, () => [], expansion, words)) : undefined
  return {
    ...node,
    hasChildren: true,
    open: expansion.opened.has(file.ref),
    onOpenChange: (open) => expansion.setOpen(file, open),
    children: listed ? [...nested, ...listed] : read === null ? null : undefined,
    childrenMessage:
      read === 'retrying'
        ? 'This could not be read. Trying again.'
        : read === 'failed'
          ? 'This could not be read. Close it and open it again to retry.'
          : listed?.length === 0 && nested.length === 0 ? 'Nothing in this yet.' : undefined,
  }
}

/**
 * The tree's groups: a Folder each, with the files it lists nested as Peek nests them.
 * A file the viewer cannot read is not drawn at all — the row would disclose it.
 */
export function groupsOf(folders: WorkspaceFolder[] | null, expansion: Expansion, words: FileLinkWords = linkWords()): NavTreeGroup[] | null {
  if (!folders) return null
  return folders.map(({ folder, contents, failed, retrying }) => {
    // Filtered before nesting, so a page whose parent is not listed is one of the Folder's roots.
    const readable = contents?.files.filter(isListed) ?? null
    const nesting = readable ? nestingOf(readable) : null
    return {
      id: folder.id,
      title: folder.name ?? folder.id,
      open: expansion.opened.has(folder.id),
      onOpenChange: (open) => expansion.setFolderOpen(folder.id, open),
      nodes: nesting ? nesting.roots.map((f) => nodeOf(f, nesting.childrenOf, expansion, words)) : failed ? [] : null,
      // Said in the rows' place, so a Folder that kept its files through a busy re-read (APP-9) shows them, not this.
      message: !nesting && failed ? (retrying ? 'This could not be read. Trying again.' : 'This could not be read. Reload to try again.') : readable?.length === 0 ? NOTHING_IN_IT : undefined,
      // A private team wears the lock, saying what it means, as in Peek and Ship (PRI-5); an open one draws no icon, as before.
      ...(folder.private ? { icon: <PrivateTeamLock /> } : {}),
    }
  })
}

/** Find a file anywhere in the workspace by its key: in a Folder's listing, or among the rows read under one. */
export function findFile(
  folders: WorkspaceFolder[] | null,
  children: Workspace['children'],
  key: string,
): { file: ForeignObject; folder: WorkspaceFolder } | null {
  for (const folder of folders ?? []) {
    const file = filesIn(folder, children).find((f) => fileKey(f) === key && !f.unreachable)
    if (file) return { file, folder }
  }
  return null
}

/** Find a file anywhere in the workspace by its address, `<kind>:<pubkey>:<d>`: what another app's path names. */
export function findFileAt(
  folders: WorkspaceFolder[] | null,
  children: Workspace['children'],
  address: string,
): { file: ForeignObject; folder: WorkspaceFolder } | null {
  for (const folder of folders ?? []) {
    const file = filesIn(folder, children).find((f) => f.address === address && !f.unreachable)
    if (file) return { file, folder }
  }
  return null
}

/** A file a Folder lists that the tree read archived and does not draw, by its address. */
export function findArchivedAt(folders: WorkspaceFolder[] | null, address: string): ForeignObject | null {
  for (const folder of folders ?? []) {
    const file = folder.archived?.find((f) => f.address === address)
    if (file) return file
  }
  return null
}

/** A Folder's files: its listing, then the rows read under them. */
function filesIn(folder: WorkspaceFolder, children: Workspace['children']): ForeignObject[] {
  const listed = folder.contents?.files ?? []
  const under = listed.flatMap((f) => {
    const read = children[f.ref]
    return Array.isArray(read) ? read : []
  })
  return [...listed, ...under]
}

/**
 * Find a document by its `d`, the identity its `/document/<slug>-<d>` link
 * carries. The link names no author, so it is read by SPEC §7.7's one-author
 * rule: a `d` two authors hold names nothing, rather than whichever was read
 * first — the same link is a raw URL in every other app then.
 */
export function findDocument(
  folders: WorkspaceFolder[] | null,
  children: Workspace['children'],
  d: string,
): { file: ForeignObject; folder: WorkspaceFolder } | null {
  let found: { file: ForeignObject; folder: WorkspaceFolder } | null = null
  for (const folder of folders ?? []) {
    for (const file of filesIn(folder, children)) {
      if (!isDocument(file) || file.unreachable || !file.address || dOf(file.address) !== d) continue
      if (found && found.file.address !== file.address) return null
      found ??= { file, folder }
    }
  }
  return found
}

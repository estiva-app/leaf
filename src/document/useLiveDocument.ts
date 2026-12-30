import { useCallback, useEffect, useRef, useState } from 'react'
import { ARCHIVED_FIELD, type ForeignObject } from '@estiva-app/interop'
import { relayClient } from '../relay/client'
import { useReadOnAppsChanged } from '../relay/followApps'
import { viewerPubkey } from '../relay/bridge'
import { isFileKind } from '../relay/fileReads'
import { CHANGE, archiveFolderOf, nameOf, onMerged, readDocument } from './save'

/** Who saved the document's text last, when it was not you: the name in "<name> saved a newer version". */
export type ChangedBy = { pubkey: string; name: string | null }

/**
 * The open document, kept current: someone else's save arrives on the tab's
 * one connection (a `1851` naming this document, in its Folder) and the
 * document is read again on its own, so their text is on the page without a
 * reload. Your own save arrives the same way; the editor tells the two apart.
 */
export function useLiveDocument(opened: ForeignObject): { file: ForeignObject; changedBy: ChangedBy | null; merges: boolean } {
  const [read, setRead] = useState<{ file: ForeignObject } | null>(null)
  const [changedBy, setChangedBy] = useState<ChangedBy | null>(null)
  const seen = useRef(new Set<string>())
  // Reads land in the order they were asked: one from before a change never replaces the one made after it.
  const reads = useRef({ asked: 0, landed: 0 })
  const readInOrder = useCallback(async (of: string) => {
    const mine = ++reads.current.asked
    const file = await readDocument(of)
    if (mine < reads.current.landed) return null
    reads.current.landed = mine
    return file
  }, [])
  const { address, folder, naddr } = opened
  // A file of the relay's file kinds merges a save onto a newer one and asks for a block both changed (ALO-6).
  const merges = isFileKind(address)

  useEffect(() => {
    const client = relayClient()
    if (!client || !address || !folder || !naddr) return
    let live = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const me = viewerPubkey()
    // Several changes in a burst — a title and a body saved together — are one read.
    const reread = () => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        void readInOrder(naddr)
          .catch(keepShown)
          .then((file) => {
            if (live && file) setRead({ file })
          })
      }, 250)
    }
    // The tree read this document when Leaf opened, maybe long ago: read it fresh now, so a save made since is not written over.
    void readInOrder(naddr)
      .catch(keepShown)
      .then((file) => {
        if (live && file) setRead((was) => was ?? { file })
      })
    const watch = client.watchFolders(
      [folder],
      (_folder, event) => {
        if (!event || event.kind !== CHANGE || seen.current.has(event.id)) return
        // A file above this one archived or unarchived — its project, the page it sits under — changes whether this one
        // is read-only (PEEKM-8), so any archive in the Folder is read again; there are few.
        const archives = event.tags.some((t) => t[0] === 'field' && t[1] === ARCHIVED_FIELD)
        if (!archives && !event.tags.some((t) => t[0] === 'a' && t[1] === address)) return
        seen.current.add(event.id)
        if (event.pubkey !== me && event.tags.some((t) => t[0] === 'field' && t[1] === 'description')) {
          const pubkey = event.pubkey
          setChangedBy({ pubkey, name: null })
          void nameOf(pubkey).then((name) => {
            if (live) setChangedBy((by) => (by?.pubkey === pubkey ? { pubkey, name } : by))
          })
        }
        reread()
      },
      // Only what is saved from now: what came before is in the document as it was read.
      { kinds: [CHANGE], since: Math.floor(Date.now() / 1000) },
    )
    // A save of mine merged onto someone's: read the merged text, which no live event may bring.
    const unmerged = onMerged((saved) => {
      if (saved === address) reread()
    })
    return () => {
      live = false
      clearTimeout(timer)
      watch.stop()
      unmerged()
    }
  }, [address, folder, naddr, readInOrder])

  // An app changed (ANE-4): its fields, their choices and who opens it are drawn as they are now.
  useReadOnAppsChanged(
    useCallback(async () => {
      const file = naddr ? await readInOrder(naddr) : null
      if (file) setRead({ file })
    }, [naddr, readInOrder]),
  )

  // Archived with a file above it whose archive is written in another Folder — an issue's project — the unarchive
  // arrives there, so that Folder is heard too while it lasts (PEEKM-8).
  const file = read?.file ?? opened
  const above = file.archived?.with
  const [aboveFolder, setAboveFolder] = useState<{ of: string; folder?: string } | null>(null)
  useEffect(() => {
    if (!above) return
    let live = true
    void archiveFolderOf(above).then((found) => {
      if (live) setAboveFolder({ of: above, folder: found })
    })
    return () => {
      live = false
    }
  }, [above])
  const watched = above && aboveFolder?.of === above ? aboveFolder.folder : undefined
  useEffect(() => {
    const client = relayClient()
    if (!client || !watched || watched === folder || !naddr) return
    let live = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const watch = client.watchFolders(
      [watched],
      (_folder, event) => {
        if (!event || event.kind !== CHANGE || !event.tags.some((t) => t[0] === 'field' && t[1] === ARCHIVED_FIELD)) return
        if (!event.tags.some((t) => t[0] === 'a' && t[1] === above)) return
        // An archive and an unarchive in a burst are one read, of where they ended.
        clearTimeout(timer)
        timer = setTimeout(() => {
          void readInOrder(naddr)
            .catch(keepShown)
            .then((found) => {
              if (live && found) setRead({ file: found })
            })
        }, 250)
      },
      { kinds: [CHANGE], since: Math.floor(Date.now() / 1000) },
    )
    return () => {
      live = false
      clearTimeout(timer)
      watch.stop()
    }
  }, [watched, above, folder, naddr, readInOrder])

  // The page is keyed by the document's address, so a read here is always this document's.
  return { file, changedBy, merges }
}

/**
 * A read again that fails keeps the document as the page shows it: the bridge has already heard the failure for the
 * report, and a page that is open says nothing new. It escaped unhandled before (LEAF-G, 26 Nov: a laptop waking).
 */
const keepShown = (): null => null

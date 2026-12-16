import { useCallback, useEffect, useMemo, useState, type ReactElement, type ReactNode } from 'react'
import type { ForeignObject } from '@estiva-app/interop'
import { NameWithAgent, ToolbarButton, useShortcut } from '@estiva-app/ui'
import { IconPointer } from '@tabler/icons-react'
import { useThreads } from '../../comments/useThreads'
import { HighlightPanel } from '../../document/HighlightPanel'
import type { HighlightWord, PageHighlight } from '../../document/pageHighlights'
import { whenOf } from '../../home/recent'
import { viewerPubkey } from '../../relay/bridge'
import { ArtifactBody, placeOnPage, type ArtifactPlace, type ArtifactSelection } from './ArtifactBody'

/** Concept (CLAUD-1): what a story hands FilePage to draw a file as an Artifact. */
export interface ArtifactConcept {
  /** The stored page. */
  html: string
  /** Its marks as Leaf reads them: Claude's, from the save, and any made by hand. */
  signals: PageHighlight[]
  /** Who Claude saved it for, and Claude's own name: the bar's "Saved … by Ana Duarte ✦". */
  savedFor: string
  agentName: string
  /** When the last version was saved, in unix seconds. */
  savedAt: number
  scheme?: 'light' | 'dark'
  tint?: boolean
  /** The address of a mark opened beside the page from the start. */
  openSignal?: string
  /** How a mark or comment on a part says which part (Miky, 16 Dec, to compare): A linked on hover, B pinned on the part. */
  markers?: 'hover' | 'pins'
}

/**
 * An Artifact in Leaf's page frame (concept): the bar's line, the page drawn with its marks, a mark opened beside it in
 * the comments' place, Mark as… by hand, and where each comment is. Marks are kept here, as the relay would keep them.
 */
export function useArtifactPage(
  artifact: ArtifactConcept | undefined,
  file: ForeignObject,
  onComment: (selection: ArtifactSelection) => void,
): { time?: { label: ReactElement; exact: string }; tools?: ReactNode; body?: ReactNode; panel?: ReactNode; close?: () => void; placeOf?: (anchor: { blocks: readonly string[]; quote?: { start: string } }) => ArtifactPlace | null; onHoverAnchor?: (anchor: { blocks: readonly string[] } | null) => void; litThread?: string | null } {
  const [signals, setSignals] = useState<PageHighlight[]>(() => artifact?.signals ?? [])
  const [now] = useState(Date.now)
  // Point mode (Miky, 16 Dec: "Try 3"): the bar's button; Esc or a pick leaves it.
  const [pointing, setPointing] = useState(false)
  useShortcut('Escape', () => setPointing(false), pointing)
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set(artifact?.openSignal ? [artifact.openSignal] : []))
  const [open, setOpen] = useState<string | null>(artifact?.openSignal ?? null)
  const [root, setRoot] = useState<ShadowRoot | null>(null)
  const { threads } = useThreads(artifact ? { address: file.address, folder: file.folder } : {})
  const me = viewerPubkey()
  const agents = useMemo(() => new Set((artifact?.signals ?? []).map((s) => s.author)), [artifact])
  // An agent's mark is faint until someone opens it, as on a Leaf document.
  const unopened = useMemo(() => new Set(signals.filter((s) => agents.has(s.author) && !opened.has(s.address)).map((s) => s.address)), [signals, agents, opened])
  const onPage = useMemo(() => (threads ?? []).filter((t) => t.blocks && !t.resolved), [threads])
  const passages = useMemo(() => onPage.map((t) => ({ blocks: t.blocks!, ...(t.quote ? { quote: t.quote } : {}) })), [onPage])
  // A: the side's hover outlines a part on the page; the page's hover lights a comment in the side.
  const [lit, setLit] = useState<{ blocks: string[] } | null>(null)
  const [litThread, setLitThread] = useState<string | null>(null)
  const onHoverComment = useCallback((i: number | null) => setLitThread(i === null ? null : (onPage[i]?.id ?? null)), [onPage])
  const placeOf = useCallback((anchor: { blocks: readonly string[]; quote?: { start: string } }) => placeOnPage(root, anchor), [root])

  const show = useCallback((s: PageHighlight) => {
    setOpen(s.address)
    setOpened((was) => new Set([...was, s.address]))
  }, [])
  const markAs = useCallback(
    (selection: ArtifactSelection, word: HighlightWord | null) => {
      const address = `30852:${me ?? 'me'}:hand-${Date.now()}`
      const title = (selection.quote?.start ?? selection.label ?? '').slice(0, 80) || 'Signal'
      setSignals((was) => [
        ...was,
        { address, title, word, passages: [{ blocks: selection.blocks, pin: 'e'.repeat(64), ...(selection.quote ? { quote: selection.quote } : {}) }], author: me ?? '', createdAt: Math.floor(Date.now() / 1000), prevs: { title: '', word: '', deleted: '' } },
      ])
      setOpen(address)
      setOpened((was) => new Set([...was, address]))
    },
    [me],
  )
  // A mark opened beside the page brings its words into view, as on a Leaf document.
  const openBlock = signals.find((s) => s.address === open)?.passages.find((p) => !('comment' in p))
  const firstBlock = openBlock && 'blocks' in openBlock ? openBlock.blocks[0] : undefined
  useEffect(() => {
    if (root && firstBlock) root.querySelector(`[data-block="${CSS.escape(firstBlock)}"]`)?.scrollIntoView({ block: 'center' })
  }, [root, firstBlock])
  if (!artifact) return {}

  const shown = signals.find((s) => s.address === open) ?? null
  const change = (address: string, patch: Partial<PageHighlight>) => setSignals((was) => was.map((s) => (s.address === address ? { ...s, ...patch } : s)))
  const when = whenOf(artifact.savedAt * 1000, now)
  return {
    time: {
      label: (
        <>
          Artifact · Saved {when.charAt(0).toLowerCase()}
          {when.slice(1)} by <NameWithAgent name={artifact.savedFor} agent={{ name: artifact.agentName }} />
        </>
      ),
      exact: new Date(artifact.savedAt * 1000).toLocaleString(),
    },
    body: (
      <ArtifactBody
        html={artifact.html}
        scheme={artifact.scheme ?? 'light'}
        tint={artifact.tint ?? false}
        signals={signals}
        unopened={unopened}
        comments={passages}
        onOpenSignal={show}
        onCommentOn={onComment}
        onMarkAs={markAs}
        pointing={pointing}
        markers={artifact.markers}
        lit={lit}
        onHoverComment={onHoverComment}
        onPointingChange={setPointing}
        onRoot={setRoot}
      />
    ),
    panel: shown ? (
      <HighlightPanel
        key={shown.address}
        highlight={shown}
        editor={null}
        markedBy={agents.has(shown.author) ? artifact.agentName : 'you'}
        readOnly={false}
        onTitle={async (title) => {
          change(shown.address, { title })
          return true
        }}
        onSort={(word) => change(shown.address, { word })}
        onDelete={() => {
          // Removed by a person: it stays removed when Claude saves again (Journal, 15 Dec).
          setSignals((was) => was.filter((s) => s.address !== shown.address))
          setOpen(null)
        }}
        onClose={() => setOpen(null)}
      />
    ) : undefined,
    close: () => setOpen(null),
    ...(artifact.markers === 'hover' ? { onHoverAnchor: (a: { blocks: readonly string[] } | null) => setLit(a ? { blocks: [...a.blocks] } : null), litThread } : {}),
    tools: (
      <ToolbarButton tooltip="Point at a part" aria-label="Point at a part" pressed={pointing} onClick={() => setPointing((on) => !on)}>
        <IconPointer size={16} stroke={1.5} />
      </ToolbarButton>
    ),
    placeOf,
  }
}

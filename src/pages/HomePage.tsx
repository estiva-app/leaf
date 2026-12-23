import type { RelayState } from '@estiva-app/protocol'
import { Card, Chip, cn, EmptyState, KindIcon, Panel, SectionHeader, SkeletonList, thingKindOf, WithTooltip } from '@estiva-app/ui'
import { IconFilePlus } from '@tabler/icons-react'
import { useState } from 'react'
import { relayLabel } from '../config'
import { exactly, whenOf } from '../home/recent'
import type { HomeRow, Recent } from '../home/useRecent'
import { pagePath } from '../route'
import { WaitingLine } from './WaitingLine'
import { useLinkWords } from '../linkWords'
import { useReportFailure } from '@/lib/failureReports'

export interface HomePageProps {
  /** The relay this build is set to, or `null` when the app runs alone. */
  relay: string | null
  /** The connection's state: `'off'` when this build has no client. */
  state: RelayState | 'off'
  /** The signed-in person's name, once Estiva ID has said it. */
  name?: string
  /** The pages you touched last: `null` while read, `'failed'` when they could not be, `'retrying'` while read again. */
  recent?: Recent
  /** The rows are the copy's on this device: the relay's are still read, or failed on the way and are read again. */
  waiting?: 'reading' | 'retrying'
  /** New document: opens its dialog. */
  onNew?: () => void
  /** Now, in ms: what "2 minutes ago" counts from. A story or a test fixes it. */
  now?: number
}

const SAYS: Record<RelayState, (host: string, name?: string) => string> = {
  connecting: (host) => `Connecting to ${host}…`,
  authenticating: (host) => `Signing in to ${host}…`,
  live: (host, name) => (name ? `Connected to ${host} as ${name}.` : `Connected to ${host}.`),
  reconnecting: (host) => `Reconnecting to ${host}…`,
  failed: (host) => `Could not connect to ${host}.`,
}

/** A row's caption before its time: "QA · Miky, ", "QA · " while the name is read, and no place when it has none. */
function placeAndWho(r: HomeRow): string {
  const said = [r.folder, r.byName].filter(Boolean).join(' · ')
  if (!said) return ''
  return r.byName ? `${said}, ` : `${said} · `
}

/**
 * The first page: the pages you touched last, newest change first, each a
 * link to the page (Katerina's Home story in `proto/leaf-app`). Someone who
 * touched none sees their Folders' latest pages; a workspace with no pages
 * says so and offers New document.
 *
 * A build with no relay, or no sign-in, has nothing to list: it says so and
 * why, as a quiet caption under the empty state. The empty states go straight
 * into the frame's `main`, with no box around them: `main` is a flex column,
 * so one takes the room left and centres in it both ways, as its own page says.
 */
export function HomePage({ relay, state, name, recent = null, waiting, onNew, now }: HomePageProps) {
  // Home is drawn afresh each time it opens, so "now" is when it opened.
  const [opened] = useState(() => Date.now())
  // A card's link takes its word from the manifests, drawn again once they are read (LIN-5).
  const { words } = useLinkWords()
  useReportFailure(state === 'failed' ? 'not-reached' : recent === 'failed' || recent === 'retrying' ? 'not-loaded' : undefined)
  if (!relay || state === 'off') {
    const line = !relay
      ? 'Running alone: no relay is set. Set VITE_RELAY_URL in .env.local to connect.'
      : `Not connected: ${relayLabel(relay)} needs sign-in, and this build has none.`
    return (
      <>
        <EmptyState message="Nothing here yet." />
        <p className="px-6 pb-6 text-center text-caption text-text-muted">{line}</p>
      </>
    )
  }
  // Failed on the way, it is read again on its own (c8260d1f), so it asks nothing of the person.
  if (recent === 'retrying') return <EmptyState scope="page" message="Your recent documents could not be read. Trying again." />
  if (recent === 'failed') return <EmptyState scope="page" message="Your recent documents could not be read. Reload to try again." />
  if (recent?.length === 0) {
    return (
      <EmptyState
        scope="page"
        icon={<IconFilePlus size={16} stroke={1.5} />}
        message="No documents yet."
        action={onNew ? { label: 'New document', onClick: onNew } : undefined}
      />
    )
  }
  return (
    <div className="flex min-h-0 flex-1 [contain:size]">
      <div className="flex min-w-0 flex-1 flex-col">
        <WaitingLine loading={recent === null || waiting !== undefined} again={waiting === 'retrying'} />
        <Panel title="Home" bodyClassName="px-6 py-5">
          {/* The page's whole width, 24px in and 20px down, as Ship's and Peek's lists (Katerina, 23 November: "not compact, fix Leaf"). */}
          <div data-loaded={recent !== null && waiting === undefined && state !== 'failed' ? '' : undefined} className="flex w-full flex-col gap-2">
            <SectionHeader title="Recent" hover="none" />
            {recent === null ? (
              <SkeletonList rows={4} />
            ) : (
              recent.map((r) => (
                // The summary is one line under the title, and the row keeps to one line without it (the short-summary story's LeafRecentRow).
                <Card key={r.address} href={pagePath({ ...r, scopedTo: r.folderId }, words)} hover="fill" quietUntilHover className={cn('flex gap-3 px-3 py-2', r.summary ? 'items-start' : 'items-center')}>
                  <span className={cn('flex shrink-0', r.summary && 'pt-0.5')}>
                    <KindIcon kind={r.type ? thingKindOf(r.kind) : 'file'} />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="flex min-w-0 items-center gap-2">
                      {/* The wrapper shrinks only when told, so a long title ends in "…" instead of running over the caption (the kit's Tooltip page). */}
                      <WithTooltip label={r.title} wrapperClassName="min-w-0 shrink">
                        <span className="block truncate text-body-2-strong text-text-primary">{r.title}</span>
                      </WithTooltip>
                      {/* Another app's file says what it is, as its row in the tree does (record a-file-is-labelled-by-its-type-not-its-app); the title gives way, never the chip. */}
                      {r.type && <Chip type="neutral" label={r.type} className="shrink-0" />}
                    </span>
                    {r.summary && <span className="block truncate text-body-2 text-text-secondary">{r.summary}</span>}
                  </span>
                  <span className={cn('shrink-0 text-caption text-text-muted', r.summary && 'pt-0.5')}>
                    {placeAndWho(r)}
                    <WithTooltip inline label={exactly(r.at)}>
                      <span>{whenOf(r.at, now ?? opened)}</span>
                    </WithTooltip>
                  </span>
                </Card>
              ))
            )}
            {state !== 'live' && <p className="pt-4 text-caption text-text-muted">{SAYS[state](relayLabel(relay), name)}</p>}
          </div>
        </Panel>
      </div>
    </div>
  )
}

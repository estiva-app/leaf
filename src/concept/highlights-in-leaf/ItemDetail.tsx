/**
 * CONCEPT — Insights, Journal and Risks (prototype issue 009bc509). An item's detail, beside its list or on its own
 * page, drawn from the same parts as the list it was opened from (Miky, 16 Nov: the details felt "out of touch"):
 * an Insight's category and its tool's chart or customer quote; an Update's measures and what it leaves open; a
 * Decision's brief; a Question's phase, options and decider; a Blocker's wait; a severity as its icon. Copied
 * unchanged into Leaf.
 */
import { useState, type ReactNode } from 'react'
import { IconExternalLink, IconSparkles, IconUsers } from '@tabler/icons-react'
import { Button, Card, EditableText, Link, Property } from '@estiva-app/ui'
import { PanelSection, Quiet } from './PanelParts'
import { ItemTag, JournalExtras, SourceAsMarked } from './ItemParts'
import { InsightVisual, QuestionOptions, SeverityMark } from './ItemKinds'
import { type Item } from './fixtures'

/** An Insight sent by another tool on the protocol: its chart or quote is the source, live. */
export const fromTool = (item: Item) => item.source?.app === 'PostHog' || item.source?.app === 'Intercom'

/**
 * Where an item was used (Miky, 19 Nov: "memory shows where it was used"): each answer, summary or loop run that read
 * it into what it did, newest first, so a person sees why the AI said what it said and can fix the memory behind it.
 */
export interface Use { by: string; what: string; where: string; days: number }
export function usesOf(item: Item): Use[] {
  if (item.id.startsWith('peek-')) return []
  if (item.status === 'proposed')
    return item.category === 'Customer' ? [{ by: 'Claude', what: 'Answer to Katerina about the sidebar', where: 'Peek · Design', days: 2 }] : []
  if (fromTool(item)) return [{ by: 'Claude', what: 'Answer to Miky about activation', where: 'Peek · Direct messages', days: 1 }]
  if (item.type === 'journal')
    return [
      { by: 'Claude', what: 'Plan for Teams in Ship', where: 'Ship · Teams stage', days: 3 },
      { by: 'Leaf’s review loop', what: 'Checked Universal Navigation against it', where: 'Leaf · Estiva HQ', days: 6 },
    ]
  if (item.type === 'risk') return [{ by: 'Claude', what: 'Friday summary', where: 'Peek · Friday Meetings', days: 0 }]
  return [
    { by: 'Claude', what: 'Friday summary', where: 'Peek · Friday Meetings', days: 1 },
    { by: 'Ship’s triage loop', what: 'Filed “Sidebar folders collapse” under it', where: 'Ship · Bugs', days: 4 },
  ]
}
const ago = (days: number) => (days === 0 ? 'today' : `${days}d ago`)

/** Leaf keeps no status and nothing fades here: a highlight stays until a person deletes it or its passage is cut (Miky, 8 Dec). */

/**
 * A highlight's notice — archived, deleted, changed by a loop — in the look of the kit's ArchivedNotice and DeletedNotice
 * (Katerina, 29 Nov, point 9: one look, Jan's words kept): the inset card, 12px on all four sides (the kit's own are
 * 16px at the sides, and an icon's drawing, narrower than its 16px box, then stood further in from the left than from
 * the top — Katerina, 29 Nov), a muted 16px icon, the line in body-2-strong,
 * what follows in its own words, and the way back as a small outlined button. The kit's two say "Unarchive" and have no
 * place for a reason, so the concept draws the same card with Jan's words.
 */
export function HighlightNotice({ icon, title, children, action }: { icon: ReactNode; title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <Card fill="inset" className="flex items-start gap-3 p-3">
      <span className="mt-0.5 flex shrink-0 text-text-muted">{icon}</span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-body-2-strong text-text-primary">{title}</span>
        {children}
      </span>
      {action && <span className="flex shrink-0">{action}</span>}
    </Card>
  )
}

/**
 * A loop's change to the item (Miky, 19 Nov: a loop may change an Accepted item, and someone is told to review it):
 * who changed it, what and why, with Undo. Whoever added the item gets an Activity line that opens it here.
 */
function LoopChange({ change }: { change: NonNullable<Item['changed']> }) {
  const [undone, setUndone] = useState(false)
  if (undone) return <Quiet>Undone: it is back as it was.</Quiet>
  return (
    <HighlightNotice
      icon={<IconSparkles size={16} stroke={1.5} />}
      title={
        <>
          {change.by} <span className="text-body-2 text-text-secondary">{change.what}</span>
        </>
      }
      action={
        <Button variant="outlined" size="small" onClick={() => setUndone(true)}>
          Undo
        </Button>
      }
    >
      <span className="text-caption text-text-muted">
        {/* The time held to the last word (a no-break space): a line never starts with its dot. */}
        {change.why}
        <span className="whitespace-nowrap">{' '}· {change.ago}</span>
      </span>
    </HighlightNotice>
  )
}

/** The item's receipts, under its content: every use, each a link to where it happened. */
export function ItemUses({ item }: { item: Item }) {
  const uses = usesOf(item)
  return (
    <PanelSection title="Used" count={uses.length}>
      {uses.length ? (
        // A use's title, its details 4px under it; the next use 12px on (Katerina, 29 Nov: more room under the title).
        <div className="flex flex-col gap-3">
          {uses.map((u) => (
            <span key={u.what} className="flex min-w-0 flex-col gap-1 text-body-2">
              <Link href="#" variant="quiet">
                {u.what}
              </Link>
              <Quiet>
                {u.by} · {u.where} · {ago(u.days)}
              </Quiet>
            </span>
          ))}
        </div>
      ) : (
        <Quiet>Not used yet</Quiet>
      )}
    </PanelSection>
  )
}

/** What the detail is, as the list labels it: the word or category with its icon, and a risk's severity icon before it. */
export function ItemIdentity({ item }: { item: Item }) {
  return (
    <span className="flex items-center gap-2">
      {item.type === 'risk' && item.word !== 'Blocker' && <SeverityMark severity={item.severity} />}
      <ItemTag item={item} />
    </span>
  )
}

/**
 * Its note under the one-line title (Miky, 14 Dec, A+C): optional, click to edit; Claude drafts it whenever it marks one,
 * and says so until someone edits it. A quick mark by hand may stay title-only: the passage is its context.
 */
function Note({ item }: { item: Item }) {
  const [text, setText] = useState(item.summary ?? '')
  const [edited, setEdited] = useState(false)
  return (
    <span className="flex flex-col gap-1">
      {/* EditableText takes the size and colour around it. */}
      <span className="text-body-2 text-text-secondary">
        <EditableText label="Note" placeholder="Add context" multiline value={text} onCommit={(t) => (setText(t), setEdited(true), true)} />
      </span>
      {item.markedBy.bot && text && !edited && (
        <span className="inline-flex items-center gap-1">
          <IconSparkles size={12} stroke={1.5} className="shrink-0 text-text-muted" />
          <Quiet>{`Drafted by ${item.markedBy.name} when it marked this`}</Quiet>
        </span>
      )}
    </span>
  )
}

/** An item's words under its title: its note, then its details (Update's measures stand for its summary). */
export function ItemWords({ item }: { item: Item }) {
  const quote = item.visual?.kind === 'quote'
  return (
    <>
      {!quote && !(item.word === 'Update' && item.details) && <Note key={item.id} item={item} />}
      {item.details && <span className="whitespace-pre-line text-body-2 text-text-secondary">{item.details}</span>}
    </>
  )
}

/**
 * An item's head and fields, in the order a reader needs them (Katerina, 29 Nov: a layout, spacing and hierarchy):
 * - what it is: its title, who suggested it and when (a byline), its words, and its pickers — the status with its type's
 *   words, the person a kind turns on, an Insight's category, a Concern's or a Question's severity;
 * - what it asks of you, while it is Proposed: when it fades, and Add or Reject — or whom it waits for;
 * - its details as label and value: its team, what it is about, and why an agent marked it.
 * Archived, a loop's change: the notice, in the one notice look. Jan's words throughout.
 */
export function ItemFields({ item, title, words }: { item: Item; title: ReactNode; words?: ReactNode; me?: string }) {
  return (
    <div className="flex flex-col gap-6">
      {/* What it is. */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          {title}
          <span className="min-w-0 truncate">
            <Quiet>
              Marked by {item.markedBy.name}, {item.at}
            </Quiet>
          </span>
        </div>
        {words}
      </div>
      {/* Leaf is the supply side (Miky, 8 Dec): no status, no Accept, no project. People steer a highlight here by editing its
          title, commenting on it or deleting it; each app that reads it keeps its own workflow (Ship's Add, its statuses). */}
      {item.changed && <LoopChange change={item.changed} />}
      {/* Its details under the kit's section header: the kit's Property, its row layout — "a details panel" — as the kit's
          own panel lays them out, 8px apart, the values in the caption size (Katerina, 29 Nov: the right component). */}
      <PanelSection title="Details">
        <div className="flex flex-col gap-2">
          <Property label="Team">
            <span className="flex min-w-0 items-center gap-1.5 text-caption text-text-primary">
              <IconUsers size={12} stroke={1.5} className="shrink-0 text-text-secondary" aria-hidden />
              <span className="truncate">{item.team}</span>
            </span>
          </Property>
          {/* Why the AI marked it, in its own words: the black box opened (Miky, 19 Nov). Its label stays at the first line. */}
          {item.why && (
            <Property label="Why" className="items-start">
              <span className="flex min-w-0 items-start gap-1.5 text-caption text-text-secondary">
                <IconSparkles size={12} stroke={1.5} className="mt-px shrink-0 text-text-muted" />
                {item.why}
              </span>
            </Property>
          )}
        </div>
      </PanelSection>
    </div>
  )
}

/**
 * The item's own content under its fields, kind by kind, as its list shows it. `words`: draw the summary and details
 * here (the side panel); the item page leaves them to its header and description.
 */
export function ItemContent({ item, words = true }: { item: Item; me?: string; words?: boolean; onDecide?: (choice: number, why: string) => void; deciding?: boolean }) {
  const tool = fromTool(item)
  const quote = item.visual?.kind === 'quote'
  return (
    <div className="flex flex-col gap-6">
      {item.visual && (
        <Card fill="inset" className="flex flex-col p-3">
          <InsightVisual visual={item.visual} />
        </Card>
      )}
      {words && item.summary && !quote && !(item.word === 'Update' && item.details) && <span className="text-body-2 text-text-primary">{item.summary}</span>}
      {words && item.details && <span className="whitespace-pre-line text-body-2 text-text-secondary">{item.details}</span>}
      <JournalExtras item={item} />
      {item.word === 'Question' &&
        (item.options ? (
          <div className="flex flex-col gap-2">
            <span className="text-caption font-medium text-text-primary">Options{item.optionsBy ? ` · researched by ${item.optionsBy.name}` : ''}</span>
            <QuestionOptions options={item.options} full />
          </div>
        ) : (
          <Quiet>No options yet.</Quiet>
        ))}
      {/* A tool's insight: its chart or quote is the source, so a link to it, not a copy as marked. */}
      {tool && item.source ? (
        <Quiet>
          <span className="inline-flex items-center gap-1">
            {item.source.app} · {item.source.place}
            {!quote && ' · Updated 5 min ago'}
            <IconExternalLink size={12} stroke={1.5} />
          </span>
        </Quiet>
      ) : item.decision ? null : (
        <PanelSection title="Source">
          <SourceAsMarked source={item.source} />
        </PanelSection>
      )}
      <ItemUses item={item} />
    </div>
  )
}

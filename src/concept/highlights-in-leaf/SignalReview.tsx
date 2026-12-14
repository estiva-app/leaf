/**
 * CONCEPT, 14 Dec — a signal opened where it was made (a use is its own object, estiva-docs#616; a small core, and each
 * app's own properties on its uses, estiva-docs#618; each side points to the other's conversation, estiva-docs#619).
 * The claim, editable here so a wrong signal stops travelling; Accept when Claude proposed it; where it came from;
 * reactions; every use as a file row; and its history. The type is the header's chip, changed there (ItemPanel).
 */
import { useState } from 'react'
import { IconChartLine, IconThumbDown, IconThumbUp } from '@tabler/icons-react'
import { EditableText, IconButton, Link, LinkChip } from '@estiva-app/ui'
import { SourceAsMarked } from './ItemParts'
import { PanelSection, Quiet } from './PanelParts'
import type { Item } from './fixtures'

/** One number of Impact, large, with what it counts under it. */
function Stat({ n, label }: { n: string; label: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-h4 text-text-primary">{n}</span>
      <Quiet>{label}</Quiet>
    </div>
  )
}

/** AI sessions that read the signal, one bar a day for the last 30 days. */
function Bars({ points }: { points: number[] }) {
  const max = Math.max(1, ...points)
  const w = 300 / points.length
  return (
    <div className="flex flex-col gap-1">
      <svg viewBox="0 0 300 40" preserveAspectRatio="none" className="h-10 w-full text-accent-primary" aria-label={`AI sessions a day, last 30 days: ${points.join(', ')}`}>
        {points.map((v, i) => (
          <rect key={i} x={i * w + 1} width={w - 2} y={40 - Math.max(1, (v / max) * 40)} height={Math.max(1, (v / max) * 40)} rx={1} fill="currentColor" opacity={v ? 1 : 0.25} />
        ))}
      </svg>
      <span className="flex justify-between">
        <Quiet>30 days ago</Quiet>
        <Quiet>Today</Quiet>
      </span>
    </div>
  )
}

/** Where it was used and the work closed: helped, did not help, and still open, as one bar. */
function Usefulness({ helped, not, open }: { helped: number; not: number; open: number }) {
  const total = helped + not + open
  const parts = [
    { n: helped, cls: 'text-success-default' },
    { n: not, cls: 'text-error-default' },
    { n: open, cls: 'text-text-muted' },
  ]
  let x = 0
  return (
    <div className="flex flex-col gap-1">
      <svg viewBox="0 0 300 8" preserveAspectRatio="none" className="h-2 w-full" aria-label={`${helped} helped, ${not} did not help, ${open} still open`}>
        {parts.map((p, i) => {
          const w = (p.n / total) * 300
          const at = x
          x += w
          return p.n ? <rect key={i} x={at} width={Math.max(0, w - 2)} y={0} height={8} rx={2} fill="currentColor" className={p.cls} opacity={p.cls === 'text-text-muted' ? 0.35 : 1} /> : null
        })}
      </svg>
      <Quiet>{[helped && `${helped} helped`, not && `${not} did not help`, open && `${open} still open`].filter(Boolean).join(' · ')}</Quiet>
    </div>
  )
}

/** The signal's own view, in place of the full detail, when the item carries its review. */
export function SignalReview({ item, accepted }: { item: Item; accepted: boolean }) {
  const r = item.review
  const [title, setTitle] = useState(item.title)
  const [note, setNote] = useState(item.summary ?? '')
  const [mine, setMine] = useState<'up' | 'down'>()
  if (!r) return null
  const sessions = r.sessions ?? []
  const closed = r.uses.filter((u) => u.outcome)
  const helped = closed.filter((u) => u.outcome === 'helped').length
  const history = accepted && item.markedBy.bot && !item.acceptedBy ? [{ by: 'Miky', what: 'accepted it', ago: 'just now' }, ...r.history] : r.history
  return (
    <div className="flex flex-col gap-6">
      {/* The claim: title and note, editable where it was made. */}
      {/* Pulled out by the field's own inset, so the title's and the note's words start on the sections' line (Miky, 14 Dec). */}
      <div className="-mx-2 flex flex-col gap-2">
        <span className="text-h4 text-text-primary">
          <EditableText label="Title" placeholder="Title" value={title} onCommit={(t) => (setTitle(t.trim() || title), true)} />
        </span>
        <span className="text-body-2 text-text-secondary">
          <EditableText label="Note" placeholder="Add context" multiline value={note} onCommit={(t) => (setNote(t), true)} />
        </span>
        {/* Who marked it and when is History's (Miky, 14 Dec); Accept sits in the header beside Delete. */}
      </div>
      {/* Source (Miky, 14 Dec): one or many, under its own heading as Impact has. */}
      <PanelSection title="Source" count={item.source ? 1 : 0}>
        <SourceAsMarked source={item.source} />
      </PanelSection>
      {/* Impact (Miky, 14 Dec): where it is used, whether it helped, and what the dreaming loop found at each close. */}
      <PanelSection title="Impact">
        {/* Three numbers a person reads at a glance (Miky, 14 Dec: "more visual"). */}
        <div className="grid grid-cols-3 gap-2">
          <Stat n={String(r.uses.length)} label={r.uses.length === 1 ? 'place uses it' : 'places use it'} />
          <Stat n={String(sessions.reduce((a, b) => a + b, 0))} label="AI sessions read it, 30 days" />
          <Stat n={closed.length ? `${helped}/${closed.length}` : '–'} label="helped, when the work closed" />
        </div>
        {sessions.length > 0 && <Bars points={sessions} />}
        {r.uses.length > 0 && <Usefulness helped={helped} not={closed.length - helped} open={r.uses.length - closed.length} />}
        {/* The places as the kit's inline chips (Miky, 14 Dec: the rows were too big), grouped by the bar's three words. */}
        {r.uses.length === 0 && <Quiet>Not used anywhere yet</Quiet>}
        {(
          [
            ['Helped', r.uses.filter((u) => u.outcome === 'helped')],
            ['Did not help', r.uses.filter((u) => u.outcome === 'not')],
            ['Still open', r.uses.filter((u) => !u.outcome)],
          ] as const
        ).map(([label, us]) =>
          us.length ? (
            <div key={label} className="flex flex-col gap-1">
              <Quiet>{label}</Quiet>
              {/* A closed place shows what was measured, not only the verdict (Miky, 14 Dec: "Evidence in Impact"). */}
              <span className="flex flex-col gap-2">
                {us.map((u) => (
                  <span key={u.place} className="flex flex-col">
                    <span className="flex">
                      <LinkChip preview link={{ state: 'ready', linked: { id: u.place, kind: 'project', title: u.place, href: '#', noun: u.noun, ...(u.verdict ? { summary: u.verdict } : {}), ...(u.talk ? { conversation: { count: u.talk, href: '#' } } : {}) } }} />
                    </span>
                    {u.evidence && (
                      <span className="flex items-start gap-1 pl-1">
                        <IconChartLine size={14} stroke={1.5} className="mt-0.5 shrink-0 text-text-muted" />
                        <Quiet>
                          {`${u.evidence.what} · `}
                          <Link href="#" variant="quiet">{u.evidence.from}</Link>
                        </Quiet>
                      </span>
                    )}
                  </span>
                ))}
              </span>
            </div>
          ) : null,
        )}
        {/* Did it help: reactions, as on any message. A "wrong" with its reason goes to whoever marked it. */}
        <span className="flex items-center gap-1">
          <IconButton variant="muted" pressed={mine === 'up'} tooltip="It helped" aria-label="It helped" onClick={() => setMine(mine === 'up' ? undefined : 'up')}>
            <IconThumbUp size={16} stroke={1.5} />
          </IconButton>
          <IconButton variant="muted" pressed={mine === 'down'} tooltip="It did not help" aria-label="It did not help" onClick={() => setMine(mine === 'down' ? undefined : 'down')}>
            <IconThumbDown size={16} stroke={1.5} />
          </IconButton>
          <Quiet>{`${r.right + (mine === 'up' ? 1 : 0)} · ${r.wrong.length + (mine === 'down' ? 1 : 0)}`}</Quiet>
        </span>
        {r.wrong.map((w) => (
          <Quiet key={w.by}>{`${w.by}: “${w.what}” · ${w.ago}`}</Quiet>
        ))}
      </PanelSection>
      <PanelSection title="History">
        <div className="flex flex-col gap-1">
          {history.map((h) => (
            <Quiet key={h.what}>{`${h.by} ${h.what} · ${h.ago}`}</Quiet>
          ))}
        </div>
      </PanelSection>
    </div>
  )
}

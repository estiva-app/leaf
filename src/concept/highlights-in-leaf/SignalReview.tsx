/**
 * CONCEPT, 14 Dec — a signal opened where it was made (a use is its own object, estiva-docs#616; a small core, and each
 * app's own properties on its uses, estiva-docs#618; each side points to the other's conversation, estiva-docs#619).
 * The claim, editable here so a wrong signal stops travelling; Accept when Claude proposed it; where it came from;
 * reactions; every use as a file row; and its history. The type is the header's chip, changed there (ItemPanel).
 */
import { useState } from 'react'
import { IconThumbDown, IconThumbUp } from '@tabler/icons-react'
import { Button, EditableText, IconButton, LinkRow } from '@estiva-app/ui'
import { SourceAsMarked } from './ItemParts'
import { PanelSection, Quiet } from './PanelParts'
import type { Item } from './fixtures'

/** The signal's own view, in place of the full detail, when the item carries its review. */
export function SignalReview({ item }: { item: Item }) {
  const r = item.review
  const [title, setTitle] = useState(item.title)
  const [note, setNote] = useState(item.summary ?? '')
  const [accepted, setAccepted] = useState(!item.markedBy.bot)
  const [mine, setMine] = useState<'up' | 'down'>()
  if (!r) return null
  const history = accepted && item.markedBy.bot ? [{ by: 'Miky', what: 'accepted it', ago: 'just now' }, ...r.history] : r.history
  return (
    <div className="flex flex-col gap-6">
      {/* The claim: title and note, editable where it was made. */}
      <div className="flex flex-col gap-2">
        <span className="text-h4 text-text-primary">
          <EditableText label="Title" placeholder="Title" value={title} onCommit={(t) => (setTitle(t.trim() || title), true)} />
        </span>
        <span className="text-body-2 text-text-secondary">
          <EditableText label="Note" placeholder="Add context" multiline value={note} onCommit={(t) => (setNote(t), true)} />
        </span>
        <Quiet>{`Marked by ${item.markedBy.name}, ${item.at}`}</Quiet>
        {/* Proposed by Claude: one button. A person's own mark needs none. */}
        {!accepted && (
          <Button variant="outlined" size="small" className="self-start" onClick={() => setAccepted(true)}>
            Accept
          </Button>
        )}
      </div>
      <div className="flex flex-col gap-2">
        <SourceAsMarked source={item.source} />
        {/* Is it right: reactions, as on any message. A "wrong" with its reason goes to whoever marked it. */}
        <span className="flex items-center gap-1">
          <IconButton variant="muted" pressed={mine === 'up'} tooltip="Right" aria-label="Right" onClick={() => setMine(mine === 'up' ? undefined : 'up')}>
            <IconThumbUp size={16} stroke={1.5} />
          </IconButton>
          <IconButton variant="muted" pressed={mine === 'down'} tooltip="Wrong" aria-label="Wrong" onClick={() => setMine(mine === 'down' ? undefined : 'down')}>
            <IconThumbDown size={16} stroke={1.5} />
          </IconButton>
          <Quiet>{`${r.right + (mine === 'up' ? 1 : 0)} · ${r.wrong.length + (mine === 'down' ? 1 : 0)}`}</Quiet>
        </span>
        {r.wrong.map((w) => (
          <Quiet key={w.by}>{`${w.by} says it is wrong: “${w.what}” · ${w.ago}`}</Quiet>
        ))}
      </div>
      {/* Where it is used: each use as the kit's file row; its app's own values as plain text, its comments counted. */}
      <PanelSection title="Used in" count={r.uses.length}>
        <div className="flex flex-col gap-1">
          {r.uses.map((u) => (
            <LinkRow
              key={u.place}
              link={{
                state: 'ready',
                linked: {
                  id: u.place,
                  kind: 'project',
                  title: u.place,
                  href: '#',
                  noun: u.noun,
                  key: [u.app, u.values].filter(Boolean).join(' · '),
                  ...(u.talk ? { conversation: { count: u.talk, href: '#' } } : {}),
                },
              }}
            />
          ))}
        </div>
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

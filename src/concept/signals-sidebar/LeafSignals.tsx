import { useEffect, useState } from 'react'
import type { Editor } from '@tiptap/core'
import { SignalsSidebar, signalHref } from './SignalsSidebar'
import { PLACES, SIGNALS, THIS, type Signal } from './model'

/**
 * Concept (Miky, 15 Dec): the Signals sidebar beside a Leaf page, the same part Ship's documents open. It opens on the
 * signals of the project that lists this page. A signal dragged or pressed in lands in the real editor as a link to it;
 * the live card Ship's prototype draws waits on the shared editor taking a signal block.
 */
export function LeafSignals({ editor, onClose }: { editor: Editor | null; onClose: () => void }) {
  const [signals, setSignals] = useState<Signal[]>(SIGNALS)
  const [place, setPlace] = useState(THIS)
  const [html, setHtml] = useState('')
  useEffect(() => {
    if (!editor) return
    const read = () => setHtml(editor.getHTML())
    read()
    editor.on('update', read)
    return () => {
      editor.off('update', read)
    }
  }, [editor])
  const insert = (id: string) => {
    const s = signals.find((x) => x.id === id)
    if (!editor || !s) return
    editor
      .chain()
      .focus('end')
      .insertContent({ type: 'paragraph', content: [{ type: 'text', text: s.title, marks: [{ type: 'link', attrs: { href: signalHref(id) } }] }] })
      .run()
  }
  return (
    <SignalsSidebar
      signals={signals}
      places={PLACES}
      place={place}
      onPlace={setPlace}
      onAdd={(id) => setSignals((all) => all.map((s) => (s.id === id ? { ...s, places: [...s.places, place] } : s)))}
      onPage={(id) => html.includes(signalHref(id))}
      onPick={insert}
      onDrag={() => {}}
      onClose={onClose}
    />
  )
}

import type { FolderSummary } from '@estiva-app/interop'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NewDocumentDialog, type NewDocumentUnder } from './NewDocumentDialog'

const QA = 'a78e60b1-a41f-48c9-bcb0-6ceacdee8c69'
const STEER = '11111111-1111-4111-8111-111111111111'
const folders = [
  { id: QA, name: 'QA', hasState: true },
  { id: STEER, name: 'Steer', hasState: true },
] as unknown as FolderSummary[]
const LAUNCH: NewDocumentUnder = { address: `30842:${'a'.repeat(64)}:launch`, ref: 'launch', folder: QA, title: 'Launch plan', listedIn: STEER }

afterEach(cleanup)

describe('New document under a page (LFB-8)', () => {
  it('names the page, asks no Folder and no explaining line, and makes it in the Folder listing the page', async () => {
    const onCreate = vi.fn(async () => true)
    render(<NewDocumentDialog folders={folders} defaultFolder={STEER} under={LAUNCH} onCreate={onCreate} onClose={vi.fn()} />)
    expect(screen.getByText('New document under Launch plan')).toBeTruthy()
    expect(screen.queryByText(/can read it/)).toBeNull()
    expect(screen.queryByRole('combobox', { name: 'Team' })).toBeNull()
    fireEvent.change(screen.getByLabelText('Document title'), { target: { value: 'Risks' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create' }))
    await waitFor(() => expect(onCreate).toHaveBeenCalledWith('Risks', STEER, '', false))
  })

  it('opened from the sidebar, it still asks the Folder, with no line explaining who reads it (PRI-1)', () => {
    render(<NewDocumentDialog folders={folders} defaultFolder={QA} onCreate={vi.fn(async () => true)} onClose={vi.fn()} />)
    expect(screen.getByText('New document')).toBeTruthy()
    expect(screen.getByRole('combobox', { name: 'Team' })).toBeTruthy()
    expect(screen.queryByText(/can read it/)).toBeNull()
    expect(screen.queryByText(/One or two sentences/)).toBeNull()
  })
})

describe('New document in a private team (PRI-8)', () => {
  const LEAD = '1ead0000-0000-4000-8000-000000000001'
  const FRONT = 'f0000000-0000-4000-8000-000000000002'
  const withLeadership = [...folders, { id: LEAD, name: 'Leadership', hasState: true, private: true, front: FRONT }] as unknown as FolderSummary[]

  it('an open team asks nothing about who can see it', () => {
    render(<NewDocumentDialog folders={withLeadership} defaultFolder={QA} onCreate={vi.fn(async () => true)} onClose={vi.fn()} />)
    expect(screen.queryByText('Who can see it')).toBeNull()
  })

  it('under a page of a private team, it asks nothing either: the new page is in its parent room', async () => {
    const onCreate = vi.fn(async () => true)
    const under = { ...LAUNCH, folder: FRONT, listedIn: LEAD }
    render(<NewDocumentDialog folders={withLeadership} defaultFolder={LEAD} under={under} onCreate={onCreate} onClose={vi.fn()} />)
    expect(screen.queryByText('Who can see it')).toBeNull()
    fireEvent.change(screen.getByLabelText('Document title'), { target: { value: 'Laptops' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create' }))
    await waitFor(() => expect(onCreate).toHaveBeenCalledWith('Laptops', LEAD, '', false))
  })
})

describe('New document while it is made', () => {
  it('Create and Cancel wait while the document is made; a refusal keeps it open with what was typed, and a make closes it once', async () => {
    let answer: (done: boolean) => void = () => {}
    const onCreate = vi.fn(() => new Promise<boolean>((resolve) => (answer = resolve)))
    const onClose = vi.fn()
    render(<NewDocumentDialog folders={folders} defaultFolder={QA} onCreate={onCreate} onClose={onClose} />)
    fireEvent.change(screen.getByLabelText('Document title'), { target: { value: 'Risks' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create' }))
    const creating = await screen.findByRole('button', { name: 'Creating…' })
    expect((creating as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: 'Cancel' }) as HTMLButtonElement).disabled).toBe(true)
    await act(async () => answer(false))
    expect(onClose).not.toHaveBeenCalled()
    expect((screen.getByLabelText('Document title') as HTMLInputElement).value).toBe('Risks')
    fireEvent.click(screen.getByRole('button', { name: 'Create' }))
    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(2))
    await act(async () => answer(true))
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})

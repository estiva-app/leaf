import { act, renderHook } from '@testing-library/react'
import { expect, it } from 'vitest'
import { outOfTeams } from '../relay/lostTeams'
import { useStillRead } from './copiedTree'
import type { WorkspaceFolder } from './useWorkspace'

const listed = (id: string) => ({ folder: { id, title: id }, contents: null }) as unknown as WorkspaceFolder

it('what this device kept of a team stops being drawn when its roster leaves the person out, before the relay has listed the teams and when that list still names it', () => {
  const { result, rerender } = renderHook(({ folders }) => useStillRead({ folders, failed: false, retrying: false }), {
    initialProps: { folders: null as WorkspaceFolder[] | null },
  })
  expect(['ours', 'theirs', undefined].map((team) => result.current(team))).toEqual([true, true, true])
  act(() => outOfTeams(['theirs']))
  expect(['ours', 'theirs', undefined].map((team) => result.current(team))).toEqual([true, false, true])
  rerender({ folders: [listed('ours'), listed('theirs')] })
  expect(['ours', 'theirs', undefined].map((team) => result.current(team))).toEqual([true, false, true])
})

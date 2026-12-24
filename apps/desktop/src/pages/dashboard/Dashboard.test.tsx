import { fireEvent, render } from '@testing-library/react'
import { expect, test, vi } from 'vitest'

import type { LocatedSummary } from '@studio/ipc-client'

import { Dashboard } from './Dashboard'

test('summary cards keep recent order, counts, search and project identity', () => {
  const items: LocatedSummary[] = ['a', 'b', 'c'].map(id => ['/projects/' + id, { id, name: '项目' + id, categoryCount: 3, sectionCount: 1000, assetCount: 4 }])

  const open = vi.fn()

  const view = render(
    <Dashboard items={items} recent={['b', 'missing', 'a']} opening={false} problem="" onCreate={vi.fn()} onTemporary={vi.fn()} onOpen={open} />,
  )

  const names = () => view.getAllByRole('button', { name: /项目[a-c]/ }).map(el => el.title)

  expect(names()).toEqual(['/projects/b', '/projects/a'])

  expect(view.getAllByText('3 分类 1000 文件 · 4 项素材')).toHaveLength(2)

  fireEvent.click(view.getByRole('button', { name: /全部项目/ }))

  expect(names()).toHaveLength(3)

  fireEvent.change(view.getByRole('searchbox'), { target: { value: 'PROJECTS/C' } })

  expect(names()).toEqual(['/projects/c'])

  fireEvent.click(view.getByTitle('/projects/c'))

  expect(open).toHaveBeenCalledWith('c')

  view.unmount()
})

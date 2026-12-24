import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'

import type { Project } from '@studio/ipc-client'

import { CharacterSidebar } from './CharacterSidebar'

vi.mock('@studio/ipc-client', () => ({ mediaUrl: (_base: string, file: string) => '/media/' + file }))

afterEach(cleanup)

test('a character requires name, image and description and can use a library image', async () => {
  const project: Project = {
    id: 'p',
    revision: 1,
    name: 'P',
    zh: '',
    en: '',
    assets: [{ file: 'a.png', kind: '图片', name: '角色图片', description: '', selected: false }],
  }

  const onSave = vi.fn(async () => {})

  render(<CharacterSidebar project={project} base="folder" busy={false} onSave={onSave} onRemove={async () => {}} />)

  fireEvent.click(screen.getByRole('button', { name: '新建角色' }))

  expect(screen.getByRole('dialog', { name: '新建角色' })).toBeTruthy()

  const save = screen.getByRole('button', { name: '保存角色' }) as HTMLButtonElement

  expect(save.disabled).toBe(true)

  fireEvent.change(screen.getByLabelText('角色名称'), { target: { value: '波仔' } })

  fireEvent.change(screen.getByLabelText('角色描述'), { target: { value: '黄色毛绒角色' } })

  expect(save.disabled).toBe(true)

  fireEvent.change(screen.getByLabelText('选择已有图片'), { target: { value: 'a.png' } })

  expect(save.disabled).toBe(false)

  fireEvent.click(save)

  await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ name: '波仔', description: '黄色毛绒角色', image: 'a.png' }), undefined))

  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
})

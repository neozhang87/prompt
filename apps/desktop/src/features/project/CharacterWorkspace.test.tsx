import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'

import type { Character, Project } from '@studio/ipc-client'

import { CharacterWorkspace } from './CharacterWorkspace'

vi.mock('@studio/ipc-client', () => ({ mediaUrl: (_base: string, file: string) => '/media/' + file }))

afterEach(cleanup)

test('English legacy prompt is preserved and language buttons select independent fields', () => {
  const character: Character = { id: 'role', name: 'Bobo', image: 'a.png', description: 'A yellow felt monster.' }

  const project: Project = { id: 'p', revision: 1, name: 'P', zh: '', en: '', assets: [], characters: [character] }

  const onPromptChange = vi.fn(),
    onDescriptionChange = vi.fn()

  render(
    <CharacterWorkspace
      project={project}
      character={character}
      base="folder"
      busy={false}
      onSave={async () => {}}
      onPromptChange={onPromptChange}
      onDescriptionChange={onDescriptionChange}
    />,
  )

  expect(screen.getByLabelText('角色提示词')).toHaveProperty('value', character.description)

  fireEvent.click(screen.getByRole('button', { name: '编辑' }))

  expect(screen.getByLabelText('角色形象描述')).toHaveProperty('value', character.description)

  fireEvent.click(screen.getByRole('button', { name: '中文' }))

  expect(screen.getByLabelText('角色提示词')).toHaveProperty('value', '')

  fireEvent.change(screen.getByLabelText('角色提示词'), { target: { value: '中文词' } })

  expect(onPromptChange).toHaveBeenCalledWith('role', 'zh', '中文词')

  fireEvent.click(screen.getByRole('button', { name: '英文' }))

  expect(screen.getByLabelText('角色提示词')).toHaveProperty('value', character.description)

  fireEvent.change(screen.getByLabelText('角色提示词'), { target: { value: 'English prompt' } })

  expect(onPromptChange).toHaveBeenCalledWith('role', 'en', 'English prompt')

  fireEvent.change(screen.getByLabelText('角色形象描述'), { target: { value: '新的描述' } })

  expect(onDescriptionChange).toHaveBeenCalledWith('role', '新的描述')
})

test('legacy role image appears as default, other appearances save without changing prompt', async () => {
  const character: Character = { id: 'r', name: '波仔', image: 'a.png', description: '原始角色提示词' }

  const project: Project = {
    id: 'p',
    revision: 1,
    name: 'P',
    zh: '',
    en: '',
    characters: [character],
    assets: [
      { file: 'a.png', kind: '图片', name: '普通图', description: '', selected: false },
      { file: 'b.png', kind: '图片', name: '施法图', description: '', selected: false },
    ],
  }

  const onSave = vi.fn(async () => {})

  const onPromptChange = vi.fn()

  render(
    <CharacterWorkspace
      project={project}
      character={character}
      base="folder"
      busy={false}
      onSave={onSave}
      onPromptChange={onPromptChange}
      onDescriptionChange={() => {}}
    />,
  )

  expect(screen.getByText('普通形象')).toBeTruthy()

  expect(screen.getByLabelText('角色提示词')).toHaveProperty('value', '原始角色提示词')

  fireEvent.change(screen.getByLabelText('角色提示词'), { target: { value: '新版提示词' } })

  expect(onPromptChange).toHaveBeenCalledWith('r', 'zh', '新版提示词')

  fireEvent.click(screen.getByRole('button', { name: /添加形象/ }))

  expect(screen.getByRole('dialog', { name: '添加形象' })).toBeTruthy()

  fireEvent.change(screen.getByLabelText('形象名称'), { target: { value: '施法形象' } })

  fireEvent.change(screen.getByLabelText('选择已有图片'), { target: { value: 'b.png' } })

  fireEvent.click(screen.getByRole('button', { name: '保存形象' }))

  await waitFor(() =>
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        image: 'a.png',
        description: character.description,
        appearances: [{ id: 'r-default', name: '普通形象', image: 'a.png' }, expect.objectContaining({ name: '施法形象', image: 'b.png' })],
      }),
      undefined,
      expect.any(String),
    ),
  )
})

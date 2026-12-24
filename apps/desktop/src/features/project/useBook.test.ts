import { act, cleanup, renderHook } from '@testing-library/react'
import { test, expect, vi, afterEach } from 'vitest'

import { saveProject, saveSection, saveLocatedProject, importDroppedMedia, type Project } from '@studio/ipc-client'

import { ROOT_ID, section } from './tree'
import { useBook } from './useBook'

vi.mock('@studio/ipc-client', () => ({ saveProject: vi.fn(), saveSection: vi.fn(), saveLocatedProject: vi.fn(), importDroppedMedia: vi.fn() }))

afterEach(() => {
  cleanup()

  vi.useRealTimers()

  vi.resetAllMocks()
})

function setupProject(ids = ['a', 'b']) {
  const project: Project = {
    id: 'p',
    name: '项目',
    revision: 2,
    zh: '',
    en: '',
    assets: [],
    active: ids[0],
    acts: [{ name: '章', id: 'c', sections: ids.map(id => ({ ...section(), id })) }],
  }

  const { result } = renderHook(useBook)

  act(() => result.current.open(project))

  return result
}

function setup() {
  return setupProject()
}

test('resource picker waits for pending edits and updates assets without changing tabs', async () => {
  const state = setup()

  vi.mocked(saveProject).mockImplementation(async p => ({ ...p, revision: p.revision + 1 }))

  vi.mocked(saveSection).mockImplementation(async (_id, revision) => revision + 1)

  act(() => state.current.pinTab('b'))

  act(() => state.current.patch({ scene: 'draft' }))

  vi.mocked(saveLocatedProject).mockImplementation(async p => [
    'project',
    { ...p, revision: p.revision + 1, assets: [{ file: 'a.png', name: 'a.png', kind: '图片', description: '', selected: false }] },
  ])

  await act(async () => { await state.current.importResources() })

  expect(saveLocatedProject).toHaveBeenCalledWith(expect.objectContaining({ active: 'b' }), true)

  expect(state.current.book?.assets[0].name).toBe('a.png')

  expect(state.current.tabs).toEqual(['a', 'b'])

  expect(state.current.page.scene).toBe('draft')

  expect(state.current.importing).toBe(false)
})

test('dropped files are delivered to the media import service', async () => {
  const state = setup()

  const files = [new File(['audio'], 'sound.wav')]

  vi.mocked(importDroppedMedia).mockImplementation(async p => [
    'project',
    { ...p, revision: p.revision + 1, assets: [{ file: 'a.wav', name: 'sound.wav', kind: '音频', description: '', selected: false }] },
  ])

  await act(async () => { await state.current.importResources(files) })

  expect(importDroppedMedia).toHaveBeenCalledWith(expect.objectContaining({ id: 'p' }), files)

  expect(state.current.book?.assets[0].name).toBe('sound.wav')
})

test('resource references belong to individual sections and removing them retains the library asset', async () => {
  const state = setup()

  vi.mocked(saveProject).mockImplementation(async p => ({ ...p, revision: p.revision + 1 }))

  const p = state.current.book!

  act(() => state.current.open({ ...p, assets: [{ file: 'a.png', name: 'a', kind: '图片', description: '', selected: false }] }))

  await act(async () => { state.current.setResourceReference('a.png', true); await state.current.flush() })

  expect(state.current.page.references).toEqual(['a.png'])

  expect(state.current.book?.assets[0].selected).toBe(true)

  await act(async () => { state.current.activate('b'); await state.current.flush() })

  expect(state.current.page.references).toEqual([])

  expect(state.current.book?.assets[0].selected).toBe(false)

  await act(async () => { state.current.activate('a'); await state.current.flush() })

  expect(state.current.page.references).toEqual(['a.png'])

  await act(async () => { state.current.setResourceReference('a.png', false); await state.current.flush() })

  expect(state.current.page.references).toEqual([])

  expect(state.current.book?.assets).toHaveLength(1)
})

test('creating a role with a local image saves its metadata and import together', async () => {
  const state = setup()

  const character = { id: 'role', name: '波仔', image: '', description: '毛绒角色' }

  const file = new File(['image'], 'role.png')

  vi.mocked(importDroppedMedia).mockImplementation(async p => [
    'project',
    {
      ...p,
      revision: p.revision + 1,
      characters: [{ ...character, image: 'saved.png' }],
      assets: [{ file: 'saved.png', name: 'role.png', kind: '图片', description: '', selected: false }],
    },
  ])

  await act(async () => { await state.current.saveCharacter(character, file) })

  expect(importDroppedMedia).toHaveBeenCalledWith(expect.objectContaining({ characters: [character] }), [file], 'role')

  expect(state.current.book?.characters?.[0].image).toBe('saved.png')

  expect(state.current.page.references).toEqual([])
})

test('character prompt updates only its role and leaves section text unchanged', async () => {
  const state = setup()

  const character = { id: 'r', name: '波仔', description: '旧提示词', image: 'a.png' }

  const p = state.current.book!

  act(() => state.current.open({ ...p, characters: [character, { ...character, id: 'other' }] }))

  vi.mocked(saveProject).mockImplementation(async p => ({ ...p, revision: p.revision + 1 }))

  act(() => state.current.updateCharacterPrompt('r', 'zh', '新角色提示词'))

  act(() => state.current.updateCharacterPrompt('r', 'en', 'English prompt'))

  act(() => state.current.updateCharacterDescription('r', '新角色描述'))

  await act(async () => { await state.current.flush() })

  expect(state.current.book?.characters?.map(c => c.prompt_zh)).toEqual(['新角色提示词', '旧提示词'])

  expect(state.current.book?.characters?.map(c => c.description)).toEqual(['新角色描述', '旧提示词'])

  expect(state.current.book?.characters?.map(c => c.prompt_en)).toEqual(['English prompt', ''])

  expect(state.current.page.prompt).toBe('')
})

test('coalesces edits and preserves the originating tab across a pending save', async () => {
  const state = setup()

  let release!: () => void

  const wait = new Promise<void>(resolve => { release = resolve })

  vi.mocked(saveProject).mockImplementation(async p => { await wait; return { ...p, revision: p.revision + 1 } })

  const patchA = state.current.patch

  act(() => patchA({ scene: 'first' }))

  act(() => state.current.activate('b'))

  act(() => state.current.patch({ scene: 'second' }))

  act(() => patchA({ prompt: 'from A' }))

  expect(saveProject).toHaveBeenCalledTimes(1)

  await act(async () => { release(); expect(await state.current.flush()).toBe(true) })

  expect(saveProject).toHaveBeenCalledTimes(2)

  expect(vi.mocked(saveProject).mock.calls[1][0].revision).toBe(3)

  expect(state.current.tabs).toEqual(['a', 'b'])

  expect(state.current.page.scene).toBe('second')

  expect(state.current.book?.acts[0].sections[0].prompt).toBe('from A')

  await act(async () => { state.current.closeTab('b'); await state.current.flush() })

  expect(state.current.tabs).toEqual(['a'])

  expect(state.current.page.scene).toBe('first')
})

test('单击打开新小节进入预览态，再单击另一个复用同一槽位', () => {
  const state = setupProject(['a', 'b', 'c'])

  expect(state.current.tabs).toEqual(['a'])

  expect(state.current.preview).toBeUndefined()

  act(() => state.current.activate('b'))

  expect(state.current.tabs).toEqual(['a', 'b'])

  expect(state.current.preview).toBe('b')

  act(() => state.current.activate('c'))

  expect(state.current.tabs).toEqual(['a', 'c'])

  expect(state.current.preview).toBe('c')
})

test('单击已打开的小节只切换，不改变预览归属', () => {
  const state = setupProject(['a', 'b', 'c'])

  act(() => state.current.activate('b'))

  act(() => state.current.pinTab('c'))

  expect(state.current.tabs).toEqual(['a', 'b', 'c'])

  expect(state.current.preview).toBe('b')

  act(() => state.current.activate('a'))

  expect(state.current.book?.active).toBe('a')

  expect(state.current.tabs).toEqual(['a', 'b', 'c'])

  expect(state.current.preview).toBe('b')
})

test('双击固定预览小节后不再被后续单击替换', () => {
  const state = setupProject(['a', 'b', 'c'])

  act(() => state.current.activate('b'))

  act(() => state.current.pinTab('b'))

  expect(state.current.preview).toBeUndefined()

  act(() => state.current.activate('c'))

  expect(state.current.tabs).toEqual(['a', 'b', 'c'])

  expect(state.current.preview).toBe('c')
})

test('直接双击未打开的小节以固定态打开', () => {
  const state = setupProject(['a', 'b', 'c'])

  act(() => state.current.pinTab('b'))

  expect(state.current.tabs).toEqual(['a', 'b'])

  expect(state.current.preview).toBeUndefined()
})

test('编辑预览小节会自动转为固定态', () => {
  const state = setup()

  act(() => state.current.activate('b'))

  expect(state.current.preview).toBe('b')

  act(() => state.current.patch({ scene: '编辑内容' }))

  expect(state.current.preview).toBeUndefined()

  expect(state.current.book?.acts[0].sections[1].scene).toBe('编辑内容')
})

test('拖拽页签重排到新位置', () => {
  const state = setupProject(['a', 'b', 'c', 'd'])

  act(() => state.current.pinTab('b'))

  act(() => state.current.pinTab('c'))

  act(() => state.current.pinTab('d'))

  expect(state.current.tabs).toEqual(['a', 'b', 'c', 'd'])

  act(() => state.current.moveTab('d', 1))

  expect(state.current.tabs).toEqual(['a', 'd', 'b', 'c'])
})

test('拖拽预览页签会固定它，且不影响其他小节仍是预览', () => {
  const state = setupProject(['a', 'b', 'c'])

  act(() => state.current.pinTab('b'))

  act(() => state.current.activate('c'))

  expect(state.current.preview).toBe('c')

  act(() => state.current.moveTab('c', 1))

  expect(state.current.preview).toBeUndefined()

  expect(state.current.tabs).toEqual(['a', 'c', 'b'])
})

test('拖拽未打开的页签或越界索引不改变状态', () => {
  const state = setupProject(['a', 'b', 'c'])

  act(() => state.current.moveTab('missing', 0))

  expect(state.current.tabs).toEqual(['a'])

  act(() => state.current.moveTab('a', 99))

  expect(state.current.tabs).toEqual(['a'])
})

test('关闭预览小节会清空预览归属并切回相邻页签', () => {
  const state = setupProject(['a', 'b', 'c'])

  act(() => state.current.activate('b'))

  act(() => state.current.closeTab('b'))

  expect(state.current.tabs).toEqual(['a'])

  expect(state.current.preview).toBeUndefined()

  expect(state.current.book?.active).toBe('a')
})

test('failed save retains draft and retries on flush', async () => {
  const state = setup()

  vi.mocked(saveSection).mockRejectedValueOnce('disk error').mockResolvedValueOnce(3)

  await act(async () => { state.current.patch({ scene: 'draft' }); expect(await state.current.flush()).toBe(false) })

  expect(state.current.failure).toBe('disk error')

  expect(state.current.page.scene).toBe('draft')

  await act(async () => { expect(await state.current.flush()).toBe(true) })

  expect(state.current.failure).toBe('')

  expect(state.current.book?.revision).toBe(3)
})

test('typing batches one section and flush bypasses the delay', async () => {
  vi.useFakeTimers()

  const state = setup()

  vi.mocked(saveSection).mockImplementation(async (_, revision) => revision + 1)

  act(() => state.current.patch({ scene: 'a' }))

  act(() => state.current.patch({ scene: 'ab' }))

  expect(state.current.saving).toBe(true)

  expect(saveSection).not.toHaveBeenCalled()

  await act(async () => { await vi.advanceTimersByTimeAsync(350) })

  expect(saveSection).toHaveBeenCalledExactlyOnceWith('p', 2, expect.objectContaining({ id: 'a', scene: 'ab' }))

  await act(async () => { state.current.patch({ prompt: 'x' }); expect(await state.current.flush()).toBe(true) })

  await act(async () => { await vi.advanceTimersByTimeAsync(500) })

  expect(saveSection).toHaveBeenCalledTimes(2)

  expect(saveProject).not.toHaveBeenCalled()

  expect(state.current.book?.revision).toBe(4)
})

test('legacy response requests a full save once', async () => {
  const state = setup()

  vi.mocked(saveSection).mockResolvedValueOnce(null)

  vi.mocked(saveProject).mockImplementation(async p => ({ ...p, revision: p.revision + 1 }))

  await act(async () => { state.current.patch({ scene: 'legacy' }); await state.current.flush() })

  expect(saveProject).toHaveBeenCalledTimes(1)

  expect(state.current.book?.revision).toBe(3)
})

test('flush waits for an in-flight save and retries the latest edit on failure', async () => {
  const state = setup()

  let reject!: (error: Error) => void

  vi.mocked(saveSection)
    .mockImplementationOnce(
      () =>
        new Promise((_, fail) => { reject = fail }),
    )
    .mockResolvedValueOnce(3)

  await act(async () => {
    state.current.patch({ scene: 'first' })

    const writing = state.current.flush()

    expect(state.current.flush()).toBe(writing)

    state.current.patch({ scene: 'latest' })

    reject(Error('offline'))

    expect(await writing).toBe(false)
  })

  await act(async () => { expect(await state.current.flush()).toBe(true) })

  expect(saveSection).toHaveBeenLastCalledWith('p', 2, expect.objectContaining({ scene: 'latest' }))

  expect(saveProject).not.toHaveBeenCalled()
})

test('story tab survives category and section activation and closes independently', async () => {
  const state = setup()

  vi.mocked(saveProject).mockImplementation(async p => ({ ...p, revision: p.revision + 1 }))

  act(() => state.current.openCategory(ROOT_ID))

  expect(state.current.storyOpen).toBe(true)

  expect(state.current.category?.id).toBe(ROOT_ID)

  act(() => state.current.openCategory('c'))

  expect(state.current.storyOpen).toBe(true)

  expect(state.current.category?.id).toBe('c')

  await act(async () => { state.current.activate('b'); await state.current.flush() })

  expect(state.current.storyOpen).toBe(true)

  expect(state.current.category).toBeUndefined()

  act(() => state.current.openCategory(ROOT_ID))

  expect(state.current.tabs).toContain('b')

  act(() => state.current.closeStory())

  expect(state.current.storyOpen).toBe(false)

  expect(state.current.category).toBeUndefined()

  expect(state.current.tabs).toContain('b')
})

test('custom rules save, update and remove through the project revision queue', async () => {
  const state = setup()

  vi.mocked(saveProject).mockImplementation(async p => ({ ...p, revision: p.revision + 1 }))

  const rule = {
    id: 'rule',
    name: '角色一致性',
    scope: 'story',
    field: 'scene',
    enabled: true,
    inherit: true,
    instructions: '保留原声',
    input_template: '## 台词',
  }

  await act(async () => { state.current.saveWorkflowRule(rule); await state.current.flush() })

  expect(saveProject).toHaveBeenLastCalledWith(expect.objectContaining({ workflow_rules: [rule] }), false)

  const revision = state.current.book!.revision

  await act(async () => { state.current.saveWorkflowRule({ ...rule, enabled: false }); await state.current.flush() })

  expect(state.current.book?.workflow_rules).toEqual([{ ...rule, enabled: false }])

  expect(state.current.book?.revision).toBeGreaterThan(revision)

  await act(async () => { state.current.removeWorkflowRule(rule.id); await state.current.flush() })

  expect(state.current.book?.workflow_rules).toEqual([])

  expect(state.current.page.scene).toBe('')
})

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'

import { agentReply, chooseModel, generate, stop } from '@studio/ipc-client'

import { App } from './App'

vi.mock('@studio/ipc-client', () => ({
  desktop: true,
  agentReply: vi.fn(async () => 'CAM.01 请补充尺度'),
  getCurrentWindow: () => ({
    isMaximized: async () => false,
    onResized: async () => () => {},
    onCloseRequested: async () => () => {},
  }),
  chooseModel: vi.fn(async () => ({ name: 'tiny', architecture: 'qwen2', context: 4096 })),
  unloadModel: vi.fn(),
  generate: vi.fn(async () => ({ expanded: null, zh: '雨停了', en: 'The rain stops.' })),
  stop: vi.fn(async () => undefined),
}))

afterEach(() => {
  cleanup()

  vi.clearAllMocks()

  vi.unstubAllGlobals()
})

async function load() {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )

  render(<App />)

  fireEvent.click(screen.getByRole('button', { name: '选择本地模型' }))

  fireEvent.click(screen.getByText('选择本地模型…'))

  await screen.findByText('tiny')
}

test('editing both inputs preserves both drafts and bypasses expansion for a direct prompt', async () => {
  await load()

  const scene = screen.getByLabelText('剧本 / 场景') as HTMLTextAreaElement

  const prompt = screen.getByLabelText('提示词')

  fireEvent.change(scene, { target: { value: '小巷' } })

  fireEvent.click(screen.getByRole('switch'))

  fireEvent.change(prompt, { target: { value: '雨停' } })

  expect((screen.getByRole('switch') as HTMLInputElement).disabled).toBe(true)

  fireEvent.click(await screen.findByRole('button', { name: /提示词检查/ }))

  fireEvent.change(screen.getByRole('combobox', { name: '视频规则' }), { target: { value: 'seedance' } })

  fireEvent.change(screen.getByRole('combobox', { name: '镜头用途' }), { target: { value: 'wide' } })

  fireEvent.click(screen.getByRole('button', { name: 'AI 审读' }))

  await screen.findByText('CAM.01 请补充尺度')

  expect(agentReply).toHaveBeenCalledWith(expect.any(String), expect.stringContaining('主体占比'), 'review-seedance', expect.any(Function))

  expect(prompt).toHaveProperty('value', '雨停')

  fireEvent.click(screen.getByRole('button', { name: '优化提示词' }))

  await waitFor(() => expect(screen.getByLabelText('提示词')).toHaveProperty('value', '雨停了'))

  fireEvent.click(screen.getByText('英文'))

  expect(screen.getByLabelText('提示词')).toHaveProperty('value', 'The rain stops.')

  expect(generate).toHaveBeenCalledWith(
    expect.objectContaining({
      prompt_guidance: expect.stringContaining('主体占比'),
      profile: 'seedance',
      source: 'prompt',
      expand: false,
      seconds: 8,
      text: '雨停',
      scene: '小巷',
    }),
    expect.any(Function),
    expect.objectContaining({ taskId: expect.any(String), sectionId: expect.any(String) }),
    expect.any(Function),
  )

  fireEvent.change(screen.getByLabelText('提示词'), { target: { value: '' } })

  fireEvent.click(screen.getByText('中文'))

  fireEvent.change(screen.getByLabelText('提示词'), { target: { value: '' } })

  expect(scene.value).toBe('小巷')

  fireEvent.click(await screen.findByRole('button', { name: '创作设置' }))

  fireEvent.click(screen.getByRole('button', { name: /生成/ }))

  await waitFor(() =>
    expect(generate).toHaveBeenLastCalledWith(
      expect.objectContaining({ source: 'scene', expand: true }),
      expect.any(Function),
      expect.objectContaining({ taskId: expect.any(String), sectionId: expect.any(String) }),
      expect.any(Function),
    ),
  )
})

test('failed replacement keeps the active model', async () => {
  await load()

  vi.mocked(chooseModel).mockRejectedValueOnce('缺少模型分片')

  fireEvent.click(screen.getByText('tiny'))

  fireEvent.click(screen.getByText('选择本地模型…'))

  await screen.findByRole('alert')

  expect(screen.getByText('tiny')).toBeTruthy()
})

test('stop button cancels a pending generation', async () => {
  await load()

  let reject!: (e: string) => void

  vi.mocked(generate).mockImplementationOnce((_req, _progress, _target, started) => {
    started()

    return new Promise((_, r) => { reject = r })
  })

  fireEvent.change(screen.getByLabelText('剧本 / 场景'), { target: { value: '雨停' } })

  fireEvent.click(await screen.findByRole('button', { name: '创作设置' }))

  fireEvent.click(screen.getByRole('button', { name: /生成/ }))

  fireEvent.click(await screen.findByRole('button', { name: '停止生成' }))

  expect(stop).toHaveBeenCalledOnce()

  reject('已停止生成')

  await screen.findByRole('button', { name: '创作设置' })
})

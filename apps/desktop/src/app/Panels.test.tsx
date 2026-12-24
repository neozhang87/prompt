import { render, fireEvent, screen, cleanup } from '@testing-library/react'
import { test, expect, vi, afterEach } from 'vitest'

import { App } from './App'

vi.mock('@studio/ipc-client', () => ({
  desktop: false,
  listProjectSummaries: async () => ['base', []],
  saveLocatedProject: async (p: object) => ['base/test', { ...p, id: 'id', revision: 1 }],
  saveProject: async (p: { revision: number }) => ({
    ...p,
    revision: p.revision + 1,
  }),
}))

afterEach(() => {
  cleanup()

  vi.restoreAllMocks()

  Reflect.deleteProperty(Element.prototype, 'scrollIntoView')

  Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal')
})

test('existing prompt shows live checks and clears them with the text', async () => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )

  try {
    render(<App />)

    const input = screen.getByLabelText('提示词')

    expect(screen.queryByText('提示词检查')).toBeNull()

    fireEvent.change(input, {
      target: { value: '(S1) <d>[Chinese] 今天下雨了</d>' },
    })

    fireEvent.click(await screen.findByRole('button', { name: /提示词检查/ }))

    expect(await screen.findByText('台词约 1.3 秒，片段时长 8 秒')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '关闭' }))

    fireEvent.change(input, { target: { value: '' } })

    expect(screen.queryByRole('button', { name: /提示词检查/ })).toBeNull()
  } finally {
    vi.unstubAllGlobals()
  }
})

test('toggle both panels independently', async () => {
  const { container } = render(<App startup={async () => null} />)

  expect(screen.queryByText('选择本地模型')).toBeNull()

  fireEvent.click(await screen.findByRole('button', { name: /临时创作/ }))

  const menu = await screen.findByTitle('隐藏菜单栏')

  const assets = screen.getByTitle('隐藏项目素材配置')

  const state = () => [
    container.querySelector('.appFrame')!.classList.contains('menuHidden'),
    container.querySelector<HTMLElement>('#project-materials-slot')!.hidden,
  ]

  expect(state()).toEqual([false, false])

  fireEvent.click(menu)

  expect(state()).toEqual([true, false])

  fireEvent.click(assets)

  expect(state()).toEqual([true, true])

  fireEvent.click(menu)

  expect(state()).toEqual([false, true])

  fireEvent.click(assets)

  expect(state()).toEqual([false, false])
})

test('dashboard creates a project and mounts its editor and materials', async () => {
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    value: function (this: HTMLDialogElement) {
      this.open = true
    },
    configurable: true,
  })

  Object.defineProperty(Element.prototype, 'scrollIntoView', {
    value: vi.fn(),
    configurable: true,
  })

  render(<App startup={async () => null} />)

  const create = await screen.findByText('新建项目')

  await vi.waitFor(() => expect((create as HTMLButtonElement).disabled).toBe(false))

  fireEvent.click(create)

  const vocabularyTemplate = screen.getByRole('button', { name: /^词汇微课/ })

  fireEvent.click(vocabularyTemplate)

  expect(vocabularyTemplate.getAttribute('aria-pressed')).toBe('true')

  expect(await screen.findByText('围绕词汇理解、场景示范、独立练习及反馈组织课程。')).toBeTruthy()

  fireEvent.click(screen.getByText('全局设定（可选）'))

  fireEvent.change(screen.getByLabelText('项目名称'), {
    target: { value: '测试项目' },
  })

  fireEvent.change(screen.getByLabelText('中文设定'), {
    target: { value: '森林' },
  })

  fireEvent.click(screen.getByText('创建并打开'))

  expect(await screen.findByRole('tab', { name: '第 1 章 / 第 1 节' })).toBeTruthy()

  expect(screen.getByText('项目素材配置')).toBeTruthy()

  const rail = screen.getByRole('navigation', { name: '工作区导航' })

  expect(Array.from(rail.querySelectorAll('button'), button => button.textContent)).toEqual(['章节', '角色', '资源', '规则'])

  fireEvent.click(screen.getByTitle('编辑全局设定'))

  expect(screen.getByLabelText('画面比例')).toBeTruthy()

  expect(screen.queryByLabelText('摄影稳定性')).toBeNull()

  expect(screen.getByText('高级设定')).toBeTruthy()

  expect(screen.getByRole('button', { name: '摄影与构图' })).toBeTruthy()

  fireEvent.click(screen.getByRole('button', { name: '补充设定' }))

  expect(((await screen.findByLabelText('中文设定')) as HTMLTextAreaElement).value).toBe('森林')

  expect(screen.queryByLabelText('流程模板')).toBeNull()

  expect(screen.queryByLabelText('项目名称')).toBeNull()

  fireEvent.click(screen.getByText('取消'))

  fireEvent.click(screen.getByTitle('测试项目'))

  expect((screen.getByLabelText('流程模板') as HTMLSelectElement).value).toBe('education.vocabulary@1')

  expect(screen.getByText('故事简介与创作目标')).toBeTruthy()

  fireEvent.click(screen.getByRole('button', { name: '故事大纲' }))

  expect(screen.getByLabelText('故事大纲')).toBeTruthy()

  fireEvent.click(screen.getByRole('button', { name: '规则与检查' }))

  expect(screen.getByText('当前阶段检查')).toBeTruthy()

  fireEvent.click(screen.getByRole('button', { name: '故事概览' }))

  const agent = screen.getByTitle('本地智能体') as HTMLButtonElement

  expect(agent.disabled).toBe(false)

  fireEvent.click(agent)

  expect(screen.getByRole('complementary', { name: '本地智能体' }).hidden).toBe(false)

  fireEvent.click(screen.getByTitle('角色管理'))

  expect(agent.disabled).toBe(false)

  expect(screen.getByRole('complementary', { name: '本地智能体' }).hidden).toBe(false)

  fireEvent.click(screen.getByTitle('章节管理'))

  expect(screen.getByRole('tab', { name: '测试项目' }).getAttribute('aria-selected')).toBe('true')

  fireEvent.click(screen.getByText('项目首页'))

  expect(await screen.findByText('新建项目')).toBeTruthy()

  expect(screen.getByRole('complementary', { name: '本地智能体' }).hidden).toBe(false)

  fireEvent.click(screen.getByTitle('本地智能体'))

  expect(screen.queryByRole('complementary', { name: '本地智能体' })).toBeNull()
})

test('interface language switches independently of the prompt and routed workspace', async () => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )

  Object.defineProperty(Element.prototype, 'scrollIntoView', {
    value: vi.fn(),
    configurable: true,
  })

  async function choose(trigger: string, name: string) {
    fireEvent.keyDown(screen.getByRole('button', { name: trigger }), {
      key: 'ArrowDown',
    })

    fireEvent.click(await screen.findByRole('menuitemradio', { name }))
  }

  try {
    render(<App startup={async () => null} />)

    await choose('界面语言', 'English')

    expect(localStorage.getItem('studio.uiLanguage')).toBe('en')

    expect(document.documentElement.lang).toBe('en')

    fireEvent.click(await screen.findByRole('button', { name: 'Scratchpad' }))

    const scene = await screen.findByLabelText('Script / Scene')

    fireEvent.change(scene, { target: { value: '雨后的街道' } })

    await choose('Interface language', '简体中文')

    expect(screen.getByLabelText('剧本 / 场景')).toBe(scene)

    expect((scene as HTMLTextAreaElement).value).toBe('雨后的街道')

    expect(screen.getByRole('button', { name: '中文' }).getAttribute('aria-pressed')).toBe('true')

    fireEvent.click(screen.getByRole('button', { name: '项目首页' }))

    expect(await screen.findByText('开始创作')).toBeTruthy()
  } finally {
    vi.unstubAllGlobals()
  }
})

test('rule center edits a project rule and exposes its template in the matching field', async () => {
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    value: function (this: HTMLDialogElement) {
      this.open = true
    },
    configurable: true,
  })

  Object.defineProperty(HTMLDialogElement.prototype, 'close', {
    value: function (this: HTMLDialogElement) {
      this.open = false
    },
    configurable: true,
  })

  Object.defineProperty(Element.prototype, 'scrollIntoView', {
    value: vi.fn(),
    configurable: true,
  })

  try {
    render(<App startup={async () => null} />)

    const create = await screen.findByText('新建项目')

    await vi.waitFor(() => expect((create as HTMLButtonElement).disabled).toBe(false))

    fireEvent.click(create)

    fireEvent.change(screen.getByLabelText('项目名称'), {
      target: { value: '规则测试' },
    })

    fireEvent.click(screen.getByText('创建并打开'))

    await screen.findByRole('tab', { name: '第 1 章 / 第 1 节' })

    fireEvent.click(screen.getByTitle('规则管理'))

    fireEvent.click(screen.getByRole('button', { name: '新增规则' }))

    fireEvent.change(screen.getByLabelText('规则名称'), {
      target: { value: '动作规范' },
    })

    fireEvent.change(screen.getByLabelText('适用范围'), {
      target: { value: 'clip' },
    })

    fireEvent.change(screen.getByLabelText('适用字段'), {
      target: { value: 'scene' },
    })

    fireEvent.change(screen.getByLabelText('规则内容'), {
      target: { value: '明确动作落点' },
    })

    fireEvent.change(screen.getByLabelText('输入模板（可选）'), {
      target: { value: '## 动作' },
    })

    fireEvent.click(screen.getByTitle('章节管理'))

    const scene = screen.getByLabelText('剧本 / 场景')

    const card = scene.closest('section')!

    const trigger = Array.from(card.querySelectorAll('button')).find(button => button.textContent?.startsWith('检测'))!

    fireEvent.click(trigger)

    expect(await screen.findByText('明确动作落点')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '插入模板' }))

    expect((scene as HTMLTextAreaElement).value).toBe('## 动作')
  } finally {
    Reflect.deleteProperty(HTMLDialogElement.prototype, 'close')
  }
})

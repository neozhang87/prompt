import { cleanup, waitFor, render, fireEvent, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, test, expect, vi } from 'vitest'

import { DirectionPanel } from './DirectionPanel'
import { labels, readDirection, parseReply, serialize } from './storyDraft'

const { reply, stopTask } = vi.hoisted(() => ({ reply: vi.fn(), stopTask: vi.fn(async () => {}) }))
vi.mock('@studio/ipc-client', async original => ({ ...await original<object>(), agentReply: reply, stop: stopTask }))
afterEach(() => { cleanup(); reply.mockReset(); stopTask.mockClear() })

test('创作方向保留原想法、校验回填且不要求最终选择', async () => {
  let saved = ''

  function Story() {
    const [value, set] = useState('电梯偶尔显示18层')

    saved = value

    return (
      <DirectionPanel
        busy={false}
        value={value}
        update={set}
        project={{
          id: 'abc',
          name: '内部名称',
          revision: 1,
          zh: '',
          en: '',
          assets: [],
          workflow_template: 'film.series@1',
          global_settings: {
            'business.episodeCount': { label: '计划集数', value: '200', constraint: 'default' },
            'video.episodeDuration': { label: '单集目标时长', value: '120', constraint: 'default' },
            'business.audience': { label: '目标受众', value: '悬疑观众', constraint: 'default' },
            'business.emotion': { label: '情绪基调', value: '克制紧张', constraint: 'default' },
            'art.styleAnchor': { label: '画风', value: '波仔羊毛毡', constraint: 'locked' },
            'business.prohibitions': { label: '禁止', value: '提前揭晓答案', constraint: 'locked' },
          },
        }}
      />
    )
  }

  render(<Story />)

  const change = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })

  fireEvent.click(screen.getByText('外部 AI 协同'))

  await screen.findByText('① 基础模板预览')
  const prompt = (screen.getByLabelText('创作提示词') as HTMLTextAreaElement).value

  expect(prompt).toContain('200 集')

  expect(prompt).toContain('120 秒')

  expect(prompt).toContain('追看下一集')

  expect(prompt).not.toMatch(/9:16|波仔|羊毛毡|提前揭晓答案|仅检查|定妆图|画面比例/)

  expect(prompt).not.toMatch(/video\.aspectRatio|内部名称/)

  await waitFor(() => expect((screen.getByLabelText('待导入结果') as HTMLTextAreaElement).disabled).toBe(false))
  change('待导入结果', '## 一句话核心构想\n内容')

  expect((screen.getByText('解析回填并执行检测') as HTMLButtonElement).disabled).toBe(false)

  change('待导入结果', ['一句话核心构想', '主题与观众体验', '创作方向比较', '篇幅可行性', '待确认事项'].map(x => '## ' + x + '\n内容').join('\n'))

  fireEvent.click(screen.getByText('解析回填并执行检测'))

  expect(readDirection(saved).approved).toBe(1)

  expect(screen.queryByLabelText('最终选择')).toBeNull()

  expect(readDirection(saved).parts[0]).toBe('电梯偶尔显示18层')
})

test('桌面连续短剧契约与命令行模板一致', async () => {
  const { readFileSync } = await import('node:fs')

  const template = await import('../workflow/series-direction.json')

  expect(template.default).toEqual(JSON.parse(readFileSync('../../docs/prompt-workflows/templates/film-series.json', 'utf8')))
})

test('按步骤映射，重复和未知字段不写入', () => {
  const reply = parseReply(1, '## 主要人物\n甲\n## 主要人物\n乙\n## 世界规则\n夜晚\n## 篇幅可行性\n未知')

  expect(reply.values).toEqual({ world: '夜晚' })

  const d = readDirection('原始创意')

  d.fields[1] = reply.values

  expect(readDirection(serialize(d))).toEqual({ ...d, fields: expect.any(Array) })

  expect(readDirection(serialize(d)).fields[1].world).toBe('夜晚')
})

test('兼容旧版方向草案', () => {
  const raw = '<!-- prompt-studio:direction:1 -->\n草案' + labels.map((name, i) => '\n\n# ' + name + '\n' + (i === 6 ? '## 一句话核心构想\n旧文' : '')).join('')

  expect(readDirection(raw).fields[0].core_concept).toBe('旧文')
})

test('旧版缺少最终选择时只把创意和有效条件发给 AI，按需附上当前草稿', async () => {
  const draft = readDirection('夜班管理员发现电梯显示18层')
  draft.parts[1] = '200'
  draft.parts[2] = '120'
  draft.fields[0].core_concept = '旧稿里的长篇回复'
  draft.fields[1].world = '下一步的世界规则'
  draft.approved = 1
  const raw = serialize(draft).replace('\n\n<!-- story-field -->\n# 最终选择\n', '').replace(/\n/g, '\r\n')
  expect(readDirection(raw).fields[1].world).toBe('下一步的世界规则')
  render(<DirectionPanel busy={false} value={raw} update={() => {}} project={{
    id: 'legacy', name: 'legacy', revision: 1, zh: '', en: '', assets: [], workflow_template: 'film.series@1',
    global_settings: { 'video.episodeDuration': { label: '时长', value: '34.5', constraint: 'locked', custom: true } },
  }} />)
  fireEvent.click(screen.getByText('外部 AI 协同'))
  await screen.findByText('① 基础模板预览')
  const prompt = () => (screen.getByLabelText('创作提示词') as HTMLTextAreaElement).value
  expect(prompt()).toContain('夜班管理员发现电梯显示18层')
  expect(prompt()).toContain('200 集')
  expect(prompt()).toContain('34.5 秒')
  expect(prompt()).toMatch(/^你是一名.*资深编剧/)
  expect(prompt()).toContain('直接创作一套')
  expect(prompt()).toContain('## 核心创作方案')
  expect(prompt()).not.toMatch(/比较|推荐一种|备选/)
  expect(prompt().match(/^## /gm)).toHaveLength(5)
  expect(prompt()).not.toMatch(/120|旧稿里的|下一步的|story-field|prompt-studio|建议集数|^# |\n\n\n/m)
  await waitFor(() => expect((screen.getByLabelText('待导入结果') as HTMLTextAreaElement).disabled).toBe(false))
  fireEvent.click(screen.getByLabelText('将本步已有草案发给 AI 继续修改'))
  expect(prompt()).toContain('旧稿里的长篇回复')
  expect(prompt()).not.toContain('下一步的世界规则')
})

test('新方案和旧标题回填同一个字段，保存后可恢复', () => {
  const draft = readDirection('创意')
  for (const title of ['核心创作方案', '创作方向比较']) {
    const parsed = parseReply(0, '## ' + title + '\n人物的选择')
    expect(parsed.values.directions).toBe('人物的选择')
    draft.fields[0] = parsed.values
    expect(readDirection(serialize(draft)).fields[0].directions).toBe('人物的选择')
  }
})

const story = { id: 'demo', name: 'demo', revision: 0, zh: '', en: '', assets: [], workflow_template: 'film.series@1' }
const custom = '请围绕电梯里的无主旧物设计悬念，写清管理员的行动如何改变住户的处境。'

test('内置模型按参数生成指令，扩写使用同一份提示词', async () => {
  reply.mockResolvedValueOnce(custom).mockResolvedValueOnce('## 一句话核心构想\n旧物')
  render(<DirectionPanel project={story} value="电梯里出现旧物" busy={false} update={() => {}} />)
  fireEvent.click(screen.getByText('外部 AI 协同'))
  await screen.findByText('① 内置 AI 生成的提示词')
  expect(reply.mock.calls[0][2]).toBe('story-instruction')
  expect(JSON.parse(reply.mock.calls[0][1]).原始创意).toBe('电梯里出现旧物')
  const prompt = (screen.getByLabelText('创作提示词') as HTMLTextAreaElement).value
  expect(prompt).toContain(custom)
  expect(prompt.match(/^## /gm)).toHaveLength(5)
  fireEvent.click(screen.getByText('本地 AI 扩写'))
  await waitFor(() => expect((screen.getByLabelText('待导入结果') as HTMLTextAreaElement).value).toContain('旧物'))
  expect(reply.mock.calls[1].slice(1, 3)).toEqual([prompt, 'chat'])
})

test('拒绝错误规格，允许重试，关闭时停止任务', async () => {
  reply.mockResolvedValueOnce(custom + '全剧8888集？').mockReturnValueOnce(new Promise(() => {}))
  render(<DirectionPanel project={story} value="电梯" busy={false} update={() => {}} />)
  fireEvent.click(screen.getByText('外部 AI 协同'))
  await screen.findByText(/与设定不符/)
  expect(screen.getByText('① 基础模板预览')).toBeTruthy()
  fireEvent.click(screen.getByText('内置 AI 生成提示词'))
  fireEvent.click(screen.getByLabelText('关闭'))
  expect(stopTask).toHaveBeenCalledTimes(1)
})

test('拒绝把编剧写成主角，参数变化后重新生成', async () => {
  reply.mockResolvedValueOnce('你是一名夜班管理员，电梯里突然出现了陌生人的旧物，请你仔细调查这些物品。')
    .mockResolvedValueOnce(custom).mockResolvedValueOnce(custom)
  const panel = (value: string) => <DirectionPanel project={story} value={value} busy={false} update={() => {}} />
  const view = render(panel('电梯'))
  fireEvent.click(screen.getByText('外部 AI 协同'))
  await screen.findByText(/没有返回可直接使用的编剧指令/)
  fireEvent.click(screen.getByText('内置 AI 生成提示词'))
  await screen.findByText('① 内置 AI 生成的提示词')
  fireEvent.click(screen.getByLabelText('关闭'))
  view.rerender(panel('修改后的电梯故事'))
  fireEvent.click(screen.getByText('外部 AI 协同'))
  await screen.findByText('① 内置 AI 生成的提示词')
  expect(JSON.parse(reply.mock.calls[2][1]).原始创意).toBe('修改后的电梯故事')
})

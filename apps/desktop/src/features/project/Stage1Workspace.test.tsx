import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, expect, test, vi } from 'vitest'

import type { Project } from '@studio/ipc-client'

import { StoryWorkspace } from './StoryWorkspace'
import { rootAct } from './tree'

const { reply, stopTask } = vi.hoisted(() => ({ reply: vi.fn(), stopTask: vi.fn(async () => {}) }))
vi.mock('@studio/ipc-client', async original => ({
  ...(await original<object>()),
  agentReply: reply,
  stop: stopTask,
  mediaUrl: (_base: string, file: string) => file,
}))

afterEach(() => {
  cleanup()
  reply.mockReset()
  stopTask.mockClear()
})

function makeProject(): Project {
  return {
    id: 'p-drama-1',
    name: '破眼鉴真',
    revision: 1,
    zh: '',
    en: '',
    overview: '',
    scene: '',
    assets: [{ file: 'hero.png', name: '林澈', kind: 'image', description: '黑色冲锋衣', selected: true }],
    characters: [{ id: 'role-1', name: '林澈头像资产', image: 'hero.png', description: '短发黑衣', appearances: [] }],
    acts: [],
    sections: [],
    active: '',
    workflow_template: 'film.series@1',
    global_settings: {
      'business.episodeCount': { label: '计划集数', value: '60', constraint: 'default' },
      'video.episodeDuration': { label: '单集目标时长', value: '75', constraint: 'default' },
      'art.styleAnchor': { label: '画风', value: '@craft_plush_diorama 羊毛毡', constraint: 'locked' },
      'business.prohibitions': { label: '禁止', value: '禁止血腥镜头', constraint: 'locked' },
    },
  }
}

function Harness() {
  const [project, setProject] = useState<Project>(makeProject)
  return (
    <StoryWorkspace
      project={project}
      base="/tmp"
      category={rootAct(project)}
      busy={false}
      issues={[]}
      onTemplate={workflow_template => setProject(p => ({ ...p, workflow_template }))}
      onSettings={() => {}}
      onOpenRole={() => {}}
      onSaveCharacter={async () => {}}
      onSaveAsset={async () => {}}
      onChange={(_id, fields) => setProject(p => ({ ...p, ...fields }))}
      onStoryStage={(story_stage, overview) => setProject(p => ({ ...p, story_stage, ...(overview !== undefined ? { overview } : {}) }))}
    />
  )
}

test('纯剧情阶段 1A → 1B 全闭环：隔离资产画风、外部协同三层容错、反派动机阻断与锁定导出', async () => {
  render(<Harness />)

  // 1. 布局校验：保留底部资产栏，右侧栏「全局设定」在「阶段 1 质检门」上方，同时标明纯剧情隔离
  expect(screen.getByText('林澈头像资产')).toBeTruthy()
  expect(screen.getByText(/纯剧情隔离已生效/)).toBeTruthy()
  const settingsHeading = screen.getByRole('heading', { name: /全局设定/ })
  const checkHeading = screen.getByRole('heading', { name: /阶段 1 质检门/ })
  expect(settingsHeading.compareDocumentPosition(checkHeading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

  // 2. 极简种子输入：填写 1 句想法，打开外部 AI 协同抽屉
  fireEvent.change(screen.getByLabelText(/一句话想法/), {
    target: { value: '外卖员林澈觉醒每日限 3 次辨识待交易物真伪的能力，对抗古玩黑市周老板' },
  })

  fireEvent.click(screen.getByRole('button', { name: '外部 AI 协同' }))
  const promptArea = (await screen.findByLabelText('直出协议提示词')) as HTMLTextAreaElement
  expect(promptArea.value).toContain('[PROMPT_STUDIO_TASK]')
  expect(promptArea.value).toContain('step: stage1a')
  expect(promptArea.value).not.toMatch(/craft_plush_diorama|羊毛毡|禁止血腥镜头|黑色冲锋衣/)

  const hashMatch = promptArea.value.match(/input_hash:\s*([0-9a-f]+)/)
  expect(hashMatch).toBeTruthy()
  const hash1A = hashMatch![1]

  // 3. 粘贴带寒暄和中文引号的脏 JSON，自动清洗并合入 1A 提案卡
  const dirty1A = `没问题！为你生成 2 套提案：
\`\`\`json
{
  “meta”：{ “step”：“stage1a”， “schema_version”：“1.0”， “input_hash”：“${hash1A}”， },
  “data”：{
    “proposals”：[
      {
        “title”：“破眼鉴真”，
        “genreTags”：[“都市异能”， “鉴宝爽剧”]，
        “logline”：“外卖员每日限3次辨真伪，掀翻古玩黑市。”，
        “coreLoop”：“送单遇局→限次鉴真→反杀设局人”，
        “openingHook”：“送外卖撞见周老板用假玉镯骗走拆迁款”，
      }，
      {
        “title”：“三眼当铺”，
        “genreTags”：[“悬疑商战”]，
        “logline”：“三次辨真伪倒计时下的典当行生死赌局。”，
        “coreLoop”：“暗标竞价→真伪心理战→抽丝剥茧”，
        “openingHook”：“雨夜典当行收进一枚带血伪印”，
      }，
    ]，
  }，
}
\`\`\``

  fireEvent.change(screen.getByLabelText('粘贴外部 AI 回复'), { target: { value: dirty1A } })
  expect(await screen.findByText(/Layer 1 · 代码硬解析通过/)).toBeTruthy()
  expect(screen.getByText(/已修复中文全角双引号/)).toBeTruthy()

  fireEvent.click(screen.getByRole('button', { name: /合入所选（2 项）/ }))

  // 验证 2 张提案卡已渲染并带有来源角标
  expect(await screen.findByText('1. 破眼鉴真')).toBeTruthy()
  expect(screen.getByText('2. 三眼当铺')).toBeTruthy()
  expect(screen.getAllByText('外部 AI').length).toBeGreaterThanOrEqual(2)

  // 4. 进入 1B 立项设定包，测试步骤串台拦截 + 反派动机 P0 阻断 + 解锁清零锁定
  fireEvent.click(screen.getByRole('button', { name: /基于此方向生成立项设定包/ }))
  const prompt1B = (await screen.findByLabelText('直出协议提示词')) as HTMLTextAreaElement
  expect(prompt1B.value).toContain('step: stage1b')
  const hash1B = prompt1B.value.match(/input_hash:\s*([0-9a-f]+)/)![1]

  // 故意粘贴 1A 回复 → 必须触发串台拦截且禁用合入按钮
  fireEvent.change(screen.getByLabelText('粘贴外部 AI 回复'), { target: { value: dirty1A } })
  expect(await screen.findByText('步骤串台拦截')).toBeTruthy()
  expect((screen.getByRole('button', { name: /合入所选/ }) as HTMLButtonElement).disabled).toBe(true)

  // 粘贴合法 1B JSON，但反派动机为空 → 合入后阻断锁定
  const bibleJson = JSON.stringify({
    meta: { step: 'stage1b', schema_version: '1.0', input_hash: hash1B },
    data: {
      positioning: {
        title: '破眼鉴真',
        logline: '外卖员每日限3次鉴真眼掀翻古玩黑市。',
        genre: '都市异能',
        audience: '短剧观众',
        tone: '爽感悬疑',
        scale: '60集×75秒',
        coreHook: '3次上限的生死赌局',
      },
      coreRules: {
        premise: '每日限3次辨识待交易物真伪',
        trigger: '徒手接触待交易物品',
        costLimit: '超3次暂时失明6小时',
        hardTaboos: '不可鉴定非交易物品',
      },
      characters: [
        {
          name: '林澈',
          role: 'protagonist',
          goal: '替父洗冤还债',
          flawOrSecret: '容易冲动接赌局',
          motivation: '守住家里唯一老宅与父亲清白',
          relationship: '被周老板陷害',
          voiceSheet: '短句直给，常拿跑单倒计时打比方',
        },
        {
          name: '周老板',
          role: 'antagonist',
          goal: '垄断古玩街定价权',
          flawOrSecret: '暗中欠顾爷巨款',
          motivation: '',
          relationship: '林澈宿敌',
          voiceSheet: '慢条斯理，爱叫小兄弟',
        },
      ],
      progression: {
        coreLoop: '送单遇局→限次鉴真→借势反杀',
        escalationPath: '夜市散户→行会大佬→幕后顾爷',
        tensionMechanism: '每日次数倒计时与身份暴露危机',
      },
      rhythmAnchors: {
        goldenOpening: '第1集识破假玉镯救下老人',
        paywallHooks: '第10集次数耗尽遭围堵反杀',
        finaleTone: '公开揭穿顾爷全产业链造假',
      },
    },
  })

  fireEvent.change(screen.getByLabelText('粘贴外部 AI 回复'), { target: { value: bibleJson } })
  fireEvent.click(screen.getByRole('button', { name: /合入所选（5 项）/ }))

  // 反派动机为空 → 锁定按钮被 P0 门禁禁用
  expect(await screen.findAllByText(/反派必须填写具体真实的利益或情感动机/)).toBeTruthy()
  expect((screen.getByRole('button', { name: '锁定真相源' }) as HTMLButtonElement).disabled).toBe(true)

  // 补齐反派真实动机 → P0 清零 → 成功锁定并同步到故事大纲
  fireEvent.change(screen.getByLabelText('人物2真实动机'), {
    target: { value: '为在季度结算前填补欠顾爷的三千万亏空，被迫用高仿货套现' },
  })
  const lockBtn = screen.getByRole('button', { name: '锁定真相源' }) as HTMLButtonElement
  expect(lockBtn.disabled).toBe(false)
  fireEvent.click(lockBtn)

  expect(await screen.findByText('已锁定唯一真相源')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: /同步到故事大纲/ }))
  expect(((await screen.findByLabelText('故事大纲')) as HTMLTextAreaElement).value).toContain('# 立项设定包（story_bible.md）')
})

test('Layer 2 本地模型兜底抽取：纯中文总结可一键转为结构化提案卡', async () => {
  render(<Harness />)
  fireEvent.change(screen.getByLabelText(/一句话想法/), { target: { value: '外卖员觉醒鉴真眼' } })
  fireEvent.click(screen.getByRole('button', { name: '外部 AI 协同' }))

  const promptArea = (await screen.findByLabelText('直出协议提示词')) as HTMLTextAreaElement
  const hash1A = promptArea.value.match(/input_hash:\s*([0-9a-f]+)/)![1]

  reply.mockResolvedValueOnce(
    JSON.stringify({
      meta: { step: 'stage1a', schema_version: '1.0', input_hash: hash1A },
      data: {
        proposals: [
          {
            title: '鉴真奇侠',
            genreTags: ['都市', '鉴宝'],
            logline: '外卖员凭鉴真眼逆袭。',
            coreLoop: '识破假货反杀',
            openingHook: '第一单外卖送到假古玩局',
          },
        ],
      },
    }),
  )

  // 粘贴纯中文总结（非 JSON）
  fireEvent.change(screen.getByLabelText('粘贴外部 AI 回复'), {
    target: { value: '建议方向叫《鉴真奇侠》，主角外卖员靠识破假货反杀，开场第一单外卖就撞见假古玩局。' },
  })

  fireEvent.click(await screen.findByRole('button', { name: /本地 4B 兜底整理/ }))
  await waitFor(() => expect(screen.getByText(/Layer 2 · 本地模型兜底归位/)).toBeTruthy())
  expect(reply).toHaveBeenCalledTimes(1)

  fireEvent.click(await screen.findByRole('button', { name: /合入所选（1 项）/ }))
  expect(await screen.findByText('1. 鉴真奇侠')).toBeTruthy()
})

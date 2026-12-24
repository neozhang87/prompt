import { describe, it, expect } from 'vitest'

import type { Project, Section } from '@studio/ipc-client'

import { creativePlan, quickReview, reviewInput } from './creativeRules'

const page: Section = {
  id: 's',
  name: 'shot',
  scene: '',
  prompt: '',
  source: 'scene',
  seconds: '8',
  profile: 'h3',
  expand: false,
  result: null,
  partial: null,
  references: [],
}

const book: Project = {
  id: 'p',
  name: 'p',
  revision: 0,
  zh: '大场景，固定机位',
  en: '',
  assets: [{ name: 'unused', file: 'unused', description: 'hidden', kind: 'image', selected: true }],
  acts: [{ id: 'a', name: 'scene', node_kind: 'scene', overview: '逆光', sections: [page] }],
  workflow_rules: [{ id: 'r', name: '色彩', enabled: true, inherit: true, scope: 'scene', field: 'prompt', instructions: '深灰钢桥' }],
}

describe('片段创作要求', () => {
  it('按用途检查，明确镜头局部覆盖项目设定', () => {
    const plan = creativePlan(book, page, '列车过桥', 'review')

    expect(quickReview('列车过桥，镜头后移', plan).map(x => x.label)).toEqual(['CAM.01', 'CAM.02'])

    expect(quickReview('车身只占桥长十分之一', plan)).toEqual([])

    expect(creativePlan(book, { ...page, shot_preset: 'detail' }, '', 'prompt').criteria).not.toContain('前中远景')

    expect(creativePlan(book, page, '人物特写', 'review').shot).toBe('close')
  })

  it('保留上级背景，按阶段筛选规则，排除未选素材', () => {
    const expanded = creativePlan(book, page, '', 'expand').criteria

    expect(expanded).toContain('逆光')

    expect(expanded).not.toContain('深灰钢桥')

    expect(creativePlan(book, page, '', 'prompt').criteria).toContain('深灰钢桥')

    expect(reviewInput(book, page, '列车')).not.toContain('hidden')

    expect(creativePlan({ ...book, workflow_rules: book.workflow_rules?.map(r => ({ ...r, enabled: false })) }, page, '', 'review').criteria).not.toContain(
      '深灰钢桥',
    )
  })

  it('短剧与漫剧可叠加，独立镜头没有课程或剧情要求', () => {
    const plan = creativePlan(book, { ...page, shot_preset: 'wide+drama+comic' }, '', 'review')

    expect(plan.criteria).toContain('DR.01')

    expect(creativePlan(book, page, '', 'prompt').criteria).not.toMatch(/INT\.01|CAM\.01/)

    expect(quickReview('前景有气泡', plan)[0].label).toBe('COM.04')

    expect(creativePlan(undefined, page, '', 'prompt').criteria).not.toMatch(/DR.01|目标词|COM.01/)

    expect(creativePlan({ ...book, workflow_template: 'education.vocabulary@1' }, page, '', 'expand').criteria).toContain('目标词')
  })
})

it('仅显式指定的前镜进入上下文，删除后提示失效', () => {
  const project = { ...book, sections: [{ ...page, id: 'prev', scene: '甲把钥匙交给乙' }] }

  const clip = { ...page, previous_shot: 'prev' }

  expect(creativePlan(project, page, '', 'prompt').criteria).not.toContain('钥匙')

  expect(creativePlan(project, clip, '', 'expand').criteria).toContain('甲把钥匙交给乙')

  expect(quickReview('开门', creativePlan(book, clip, '开门', 'review'))[0].label).toBe('CUT.01')
})

import type { Act, Project, Section, WorkflowRule } from '@studio/ipc-client'

import { applicableBuiltins, builtinDefinition, ruleEnabled } from './builtinRules'
import { checkTimeline } from './checkTimeline'
import { settingsTemplates, ruleTemplate } from './globalSettings'

export const templates: Record<string, string> = Object.fromEntries(Object.values(settingsTemplates).map(template => [template.id, template.name]))

export type TemplateId = keyof typeof templates

export const nodeKinds = {
  group: '普通分组',
  unit: '章节 / 单元',
  story: '故事 / 单课',
  act: '幕',
  scene: '场景',
  clip: '片段',
} as const

export type NodeKind = keyof typeof nodeKinds

export const fieldHints: Record<NodeKind, { overview: string; scene: string }> = {
  group: {
    overview: '填写当前分类的概要、剧情目标和设定…',
    scene: '写下分类的剧本或场景…',
  },
  unit: {
    overview: '这一组故事共同讲什么？谁会反复出现？',
    scene: '写下贯穿事件、共享地点、道具和复习目标。',
  },
  story: {
    overview: '谁因为什么开始行动？观众最后能看懂什么？',
    scene: '写触发、行动、变化和结局。对白标明说话人。',
  },
  act: {
    overview: '进入本幕时已知什么？完成什么才切走？',
    scene: '写初始状态、关键变化、结束状态和转场。',
  },
  scene: {
    overview: '写地点、时间、出镜角色、道具和相对大小。',
    scene: '写站位、光向、机位、活动范围和开场构图。',
  },
  clip: {
    overview: '这几秒只需看清哪件事？最后停在哪一帧？',
    scene: '按时间写谁做什么、说什么、何时安静，如何接下一段。',
  },
}

export function nodeKind(category: Act): NodeKind {
  const kind = category.node_kind ?? 'group'

  return Object.hasOwn(nodeKinds, kind) && kind !== 'clip' ? (kind as NodeKind) : 'group'
}
/** 沿稳定编号获取祖先链；普通分组参与组织，也可以保存公共文本。 */
export function ancestors(project: Project, sectionId: string): Act[] {
  function visit(items: Act[], chain: Act[]): Act[] | undefined {
    for (const item of items) {
      const next = [...chain, item]

      if (item.sections.some(section => section.id === sectionId)) return next

      const found = visit(item.children ?? [], next)

      if (found) return found
    }
  }

  return visit(project.acts ?? [], []) ?? []
}

export const ruleScopes = {
  project: '项目全局',
  character: '角色',
  ...nodeKinds,
} as const

export const ruleFields = {
  all: '全部字段',
  overview: '章节概要',
  scene: '剧本 / 场景',
  prompt: '提示词',
  description: '角色形象描述',
} as const

export type RuleScope = keyof typeof ruleScopes

export type RuleField = keyof typeof ruleFields

/** 节点用途决定规则适用范围，继承仅沿实际祖先关系解析。 */
export function matchingRules(project: Project | undefined, kind: RuleScope, parents: RuleScope[] = [], field?: RuleField): WorkflowRule[] {
  return (project?.workflow_rules ?? []).filter(
    rule =>
      !builtinDefinition(rule.id) &&
      rule.enabled &&
      (rule.scope === 'project' || rule.scope === kind || (rule.inherit && parents.includes(rule.scope as RuleScope))) &&
      (!field || rule.field === 'all' || rule.field === field) &&
      (rule.instructions.trim() || rule.input_template?.trim()),
  )
}

export function activeRules(project: Project | undefined, kind: RuleScope, parents: RuleScope[] = [], field?: RuleField) {
  return [...applicableBuiltins(project, kind, field), ...matchingRules(project, kind, parents, field)]
}

/** 在原文后插入模板，并保留原文的换行形式。 */
export function appendInputTemplate(value: string, template: string): string {
  if (!template.trim()) return value

  const newline = value.includes('\r\n') ? '\r\n' : '\n'

  return value ? value + (value.endsWith(newline + newline) ? '' : value.endsWith(newline) ? newline : newline + newline) + template : template
}

/** 返回分类的实际上级链，不把当前分类当作其自己的祖先。 */
export function categoryAncestors(project: Project, categoryId: string): Act[] {
  function visit(items: Act[], chain: Act[]): Act[] | undefined {
    for (const item of items) {
      if (item.id === categoryId) return chain

      const found = visit(item.children ?? [], [...chain, item])

      if (found) return found
    }
  }

  return visit(project.acts ?? [], []) ?? []
}

export type Issue = {
  id: string
  message: string
  severity: 'hint' | 'warning'
  detail?: string
}
/** 轻量检查只判断确实可从当前字段得出的事实，语义和成片检查留待后续阶段。 */
export function inspectDraft(kind: NodeKind, overview: string, scene: string, template?: string | null, project?: Project, section?: Section): Issue[] {
  const issues: Issue[] = []

  const enabled = (id: string) => ruleEnabled(project, id)

  if (enabled('INPUT.01') && kind !== 'group' && !overview.trim())
    issues.push({
      id: 'INPUT.01',
      message: fieldHints[kind].overview,
      severity: 'hint',
    })

  if (enabled('INPUT.02') && kind !== 'group' && !scene.trim())
    issues.push({
      id: 'INPUT.02',
      message: fieldHints[kind].scene,
      severity: 'hint',
    })

  if (enabled('EDU.REVIEW') && ruleTemplate(template) === 'education.vocabulary@1' && kind === 'story')
    issues.push({
      id: 'EDU.REVIEW',
      message: '核对目标义项、英文示范、画面证据和唯一答案。',
      severity: 'hint',
    })

  if (enabled('EDU.WAIT') && ruleTemplate(template) === 'education.vocabulary@1' && kind === 'clip')
    issues.push({
      id: 'EDU.WAIT',
      message: '如有练习，核对等待区间、角色中立和揭晓时间。',
      severity: 'hint',
    })

  if (kind === 'story' && enabled('ASSET.01'))
    for (const character of project?.characters ?? []) {
      if (!character.image?.trim() && !character.appearances?.some(appearance => appearance.image?.trim()))
        issues.push({
          id: 'ASSET.01',
          severity: 'warning',
          message: '角色尚未登记形象图片',
          detail: character.name,
        })
    }

  if (project && section) {
    const timeline = enabled('TIME.01') ? checkTimeline(scene, section.seconds) : undefined

    if (timeline?.invalid.length)
      issues.push({
        id: 'TIME.01',
        severity: 'warning',
        message: '时间区间逆序或超出片段时长',
        detail: timeline.invalid.join('、'),
      })

    const refs = section.references ?? project.assets.filter(asset => asset.selected).map(asset => asset.file)

    for (const file of refs) {
      const asset = project.assets.find(item => item.file === file)

      if (!asset && enabled('REF.01'))
        issues.push({
          id: 'REF.01',
          message: '引用素材未登记，请重新选择。',
          severity: 'warning',
          detail: file,
        })
      else if (asset && enabled('REF.02') && !asset.description.trim())
        issues.push({
          id: 'REF.02',
          message: '说明参考素材的用途和忽略项。',
          severity: 'warning',
          detail: asset.name,
        })
    }
  }

  return issues
}

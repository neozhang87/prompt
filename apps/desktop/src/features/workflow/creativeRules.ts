import { storyContext } from '../project/storyDraft'
import type { Project, Section } from '@studio/ipc-client'

import { applicableBuiltins, builtinDefinition, ruleEnabled } from './builtinRules'
import { globalSettingsText, ruleTemplate } from './globalSettings'
import { ancestors, matchingRules, nodeKind, type RuleScope } from './rules'

export const shots = { auto: '自动识别', general: '通用镜头', wide: '大场景', close: '人物特写', detail: '局部细节' }

export type Phase = 'expand' | 'prompt' | 'review'

const fixed = /固定机位|锁定机位|固定镜头|定机位|locked[- ]off|static camera|fixed camera/i

const movement = /镜头(?:缓慢|快速)?(?:后移|推进|拉远|环绕|推近)|环绕运镜|dolly (?:in|out)|camera (?:moves|orbits|pushes|pulls)/i

// 不按目录顺序猜测故事时间线，也不递归展开前镜引用。
export function priorShots(book: Project | undefined, page: Section) {
  const choices: { page: Section; label: string }[] = []

  function add(parent: Pick<Project, 'sections' | 'acts'>, prefix: string) {
    for (const item of parent.sections ?? []) if (item.id !== page.id) choices.push({ page: item, label: prefix + item.name })

    for (const act of parent.acts ?? []) add({ sections: act.sections, acts: act.children ?? [] }, prefix + act.name + ' / ')
  }

  if (book) add(book, '')

  return choices
}

export function creativePlan(book: Project | undefined, page: Section, prompt: string, phase: Phase) {
  const chain = book ? ancestors(book, page.id) : []

  const parents: RuleScope[] = ['story', ...chain.map(nodeKind)]

  const fields = phase === 'expand' ? ['overview', 'scene', 'all'] : ['overview', 'scene', 'prompt', 'all']

  const custom = matchingRules(book, 'clip', parents).filter(r => fields.includes(r.field) && r.instructions.trim())

  const inherited = [book, ...chain].map(a => [storyContext(a?.overview), a?.scene].filter(Boolean).join(' ')).filter(Boolean)

  const local = [page.overview, page.scene, prompt].join('\n')

  const context = [globalSettingsText(book), ...inherited, ...custom.map(r => r.instructions), local].join('\n')

  const [preset, ...extras] = (page.shot_preset || 'auto').split('+')

  const infer = (s: string) =>
    /人物特写|面部特写|facial close.up/i.test(s)
      ? 'close'
      : /局部特写|细节特写|macro shot/i.test(s)
        ? 'detail'
        : /大场景|大全景|建立镜头|establishing shot|extreme wide/i.test(s)
          ? 'wide'
          : ''

  const shot = preset === 'auto' ? infer(local) || infer(context) || 'general' : preset

  const genre = ruleTemplate(book?.workflow_template) ?? ''

  const drama = extras.includes('drama') || genre === 'film.series@1'

  const comic = extras.includes('comic') || genre === 'film.comic@1' || /漫剧|条漫|漫画转视频|webtoon|comic panels/i.test(context)

  const locked = fixed.test(context.replace(/(?:不使用|不要|取消|禁止|避免|不允许)(?:固定机位|固定镜头)|(?:no|avoid) (?:fixed|static) camera/gi, ''))

  const prior = page.previous_shot ? priorShots(book, page).find(s => s.page.id === page.previous_shot)?.page : undefined

  const previousText = prior && (prior.scene.trim() || prior.result?.output.zh || prior.result?.output.en || prior.prompt || prior.overview)

  const roles = book?.characters?.filter(c => c.name.trim() && local.includes(c.name) && c.description.trim()).slice(0, 3) ?? []

  const enabled = (id: string) => ruleEnabled(book, id)

  const applicable = applicableBuiltins(book, 'clip', undefined, book?.workflow_template, [
    ...(drama ? ['film.series@1'] : []),
    ...(comic ? ['film.comic@1'] : []),
  ])

  const contextual = applicable.filter(rule => builtinDefinition(rule.id)!.fields.some(field => fields.includes(field)))

  const directives = [
    ...contextual
      .filter(rule => !['CAM.01', 'CAM.02'].includes(builtinDefinition(rule.id)!.id))
      .map(rule => builtinDefinition(rule.id)!.id + ' ' + rule.instructions),
    enabled('CAM.01') &&
      (shot === 'wide'
        ? 'CAM.01 用已知环境参照、主体占比与前中远景交代空间尺度。'
        : shot === 'close'
          ? 'CAM.01 人物特写强调眼神、微表情、轮廓光和反应，不强求全景。'
          : shot === 'detail'
            ? 'CAM.01 围绕局部接触、质感和运动细节，不强求全景。'
            : 'CAM.01 景别匹配镜头目的。'),
    enabled('CAM.02') && (locked ? 'CAM.02 固定机位，靠构图与画内调度表达变化，禁止移动摄影机。' : 'CAM.02 运镜有明确动机、路径与停点，允许静止。'),
    previousText && '前镜末段（仅核对衔接，勿复述）' + previousText.slice(-320),
    ...roles.map(c => '角色参考（' + c.name + '）' + c.description.slice(0, 160)),
    enabled('ACT.01') && /匀速|持续行驶|constant speed/i.test(local) && '匀速运动保持至指定时点，未要求停车时结尾仍在运动。',
  ].filter((line): line is string => !!line)
  // 只有审读需要引用编号，生成器只接收规则正文。用户自定义内容不做替换。
  const criteria = [
    ...directives.map(line => (phase === 'review' ? line : line.replace(/^[A-Z]+\.\d+[^ ]* /, ''))),
    ...custom.map(r => '项目规则（' + r.name + '）' + r.instructions),
    ...inherited.map(t => '上级背景（仅作参考）' + (t.length > 230 ? t.slice(0, 230) + '…' : t)),
  ]
    .filter(Boolean)
    .join('\n')

  return { criteria, shot, comic, drama, locked, missingPrior: !!page.previous_shot && !previousText, enabled }
}

export function quickReview(prompt: string, plan: ReturnType<typeof creativePlan>) {
  const rows: { label: string; message: string; warn: boolean }[] = []

  const hint = (label: string, message: string) => {
    if (plan.enabled(label)) rows.push({ label, message, warn: true })
  }

  if (!prompt.trim()) return rows

  if (plan.missingPrior) hint('CUT.01', '前镜不存在或没有内容，请重新选择。')

  if (plan.shot === 'wide' && !/占.{0,10}(?:分之|%|一小|一段)|参照|前景|远处|纵深|foreground|dwarfed|fraction|scale|tiny|%/i.test(prompt))
    hint('CAM.01', '请核对主体与环境的尺度参照。')

  if (plan.shot === 'close' && !/眼|目光|眉|嘴角|表情|gaze|eyes?|brow|expression/i.test(prompt)) hint('FOC.01', '请核对人物视线或面部反应。')

  if (plan.locked && movement.test(prompt)) hint('CAM.02', '检测到固定机位及运动描述，请核对是否在同一时段。')

  if (plan.comic && /气泡|speech bubble/i.test(prompt) && !/配音|旁白|移除|保留|后期|voice|remove|keep/i.test(prompt))
    hint('COM.04', '请确认气泡归属和配音、保留或移除方式。')

  return rows
}

export function reviewInput(book: Project | undefined, page: Section, prompt: string) {
  const refs = book?.assets.filter(a => page.references?.includes(a.file) ?? a.selected)

  return JSON.stringify({
    criteria: creativePlan(book, page, prompt, 'review').criteria,
    project: globalSettingsText(book),
    references: refs?.map(a => [a.name, a.description]),
    overview: page.overview,
    scene: page.scene,
    seconds: page.seconds,
    profile: page.profile,
    prompt,
  })
}

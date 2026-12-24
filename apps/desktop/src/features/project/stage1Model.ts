/**
 * @file stage1Model.ts
 * @description 阶段 1（1A 方向提案 + 1B 立项设定包 story_bible.md）纯剧情领域模型、模板适配与旧项目兼容迁移。
 *
 * 严格遵守纯剧情层与制作层分离：本模型不包含角色外观穿搭、画风材质、布光焦段、TTS 音色或视频模型语法。
 */
import type { Project } from '@studio/ipc-client'

import { cleanPrompt } from '../workflow/compiler.mjs'
import { resolveSettings } from '../workflow/globalSettings'

import { body as legacyStepBody, readDirection, titles as legacyStepTitles } from './storyDraft'

export type Stage1StepId = 'stage1a' | 'stage1b'

export type FieldSource = 'local' | 'external' | 'manual'

export type Stage1SeedMode = 'diverge' | 'deepen'

export type Stage1CharacterRole = 'protagonist' | 'antagonist' | 'ally' | 'foil' | 'other'

export type BibleModuleKey = 'positioning' | 'coreRules' | 'characters' | 'progression' | 'rhythmAnchors'

export type Stage1Seed = {
  idea: string
  mode: Stage1SeedMode
  scale: string
  toneAudience: string
  preferencesAvoid: string
}

export type Stage1Proposal = {
  id: string
  title: string
  genreTags: string[]
  logline: string
  coreLoop: string
  openingHook: string
  differentiator: string
  source: FieldSource
  edited: boolean
}

export type Stage1Positioning = {
  title: string
  logline: string
  genre: string
  audience: string
  tone: string
  scale: string
  coreHook: string
}

export type Stage1CoreRules = {
  premise: string
  trigger: string
  costLimit: string
  hardTaboos: string
}

export type Stage1Character = {
  id: string
  name: string
  role: Stage1CharacterRole
  goal: string
  flawOrSecret: string
  motivation: string
  relationship: string
  voiceSheet: string
}

export type Stage1Progression = {
  coreLoop: string
  escalationPath: string
  tensionMechanism: string
}

export type Stage1RhythmAnchors = {
  goldenOpening: string
  paywallHooks: string
  finaleTone: string
}

export type Stage1Bible = {
  positioning: Stage1Positioning
  coreRules: Stage1CoreRules
  characters: Stage1Character[]
  progression: Stage1Progression
  rhythmAnchors: Stage1RhythmAnchors
}

export type RawReplyBackup = {
  id: string
  step: Stage1StepId
  source: 'external' | 'local'
  savedAt: string
  inputHash: string
  raw: string
}

export type Stage1State = {
  schemaVersion: 1
  activePhase: '1a' | '1b'
  seed: Stage1Seed
  proposals: Stage1Proposal[]
  selectedProposalId: string
  bible: Stage1Bible
  moduleSources: Record<BibleModuleKey, FieldSource>
  manualModules: BibleModuleKey[]
  locked: boolean
  lockedAt?: string
  rawReplies: RawReplyBackup[]
  legacyDraft?: string
}

export type Stage1Profile = {
  templateId: string
  name: string
  defaultScale: string
  ideaPlaceholder: string
  scalePlaceholder: string
  tonePlaceholder: string
  avoidPlaceholder: string
  coreLoopLabel: string
  openingHookLabel: string
  requireAntagonistMotivation: boolean
  roleLabels: Record<Stage1CharacterRole, string>
  anchorLabels: {
    goldenOpening: string
    paywallHooks: string
    finaleTone: string
  }
  domainGuidance: string
}

const DEFAULT_ROLE_LABELS: Record<Stage1CharacterRole, string> = {
  protagonist: '主角',
  antagonist: '反派',
  ally: '盟友 / 暗线伙伴',
  foil: '关键配角',
  other: '其他职能',
}

const EDU_ROLE_LABELS: Record<Stage1CharacterRole, string> = {
  protagonist: '主讲 / 引导角色',
  antagonist: '干扰 / 易错点角色',
  ally: '互动搭档角色',
  foil: '情境配角',
  other: '其他职能',
}

const PROFILES: Record<string, Stage1Profile> = {
  'film.series@1': {
    templateId: 'film.series@1',
    name: '连续短剧',
    defaultScale: '60 集 × 60～90 秒',
    ideaPlaceholder: '用一句话写下核心创意，例如：外卖员林澈觉醒每日限 3 次辨识待交易物真伪的能力，被卷入古玩黑市与周老板的博弈……',
    scalePlaceholder: '如：60 集 × 60～90 秒（留空则引用全局设定）',
    tonePlaceholder: '如：快节奏逆袭爽感 + 轻悬疑，面向竖屏短剧观众',
    avoidPlaceholder: '仅填纯剧情雷区，如：不写无脑降智反派、不强行圣母原谅',
    coreLoopLabel: '核心爽点循环',
    openingHookLabel: '第 1 集前 30 秒开篇钩子',
    requireAntagonistMotivation: true,
    roleLabels: DEFAULT_ROLE_LABELS,
    anchorLabels: {
      goldenOpening: '黄金开局（第 1～3 集）',
      paywallHooks: '付费卡点 / 核心高潮节点',
      finaleTone: '大结局定调与主线收束',
    },
    domainGuidance: '面向连续短剧叙事：强调人物目标、利益冲突、金手指代价限制、反派真实动机、单集爽点循环与断章钩子。',
  },
  'education.vocabulary@1': {
    templateId: 'education.vocabulary@1',
    name: '英语启蒙短片',
    defaultScale: '单课正片 34.5 秒',
    ideaPlaceholder: '用一句话写下本课核心词义与情境冲突，例如：角色在户外寻找“太阳 sun”，通过问答互动建立词义直觉……',
    scalePlaceholder: '如：单课正片 34.5 秒（留空则引用全局设定）',
    tonePlaceholder: '如：轻快好奇、儿童友好，面向 3～6 岁英语启蒙观众',
    avoidPlaceholder: '仅填教学/剧情禁区，如：首轮提问搭档严格不抢答防串音、不出现超纲释义',
    coreLoopLabel: '核心教学互动循环',
    openingHookLabel: '开篇 5 秒入戏钩子',
    requireAntagonistMotivation: false,
    roleLabels: EDU_ROLE_LABELS,
    anchorLabels: {
      goldenOpening: '开场词义引入锚点',
      paywallHooks: '互动提问与等待停顿节点',
      finaleTone: '揭晓反馈与记忆强化收尾',
    },
    domainGuidance: '面向儿童英语启蒙微课叙事：强调目标词义清晰、情境可理解、首轮等待交互与防串音规则。',
  },
  'education.toefl-primary@1': {
    templateId: 'education.toefl-primary@1',
    name: '小小托福词汇微课',
    defaultScale: '单课正片 35～45 秒',
    ideaPlaceholder: '用一句话写下目标词汇、核心语境与唯一辨析问题……',
    scalePlaceholder: '如：单课 40 秒',
    tonePlaceholder: '如：清晰有趣、小学低龄英语学习者',
    avoidPlaceholder: '仅填教学/剧情禁区，如：禁止模糊多解、禁止脱离语境死记硬背',
    coreLoopLabel: '核心教学辨析循环',
    openingHookLabel: '开篇情境钩子',
    requireAntagonistMotivation: false,
    roleLabels: EDU_ROLE_LABELS,
    anchorLabels: {
      goldenOpening: '情境导入与目标词呈现',
      paywallHooks: '独立判断与互动停顿节点',
      finaleTone: '唯一答案揭晓与复述收尾',
    },
    domainGuidance: '面向小小托福词汇微课：强调唯一明确语义证据、语境示范与独立练习节奏。',
  },
}

const GENERIC_PROFILE: Stage1Profile = {
  templateId: 'generic',
  name: '通用纯剧情',
  defaultScale: '按项目设定',
  ideaPlaceholder: '用一句话写下你想讲的核心故事想法……',
  scalePlaceholder: '如：单集 60 秒 / 12 集系列',
  tonePlaceholder: '如：温暖治愈 / 紧张悬疑，目标受众',
  avoidPlaceholder: '仅填纯剧情雷区（勿填画风或镜头参数）',
  coreLoopLabel: '核心戏剧循环',
  openingHookLabel: '开篇 30 秒钩子',
  requireAntagonistMotivation: false,
  roleLabels: DEFAULT_ROLE_LABELS,
  anchorLabels: {
    goldenOpening: '开篇定调',
    paywallHooks: '中段核心转折节点',
    finaleTone: '结局收束定调',
  },
  domainGuidance: '聚焦纯剧情与人物因果推进，严禁混入画面材质、镜头焦段、布光与视频模型语法。',
}

export const BIBLE_MODULES: { key: BibleModuleKey; label: string; shortLabel: string }[] = [
  { key: 'positioning', label: '① 项目定位表', shortLabel: '项目定位' },
  { key: 'coreRules', label: '② 核心规则与限制', shortLabel: '核心规则' },
  { key: 'characters', label: '③ 人物功能与冲突关系网', shortLabel: '人物关系' },
  { key: 'progression', label: '④ 升级路线与爽点循环', shortLabel: '升级循环' },
  { key: 'rhythmAnchors', label: '⑤ 关键节奏锚点', shortLabel: '节奏锚点' },
]

export const SOURCE_LABELS: Record<FieldSource, string> = {
  local: '本地 4B',
  external: '外部 AI',
  manual: '手改',
}

export function getStage1Profile(templateId?: string | null): Stage1Profile {
  if (templateId && Object.hasOwn(PROFILES, templateId)) return PROFILES[templateId]
  return { ...GENERIC_PROFILE, templateId: templateId || 'generic' }
}

/** 当前阶段优先在连续短剧模板启用阶段 1 工作台，同时保留通用模板配置接口。 */
export function supportsStage1Pipeline(templateId?: string | null): boolean {
  return templateId === 'film.series@1'
}

export function emptyBible(): Stage1Bible {
  return {
    positioning: {
      title: '',
      logline: '',
      genre: '',
      audience: '',
      tone: '',
      scale: '',
      coreHook: '',
    },
    coreRules: {
      premise: '',
      trigger: '',
      costLimit: '',
      hardTaboos: '',
    },
    characters: [],
    progression: {
      coreLoop: '',
      escalationPath: '',
      tensionMechanism: '',
    },
    rhythmAnchors: {
      goldenOpening: '',
      paywallHooks: '',
      finaleTone: '',
    },
  }
}

export function createCharacter(role: Stage1CharacterRole = 'protagonist'): Stage1Character {
  return {
    id: 'char-' + crypto.randomUUID().slice(0, 8),
    name: '',
    role,
    goal: '',
    flawOrSecret: '',
    motivation: '',
    relationship: '',
    voiceSheet: '',
  }
}

export function createProposal(source: FieldSource = 'manual'): Stage1Proposal {
  return {
    id: 'prop-' + crypto.randomUUID().slice(0, 8),
    title: '',
    genreTags: [],
    logline: '',
    coreLoop: '',
    openingHook: '',
    differentiator: '',
    source,
    edited: source === 'manual',
  }
}

function asText(value: unknown): string {
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (Array.isArray(value)) return value.map(asText).filter(Boolean).join('、')
  return ''
}

function asTags(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .map(v => asText(v).trim())
      .filter(Boolean)
      .slice(0, 6)
  }
  if (typeof value === 'string') {
    return value
      .split(/[,，、/|]/)
      .map(s => s.trim())
      .filter(Boolean)
      .slice(0, 6)
  }
  return []
}

function normalizeRole(value: unknown): Stage1CharacterRole {
  const s = asText(value).trim().toLowerCase()
  if (s === 'protagonist' || /主角|男主|女主|主讲/.test(s)) return 'protagonist'
  if (s === 'antagonist' || /反派|对手|宿敌|boss|反角/.test(s)) return 'antagonist'
  if (s === 'ally' || /盟友|伙伴|搭档|暗线/.test(s)) return 'ally'
  if (s === 'foil' || /配角|对照组/.test(s)) return 'foil'
  return 'other'
}

function normalizeSource(value: unknown, fallback: FieldSource = 'manual'): FieldSource {
  return value === 'local' || value === 'external' || value === 'manual' ? value : fallback
}

export function ensureProposalShape(input: unknown, fallbackSource: FieldSource = 'manual'): Stage1Proposal {
  const obj = input && typeof input === 'object' ? (input as Record<string, unknown>) : {}
  return {
    id: asText(obj.id).trim() || 'prop-' + crypto.randomUUID().slice(0, 8),
    title: asText(obj.title ?? obj.name).trim(),
    genreTags: asTags(obj.genreTags ?? obj.genre_tags ?? obj.tags),
    logline: asText(obj.logline ?? obj.coreConcept ?? obj.core_concept).trim(),
    coreLoop: asText(obj.coreLoop ?? obj.core_loop ?? obj.sellingPoint ?? obj.selling_point).trim(),
    openingHook: asText(obj.openingHook ?? obj.opening_hook ?? obj.hook).trim(),
    differentiator: asText(obj.differentiator ?? obj.highlight ?? obj.angle).trim(),
    source: normalizeSource(obj.source, fallbackSource),
    edited: Boolean(obj.edited),
  }
}

export function ensureCharacterShape(input: unknown): Stage1Character {
  const obj = input && typeof input === 'object' ? (input as Record<string, unknown>) : {}
  return {
    id: asText(obj.id).trim() || 'char-' + crypto.randomUUID().slice(0, 8),
    name: asText(obj.name).trim(),
    role: normalizeRole(obj.role ?? obj.function),
    goal: asText(obj.goal ?? obj.objective).trim(),
    flawOrSecret: asText(obj.flawOrSecret ?? obj.flaw_or_secret ?? obj.flaw ?? obj.secret).trim(),
    motivation: asText(obj.motivation ?? obj.realMotivation ?? obj.real_motivation ?? obj.interest).trim(),
    relationship: asText(obj.relationship ?? obj.conflict ?? obj.relations).trim(),
    voiceSheet: asText(obj.voiceSheet ?? obj.voice_sheet ?? obj.speechStyle ?? obj.speech_style).trim(),
  }
}

/** 空值与形状守卫：保证立项设定包 5 大模块结构永远完整安全。 */
export function ensureBibleShape(input: unknown): Stage1Bible {
  const base = emptyBible()
  if (!input || typeof input !== 'object') return base
  const obj = input as Record<string, unknown>
  const pos = (obj.positioning ?? obj.projectPositioning ?? obj.project_positioning ?? {}) as Record<string, unknown>
  const rules = (obj.coreRules ?? obj.core_rules ?? obj.rules ?? {}) as Record<string, unknown>
  const prog = (obj.progression ?? obj.upgradeLoop ?? obj.upgrade_loop ?? {}) as Record<string, unknown>
  const anchors = (obj.rhythmAnchors ?? obj.rhythm_anchors ?? obj.anchors ?? {}) as Record<string, unknown>
  const chars = Array.isArray(obj.characters) ? obj.characters : Array.isArray(obj.cast) ? obj.cast : []

  return {
    positioning: {
      title: asText(pos.title ?? pos.name).trim(),
      logline: asText(pos.logline).trim(),
      genre: asText(pos.genre ?? pos.tags).trim(),
      audience: asText(pos.audience).trim(),
      tone: asText(pos.tone).trim(),
      scale: asText(pos.scale).trim(),
      coreHook: asText(pos.coreHook ?? pos.core_hook ?? pos.hook).trim(),
    },
    coreRules: {
      premise: asText(rules.premise ?? rules.mechanic ?? rules.worldRule ?? rules.world_rule).trim(),
      trigger: asText(rules.trigger ?? rules.triggerCondition ?? rules.trigger_condition).trim(),
      costLimit: asText(rules.costLimit ?? rules.cost_limit ?? rules.cost ?? rules.limit).trim(),
      hardTaboos: asText(rules.hardTaboos ?? rules.hard_taboos ?? rules.taboos ?? rules.prohibitions).trim(),
    },
    characters: chars.map(ensureCharacterShape),
    progression: {
      coreLoop: asText(prog.coreLoop ?? prog.core_loop).trim(),
      escalationPath: asText(prog.escalationPath ?? prog.escalation_path ?? prog.escalation).trim(),
      tensionMechanism: asText(prog.tensionMechanism ?? prog.tension_mechanism ?? prog.tension).trim(),
    },
    rhythmAnchors: {
      goldenOpening: asText(anchors.goldenOpening ?? anchors.golden_opening).trim(),
      paywallHooks: asText(anchors.paywallHooks ?? anchors.paywall_hooks ?? anchors.midHooks).trim(),
      finaleTone: asText(anchors.finaleTone ?? anchors.finale_tone ?? anchors.ending).trim(),
    },
  }
}

export function emptyStage1State(): Stage1State {
  return {
    schemaVersion: 1,
    activePhase: '1a',
    seed: {
      idea: '',
      mode: 'diverge',
      scale: '',
      toneAudience: '',
      preferencesAvoid: '',
    },
    proposals: [],
    selectedProposalId: '',
    bible: emptyBible(),
    moduleSources: {
      positioning: 'manual',
      coreRules: 'manual',
      characters: 'manual',
      progression: 'manual',
      rhythmAnchors: 'manual',
    },
    manualModules: [],
    locked: false,
    rawReplies: [],
  }
}

export function ensureStage1Shape(input: unknown): Stage1State {
  const base = emptyStage1State()
  if (!input || typeof input !== 'object') return base
  const obj = input as Record<string, unknown>
  const seed = (obj.seed ?? {}) as Record<string, unknown>
  const proposals = Array.isArray(obj.proposals) ? obj.proposals.map(p => ensureProposalShape(p)) : []
  const rawSelected = asText(obj.selectedProposalId).trim()
  const selectedProposalId = proposals.some(p => p.id === rawSelected) ? rawSelected : (proposals[0]?.id ?? '')
  const rawSources = (obj.moduleSources ?? {}) as Record<string, unknown>
  const moduleSources: Record<BibleModuleKey, FieldSource> = {
    positioning: normalizeSource(rawSources.positioning, 'manual'),
    coreRules: normalizeSource(rawSources.coreRules, 'manual'),
    characters: normalizeSource(rawSources.characters, 'manual'),
    progression: normalizeSource(rawSources.progression, 'manual'),
    rhythmAnchors: normalizeSource(rawSources.rhythmAnchors, 'manual'),
  }
  const validKeys = new Set<BibleModuleKey>(BIBLE_MODULES.map(m => m.key))
  const manualModules = Array.isArray(obj.manualModules)
    ? Array.from(new Set(obj.manualModules.filter((k): k is BibleModuleKey => typeof k === 'string' && validKeys.has(k as BibleModuleKey))))
    : []
  const rawReplies: RawReplyBackup[] = Array.isArray(obj.rawReplies)
    ? obj.rawReplies
        .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
        .map(r => ({
          id: asText(r.id).trim() || crypto.randomUUID().slice(0, 8),
          step: r.step === 'stage1b' ? ('stage1b' as const) : ('stage1a' as const),
          source: r.source === 'local' ? ('local' as const) : ('external' as const),
          savedAt: asText(r.savedAt).trim(),
          inputHash: asText(r.inputHash).trim(),
          raw: asText(r.raw),
        }))
        .slice(0, 12)
    : []

  return {
    schemaVersion: 1,
    activePhase: obj.activePhase === '1b' ? '1b' : '1a',
    seed: {
      idea: cleanPrompt(asText(seed.idea)).trim(),
      mode: seed.mode === 'deepen' ? 'deepen' : 'diverge',
      scale: asText(seed.scale).trim(),
      toneAudience: asText(seed.toneAudience).trim(),
      preferencesAvoid: asText(seed.preferencesAvoid).trim(),
    },
    proposals,
    selectedProposalId,
    bible: ensureBibleShape(obj.bible),
    moduleSources,
    manualModules,
    locked: Boolean(obj.locked),
    lockedAt: asText(obj.lockedAt).trim() || undefined,
    rawReplies,
    legacyDraft: asText(obj.legacyDraft).trim() || undefined,
  }
}

/** 从项目全局设定提取纯剧情可用的默认体量与受众/基调（严格不读取画风、材质、禁令）。 */
export function resolvePureStoryDefaults(project?: Project): { scale: string; toneAudience: string } {
  if (!project) return { scale: '', toneAudience: '' }
  const settings = resolveSettings(project)
  const read = (key: string) => {
    const item = settings[key]
    if (!item || item.active === false) return ''
    const val = item.value?.trim() || ''
    return val && !['自动', '未设置', '未限制'].includes(val) ? val : ''
  }
  const epCount = read('business.episodeCount')
  const epDuration = read('video.episodeDuration')
  const scale = [epCount ? `${epCount} 集` : '', epDuration ? `单集 ${/秒$/.test(epDuration) ? epDuration : epDuration + ' 秒'}` : '']
    .filter(Boolean)
    .join(' × ')
  const audience = read('business.audience')
  const emotion = read('business.emotion')
  const toneAudience = [emotion, audience ? `受众：${audience}` : ''].filter(Boolean).join(' · ')
  return { scale, toneAudience }
}

/**
 * 读取阶段 1 状态：
 * 1. 优先读取独立后端字段 `project.story_stage`；
 * 2. 若为空，则兼容迁移旧版 `overview`（含 `<!-- prompt-studio:story:2 -->` / `direction:1` 或纯文本想法），
 *    确保任何内部标记都不会暴露到前端输入框。
 */
export function readStage1State(storyStage?: string | null, overview?: string | null): Stage1State {
  if (storyStage?.trim()) {
    try {
      return ensureStage1Shape(JSON.parse(storyStage))
    } catch {
      // 若存储 JSON 损坏则降级从 overview 恢复，不阻断打开项目
    }
  }

  const base = emptyStage1State()
  const rawOverview = (overview ?? '').trim()
  if (!rawOverview) return base

  const isLegacyStructured = rawOverview.startsWith('<!-- prompt-studio:story:2 -->') || rawOverview.startsWith('<!-- prompt-studio:direction:1 -->')
  if (!isLegacyStructured) {
    base.seed.idea = cleanPrompt(rawOverview).trim()
    return base
  }

  const legacy = readDirection(rawOverview)
  const [idea, oldCount, oldDuration, oldAudience, oldEmotion, facts] = legacy.parts.map(s => cleanPrompt(s).trim())
  base.seed.idea = idea
  base.seed.scale = [oldCount ? `${oldCount} 集` : '', oldDuration ? `单集 ${oldDuration} 秒` : ''].filter(Boolean).join(' × ')
  base.seed.toneAudience = [oldEmotion, oldAudience ? `受众：${oldAudience}` : ''].filter(Boolean).join(' · ')
  base.seed.preferencesAvoid = facts

  // 若旧版已填写第 1 步方向字段，保留为 1 张迁移提案卡，避免用户已有内容丢失
  const step0 = legacy.fields[0] ?? {}
  if (step0.core_concept?.trim() || step0.directions?.trim()) {
    const migrated: Stage1Proposal = {
      id: 'prop-legacy-1',
      title: '旧版方向草案',
      genreTags: [],
      logline: step0.core_concept?.trim() || idea,
      coreLoop: step0.directions?.trim() || '',
      openingHook: step0.theme_experience?.trim() || '',
      differentiator: step0.capacity?.trim() || '',
      source: 'manual',
      edited: true,
    }
    base.proposals = [migrated]
    base.selectedProposalId = migrated.id
  }

  const legacySections = legacy.fields
    .map((fields, i) => {
      const content = legacyStepBody(i, fields)
      return content ? `# ${legacyStepTitles[i]}\n${content}` : ''
    })
    .filter(Boolean)
  if (legacy.legacy.trim()) legacySections.push('# 旧版草案原文\n' + legacy.legacy.trim())
  if (legacySections.length) base.legacyDraft = legacySections.join('\n\n')

  return base
}

export function serializeStage1State(state: Stage1State): string {
  return JSON.stringify(ensureStage1Shape(state))
}

export function hasBibleContent(bible: Stage1Bible): boolean {
  const b = ensureBibleShape(bible)
  return Boolean(
    b.positioning.title ||
    b.positioning.logline ||
    b.coreRules.premise ||
    b.coreRules.trigger ||
    b.characters.length ||
    b.progression.coreLoop ||
    b.rhythmAnchors.goldenOpening,
  )
}

/** 导出标准纯剧情立项设定包 `story_bible.md`（唯一真相源，无任何制作层画风/镜头/内部注释）。 */
export function renderStoryBibleMarkdown(state: Stage1State, profile: Stage1Profile): string {
  const b = ensureBibleShape(state.bible)
  const p = b.positioning
  const r = b.coreRules
  const g = b.progression
  const a = b.rhythmAnchors
  const lines: string[] = [
    `# 立项设定包（story_bible.md）`,
    '',
    `> 模板：${profile.name}（纯剧情真相源 · 不含角色穿搭/画风材质/镜头参数）`,
    '',
    '## 一、项目定位表',
    `- **剧名**：${p.title || '（待定）'}`,
    `- **核心 Logline**：${p.logline || '（待定）'}`,
    `- **题材与类型**：${p.genre || '（待定）'}`,
    `- **目标受众**：${p.audience || '（待定）'}`,
    `- **情绪基调**：${p.tone || '（待定）'}`,
    `- **体量规格**：${p.scale || state.seed.scale || profile.defaultScale}`,
    `- **核心卖点 / 钩子**：${p.coreHook || '（待定）'}`,
    '',
    '## 二、核心规则与限制',
    `- **核心设定 / 机制**：${r.premise || '（待定）'}`,
    `- **触发机制**：${r.trigger || '（待定）'}`,
    `- **代价与上限**：${r.costLimit || '（待定）'}`,
    `- **绝对禁区**：${r.hardTaboos || '（待定）'}`,
    '',
    '## 三、人物功能与冲突关系网',
  ]

  if (!b.characters.length) {
    lines.push('（尚未填写核心人物）')
  } else {
    for (const c of b.characters) {
      const roleLabel = profile.roleLabels[c.role] || c.role
      lines.push(`### ${c.name || '未命名人物'}（${roleLabel}）`)
      lines.push(`- **核心目标**：${c.goal || '（待补）'}`)
      lines.push(`- **缺陷 / 隐秘**：${c.flawOrSecret || '（待补）'}`)
      lines.push(`- **真实利益 / 情感动机**：${c.motivation || '（待补）'}`)
      lines.push(`- **冲突关系**：${c.relationship || '（待补）'}`)
      lines.push(`- **语言指纹（voice_sheet）**：${c.voiceSheet || '（待补）'}`)
      lines.push('')
    }
  }

  lines.push(
    '## 四、升级路线与爽点循环',
    `- **${profile.coreLoopLabel}**：${g.coreLoop || '（待定）'}`,
    `- **阶梯升级路线**：${g.escalationPath || '（待定）'}`,
    `- **持续追看张力机制**：${g.tensionMechanism || '（待定）'}`,
    '',
    '## 五、关键节奏锚点',
    `- **${profile.anchorLabels.goldenOpening}**：${a.goldenOpening || '（待定）'}`,
    `- **${profile.anchorLabels.paywallHooks}**：${a.paywallHooks || '（待定）'}`,
    `- **${profile.anchorLabels.finaleTone}**：${a.finaleTone || '（待定）'}`,
  )

  return (
    lines
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim() + '\n'
  )
}

/** 生成写回 `project.overview` 的干净纯文本摘要（绝不写入任何 `<!-- prompt-studio:... -->` 内部标记）。 */
export function buildCleanOverview(state: Stage1State, profile: Stage1Profile): string {
  if (hasBibleContent(state.bible)) return renderStoryBibleMarkdown(state, profile)
  const selected = state.proposals.find(p => p.id === state.selectedProposalId)
  if (selected && (selected.title || selected.logline)) {
    return [
      state.seed.idea ? `创作想法：${state.seed.idea}` : '',
      selected.title ? `选定方向：《${selected.title}》` : '',
      selected.logline ? `Logline：${selected.logline}` : '',
      selected.coreLoop ? `${profile.coreLoopLabel}：${selected.coreLoop}` : '',
      selected.openingHook ? `${profile.openingHookLabel}：${selected.openingHook}` : '',
    ]
      .filter(Boolean)
      .join('\n')
  }
  return state.seed.idea.trim()
}

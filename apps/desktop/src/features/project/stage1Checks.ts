/**
 * @file stage1Checks.ts
 * @description 阶段 1（1A 方向提案 + 1B 立项设定包）确定性硬检引擎。
 *
 * 原则：必填项、反派动机空值、核心规则禁区、纯剧情越界词优先使用代码硬检，
 * 做到即时、确定、可定位。
 */
import { ensureBibleShape, type BibleModuleKey, type Stage1Profile, type Stage1State } from './stage1Model'

export type CheckSeverity = 'P0' | 'P1' | 'P2'

export type Stage1CheckItem = {
  id: string
  step: '1a' | '1b'
  severity: CheckSeverity
  module: BibleModuleKey | 'seed' | 'proposals'
  targetId?: string
  message: string
  suggestion: string
}

export type Stage1CheckReport = {
  issues: Stage1CheckItem[]
  p0Count: number
  p1Count: number
  p2Count: number
  canAdvanceTo1B: boolean
  canLockBible: boolean
}

const BOUNDARY_PATTERNS: { pattern: RegExp; label: string }[] = [
  { pattern: /\b(?:9:16|16:9|4K|8K|TTS|Seedance|MiniMax|Veo|H3|craft_plush_diorama)\b/i, label: '视频规格/模型或美术风格标识' },
  { pattern: /\[Shot\s*\d+\]|overall_soundscape|non_diegetic_music|Picture\s*\d+/i, label: '视频提示词语法' },
  { pattern: /焦段|广角镜头|长焦|景别|推拉摇移|运镜|固定机位|固定三脚架|布光|逆光|轮廓光|主光|辅光/, label: '摄影/布光参数' },
  { pattern: /羊毛毡|3D渲染|定妆图|赛博朋克画风|厚涂|水彩材质|穿搭细节|音色参数/, label: '美术材质/穿搭/音色设定' },
]

const HOLLOW_MOTIVATION = /^(?:纯坏|坏人|无理由|天生坏|针对主角|嫉妒|就是坏|反派|待定|无)$/

export function scanPureStoryBoundary(text: string): string[] {
  const hits: string[] = []
  for (const { pattern, label } of BOUNDARY_PATTERNS) {
    const match = text.match(pattern)
    if (match) hits.push(`${label}「${match[0]}」`)
  }
  return Array.from(new Set(hits))
}

export function runStage1Checks(state: Stage1State, profile: Stage1Profile): Stage1CheckReport {
  const issues: Stage1CheckItem[] = []
  const bible = ensureBibleShape(state.bible)

  // === 阶段 1A 校验 ===
  if (!state.seed.idea.trim()) {
    issues.push({
      id: 'S1A.IDEA',
      step: '1a',
      severity: 'P0',
      module: 'seed',
      message: '请先填写「一句话想法」',
      suggestion: '只需写清核心人物与异常/冲突起点，不必提前填满所有设定。',
    })
  } else {
    const seedBoundary = scanPureStoryBoundary([state.seed.idea, state.seed.preferencesAvoid].join('\n'))
    if (seedBoundary.length) {
      issues.push({
        id: 'S1A.SEED_BOUNDARY',
        step: '1a',
        severity: 'P1',
        module: 'seed',
        message: `创作种子中混入制作层词汇：${seedBoundary.join('、')}`,
        suggestion: '纯剧情阶段请移出画风、焦段与视频模型语法，仅在制作层汇合。',
      })
    }
  }

  if (!state.proposals.length) {
    issues.push({
      id: 'S1A.NO_PROPOSALS',
      step: '1a',
      severity: 'P1',
      module: 'proposals',
      message: '尚未生成方向提案卡',
      suggestion: '可点击「本地扩写」或「外部 AI 协同」自动产出 2～3 张方向提案卡。',
    })
  } else {
    const selected = state.proposals.find(p => p.id === state.selectedProposalId)
    if (!selected) {
      issues.push({
        id: 'S1A.NO_SELECTED',
        step: '1a',
        severity: 'P0',
        module: 'proposals',
        message: '请先选定 1 张方向提案卡再进入 1B 立项设定包',
        suggestion: '点击任意提案卡的「选定此方向」按钮锁定本轮创作路线。',
      })
    } else if (!selected.title.trim() || !selected.logline.trim()) {
      issues.push({
        id: 'S1A.SELECTED_INCOMPLETE',
        step: '1a',
        severity: 'P0',
        module: 'proposals',
        targetId: selected.id,
        message: '已选定提案卡缺少剧名或核心 Logline',
        suggestion: '行内补充暂定剧名与一句话 Logline 后再展开 1B 立项设定包。',
      })
    }

    for (const proposal of state.proposals) {
      const hits = scanPureStoryBoundary([proposal.title, proposal.logline, proposal.coreLoop, proposal.openingHook, proposal.differentiator].join('\n'))
      if (hits.length) {
        issues.push({
          id: `S1A.BOUNDARY.${proposal.id}`,
          step: '1a',
          severity: 'P1',
          module: 'proposals',
          targetId: proposal.id,
          message: `提案卡「${proposal.title || '未命名'}」包含制作层越界词：${hits.join('、')}`,
          suggestion: '纯剧情提案请仅描述人物、冲突、钩子与爽点循环。',
        })
      }
    }
  }

  // === 阶段 1B 校验（立项设定包 story_bible.md） ===
  if (!bible.positioning.title.trim() || !bible.positioning.logline.trim()) {
    issues.push({
      id: 'S1B.POSITIONING',
      step: '1b',
      severity: 'P0',
      module: 'positioning',
      message: '① 项目定位表缺少「剧名」或「核心 Logline」',
      suggestion: '补全剧名与一句话高概念 Logline，作为全剧唯一真相源起点。',
    })
  }

  const missingRuleFields: string[] = []
  if (!bible.coreRules.premise.trim()) missingRuleFields.push('核心设定')
  if (!bible.coreRules.trigger.trim()) missingRuleFields.push('触发机制')
  if (!bible.coreRules.costLimit.trim()) missingRuleFields.push('代价与上限')
  if (!bible.coreRules.hardTaboos.trim()) missingRuleFields.push('绝对禁区')
  if (missingRuleFields.length) {
    issues.push({
      id: 'S1B.CORE_RULES',
      step: '1b',
      severity: 'P0',
      module: 'coreRules',
      message: `② 核心规则与限制缺少：${missingRuleFields.join('、')}`,
      suggestion: '请写清触发条件、代价上限与不可逾越的规则红线，防止中后期战力/设定崩坏。',
    })
  }

  const protagonists = bible.characters.filter(c => c.role === 'protagonist')
  const antagonists = bible.characters.filter(c => c.role === 'antagonist')

  if (!protagonists.length) {
    issues.push({
      id: 'S1B.NO_PROTAGONIST',
      step: '1b',
      severity: 'P0',
      module: 'characters',
      message: '③ 人物关系网至少需要 1 名主角',
      suggestion: '新增主角并明确核心目标、缺陷与语言指纹。',
    })
  }

  if (profile.requireAntagonistMotivation && !antagonists.length) {
    issues.push({
      id: 'S1B.NO_ANTAGONIST',
      step: '1b',
      severity: 'P0',
      module: 'characters',
      message: '③ 人物关系网至少需要 1 名核心反派',
      suggestion: '连续短剧需明确与主角直接利益对冲的反派角色，并写清真实动机。',
    })
  }

  for (const char of bible.characters) {
    if (!char.name.trim()) {
      issues.push({
        id: `S1B.CHAR_NAME.${char.id}`,
        step: '1b',
        severity: 'P0',
        module: 'characters',
        targetId: char.id,
        message: '存在未命名的人物卡片',
        suggestion: '请为该人物填写姓名或明确称谓。',
      })
    }

    if (profile.requireAntagonistMotivation && char.role === 'antagonist') {
      const mot = char.motivation.trim()
      if (!mot || mot.length < 6 || HOLLOW_MOTIVATION.test(mot)) {
        issues.push({
          id: `S1B.ANTAGONIST_MOTIVATION.${char.id}`,
          step: '1b',
          severity: 'P0',
          module: 'characters',
          targetId: char.id,
          message: `反派「${char.name || '未命名反派'}」缺少真实利益/情感动机（阻断锁定）`,
          suggestion: '禁止工具人反派：必须写清其具体利益诉求、生存压力或情感执念（至少 6 字）。',
        })
      }
    }

    if (!char.voiceSheet.trim()) {
      issues.push({
        id: `S1B.VOICE_SHEET.${char.id}`,
        step: '1b',
        severity: 'P1',
        module: 'characters',
        targetId: char.id,
        message: `人物「${char.name || '未命名'}」尚未填写语言指纹（voice_sheet）`,
        suggestion: '补充口头禅、句式节奏与称呼习惯，供阶段 4 剧本遮名测试使用。',
      })
    }
  }

  if (!bible.progression.coreLoop.trim() || !bible.progression.escalationPath.trim()) {
    issues.push({
      id: 'S1B.PROGRESSION',
      step: '1b',
      severity: 'P0',
      module: 'progression',
      message: `④ 升级路线与循环缺少「${profile.coreLoopLabel}」或「阶梯升级路线」`,
      suggestion: '明确单集循环打法及前中后期冲突升级阶梯，避免剧情原地打转。',
    })
  }

  if (!bible.rhythmAnchors.goldenOpening.trim() || !bible.rhythmAnchors.finaleTone.trim()) {
    issues.push({
      id: 'S1B.ANCHORS',
      step: '1b',
      severity: 'P0',
      module: 'rhythmAnchors',
      message: `⑤ 关键节奏锚点缺少「${profile.anchorLabels.goldenOpening}」或「${profile.anchorLabels.finaleTone}」`,
      suggestion: '先定好开篇强钩与大结局定调，阶段 2 总大纲才能严丝合缝。',
    })
  }

  const bibleText = [
    bible.positioning.title,
    bible.positioning.logline,
    bible.positioning.coreHook,
    bible.coreRules.premise,
    bible.coreRules.trigger,
    bible.coreRules.costLimit,
    bible.coreRules.hardTaboos,
    ...bible.characters.flatMap(c => [c.goal, c.flawOrSecret, c.motivation, c.relationship, c.voiceSheet]),
    bible.progression.coreLoop,
    bible.progression.escalationPath,
    bible.progression.tensionMechanism,
    bible.rhythmAnchors.goldenOpening,
    bible.rhythmAnchors.paywallHooks,
    bible.rhythmAnchors.finaleTone,
  ].join('\n')

  const bibleBoundary = scanPureStoryBoundary(bibleText)
  if (bibleBoundary.length) {
    issues.push({
      id: 'S1B.BOUNDARY',
      step: '1b',
      severity: 'P0',
      module: 'coreRules',
      message: `立项设定包混入制作层越界词：${bibleBoundary.join('、')}`,
      suggestion: '纯剧情设定包禁止混入外观穿搭、画风材质、布光焦段与视频模型语法，请移至制作层。',
    })
  }

  const step1aP0 = issues.filter(i => i.step === '1a' && i.severity === 'P0').length
  const step1bP0 = issues.filter(i => i.step === '1b' && i.severity === 'P0').length

  return {
    issues,
    p0Count: issues.filter(i => i.severity === 'P0').length,
    p1Count: issues.filter(i => i.severity === 'P1').length,
    p2Count: issues.filter(i => i.severity === 'P2').length,
    canAdvanceTo1B: step1aP0 === 0 && Boolean(state.proposals.find(p => p.id === state.selectedProposalId)),
    canLockBible: step1bP0 === 0,
  }
}

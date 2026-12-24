/**
 * @file stage1Protocol.ts
 * @description 阶段 1（1A/1B）统一提示词组装器、JSON Schema、[PROMPT_STUDIO_TASK] 信封、
 * 三层容错解析器与字段级差异合入引擎。
 *
 * 内部「本地扩写（Qwen3-4B）」与外部「外部 AI 协同」共用同一套提示词协议、Schema 与校验门。
 */
import type { Project } from '@studio/ipc-client'

import {
  BIBLE_MODULES,
  ensureBibleShape,
  ensureProposalShape,
  resolvePureStoryDefaults,
  type BibleModuleKey,
  type FieldSource,
  type Stage1Bible,
  type Stage1Profile,
  type Stage1Proposal,
  type Stage1State,
  type Stage1StepId,
} from './stage1Model'

export const STAGE1_SCHEMA_VERSION = '1.0'

export type PromptMode = 'direct' | 'co_create'

export type TaskEnvelope = {
  taskId: string
  step: Stage1StepId
  schemaVersion: string
  inputHash: string
  templateId: string
}

export type CompiledStage1Prompt = {
  envelope: TaskEnvelope
  directPrompt: string
  coCreateOpening: string
  coCreateClosing: string
  localExpandPrompt: string
  pureContextSummary: string[]
}

export type ParseLayer = 1 | 2 | 0

export type ParsedStage1Reply = {
  ok: boolean
  layer: ParseLayer
  stepMismatch: boolean
  detectedStep?: string
  staleHash: boolean
  replyHash?: string
  repairs: string[]
  warnings: string[]
  error?: string
  proposals?: Stage1Proposal[]
  biblePartial?: Partial<Stage1Bible>
  presentModules?: BibleModuleKey[]
}

export type DiffStatus = 'new' | 'overwrite' | 'protected' | 'missing'

export type Stage1DiffItem = {
  key: string
  label: string
  status: DiffStatus
  defaultChecked: boolean
  currentSummary: string
  incomingSummary: string
  note?: string
}

const PURE_STORY_REDLINE =
  '【纯剧情绝对边界】仅讨论故事、人物动机、冲突规则与叙事节奏。严禁输出角色外貌穿搭、美术画风材质、镜头焦段、运镜布光、TTS 音色、画面比例（9:16/16:9）或视频模型语法（Seedance/MiniMax/H3/Veo）。'

/** 确定性 FNV-1a 32 位短哈希，用作 input_hash 检测上游输入是否变更。 */
export function shortHash(input: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

export function computeStage1InputHash(
  step: Stage1StepId,
  state: Stage1State,
  profile: Stage1Profile,
  project?: Project,
  options?: { redrawProposalId?: string; redrawModule?: BibleModuleKey },
): string {
  const defaults = resolvePureStoryDefaults(project)
  const scale = state.seed.scale || defaults.scale || profile.defaultScale
  const toneAudience = state.seed.toneAudience || defaults.toneAudience
  const selected = state.proposals.find(p => p.id === state.selectedProposalId)
  const payload =
    step === 'stage1a'
      ? {
          step,
          templateId: profile.templateId,
          idea: state.seed.idea.trim(),
          mode: state.seed.mode,
          scale,
          toneAudience,
          preferencesAvoid: state.seed.preferencesAvoid.trim(),
          redrawProposalId: options?.redrawProposalId ?? '',
        }
      : {
          step,
          templateId: profile.templateId,
          idea: state.seed.idea.trim(),
          scale,
          toneAudience,
          preferencesAvoid: state.seed.preferencesAvoid.trim(),
          selected: selected
            ? {
                title: selected.title.trim(),
                logline: selected.logline.trim(),
                coreLoop: selected.coreLoop.trim(),
                openingHook: selected.openingHook.trim(),
              }
            : null,
          redrawModule: options?.redrawModule ?? '',
        }
  return shortHash(JSON.stringify(payload))
}

function formatEnvelope(env: TaskEnvelope): string {
  return [
    '[PROMPT_STUDIO_TASK]',
    `task_id: ${env.taskId}`,
    `step: ${env.step}`,
    `schema_version: ${env.schemaVersion}`,
    `input_hash: ${env.inputHash}`,
    `template: ${env.templateId}`,
    '[/PROMPT_STUDIO_TASK]',
  ].join('\n')
}

function stage1ASchemaText(env: TaskEnvelope, profile: Stage1Profile, singleCard: boolean): string {
  const countDesc = singleCard ? '1 张全新重绘提案卡' : '2～3 张差异化的方向提案卡'
  return [
    `请严格返回 1 个 JSON 代码块（仅输出 JSON，不要夹杂解释），包含 ${countDesc}：`,
    '```json',
    JSON.stringify(
      {
        meta: {
          step: env.step,
          schema_version: env.schemaVersion,
          input_hash: env.inputHash,
        },
        data: {
          proposals: [
            {
              title: '暂定剧名（简洁有记忆点）',
              genreTags: ['题材标签1', '题材标签2'],
              logline: '一句话高概念 Logline（主角 + 异常事件/金手指 + 核心对手与 stakes）',
              coreLoop: `${profile.coreLoopLabel}（说明单集如何制造冲突并兑现爽感/收益）`,
              openingHook: `${profile.openingHookLabel}（具体开场事件与悬念切入点）`,
              differentiator: '该路线的独特看点与差异化定位',
            },
          ],
        },
      },
      null,
      2,
    ),
    '```',
  ].join('\n')
}

function stage1BSchemaText(env: TaskEnvelope, profile: Stage1Profile, targetModule?: BibleModuleKey): string {
  const exampleData: Record<BibleModuleKey, unknown> = {
    positioning: {
      title: '剧名',
      logline: '一句话核心 Logline',
      genre: '题材与类型组合',
      audience: '核心受众画像',
      tone: '情绪基调',
      scale: profile.defaultScale,
      coreHook: '核心追看钩子',
    },
    coreRules: {
      premise: '核心设定 / 金手指或世界规则',
      trigger: '明确触发条件与机制',
      costLimit: '使用代价、次数/范围上限',
      hardTaboos: '绝对不可打破的纯剧情规则红线',
    },
    characters: [
      {
        name: '主角名',
        role: 'protagonist',
        goal: '明确核心目标',
        flawOrSecret: '性格缺陷或隐藏秘密',
        motivation: '驱动行动的底层利益/情感动机',
        relationship: '与核心对手及盟友的冲突关系',
        voiceSheet: '语言指纹：句式长短、口头禅、称呼习惯与禁忌词',
      },
      {
        name: '核心反派名',
        role: 'antagonist',
        goal: '与主角直接对冲的目标',
        flawOrSecret: '致命弱点或不可告人的秘密',
        motivation: '必填！具体真实的利益诉求或情感执念，严禁工具人反派',
        relationship: '压制主角的权力/利益关系',
        voiceSheet: '语言指纹：说话风格、高频句式与称呼习惯',
      },
    ],
    progression: {
      coreLoop: `${profile.coreLoopLabel}的具体运行闭环`,
      escalationPath: '前期 → 中期 → 后期的冲突升级阶梯',
      tensionMechanism: '每集断章与跨集持续追看的张力机制',
    },
    rhythmAnchors: {
      goldenOpening: `${profile.anchorLabels.goldenOpening}（具体事件与钩子）`,
      paywallHooks: `${profile.anchorLabels.paywallHooks}（标明关键集数节点）`,
      finaleTone: `${profile.anchorLabels.finaleTone}`,
    },
  }

  const dataShape = targetModule ? { [targetModule]: exampleData[targetModule] } : exampleData
  const scopeNote = targetModule
    ? `本次仅重绘「${BIBLE_MODULES.find(m => m.key === targetModule)?.label ?? targetModule}」模块，只输出该模块字段：`
    : '请完整输出立项设定包（story_bible）5 大模块，严格返回 1 个 JSON 代码块：'

  return [
    scopeNote,
    '```json',
    JSON.stringify(
      {
        meta: {
          step: env.step,
          schema_version: env.schemaVersion,
          input_hash: env.inputHash,
        },
        data: dataShape,
      },
      null,
      2,
    ),
    '```',
  ].join('\n')
}

/**
 * 统一提示词组装器：严格隔离画风、制作禁令与角色头像，
 * 同时产出直出协议版、多轮共创版（开聊 + 收口）及本地模型扩写提示词。
 */
export function compileStage1Prompt(
  step: Stage1StepId,
  state: Stage1State,
  profile: Stage1Profile,
  project?: Project,
  options?: { taskId?: string; redrawProposalId?: string; redrawModule?: BibleModuleKey },
): CompiledStage1Prompt {
  const defaults = resolvePureStoryDefaults(project)
  const effectiveScale = state.seed.scale || defaults.scale || profile.defaultScale
  const effectiveTone = state.seed.toneAudience || defaults.toneAudience
  const inputHash = computeStage1InputHash(step, state, profile, project, options)
  const envelope: TaskEnvelope = {
    taskId: options?.taskId ?? `${step}-${inputHash}`,
    step,
    schemaVersion: STAGE1_SCHEMA_VERSION,
    inputHash,
    templateId: profile.templateId,
  }

  const pureContextSummary = [
    `模板：${profile.name}（${profile.templateId}）`,
    `体量规格：${effectiveScale}`,
    effectiveTone ? `基调与受众：${effectiveTone}` : '',
    state.seed.preferencesAvoid ? `纯剧情雷区：${state.seed.preferencesAvoid}` : '',
    '已隔离：画面与美术风格、制作禁令、角色头像与外观描述（不注入）',
  ].filter(Boolean)

  const selected = state.proposals.find(p => p.id === state.selectedProposalId)
  const redrawTarget = options?.redrawProposalId ? state.proposals.find(p => p.id === options.redrawProposalId) : undefined

  const inputLines: string[] = [
    `## 纯剧情输入`,
    `- **一句话想法**：${state.seed.idea.trim() || '（尚未填写）'}`,
    `- **体量规格**：${effectiveScale}`,
    effectiveTone ? `- **情绪基调与受众**：${effectiveTone}` : '',
    state.seed.preferencesAvoid ? `- **创作偏好与纯剧情雷区**：${state.seed.preferencesAvoid}` : '',
  ].filter(Boolean)

  if (step === 'stage1a') {
    const modeDesc =
      state.seed.mode === 'deepen'
        ? '【仅深化当前想法】聚焦当前创意主线，输出 2 套在冲突切入或升级节奏上更精炼的深化提案。'
        : '【发散对比】从当前创意出发，输出 3 套题材张力或叙事切口明显不同的方向提案，供作者对比拍板。'
    inputLines.push(`- **提案模式**：${modeDesc}`)
    if (redrawTarget) {
      inputLines.push(
        `- **单卡重绘目标**：请替换并显著优化旧提案《${redrawTarget.title || '未命名'}》（原 Logline：${redrawTarget.logline || '无'}），提供 1 套更锋利的新方案。`,
      )
    }
  } else {
    if (selected) {
      inputLines.push(
        '',
        '## 已拍板的方向提案（来自阶段 1A）',
        `- **暂定剧名**：${selected.title || '（待定）'}`,
        selected.genreTags.length ? `- **题材标签**：${selected.genreTags.join(' / ')}` : '',
        `- **Logline**：${selected.logline || '（待定）'}`,
        `- **${profile.coreLoopLabel}**：${selected.coreLoop || '（待定）'}`,
        `- **${profile.openingHookLabel}**：${selected.openingHook || '（待定）'}`,
      )
    }
    if (options?.redrawModule) {
      const label = BIBLE_MODULES.find(m => m.key === options.redrawModule)?.label ?? options.redrawModule
      inputLines.push('', `## 局部重绘目标`, `- 仅重绘「${label}」，与已定方向保持绝对逻辑一致。`)
    }
  }

  const roleHeader =
    step === 'stage1a'
      ? `你是一名资深${profile.name}总编剧兼项目策划，正在执行「阶段 1A · 方向提案」。`
      : `你是一名资深${profile.name}总编剧，正在执行「阶段 1B · 立项设定包（story_bible.md，全剧唯一真相源）」。`

  const qualityRules =
    step === 'stage1a'
      ? [
          '## 质检红线',
          '- 严格保留用户原始想法中的核心人物与异常起点，不得擅自篡改。',
          '- 每张提案卡必须给出具体可感知的第 1 集开篇钩子，拒绝空泛口号。',
          `- ${PURE_STORY_REDLINE}`,
        ]
      : [
          '## 质检红线',
          '- 核心规则必须同时写清：触发机制、代价与上限、绝对禁区。',
          profile.requireAntagonistMotivation
            ? '- 【强制】人物关系网中至少包含 1 名主角和 1 名反派；所有反派的 `motivation`（真实利益/情感动机）必须具体扎实，严禁工具人反派。'
            : '- 人物关系网需明确每位角色的职能、目标与语言指纹（voiceSheet）。',
          '- 每位主要人物都需提供差异化的语言指纹（voiceSheet），便于后续台词遮名测试。',
          `- ${PURE_STORY_REDLINE}`,
        ]

  const schemaBlock =
    step === 'stage1a' ? stage1ASchemaText(envelope, profile, Boolean(redrawTarget)) : stage1BSchemaText(envelope, profile, options?.redrawModule)

  const directPrompt = [
    formatEnvelope(envelope),
    '',
    roleHeader,
    profile.domainGuidance,
    '',
    inputLines.join('\n'),
    '',
    qualityRules.join('\n'),
    '',
    '## 输出协议',
    schemaBlock,
  ].join('\n')

  const coCreateOpening = [
    roleHeader,
    profile.domainGuidance,
    '',
    '现在进入【多轮共创模式】：请先不要输出 JSON，先结合下方输入，用简洁中文提出你的 2～3 个核心破局思路与 2 个最关键的取舍问题，和我逐轮讨论打磨。等我确认满意后，我会发给你「收口指令」再整理成标准 JSON。',
    '',
    inputLines.join('\n'),
    '',
    qualityRules.join('\n'),
  ].join('\n')

  const coCreateClosing = [
    formatEnvelope(envelope),
    '',
    '我们刚才的讨论已确认定稿。请把最终敲定的方案严格整理为下方 JSON 格式返回（保留 meta 字段原文，不要改写 step 或 input_hash，不要省略必填项，严格遵守纯剧情边界）：',
    '',
    schemaBlock,
  ].join('\n')

  return {
    envelope,
    directPrompt,
    coCreateOpening,
    coCreateClosing,
    localExpandPrompt: directPrompt,
    pureContextSummary,
  }
}

/** 构造 Layer 2 本地 Qwen3-4B 兜底抽取提示词：把无法硬解析的纯文本/中文总结无损归位为目标 JSON。 */
export function buildLocalExtractionPrompt(
  rawReply: string,
  expectedStep: Stage1StepId,
  expectedHash: string,
  profile: Stage1Profile,
  redrawModule?: BibleModuleKey,
): string {
  const env: TaskEnvelope = {
    taskId: `extract-${expectedStep}-${expectedHash}`,
    step: expectedStep,
    schemaVersion: STAGE1_SCHEMA_VERSION,
    inputHash: expectedHash,
    templateId: profile.templateId,
  }
  const schemaBlock = expectedStep === 'stage1a' ? stage1ASchemaText(env, profile, false) : stage1BSchemaText(env, profile, redrawModule)

  return [
    '你是结构化数据清洗器。你的唯一任务是将下方【外部 AI 原始回复】无损抽取并归位为严格合法的 JSON。',
    '规则：',
    '1. 严禁自由发挥或捏造原文未提及的剧情细节；原文缺失的字段留空字符串 "" 或空数组 []。',
    '2. 保留 meta 中的 step、schema_version、input_hash 原值。',
    '3. 只输出一个 ```json ... ``` 代码块，不要输出任何解释文字。',
    '',
    schemaBlock,
    '',
    '【外部 AI 原始回复】',
    rawReply.trim(),
  ].join('\n')
}

function stripThinkAndFence(raw: string): { text: string; repairs: string[] } {
  const repairs: string[] = []
  let text = raw.replace(/\r\n/g, '\n').trim()

  if (/<think>/i.test(text) && /<\/think>/i.test(text)) {
    text = text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim()
    repairs.push('已移除模型思考标签 <think>')
  }

  const fenceMatch = text.match(/```(?:json|JSON)?\s*\n?([\s\S]*?)```/)
  if (fenceMatch) {
    text = fenceMatch[1].trim()
    repairs.push('已剥离代码围栏外的客套话与说明文字')
  }

  return { text, repairs }
}

function extractBalancedJson(text: string): string | null {
  const startObj = text.indexOf('{')
  const startArr = text.indexOf('[')
  let start = -1
  if (startObj >= 0 && startArr >= 0) start = Math.min(startObj, startArr)
  else start = Math.max(startObj, startArr)
  if (start < 0) return null

  const open = text[start]
  const close = open === '{' ? '}' : ']'
  let depth = 0
  let inString = false
  let escaped = false

  for (let i = start; i < text.length; i++) {
    const ch = text[i]
    if (inString) {
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === '"') inString = false
    } else {
      if (ch === '"') inString = true
      else if (ch === open) depth++
      else if (ch === close) {
        depth--
        if (depth === 0) return text.slice(start, i + 1)
      }
    }
  }
  return text.slice(start)
}

/** 修复常见的 LLM 脏 JSON：中文引号、全角标点、字符串内裸换行、末尾多余逗号。 */
function repairDirtyJson(input: string): { text: string; repairs: string[] } {
  const repairs: string[] = []
  let out = input.trim()

  // 1. 替换中文双引号（先处理键/值外层的全角引号与标点）
  if (/[“”]/.test(out)) {
    out = out.replace(/[“”]/g, '"')
    repairs.push('已修复中文全角双引号')
  }
  if (/[：，]/.test(out)) {
    // 仅在引号外部把全角冒号/逗号替换为半角
    let fixed = ''
    let inStr = false
    let esc = false
    let changed = false
    for (let i = 0; i < out.length; i++) {
      const ch = out[i]
      if (inStr) {
        fixed += ch
        if (esc) esc = false
        else if (ch === '\\') esc = true
        else if (ch === '"') inStr = false
      } else {
        if (ch === '"') {
          inStr = true
          fixed += ch
        } else if (ch === '：') {
          fixed += ':'
          changed = true
        } else if (ch === '，') {
          fixed += ','
          changed = true
        } else {
          fixed += ch
        }
      }
    }
    if (changed) {
      out = fixed
      repairs.push('已修复 JSON 结构中的全角冒号/逗号')
    }
  }

  // 2. 转义字符串内部未转义的换行符
  {
    let fixed = ''
    let inStr = false
    let esc = false
    let changed = false
    for (let i = 0; i < out.length; i++) {
      const ch = out[i]
      if (inStr) {
        if (esc) {
          fixed += ch
          esc = false
        } else if (ch === '\\') {
          fixed += ch
          esc = true
        } else if (ch === '"') {
          inStr = false
          fixed += ch
        } else if (ch === '\n') {
          fixed += '\\n'
          changed = true
        } else if (ch === '\t') {
          fixed += '\\t'
          changed = true
        } else {
          fixed += ch
        }
      } else {
        if (ch === '"') inStr = true
        fixed += ch
      }
    }
    if (changed) {
      out = fixed
      repairs.push('已转义字符串内的原始换行符')
    }
  }

  // 3. 移除对象/数组末尾多余逗号
  const noTrailing = out.replace(/,(\s*[}\]])/g, '$1')
  if (noTrailing !== out) {
    out = noTrailing
    repairs.push('已清理末尾多余逗号')
  }

  return { text: out, repairs }
}

function tryParseJsonLayer1(raw: string): { parsed: unknown; repairs: string[] } | null {
  const { text: stripped, repairs } = stripThinkAndFence(raw)
  const candidates: { text: string; extra: string[] }[] = [{ text: stripped, extra: [] }]

  const sliced = extractBalancedJson(stripped)
  if (sliced && sliced !== stripped) {
    candidates.push({ text: sliced, extra: ['已自动定位并截取出外层 JSON 区块'] })
  }

  for (const cand of candidates) {
    try {
      return { parsed: JSON.parse(cand.text), repairs: [...repairs, ...cand.extra] }
    } catch {
      const repaired = repairDirtyJson(cand.text)
      try {
        return { parsed: JSON.parse(repaired.text), repairs: [...repairs, ...cand.extra, ...repaired.repairs] }
      } catch {
        // continue
      }
    }
  }
  return null
}

function detectPresentBibleModules(data: Record<string, unknown>): BibleModuleKey[] {
  const present: BibleModuleKey[] = []
  if (data.positioning || data.projectPositioning || data.project_positioning) present.push('positioning')
  if (data.coreRules || data.core_rules || data.rules) present.push('coreRules')
  if (Array.isArray(data.characters) || Array.isArray(data.cast)) present.push('characters')
  if (data.progression || data.upgradeLoop || data.upgrade_loop) present.push('progression')
  if (data.rhythmAnchors || data.rhythm_anchors || data.anchors) present.push('rhythmAnchors')
  return present
}

function inferStepFromPayload(data: unknown): Stage1StepId | undefined {
  if (Array.isArray(data)) return 'stage1a'
  if (!data || typeof data !== 'object') return undefined
  const obj = data as Record<string, unknown>
  if (Array.isArray(obj.proposals)) return 'stage1a'
  if (detectPresentBibleModules(obj).length > 0) return 'stage1b'
  return undefined
}

/**
 * 三层容错解析主入口：
 * - Layer 1：剥离寒暄与围栏 + 脏语法自动修复 + JSON 解析；
 * - Layer 3：核对 meta.step（串台直接拦截）与 meta.input_hash（过期发出告警）。
 * 若 Layer 1 无法解析（如纯中文总结），返回 ok=false，由 UI 引导触发 Layer 2 本地模型抽取。
 */
export function parseStage1Reply(
  raw: string,
  expectedStep: Stage1StepId,
  expectedHash: string,
  source: FieldSource = 'external',
  layer: ParseLayer = 1,
): ParsedStage1Reply {
  if (!raw.trim()) {
    return {
      ok: false,
      layer: 0,
      stepMismatch: false,
      staleHash: false,
      repairs: [],
      warnings: [],
      error: '请先粘贴外部 AI 回复或运行本地扩写',
    }
  }

  const attempt = tryParseJsonLayer1(raw)
  if (!attempt) {
    return {
      ok: false,
      layer: 0,
      stepMismatch: false,
      staleHash: false,
      repairs: [],
      warnings: ['未能从回复中直接识别有效 JSON（可能是纯文本总结），可使用下方「本地模型兜底整理」抽取归位。'],
      error: 'Layer 1 代码解析未识别到 JSON 结构',
    }
  }

  const { parsed, repairs } = attempt
  const warnings: string[] = []
  let meta: Record<string, unknown> | undefined
  let data: unknown = parsed

  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const root = parsed as Record<string, unknown>
    if (root.meta && typeof root.meta === 'object') meta = root.meta as Record<string, unknown>
    if (root.data !== undefined) data = root.data
  }

  // Layer 3：串台拦截
  const metaStep = typeof meta?.step === 'string' ? meta.step.trim().toLowerCase() : undefined
  const inferredStep = inferStepFromPayload(data)
  const effectiveStep = metaStep || inferredStep

  if (metaStep && metaStep !== expectedStep) {
    return {
      ok: false,
      layer,
      stepMismatch: true,
      detectedStep: metaStep,
      staleHash: false,
      repairs,
      warnings,
      error: `检测到步骤串台：当前处于「${expectedStep === 'stage1a' ? '阶段 1A 方向提案' : '阶段 1B 立项设定包'}」，但粘贴回复属于「${metaStep}」，已拦截禁止合入。`,
    }
  }

  if (!metaStep && inferredStep && inferredStep !== expectedStep) {
    return {
      ok: false,
      layer,
      stepMismatch: true,
      detectedStep: inferredStep,
      staleHash: false,
      repairs,
      warnings,
      error: `检测到数据结构串台：当前处于「${expectedStep === 'stage1a' ? '阶段 1A 方向提案' : '阶段 1B 立项设定包'}」，但回复内容属于「${inferredStep === 'stage1a' ? '阶段 1A 提案卡' : '阶段 1B 立项设定包'}」，已拦截禁止合入。`,
    }
  }

  // Layer 3：过期哈希告警
  const replyHash = typeof meta?.input_hash === 'string' ? meta.input_hash.trim() : undefined
  const staleHash = Boolean(replyHash && expectedHash && replyHash !== expectedHash)
  if (staleHash) {
    warnings.push(`输入指纹已变更（回复为 ${replyHash}，当前为 ${expectedHash}）：你可能在复制提示词后修改了想法或约束，请确认后再合入。`)
  }
  if (!meta) {
    warnings.push('回复中缺少 meta 信封（已按数据结构自动识别，建议提醒外部 AI 保留 meta 字段）。')
  }

  if (expectedStep === 'stage1a') {
    const rawList = Array.isArray(data)
      ? data
      : data && typeof data === 'object' && Array.isArray((data as Record<string, unknown>).proposals)
        ? ((data as Record<string, unknown>).proposals as unknown[])
        : null

    if (!rawList || !rawList.length) {
      return {
        ok: false,
        layer,
        stepMismatch: false,
        detectedStep: effectiveStep,
        staleHash,
        replyHash,
        repairs,
        warnings,
        error: '解析结果中未找到 proposals 提案数组，请检查回复或使用本地模型整理。',
      }
    }

    const proposals = rawList.map((item, idx) => {
      const shaped = ensureProposalShape(item, source)
      return { ...shaped, id: shaped.id || `prop-${idx + 1}`, source, edited: false }
    })

    return {
      ok: true,
      layer,
      stepMismatch: false,
      detectedStep: expectedStep,
      staleHash,
      replyHash,
      repairs,
      warnings,
      proposals,
    }
  }

  // stage1b
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return {
      ok: false,
      layer,
      stepMismatch: false,
      detectedStep: effectiveStep,
      staleHash,
      replyHash,
      repairs,
      warnings,
      error: '解析结果不是有效的立项设定包对象。',
    }
  }

  const obj = data as Record<string, unknown>
  const presentModules = detectPresentBibleModules(obj)
  if (!presentModules.length) {
    return {
      ok: false,
      layer,
      stepMismatch: false,
      detectedStep: effectiveStep,
      staleHash,
      replyHash,
      repairs,
      warnings,
      error: '未在回复中识别到立项设定包的 5 大模块（positioning/coreRules/characters/progression/rhythmAnchors）。',
    }
  }

  const normalized = ensureBibleShape(obj)
  const biblePartial: Partial<Stage1Bible> = {}
  for (const key of presentModules) {
    ;(biblePartial as Record<string, unknown>)[key] = normalized[key]
  }

  return {
    ok: true,
    layer,
    stepMismatch: false,
    detectedStep: expectedStep,
    staleHash,
    replyHash,
    repairs,
    warnings,
    biblePartial,
    presentModules,
  }
}

function summarize(text: string, max = 52): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (!clean) return '（空）'
  return clean.length > max ? clean.slice(0, max) + '…' : clean
}

function summarizeBibleModule(bible: Stage1Bible, key: BibleModuleKey): string {
  switch (key) {
    case 'positioning':
      return summarize([bible.positioning.title && `《${bible.positioning.title}》`, bible.positioning.logline].filter(Boolean).join(' · '))
    case 'coreRules':
      return summarize([bible.coreRules.premise, bible.coreRules.trigger, bible.coreRules.costLimit].filter(Boolean).join(' / '))
    case 'characters':
      return bible.characters.length ? `${bible.characters.length} 位人物：${bible.characters.map(c => c.name || '未命名').join('、')}` : '（空）'
    case 'progression':
      return summarize([bible.progression.coreLoop, bible.progression.escalationPath].filter(Boolean).join(' → '))
    case 'rhythmAnchors':
      return summarize([bible.rhythmAnchors.goldenOpening, bible.rhythmAnchors.finaleTone].filter(Boolean).join(' / '))
  }
}

function isBibleModuleFilled(bible: Stage1Bible, key: BibleModuleKey): boolean {
  switch (key) {
    case 'positioning':
      return Boolean(bible.positioning.title || bible.positioning.logline || bible.positioning.genre)
    case 'coreRules':
      return Boolean(bible.coreRules.premise || bible.coreRules.trigger || bible.coreRules.costLimit || bible.coreRules.hardTaboos)
    case 'characters':
      return bible.characters.length > 0
    case 'progression':
      return Boolean(bible.progression.coreLoop || bible.progression.escalationPath || bible.progression.tensionMechanism)
    case 'rhythmAnchors':
      return Boolean(bible.rhythmAnchors.goldenOpening || bible.rhythmAnchors.paywallHooks || bible.rhythmAnchors.finaleTone)
  }
}

export function computeStage1ADiff(current: Stage1State, incoming: Stage1Proposal[], redrawProposalId?: string): Stage1DiffItem[] {
  if (redrawProposalId) {
    const existing = current.proposals.find(p => p.id === redrawProposalId)
    const next = incoming[0]
    if (!next) return []
    const status: DiffStatus = !existing ? 'new' : existing.edited ? 'protected' : 'overwrite'
    return [
      {
        key: redrawProposalId,
        label: `单卡重绘：${existing?.title || '目标提案卡'}`,
        status,
        defaultChecked: status !== 'protected',
        currentSummary: existing ? summarize(`${existing.title}：${existing.logline}`) : '（空）',
        incomingSummary: summarize(`${next.title}：${next.logline}`),
        note: status === 'protected' ? '该卡含手动修改，默认不覆盖，勾选后替换' : undefined,
      },
    ]
  }

  return incoming.map((proposal, idx) => {
    const existing = current.proposals[idx]
    let status: DiffStatus = 'new'
    if (existing) status = existing.edited ? 'protected' : 'overwrite'
    return {
      key: `slot-${idx}`,
      label: `提案卡 ${idx + 1} · ${proposal.title || '未命名方向'}`,
      status,
      defaultChecked: status !== 'protected',
      currentSummary: existing ? summarize(`${existing.title}：${existing.logline}`) : '（空槽位）',
      incomingSummary: summarize(`${proposal.title}：${proposal.logline}`),
      note: status === 'protected' ? '原提案卡经手动修改，已开启手改保护（默认不覆盖）' : undefined,
    }
  })
}

export function computeStage1BDiff(current: Stage1State, parsed: ParsedStage1Reply): Stage1DiffItem[] {
  const present = new Set(parsed.presentModules ?? [])
  const currentBible = ensureBibleShape(current.bible)
  const incomingBible = ensureBibleShape(parsed.biblePartial)

  return BIBLE_MODULES.map(mod => {
    const hasIncoming = present.has(mod.key) && isBibleModuleFilled(incomingBible, mod.key)
    const hasCurrent = isBibleModuleFilled(currentBible, mod.key)
    const isManual = current.manualModules.includes(mod.key)

    let status: DiffStatus
    if (!hasIncoming) status = 'missing'
    else if (!hasCurrent) status = 'new'
    else if (isManual) status = 'protected'
    else status = 'overwrite'

    let note: string | undefined
    if (status === 'protected') note = '该模块已手动修改，默认跳过覆盖（勾选可强制替换）'
    else if (status === 'missing') note = '本次回复未包含该模块，保持原内容不变'
    else if (mod.key === 'characters') {
      const weakAntagonist = incomingBible.characters.find(c => c.role === 'antagonist' && c.motivation.trim().length < 6)
      if (weakAntagonist) note = `提醒：反派「${weakAntagonist.name || '未命名'}」动机偏弱，合入后需补充`
    }

    return {
      key: mod.key,
      label: mod.label,
      status,
      defaultChecked: status === 'new' || status === 'overwrite',
      currentSummary: summarizeBibleModule(currentBible, mod.key),
      incomingSummary: hasIncoming ? summarizeBibleModule(incomingBible, mod.key) : '（未返回 · 跳过）',
      note,
    }
  })
}

export function applyStage1AMerge(
  current: Stage1State,
  incoming: Stage1Proposal[],
  selectedKeys: string[],
  meta: { raw: string; source: 'external' | 'local'; inputHash: string; redrawProposalId?: string },
): Stage1State {
  const chosen = new Set(selectedKeys)
  const nextProposals = [...current.proposals]

  if (meta.redrawProposalId) {
    if (chosen.has(meta.redrawProposalId) && incoming[0]) {
      const idx = nextProposals.findIndex(p => p.id === meta.redrawProposalId)
      const replacement: Stage1Proposal = {
        ...incoming[0],
        id: meta.redrawProposalId,
        source: meta.source,
        edited: false,
      }
      if (idx >= 0) nextProposals[idx] = replacement
      else nextProposals.push(replacement)
    }
  } else {
    incoming.forEach((proposal, idx) => {
      if (!chosen.has(`slot-${idx}`)) return
      const existing = nextProposals[idx]
      const merged: Stage1Proposal = {
        ...proposal,
        id: existing?.id || proposal.id || `prop-${idx + 1}-${crypto.randomUUID().slice(0, 4)}`,
        source: meta.source,
        edited: false,
      }
      if (idx < nextProposals.length) nextProposals[idx] = merged
      else nextProposals.push(merged)
    })
  }

  const nextSelected = nextProposals.some(p => p.id === current.selectedProposalId) ? current.selectedProposalId : (nextProposals[0]?.id ?? '')

  return {
    ...current,
    proposals: nextProposals,
    selectedProposalId: nextSelected,
    rawReplies: [
      {
        id: crypto.randomUUID().slice(0, 8),
        step: 'stage1a' as const,
        source: meta.source,
        savedAt: new Date().toISOString(),
        inputHash: meta.inputHash,
        raw: meta.raw,
      },
      ...current.rawReplies,
    ].slice(0, 12),
  }
}

export function applyStage1BMerge(
  current: Stage1State,
  biblePartial: Partial<Stage1Bible>,
  selectedKeys: string[],
  meta: { raw: string; source: 'external' | 'local'; inputHash: string },
): Stage1State {
  const chosen = new Set(selectedKeys)
  const nextBible = ensureBibleShape(current.bible)
  const nextSources = { ...current.moduleSources }
  const manualSet = new Set(current.manualModules)

  for (const mod of BIBLE_MODULES) {
    if (!chosen.has(mod.key)) continue
    const incomingVal = biblePartial[mod.key]
    if (incomingVal === undefined) continue
    ;(nextBible as Record<string, unknown>)[mod.key] = incomingVal
    nextSources[mod.key] = meta.source
    manualSet.delete(mod.key)
  }

  return {
    ...current,
    activePhase: '1b',
    bible: nextBible,
    moduleSources: nextSources,
    manualModules: Array.from(manualSet),
    locked: false,
    rawReplies: [
      {
        id: crypto.randomUUID().slice(0, 8),
        step: 'stage1b' as const,
        source: meta.source,
        savedAt: new Date().toISOString(),
        inputHash: meta.inputHash,
        raw: meta.raw,
      },
      ...current.rawReplies,
    ].slice(0, 12),
  }
}

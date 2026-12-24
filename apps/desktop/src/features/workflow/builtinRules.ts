import type { Project, WorkflowRule } from '@studio/ipc-client'

import { ruleTemplate } from './globalSettings'

type Definition = {
  id: string
  name: string
  category: string
  engine: 'code' | 'semantic' | 'mixed'
  scopes: string[]
  fields: string[]
  instructions: string
  templates?: string[]
}

// 内置规则以稳定 ID 保存启停覆盖值，规则正文随程序版本更新。
const story = ['story', 'unit', 'act', 'group']

const shot = ['scene', 'clip']

const narrative = ['overview', 'scene']

const visual = ['scene', 'prompt']

const definitions: Definition[] = [
  {
    id: 'INPUT.01',
    name: '概要完整性',
    category: '基础检查',
    engine: 'code',
    scopes: [...story.filter(scope => scope !== 'group'), ...shot],
    fields: ['overview'],
    instructions: '检查当前概要是否填写。',
  },
  {
    id: 'INPUT.02',
    name: '剧本完整性',
    category: '基础检查',
    engine: 'code',
    scopes: [...story.filter(scope => scope !== 'group'), ...shot],
    fields: ['scene'],
    instructions: '检查当前剧本是否填写。',
  },
  {
    id: 'GOAL.01',
    name: '创作目标与受众',
    category: '故事与剧本',
    engine: 'semantic',
    scopes: story,
    fields: ['overview'],
    instructions: '检查主题、目标受众、创作目标、情绪基调及可衡量的成功标准。',
  },
  {
    id: 'DR.01',
    name: '剧情推进与因果',
    category: '故事与剧本',
    engine: 'semantic',
    scopes: story,
    fields: narrative,
    instructions: '检查人物目的、阻碍、行动、选择、后果及伏笔兑现。仅在叙事创作需要时检查冲突与转折。',
  },
  {
    id: 'DR.02',
    name: '人物动机与关系',
    category: '故事与剧本',
    engine: 'semantic',
    scopes: [...story, 'character'],
    fields: [...narrative, 'description'],
    instructions: '检查角色动机、性格、关系和行为是否一致，指出无依据的变化。',
  },
  {
    id: 'DR.03',
    name: '信息揭示与伏笔',
    category: '故事与剧本',
    engine: 'semantic',
    scopes: story,
    fields: narrative,
    instructions: '检查已埋设伏笔、揭晓顺序、角色已知和观众已知，防止提前泄露及无依据反转。',
  },
  {
    id: 'DR.04',
    name: '对白自然度',
    category: '故事与剧本',
    engine: 'semantic',
    scopes: [...story, ...shot],
    fields: visual,
    instructions: '检查对白是否符合身份、语境和语气，是否回应上一句或当前动作。',
  },
  {
    id: 'DR.05',
    name: '短剧节奏与钩子',
    category: '专项规则',
    engine: 'semantic',
    scopes: [...story, ...shot],
    fields: ['overview', 'scene', 'prompt'],
    templates: ['film.series@1'],
    instructions: '检查开场吸引点、冲突推进、结尾落点与跨集衔接，避免套用反转。',
  },
  {
    id: 'INT.01',
    name: '镜头任务与可见表达',
    category: '摄影与视觉',
    engine: 'semantic',
    scopes: shot,
    fields: visual,
    instructions: '用可见行为或声音体现镜头目的，保留有意等待、静默与留白。',
  },
  {
    id: 'CAM.01',
    name: '景别、构图与空间尺度',
    category: '摄影与视觉',
    engine: 'mixed',
    scopes: shot,
    fields: visual,
    instructions: '景别匹配镜头目的。建立镜头需要主体占比、环境参照及空间纵深；特写关注细节。',
  },
  {
    id: 'CAM.02',
    name: '机位与运镜',
    category: '摄影与视觉',
    engine: 'mixed',
    scopes: shot,
    fields: visual,
    instructions: '运镜有明确动机、路径与停点，遵守固定机位等项目约束。',
  },
  {
    id: 'FOC.01',
    name: '主体、视线与焦点',
    category: '摄影与视觉',
    engine: 'mixed',
    scopes: shot,
    fields: visual,
    instructions: '主体清楚，视线、焦点和遮挡服务关键信息。',
  },
  {
    id: 'LGT.01',
    name: '光影与氛围',
    category: '摄影与视觉',
    engine: 'semantic',
    scopes: shot,
    fields: visual,
    instructions: '检查光源、方向、强度、色温、阴影、轮廓光与情绪。',
  },
  {
    id: 'ART.01',
    name: '美术风格、材质与色彩',
    category: '摄影与视觉',
    engine: 'semantic',
    scopes: [...shot, 'character'],
    fields: [...visual, 'description'],
    instructions: '核对全局风格、主体材质、色彩和受光特征，保护角色比例。',
  },
  {
    id: 'FX.01',
    name: '特效因果与范围',
    category: '摄影与视觉',
    engine: 'semantic',
    scopes: shot,
    fields: visual,
    instructions: '仅在需要特效时检查触发、范围、反光与消退，勿遮挡主体。',
  },
  {
    id: 'ACT.01',
    name: '动作、表演与物理',
    category: '动作与时间',
    engine: 'semantic',
    scopes: shot,
    fields: visual,
    instructions: '检查起势、受力、接触反馈、惯性和落点，允许并行动作及符合世界设定的例外。',
  },
  {
    id: 'TIME.01',
    name: '时长与时间线',
    category: '动作与时间',
    engine: 'mixed',
    scopes: shot,
    fields: visual,
    instructions: '核对时间区间、动作负荷、切点、对白与自然停顿。',
  },
  {
    id: 'AUD.01',
    name: '声音、对白与口型',
    category: '声音与文字',
    engine: 'mixed',
    scopes: shot,
    fields: visual,
    instructions: '区分对白、画外音、环境声、音效和配乐，保留说话人、原话和静音要求，检查可用发声时间。',
  },
  {
    id: 'TXT.01',
    name: '文字及双语保真',
    category: '声音与文字',
    engine: 'semantic',
    scopes: shot,
    fields: visual,
    instructions: '保护屏显原字、对白语种、角色、动作、数字和时间标记，区分后期字幕。',
  },
  {
    id: 'CHAR.01',
    name: '角色身份与外观一致性',
    category: '角色与素材',
    engine: 'semantic',
    scopes: ['character', ...story, ...shot],
    fields: ['description', 'overview', 'scene', 'prompt'],
    instructions: '核对角色名称、身份、比例、服装、颜色、材质及声音；引用定妆图时明确其职责。',
  },
  {
    id: 'ASSET.01',
    name: '角色形象登记',
    category: '角色与素材',
    engine: 'code',
    scopes: ['story'],
    fields: ['overview'],
    instructions: '检查已登记角色是否具有形象图片。',
  },
  {
    id: 'REF.01',
    name: '素材引用有效性',
    category: '角色与素材',
    engine: 'code',
    scopes: ['clip'],
    fields: visual,
    instructions: '检查引用是否已登记，按实际素材选择核对引用。',
  },
  {
    id: 'REF.02',
    name: '素材职责与冲突',
    category: '角色与素材',
    engine: 'mixed',
    scopes: ['clip'],
    fields: visual,
    instructions: '说明参考素材的用途和忽略项，明确形象、姿态、构图、首尾帧、声音等各自的控制范围。',
  },
  {
    id: 'CUT.01',
    name: '前后镜衔接',
    category: '连续性',
    engine: 'mixed',
    scopes: ['clip'],
    fields: visual,
    instructions: '有前镜依据时衔接实际尾态，切场重新锚定；缺少实际尾态标待确认。',
  },
  {
    id: 'GEO.01',
    name: '空间轴线与站位',
    category: '连续性',
    engine: 'semantic',
    scopes: shot,
    fields: visual,
    instructions: '核对左右站位、视线、轴线及出入画方向，不把合理换轴判为错误。',
  },
  {
    id: 'STATE.01',
    name: '角色、道具与环境状态',
    category: '连续性',
    engine: 'semantic',
    scopes: [...story, ...shot],
    fields: visual,
    instructions: '追踪服装、持物、动作、光照、天气、场景状态，避免无依据变化和重复已完成动作。',
  },
  {
    id: 'COVER.01',
    name: '剧本与提示词保真',
    category: '提示词规范',
    engine: 'semantic',
    scopes: ['clip'],
    fields: ['prompt'],
    instructions: '保留剧本关键动作、对白、屏显文字及反应，不增删剧情。',
  },
  {
    id: 'LOAD.01',
    name: '指令冲突与冗余',
    category: '基础检查',
    engine: 'semantic',
    scopes: [...story, ...shot, 'character'],
    fields: ['overview', 'scene', 'prompt', 'description'],
    instructions: '核对同一时段是否存在互斥要求，区分肯定描述与禁止约束，按已锁定事实修正。',
  },
  {
    id: 'AVOID.01',
    name: '项目禁止内容',
    category: '基础检查',
    engine: 'semantic',
    scopes: [...story, ...shot, 'character'],
    fields: ['overview', 'scene', 'prompt', 'description'],
    instructions: '对照项目禁止内容检查实际要求呈现的行为或效果。否定句、引用禁忌及检查说明不应被判违规。',
  },
  {
    id: 'OUT.01',
    name: '目标工具格式与模式',
    category: '提示词规范',
    engine: 'mixed',
    scopes: ['clip'],
    fields: ['prompt'],
    instructions: '按目标工具的模式核对必需字段、引用、时间与对白格式；未知能力标待确认。',
  },
  {
    id: 'OUT.02',
    name: '目标稿内容完整性',
    category: '提示词规范',
    engine: 'semantic',
    scopes: ['clip'],
    fields: ['prompt'],
    instructions: '与已批准剧本和项目约束比对，检查转换后是否丢失关键内容。',
  },
  {
    id: 'COM.04',
    name: '漫剧画格与文字',
    category: '专项规则',
    engine: 'mixed',
    scopes: [...story, ...shot],
    fields: visual,
    templates: ['film.comic@1'],
    instructions: '检查画格读序、运动层与静止层、线稿网点、比例，明确气泡归属、配音和拟声字策略。',
  },
  {
    id: 'EDU.REVIEW',
    name: '词义与教学证据',
    category: '专项规则',
    engine: 'mixed',
    scopes: story,
    fields: narrative,
    templates: ['education.vocabulary@1'],
    instructions: '核对目标义项、词性、英文示范、价值句可见画面、教学目标与唯一答案；包含关系词不得做互斥题。',
  },
  {
    id: 'EDU.WAIT',
    name: '练习等待与防泄题',
    category: '专项规则',
    engine: 'mixed',
    scopes: shot,
    fields: visual,
    templates: ['education.vocabulary@1'],
    instructions: '保留目标词与义项；练习等待期间保持角色中立、选项等大等亮，不提前指向或说出答案。',
  },
  {
    id: 'ANIM.01',
    name: '动画表现一致性',
    category: '专项规则',
    engine: 'semantic',
    scopes: shot,
    fields: visual,
    templates: ['film.animation@1'],
    instructions: '保持角色比例、材质和动画节奏，夸张动作遵循世界设定。',
  },
  {
    id: 'EPIC.01',
    name: '史诗场景尺度',
    category: '专项规则',
    engine: 'semantic',
    scopes: shot,
    fields: visual,
    templates: ['film.epic@1'],
    instructions: '核对宏观空间参照、群体调度、纵深、光影和特效层次，保护局部镜头目的。',
  },
  {
    id: 'AD.01',
    name: '产品与品牌',
    category: '专项规则',
    engine: 'semantic',
    scopes: [...story, ...shot],
    fields: ['overview', 'scene', 'prompt'],
    templates: ['commercial@1'],
    instructions: '保留产品外观与品牌文字，不虚构功效或数据。',
  },
  {
    id: 'SCI.01',
    name: '科普事实与尺度',
    category: '专项规则',
    engine: 'semantic',
    scopes: [...story, ...shot],
    fields: ['overview', 'scene', 'prompt'],
    templates: ['education.science@1'],
    instructions: '检查事实来源、因果顺序、单位和尺度，区分示意与真实现象。',
  },
  {
    id: 'DOC.01',
    name: '纪录片事实与视角',
    category: '专项规则',
    engine: 'semantic',
    scopes: [...story, ...shot],
    fields: ['overview', 'scene', 'prompt'],
    templates: ['film.documentary@1'],
    instructions: '检查事实来源、事件顺序、旁白视角和情景再现标记。',
  },
  {
    id: 'MV.01',
    name: '音乐节拍与视觉节奏',
    category: '专项规则',
    engine: 'semantic',
    scopes: [...story, ...shot],
    fields: ['overview', 'scene', 'prompt'],
    templates: ['music.video@1'],
    instructions: '动作和情绪变化配合已提供的节拍，勿虚构时间码。',
  },
]

const prefix = 'builtin.'

export function builtinDefinition(id: string) {
  return definitions.find(rule => prefix + rule.id === id)
}

export function ruleEnabled(project: Project | undefined, id: string) {
  return project?.workflow_rules?.find(rule => rule.id === prefix + id)?.enabled ?? true
}

export function builtinRules(project?: Project): WorkflowRule[] {
  return definitions.map(rule => ({
    id: prefix + rule.id,
    name: rule.name,
    scope: rule.scopes[0],
    field: 'all',
    enabled: ruleEnabled(project, rule.id),
    inherit: false,
    instructions: rule.instructions,
  }))
}

export function managedRules(project?: Project) {
  return [...builtinRules(project), ...(project?.workflow_rules ?? []).filter(rule => !builtinDefinition(rule.id))]
}

export function applicableBuiltins(project: Project | undefined, scope: string, field?: string, template = project?.workflow_template, extras: string[] = []) {
  const genre = ruleTemplate(template) ?? ''

  return builtinRules(project).filter(rule => {
    const def = builtinDefinition(rule.id)!

    return (
      rule.enabled &&
      def.scopes.includes(scope) &&
      (!field || def.fields.includes(field)) &&
      (!def.templates || def.templates.includes(genre) || extras.some(extra => def.templates!.includes(extra)))
    )
  })
}

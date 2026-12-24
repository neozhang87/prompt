function text(value, fallback = '（未提供）') {
  if (value == null || value === '' || (Array.isArray(value) && value.length === 0)) return fallback

  if (value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === 0) return fallback

  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value)

  return JSON.stringify(value, null, 2)
}

function lines(items, render) {
  return Array.isArray(items) && items.length ? items.map(render).join('\n') : '（无）'
}

function nonEmpty(value) {
  if (value == null || value === '') return false

  if (Array.isArray(value)) return value.length > 0

  if (typeof value === 'object') return Object.keys(value).length > 0

  return true
}

function section(title, body) {
  return nonEmpty(body) ? `## ${title}\n${body}` : null
}

function languageName(value) {
  const names = { 'zh-CN': '简体中文', 'zh-TW': '繁體中文', en: '英语', 'en-US': '英语' }

  return names[value] ?? value
}

// 每次只编译当前步骤。已确认的前序成果由调用方显式传入。
function selectStep(template, request) {
  if (!template.steps) return [template, request]

  const index = template.steps.findIndex(s => s.id === (request.stepId ?? template.steps[0].id))

  if (index < 0) throw new Error('未知的大纲步骤')

  const step = template.steps[index]
  // 创作方向只接收剧情输入。检查说明、制作规范和资产不跨阶段透传。
  if (step.contextPolicy?.domain === 'story') {
    const { episodeCount, episodeDuration, audience } = request.projectContext ?? {}

    const duration = String(episodeDuration ?? '').trim()

    const directives = step.contextPolicy.generationRules

    const enabledRules = (request.enabledRules ?? [])
      .filter(rule => rule.enabled !== false && Object.hasOwn(directives, rule.id) && (!rule.stepIds || rule.stepIds.includes(step.id)))
      .map(rule => ({ instruction: directives[rule.id], mode: 'required' }))

    request = {
      stepId: step.id,
      workflowTemplateId: request.workflowTemplateId,
      stageId: request.stageId,
      promptLanguage: request.promptLanguage,
      idea: request.idea,
      projectContext: { episodeCount, audience, episodeDuration: /^[0-9]+([.][0-9]+)?$/.test(duration) ? duration + ' 秒' : duration },
      draft: request.draft,
      userAnswers: request.userAnswers,
      confirmedFacts: request.confirmedFacts,
      generationPolicy: request.generationPolicy,
      templateConstraints: [],
      enabledRules,
    }
  }

  const approved = (request.upstreamArtifacts ?? []).filter(
    a => ['user_confirmed', 'upstream_confirmed'].includes(a.status) && (a.content || a.summary)?.trim(),
  )

  const upstreamArtifacts = template.steps.slice(0, index).map(previous => {
    const matches = approved.filter(a => a.stepId === previous.id)

    if (matches.length !== 1) throw new Error('请提供唯一已确认的' + previous.title)

    return { ...matches[0], label: previous.title }
  })

  const count = request.projectContext?.episodeCount

  if (['plan', 'episodes'].includes(step.id) && !count) throw new Error('请先确定总集数')

  let boundary = step.boundary

  if (step.id === 'episodes') {
    const { start, end } = request.episodeRange ?? {}

    if (![start, end].every(Number.isSafeInteger) || start < 1 || start > end || end > count) throw new Error('分集区间必须在全剧集数以内')

    boundary += '本次只写第 ' + start + ' 至第 ' + end + ' 集。'

    if (start > 1) {
      const last = approved.find(a => a.stepId === step.id && a.end === start - 1)

      if (!last) throw new Error('请提供上一集已确认的交接状态')

      upstreamArtifacts.push({ ...last, label: '上一集交接' })
    }
  }

  return [
    { ...template, purpose: step.title, checks: step.checks },
    {
      ...request,
      upstreamArtifacts,
      downstreamTask: step.title,
      stagePurpose: boundary,
      enabledRules: request.enabledRules?.filter(r => !r.stepIds || r.stepIds.includes(step.id)),
      outputShape: null,
      requiredOutputFields: step.fields,
      outputStructure: step.fields.map(field => ({ fieldId: field.id })),
    },
  ]
}

function validate(template, request) {
  const errors = []

  if (template.workflowTemplateId !== request.workflowTemplateId) errors.push(`模板 ID 不匹配：${template.workflowTemplateId} != ${request.workflowTemplateId}`)

  if (template.stage !== request.stageId && template.stage !== `${request.stageId}_prompt`)
    errors.push(`阶段不匹配：模板=${template.stage}，请求=${request.stageId}`)

  if (!request.stagePurpose?.trim()) errors.push('缺少 stagePurpose')

  if (!Array.isArray(request.requiredOutputFields) || request.requiredOutputFields.length === 0) errors.push('requiredOutputFields 必须是非空数组')

  if (!Array.isArray(request.outputStructure) || request.outputStructure.length === 0) errors.push('outputStructure 必须是非空数组')

  if (!Array.isArray(request.templateConstraints)) errors.push('templateConstraints 必须是数组，即使没有固定约束也应传 []')

  if (!request.promptLanguage?.trim()) errors.push('缺少 promptLanguage')

  if (!request.downstreamTask?.trim()) errors.push('缺少 downstreamTask')

  for (const item of request.templateConstraints ?? []) {
    if (!item.id || item.value == null || !item.status) errors.push('模板固定约束必须包含 id、value、status')
  }

  for (const item of request.requiredOutputFields ?? []) {
    if (!item.id || !item.label) errors.push('requiredOutputFields 每项必须包含 id、label')
  }

  return errors
}

function compile(template, request, instruction) {
  const constraints = lines(request.templateConstraints, x => `- ${text(x.promptText ?? x.description ?? x.label ?? x.value)}`)

  const facts = lines(request.confirmedFacts, x => `- ${text(x.text ?? x.value)}`)

  const upstream = lines(request.upstreamArtifacts, x => `- ${text(x.label ?? x.name)}：${text(x.content ?? x.summary)}`)

  const assets = lines(request.assets, x => {
    const confirmed = ['user_confirmed', 'upstream_confirmed', 'template_locked', 'confirmed'].includes(x.status)

    return '- ' + (confirmed ? '已确定' : '候选') + '「' + x.name + '」' + (x.description ? '：' + x.description : '')
  })

  const rules = (request.enabledRules ?? [])
    .filter(x => x.enabled !== false)
    .map(x => {
      const instruction = x.promptText || x.instruction || x.description

      if (!instruction) throw new Error('启用规则缺少说明')

      const mode = x.mode ?? x.level

      const label = ['hard', 'required', '强制', 'block'].includes(mode) ? '必须遵守' : ['suggestion', '建议', 'soft'].includes(mode) ? '建议' : '仅检查'

      return '- ' + label + '：' + instruction
    })
    .join('\n')
  // 顺序来自输出结构，标题和必填性来自字段定义，内部 ID 只用于关联。
  const fields = new Map(request.requiredOutputFields.map(field => [field.id, field]))

  const structure = request.outputStructure
    .map(item => {
      const field = fields.get(item.fieldId)

      if (!field) throw new Error('未知或重复的输出字段 ' + item.fieldId)

      fields.delete(item.fieldId)

      const guide = item.description || field.description || template.fieldGuides?.[field.id]

      return '## ' + field.label + (guide ? '\n' + guide : '') + (field.required === false ? '\n不适用时写“无”。' : '')
    })
    .join('\n\n')

  for (const field of fields.values()) {
    if (field.required !== false) throw new Error('缺少必填区块 ' + field.label)
  }

  const templateStructure = lines(template.outlineStructure, x => `- ${x}`)

  const checks = lines(template.checks, x => `- ${x}`)

  const policy = request.generationPolicy ?? {}

  const proposals = policy.mayProposeMissingStageFields
    ? '先列出影响创作方向的少量关键假设，逐项标注【建议，待确认】并说明理由。遇到会改变主线的分歧，简述两种方向及影响，选一种作为本稿前提。后文沿用同一方案，不混用备选。非必要细节留待后续。'
    : '不得自行补充缺失内容；标注缺失并说明需要用户提供什么。'

  const questions = policy.mayAskQuestions
    ? '如果缺失信息会改变核心方向，最多提出 3 个简短问题；其他缺口按上述策略继续。'
    : '不要停下来追问；按策略继续生成草案并显式标出未知项。'

  const count = request.projectContext?.episodeCount

  const duration = request.projectContext?.episodeDuration

  const guide = template.episodeGuide

  if (guide && count != null && (!Number.isSafeInteger(count) || count < 1)) {
    throw new Error('集数必须是正整数')
  }

  const context = [
    guide && count != null ? guide.fixed.replaceAll('{{count}}', String(count)) : null,
    guide && nonEmpty(duration) ? '单集时长：' + duration : null,
    nonEmpty(request.projectContext?.description ?? request.projectContext?.context)
      ? `创作背景：${text(request.projectContext.description ?? request.projectContext.context)}`
      : null,
    nonEmpty(request.projectContext?.audience) ? `目标观众：${text(request.projectContext.audience)}` : null,
    nonEmpty(request.projectContext?.scope) ? `创作范围：${text(request.projectContext.scope)}` : null,
    nonEmpty(request.userAnswers)
      ? `用户补充：${Array.isArray(request.userAnswers) ? lines(request.userAnswers, x => `- ${text(x)}`) : text(request.userAnswers)}`
      : null,
  ]
    .filter(Boolean)
    .join('\n')

  const outputContract = [
    '直接按以下二级标题和顺序作答，保留标题原文。标题下填写结果，不复述说明。',
    structure,
    nonEmpty(request.outputShape) ? `呈现方式：${text(request.outputShape)}` : null,
  ]
    .filter(Boolean)
    .join('\n')

  // 创作方向阶段直接产出一套方案。
  if (template.workflowTemplateId === 'film.series@1' && request.stepId === 'direction') {
    const choice = policy.mayProposeMissingStageFields
      ? '新增内容标注【建议，待确认】。不追问，已给条件不再询问。'
      : '只依据已给条件，缺失信息列入待确认事项。'
    return [
      instruction || '你是一名擅长连续短剧创作的资深编剧，善于从人物的选择和行动中发展冲突、铺设悬念。\n请根据下面的故事想法和已定条件，用' + languageName(request.promptLanguage) + '直接创作一套完整、可供后续编剧使用的短剧创作方案。已有方向请沿用，未定之处请作出具体的创作判断。',
      '故事想法\n' + text(request.idea?.text ?? request.idea).trim(),
      [context, facts !== '（无）' ? facts : ''].filter(Boolean).join('\n'),
      [
        checks !== '（无）' ? checks : '',
        rules.replace(/^- 必须遵守：/gm, '- '),
        text(request.stagePurpose),
        choice,
        count == null && policy.mayProposeMissingStageFields ? guide?.missing : '',
        nonEmpty(duration) ? '单集时长已定，按该时长评估节奏和故事容量。' : '',
      ].filter(Boolean).join('\n'),
      request.draft?.trim() ? '请修改以下已有草案，保留已确定的事实，补齐缺项。\n' + request.draft.trim() : '',
      '只按以下五个二级标题依次作答。保留标题原文，直接写出创作内容。',
      nonEmpty(duration) ? structure.replace('可建议未定的单集时长及依据。', '') : structure,
    ].filter(Boolean).join('\n\n').replace(/\n[ \t]*\n(?:[ \t]*\n)+/g, '\n\n').trim()
  }

  const sections = [
    `# ${text(request.downstreamTask)}`,
    instruction || `请以${text(request.projectContext?.role, '专业的创作顾问')}身份，直接完成以下创作任务。使用${languageName(request.promptLanguage)}，输出可供用户评审和继续修改的具体内容。`,
    section('创作起点', text(request.idea?.text ?? request.idea, '')),
    section('已知创作背景', context),
    template.purpose === request.downstreamTask
      ? null
      : section(
          '本模板要求',
          [text(template.purpose, ''), templateStructure !== '（无）' ? `内容需要覆盖：\n${templateStructure}` : ''].filter(Boolean).join('\n'),
        ),
    section('必须遵守的创作要求', request.templateConstraints.length ? constraints : ''),
    section('项目要求', rules),
    section('已有设定与事实', [facts, upstream].filter(x => x !== '（无）').join('\n')),
    section('项目整体风格与制作设定', nonEmpty(request.globalSettings) ? text(request.globalSettings) : ''),
    section('可使用的角色、场景与道具', assets !== '（无）' ? assets : ''),
    section(template.steps ? '创作要求' : '本阶段创作检查要点', checks !== '（无）' ? checks : ''),
    section('避免事项', nonEmpty(request.avoid) ? (Array.isArray(request.avoid) ? lines(request.avoid, x => `- ${text(x)}`) : text(request.avoid)) : ''),
    section('创作边界', `${text(request.stagePurpose)}不要提前生成后续阶段的产物。`),
    section(
      '缺失信息处理',
      [
        '保留原始想法和既定要求。',
        template.steps && policy.mayProposeMissingStageFields ? '新增内容标注【建议，待确认】，不可当作已定事实。仅做当前任务，完成后等待确认。' : proposals,
        policy.mayProposeMissingStageFields && guide && count == null ? guide.missing : '',
        policy.mayProposeMissingStageFields && guide?.duration && !nonEmpty(duration) ? guide.duration : '',
        questions,
        (policy.mayProposeMissingStageFields && template.proposalGuide) || '',
      ]
        .filter(Boolean)
        .join('\n'),
    ),
    section('当前步骤已填写内容', request.draft?.trim() ? '保留已填事实，补齐缺项，扩写时沿用原意。返回完整字段。\n' + request.draft : ''),
    section('交付内容', outputContract),
  ].filter(Boolean)

  return sections.join('\n\n') + '\n'
}

// 只过滤工作室保留的存储标记，保留用户自己的 Markdown 注释。
export function cleanPrompt(text) {
  return text
    .replace(/\\*<!--\s*prompt-studio:(?:story|direction):\d+\s*-->[ \t]*(?:\r?\n已确认步骤：\d+)?/g, '')
    .replace(/\\*<!--\s*story-(?:field|end)\s*-->/g, '')
}

// 只给内置模型发送本步业务参数，不传整份项目文档或模板提示词。
export function storyBrief(source, input) {
  const [template, r] = selectStep(source, input)
  const ctx = r.projectContext ?? {}
  const brief = {
    步骤: r.downstreamTask,
    原始创意: r.idea,
    集数: ctx.episodeCount,
    单集时长: ctx.episodeDuration,
    受众: ctx.audience,
    补充: r.userAnswers,
    已定事实: r.confirmedFacts?.map(f => f.text),
    已确认前文: r.upstreamArtifacts?.map(a => a.content),
    本步草稿: r.draft,
    创作边界: r.stagePurpose,
    重点: [...template.checks, ...(r.enabledRules ?? []).map(rule => rule.instruction).filter(Boolean)],
    交付要求: r.requiredOutputFields.map(field => field.label),
  }
  return JSON.stringify(Object.fromEntries(Object.entries(brief).filter(([, v]) => nonEmpty(v))))
}

export function compilePrompt(source, input, instruction) {
  const [template, request] = selectStep(source, input)

  const errors = validate(template, request)

  if (errors.length) throw new Error(errors.join('；'))

  return cleanPrompt(compile(template, request, instruction))
}

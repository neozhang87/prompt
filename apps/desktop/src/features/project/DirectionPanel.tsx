import { Dialog } from 'radix-ui'
import { useEffect, useRef, useState } from 'react'

import { agentReply, stop, type Project } from '@studio/ipc-client'

import { compilePrompt, storyBrief } from '../workflow/compiler.mjs'
import { resolveSettings } from '../workflow/globalSettings'
import { activeRules } from '../workflow/rules'
import template from '../workflow/series-direction.json'

import { body, labels, parseReply, readDirection, serialize, steps, titles, type Draft } from './storyDraft'

import './direction.css'

export function DirectionPanel({
  project,
  value,
  update,
  busy,
  onOutline,
}: {
  project: Project
  value: string
  update: (text: string) => void
  busy: boolean
  onOutline?: (text: string) => void
}) {
  const d = readDirection(value)

  const [index, select] = useState(0)

  const autoConfirmed = useRef('')

  const [checked, check] = useState(false)

  const [open, show] = useState(false)

  const [incoming, setIncoming] = useState(steps.map(() => ''))

  const [includeDraft, setIncludeDraft] = useState(false)

  const [writing, setWriting] = useState(false)
  const [running, run] = useState(false)

  const [notice, notify] = useState('')

  const [replace, allow] = useState<string[]>([])

  const step = steps[index],
    current = d.fields[index]

  const settings = resolveSettings(project)

  const get = (key: string) => (settings[key]?.active === false ? '' : settings[key]?.value?.trim() || '')

  const [idea, oldCount, oldDuration, oldAudience, oldEmotion, facts, , choice] = d.parts.map(s => s.trim())

  const count = get('business.episodeCount') || oldCount

  const duration = get('video.episodeDuration') || oldDuration

  const audience = get('business.audience') || oldAudience

  const emotion = get('business.emotion') || oldEmotion

  const issues: string[] = []

  if (!idea) issues.push('请填写创作想法')

  if ((count || index >= 2) && (!/^[1-9]\d*$/.test(count) || !Number.isSafeInteger(Number(count)))) issues.push('计划集数应为正整数')

  const blocked = issues.length > 0

  for (const f of step.fields) if (!current[f.id]?.trim()) issues.push('请填写' + f.label)

  const parsed = parseReply(index, incoming[index])

  const mapped = step.fields.filter(f => parsed.values[f.id])

  const accepted = mapped.filter(f => !current[f.id]?.trim() || replace.includes(f.id))

  const locked = busy || running || writing

  const complete = !locked && !blocked && step.fields.every(f => Boolean(current[f.id]?.trim()))

  const confirmed = index < d.approved

  useEffect(() => {
    if (!complete || confirmed || issues.length) return

    const marker = index + ':' + value

    if (autoConfirmed.current === marker) return

    autoConfirmed.current = marker

    update(serialize({ ...d, approved: index + 1 }))

    if (index + 1 < steps.length) select(index + 1)
  }, [complete, confirmed, index, value])

  function save(next: Draft, from = index) {
    update(serialize({ ...next, approved: Math.min(from, next.approved) }))
  }

  function input(i: number, s: string) {
    save({ ...d, parts: d.parts.map((v, n) => (n === i ? s : v)) }, 0)
  }

  function fill(values: Record<string, string>) {
    save({ ...d, fields: d.fields.map((v, n) => (n === index ? { ...v, ...values } : v)) })
  }

  function paste(text: string) {
    setIncoming(old => old.map((v, n) => (n === index ? text : v)))

    allow([])

    notify('')
  }

  function switchStep(i: number) {
    select(i)

    setIncludeDraft(false)

    check(false)

    allow([])

    notify('')
  }

  const request = {
    workflowTemplateId: template.workflowTemplateId,
    stageId: template.stage,
    stepId: step.id,
    promptLanguage: 'zh-CN',
    idea,
    templateConstraints: [],
    projectContext: {
      episodeCount: count ? Number(count) : undefined,
      episodeDuration: /^[0-9]+([.][0-9]+)?$/.test(duration) ? duration + ' 秒' : duration,
      audience,
    },
    confirmedFacts: facts ? [{ text: facts }] : [],
    userAnswers: emotion ? '情绪基调：' + emotion : '',
    generationPolicy: { mayProposeMissingStageFields: true },
    enabledRules: index === 0 ? activeRules(project, 'story', [], 'overview').map(({ id }) => ({ id })) : [],
    upstreamArtifacts: steps.slice(0, index).map((s, i) => ({
      stepId: s.id,
      status: 'user_confirmed',
      content: i === 0 ? body(0, { ...d.fields[0], pending_decisions: '' }) + (choice ? '\n用户选择（优先于备选）：' + choice : '') : body(i, d.fields[i]),
    })),
    episodeRange: index === 3 ? { start: 1, end: Number(count) } : undefined,
    draft: index === 0 && !includeDraft ? '' : body(index, current),
  }
  const ready = !blocked && index <= d.approved
  const brief = ready ? storyBrief(template, request) : ''
  const key = JSON.stringify([project.id, brief])
  const latest = useRef(key)
  latest.current = key
  const active = useRef('')
  const [generated, setGenerated] = useState({ key: '', text: '' })
  const instruction = generated.key === key ? generated.text : ''
  const prompt = ready ? compilePrompt(template, request, instruction) : ''

  function cancel() {
    const id = active.current
    active.current = ''
    if (id) void stop(id).catch(() => {})
  }

  useEffect(() => () => cancel(), [])
  useEffect(() => {
    cancel()
    setWriting(false)
    run(false)
    notify('')
  }, [key])

  async function compose(alsoExpand = false, refresh = false) {
    if (!ready || active.current || busy) return
    let next = prompt
    let id = crypto.randomUUID()
    active.current = id
    notify('')
    try {
      if (!instruction || refresh) {
        setWriting(true)
        const raw = await agentReply(id, brief, 'story-instruction', () => {})
        if (active.current !== id || latest.current !== key) return
        const task = raw.replace(/^[\s\S]*?<\/think>/i, '').trim().replace(/上述|上面提到的/g, '下文的')
        const text = '你是一名资深连续短剧编剧。本次任务是用简体中文完成《' + step.title + '》。\n' + task
        if (task.length < 20 || task.length > 600 || !task.startsWith('请') || task.includes('你是') ||
            /<!--|^#|^\x60\x60\x60|省略号|祈使句|引导编剧|当前步骤的内容|比较两种|方案\s*[AB]|<think>/im.test(text)) {
          throw new Error('模型没有返回可直接使用的编剧指令，请重试')
        }
        for (const match of text.matchAll(/(\d+(?:\.\d+)?)\s*(集|秒)/g)) {
          const expected = match[2] === '集' ? count : duration.replace(/\s*秒$/, '')
          if (Number(match[1]) !== Number(expected)) throw new Error('模型返回的集数或时长与设定不符')
        }
        setGenerated({ key, text })
        next = compilePrompt(template, request, text)
        setWriting(false)
      }
      if (!alsoExpand) return
      run(true)
      id = crypto.randomUUID()
      active.current = id
      const answer = await agentReply(id, next, 'chat', () => {})
      if (active.current === id && latest.current === key) paste(answer.replace(/^[\s\S]*?<\/think>/i, '').trim())
    } catch (e) {
      if (active.current === id && latest.current === key) notify('本地 AI 未完成。' + String(e))
    } finally {
      if (active.current === id) {
        active.current = ''
        run(false)
        setWriting(false)
      }
    }
  }

  return (
    <section className="card directionPanel">
      <header className="projectPanelHeading directionPanelHeader">
        <strong>故事简介与创作目标</strong>
        <div className="directionActions">
          <button
            disabled={locked}
            onClick={() => { notify(''); show(true); if (!instruction) void compose() }}
          >
            外部 AI 协同
          </button>
          <button
            disabled={locked || !ready}
            onClick={() => {
              show(true)

              if (!incoming[index]) void compose(true)
              else notify('保留了上次返回内容，清空后可以重新扩写。')
            }}
          >
            扩写
          </button>
          <button onClick={() => check(true)}>检测{checked ? ' · ' + issues.length : ''}</button>
        </div>
      </header>
      <div className="directionStepPicker">
        <label htmlFor="direction-step-select">当前步骤</label>
        <select id="direction-step-select" value={index} disabled={running || writing} onChange={event => switchStep(Number(event.target.value))}>
          {titles.map((title, i) => (
            <option key={title} value={i}>
              {i < d.approved ? '✓ ' : ''}
              {title}
            </option>
          ))}
        </select>
        <small>
          {d.approved}/{steps.length} 步已完成
        </small>
      </div>
      <div className="directionScroll" key={index}>
        {checked && <div role="status">{issues.join('、') || '必填项与步骤顺序检查通过'}</div>}
        {index === 0 ? (
          <>
            <label>
              创作想法
              <textarea rows={3} disabled={locked} value={d.parts[0]} onChange={e => input(0, e.target.value)} placeholder="用一句话写下你想讲的故事…" />
            </label>
            <label>
              {labels[5]}
              <input disabled={locked} value={d.parts[5]} onChange={e => input(5, e.target.value)} placeholder="选填" />
            </label>
            {oldDuration && duration !== oldDuration && (
              <small>旧稿单集时长为 {oldDuration} 秒，提示词采用项目设置的 {duration} 秒。可在项目设置中调整。</small>
            )}
            {body(0, current) && (
              <label>
                <input type="checkbox" checked={includeDraft} disabled={locked} onChange={e => setIncludeDraft(e.target.checked)} />
                将本步已有草案发给 AI 继续修改
              </label>
            )}
            {d.legacy && (
              <details>
                <summary>旧版草案原文</summary>
                <pre>{d.legacy}</pre>
              </details>
            )}
          </>
        ) : (
          <small>
            {index > d.approved ? '可先填写，生成前请确认' + titles[d.approved] : '已引用前序确认内容'} · {idea}
          </small>
        )}
        <strong>
          {titles[index]} · {step.fields.filter(f => current[f.id]?.trim()).length}/{step.fields.length}
        </strong>
        <div className="directionFields">
          {step.fields.map(f => (
            <label key={f.id}>
              {f.label}
              <textarea
                disabled={locked}
                rows={1}
                placeholder={f.description}
                value={current[f.id] || ''}
                onChange={e => fill({ [f.id]: e.target.value })}
                aria-invalid={checked && !current[f.id]?.trim()}
              />
            </label>
          ))}
        </div>
        <div className="directionActions">
          {index >= 2 && index < d.approved && onOutline && (
            <button disabled={locked} onClick={() => onOutline('# ' + titles[index] + '\n\n' + body(index, current))}>
              追加到故事大纲
            </button>
          )}
          {confirmed && <small>本步骤已自动确认</small>}
        </div>
      </div>
      <Dialog.Root open={open} onOpenChange={next => {
          if (!next) { cancel(); setWriting(false); run(false) }
          show(next)
        }}>
        <Dialog.Portal>
          <Dialog.Overlay className="characterOverlay" />
          <Dialog.Content className="directionDialog" aria-describedby={undefined} onPointerDownOutside={e => e.preventDefault()}>
            <header>
              <Dialog.Title>外部 AI 协同 · {titles[index]}</Dialog.Title>
              <Dialog.Close aria-label="关闭">×</Dialog.Close>
            </header>
            <div className="directionScroll">
              <div className="directionActions">
                <strong>{writing ? '内置 AI 正在生成提示词…' : instruction ? '① 内置 AI 生成的提示词' : '① 基础模板预览'}</strong>
                {writing || running ? (
                  <button onClick={() => { cancel(); setWriting(false); run(false); notify('已停止') }}>停止</button>
                ) : (
                  <button disabled={!ready || busy} onClick={() => void compose(false, true)}>
                    {instruction ? '重新生成提示词' : '内置 AI 生成提示词'}
                  </button>
                )}
                <button
                  disabled={!prompt || writing}
                  onClick={() =>
                    navigator.clipboard.writeText(prompt).then(
                      () => notify('已复制'),
                      () => notify('请手动复制'),
                    )
                  }
                >
                  一键复制
                </button>
              </div>
              <textarea aria-label="创作提示词" rows={7} readOnly value={writing ? '内置 AI 正在根据当前步骤和故事参数撰写创作指令…' : prompt || (blocked ? issues[0] : '请先确认' + titles[d.approved])} />
              <div className="directionActions">
                <strong>② 粘贴返回内容</strong>
                <button disabled={locked || !prompt || !!incoming[index]} onClick={() => void compose(true)}>
                  {running ? '扩写中…' : '本地 AI 扩写'}
                </button>
              </div>
              <textarea
                aria-label="待导入结果"
                rows={6}
                disabled={running || writing}
                value={incoming[index]}
                placeholder="粘贴包含二级标题的 Markdown 内容…"
                onChange={e => paste(e.target.value)}
              />
              {notice && <small role="status">{notice}</small>}
              {incoming[index] && (
                <>
                  <small>
                    已识别 {mapped.length} 项，准备回填 {accepted.length} 项。未匹配项保留在上方，已有内容需勾选后替换。
                  </small>
                  {parsed.warnings.map((w, i) => (
                    <small key={i}>{w}</small>
                  ))}
                  {mapped.map(f =>
                    current[f.id]?.trim() ? (
                      <label className="replaceField" key={f.id}>
                        <input
                          type="checkbox"
                          checked={replace.includes(f.id)}
                          onChange={e => allow(e.target.checked ? [...replace, f.id] : replace.filter(id => id !== f.id))}
                        />
                        替换「{f.label}」
                      </label>
                    ) : (
                      <small key={f.id}>填入「{f.label}」</small>
                    ),
                  )}
                </>
              )}
            </div>
            <footer className="directionActions">
              <Dialog.Close>关闭</Dialog.Close>
              <button
                disabled={locked || !accepted.length}
                onClick={() => {
                  fill(Object.fromEntries(accepted.map(f => [f.id, parsed.values[f.id]])))

                  check(true)

                  allow([])

                  show(false)
                }}
              >
                解析回填并执行检测
              </button>
            </footer>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </section>
  )
}

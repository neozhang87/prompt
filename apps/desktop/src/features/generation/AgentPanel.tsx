import { useEffect, useRef, useState } from 'react'

import { agentReply, stop, desktop, type Act, type Character } from '@studio/ipc-client'

import { MarkdownText } from '../../shared/MarkdownEditor'
import { useText } from '../../shared/i18n'
import { ROOT_ID } from '../project/tree'
import type { BookState } from '../project/useBook'
import { creativePlan } from '../workflow/creativeRules'
import { globalSettingsText } from '../workflow/globalSettings'
import { activeRules, categoryAncestors, nodeKind, type RuleField, type RuleScope } from '../workflow/rules'

import { appendLiteral, restoreLayout } from './agentFormatting'
import { promptPatch, sectionOutput } from './sectionPrompt'

import './agent.css'

type Props = {
  home: boolean
  category?: Act
  loading: boolean
  modelError: string
  chooseModel: () => void
  state: BookState
  role?: Character
  open: boolean
  close: () => void
  ready: boolean
  busy: boolean
  empty: boolean
}

type Field = { label: string; value: string; write: (value: string) => void }

type Turn = { question: string; answer: string; scope: string; name: string; field?: string; original?: string; applied?: boolean }

export function AgentPanel({ state, home, category, loading, modelError, chooseModel, role, open, close, ready, busy, empty }: Props) {
  const tr = useText()

  const { book, page } = state
  // 全局面板保留对话记录，但应用修改时必须匹配当前项目与编辑对象。
  const scope = home
    ? 'home'
    : JSON.stringify([book?.id, role ? 'role:' + role.id : category ? 'category:' + category.id : empty ? 'project' : 'section:' + page.id])

  const name = home ? tr('项目首页') : (role?.name ?? category?.name ?? (empty ? book?.name : page.name) ?? tr('临时创作'))

  const output = sectionOutput(page)

  const fields: Field[] = role
    ? [
        { label: '角色形象描述', value: role.description, write: v => state.updateCharacterDescription(role.id, v) },
        { label: '中文提示词', value: role.prompt_zh ?? '', write: v => state.updateCharacterPrompt(role.id, 'zh', v) },
        { label: '英文提示词', value: role.prompt_en ?? '', write: v => state.updateCharacterPrompt(role.id, 'en', v) },
      ]
    : category
      ? [
          { label: '章节概要', value: category.overview ?? '', write: v => state.patchCategory(category.id, { overview: v }) },
          { label: '剧本 / 场景', value: category.scene ?? '', write: v => state.patchCategory(category.id, { scene: v }) },
        ]
      : empty
        ? []
        : [
            { label: '剧本 / 场景', value: page.scene, write: v => state.patch({ scene: v }) },
            { label: '章节概要', value: page.overview ?? '', write: v => state.patch({ overview: v }) },
            { label: '中文提示词', value: output.zh, write: v => state.patch(promptPatch(page, { ...output, zh: v }, 'zh')) },
            { label: '英文提示词', value: output.en, write: v => state.patch(promptPatch(page, { ...output, en: v }, 'en')) },
          ]

  const [turns, setTurns] = useState<Turn[]>([])

  const [input, setInput] = useState('')

  const [draft, setDraft] = useState<Turn>()

  const [error, setError] = useState('')

  const active = useRef<string | null>(null)

  const log = useRef<HTMLDivElement>(null)

  const [width, setWidth] = useState(360)

  useEffect(
    () => () => {
      const id = active.current

      active.current = null

      if (id) void stop(id).catch(() => {})
    },
    [],
  )

  useEffect(() => {
    if (open && log.current) log.current.scrollTop = log.current.scrollHeight
  }, [open, turns, draft, error])

  function cancel() {
    const id = active.current

    active.current = null

    if (id) void stop(id).catch(() => {})

    if (draft) setInput(old => old || draft.question)

    setDraft(undefined)
  }

  async function send() {
    const question = input.trim()

    if (!ready || busy || active.current || !question) return

    let id: string = crypto.randomUUID()

    const turn: Turn = { question, scope, name, answer: '' }

    const recent = turns.filter(t => t.scope === scope).slice(-4)

    const history = recent.map(t => ({ request: t.question.slice(-220), target: t.field, applied: t.applied, reply: t.answer.slice(-280) }))

    const references =
      !role && !empty
        ? book?.assets
            .filter(a => page.references?.includes(a.file))
            .map(a => a.description)
            .join('\n')
            .slice(0, 300)
        : ''

    setError('')

    setInput('')

    setDraft({ ...turn })

    active.current = id

    try {
      const route = JSON.stringify({ current: name, allowed: fields.map(f => f.label), history, latestRequest: question })

      const decision = fields.length ? await agentReply(id, route, 'route', () => {}) : 'CHAT'

      if (active.current !== id) return

      const normalize = (v: string) => v.replace(/[\s*"。]/g, '')

      const field = fields.find(f => normalize(f.label) === normalize(decision))

      turn.field = field?.label

      turn.original = field?.value

      setDraft({ ...turn })

      const appended = field && appendLiteral(field.value, question)

      if (appended !== undefined) {
        setTurns(old => [...old, { ...turn, answer: appended }])

        return
      }
      // 直接拼接 Markdown 原文，避免模型把序列化后的换行转义符写进正文。
      const context = fields
        .filter(f => f !== field)
        .map(f => f.label + '\n' + (field?.label.endsWith('提示词') && f.label.endsWith('提示词') ? f.value : f.value.slice(0, field ? 300 : 750)))

      const creative = !home && !role && !category && !empty && (!field || field.label !== '章节概要')

      const ruleField: RuleField = field?.label.endsWith('提示词')
        ? 'prompt'
        : field?.label === '角色形象描述'
          ? 'description'
          : field?.label === '剧本 / 场景'
            ? 'scene'
            : field?.label === '章节概要'
              ? 'overview'
              : 'all'

      const scopeKind: RuleScope = role ? 'character' : category?.id === ROOT_ID ? 'story' : category ? nodeKind(category) : 'clip'

      const parentKinds: RuleScope[] = book && category && category.id !== ROOT_ID ? ['story', ...categoryAncestors(book, category.id).map(nodeKind)] : []

      const applicable = !home && !empty && !creative ? activeRules(book, scopeKind, parentKinds, ruleField === 'all' ? undefined : ruleField) : []

      const request = [
        creative &&
          'Creative criteria:\n' +
            creativePlan(book, page, field?.value ?? output.zh ?? output.en, !field ? 'review' : field.label === '剧本 / 场景' ? 'expand' : 'prompt').criteria,
        applicable.length > 0 && 'Creative criteria:\n' + applicable.map(rule => rule.name + '：' + rule.instructions).join('\n'),
        home ? undefined : book?.name,
        home ? undefined : globalSettingsText(book),
        name,
        ...context,
        references,
        ...history.map(h => [h.request, h.target, h.applied ? 'Applied' : 'Preview', h.reply].join('\n')),
        field && 'replaceField: ' + field.label,
        field && 'Original Markdown:\n' + field.value + '\nEnd of original',
        'latestRequest:\n' + question,
      ]
        .filter(Boolean)
        .join('\n\n')

      id = crypto.randomUUID()

      active.current = id

      const raw = await agentReply(id, request, field ? 'edit' : 'chat', text => {
        if (active.current === id) setDraft({ ...turn, answer: text })
      })

      const answer = field ? restoreLayout(field.value, raw, question) : raw

      if (active.current === id) setTurns(old => [...old, { ...turn, answer }])
    } catch (e) {
      if (active.current === id) {
        setError(String(e))

        setInput(old => old || question)
      }
    } finally {
      if (active.current === id) {
        active.current = null

        setDraft(undefined)
      }
    }
  }

  return (
    <aside className="agentPanel" hidden={!open} style={{ width }} aria-label={tr('本地智能体')}>
      <div
        className="agentResize"
        onPointerDown={e => e.currentTarget.setPointerCapture(e.pointerId)}
        onPointerMove={e => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) setWidth(Math.max(270, Math.min(680, window.innerWidth - e.clientX)))
        }}
        onDoubleClick={() => setWidth(360)}
      />
      <div className="agentHeader">
        <strong>{tr('本地智能体')}</strong>
        <button
          disabled={!!draft}
          onClick={() => {
            setTurns([])

            setError('')

            setInput('')
          }}
          title={tr('新对话')}
        >
          ＋
        </button>
        <button onClick={close} aria-label={tr('关闭')}>
          ×
        </button>
      </div>
      <div className="agentLog" ref={log}>
        {!turns.length && !draft && <div className="agentIntro">{tr('直接提问或描述想做的修改，例如“给角色加一条蓝围巾”。')}</div>}
        {[...turns, ...(draft ? [draft] : [])].map((t, i) => {
          const target = t.scope === scope ? fields.find(f => f.label === t.field) : undefined

          const replacement = t.answer

          const valid = target && target.value === (t.applied ? replacement : t.original)

          return (
            <article key={i}>
              <div className="agentQuestion">{t.question}</div>
              <small>
                {t.name} · {tr(t.field || '对话')}
              </small>
              <div className="agentAnswer">{t === draft ? t.answer || tr('正在生成…') : <MarkdownText text={t.answer} />}</div>
              {t !== draft && (
                <div className="agentActions">
                  <button onClick={() => void navigator.clipboard.writeText(t.answer)}>{tr('复制')}</button>
                  {t.applied && valid && <small role="status">{tr(state.failure ? '保存失败' : state.saving ? '正在保存…' : '已写入')}</small>}
                  {t.field && (
                    <button
                      disabled={!valid || busy || !!state.failure}
                      title={valid ? '' : tr('对象或原文已变化')}
                      onClick={() => {
                        if (!target || !valid) return

                        target.write(t.applied ? (t.original ?? '') : replacement)

                        if (role) void state.flush()

                        setTurns(old => old.map(item => (item === t ? { ...t, applied: !t.applied } : item)))
                      }}
                    >
                      {tr(t.applied ? '撤销' : t.field === '角色形象描述' ? '应用到角色描述' : '应用')}
                    </button>
                  )}
                </div>
              )}
            </article>
          )
        })}
        {error && <div role="alert">{error}</div>}
      </div>
      <div className="agentComposer">
        <div className="agentTools">
          <span title={name}>{name}</span>

          {!ready && desktop && (
            <button disabled={loading || busy} onClick={chooseModel}>
              {tr(loading ? '正在加载模型…' : '选择本地模型')}
            </button>
          )}
        </div>
        {!ready && modelError && <small role="alert">{modelError}</small>}
        <textarea
          aria-label={tr('输入消息')}
          placeholder={tr(ready ? '输入消息，Shift + Enter 换行' : '请先选择本地模型')}
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()

              void send()
            }
          }}
        />
        <div className="agentActions">
          {draft ? (
            <button onClick={cancel}>{tr('停止')}</button>
          ) : (
            <button className="primary" disabled={!ready || busy || !input.trim()} onClick={() => void send()}>
              {tr('发送')}
            </button>
          )}
        </div>
      </div>
    </aside>
  )
}

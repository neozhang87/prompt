import { storyContext } from '../project/storyDraft'
import { useEffect, useRef, useState } from 'react'

import { agentReply, stop, type Act, type Project, type WorkflowRule } from '@studio/ipc-client'

import { MarkdownText } from '../../shared/MarkdownEditor'
import { useText } from '../../shared/i18n'

import { builtinDefinition } from './builtinRules'
import { globalSettingsText } from './globalSettings'
import { templates, nodeKinds, nodeKind, ruleScopes, ruleFields, type Issue } from './rules'
import { parseSemanticResults, semanticRequest, semanticRules, type SemanticResult } from './semanticReview'

import './workflow.css'

export function TemplateSelect({ value, disabled, onChange }: { value?: string | null; disabled: boolean; onChange: (value: string) => void }) {
  const tr = useText()

  return (
    <label className="workflowSelect">
      {tr('流程模板')}
      <select disabled={disabled} value={value ?? 'film.short@1'} onChange={e => onChange(e.target.value)}>
        {value && !(value in templates) && <option value={value}>{value}</option>}
        {Object.entries(templates).map(([id, label]) => (
          <option key={id} value={id}>
            {tr(label)}
          </option>
        ))}
      </select>
    </label>
  )
}

export function NodeSelect({ category, disabled, onChange }: { category: Act; disabled: boolean; onChange: (value: string) => void }) {
  const tr = useText()

  return (
    <select className="workflowNode" aria-label={tr('节点用途')} disabled={disabled} value={nodeKind(category)} onChange={e => onChange(e.target.value)}>
      {Object.entries(nodeKinds)
        .filter(([id]) => id !== 'clip')
        .map(([id, label]) => (
          <option key={id} value={id}>
            {tr(label)}
          </option>
        ))}
    </select>
  )
}

export function WorkflowRules({
  issues,
  parents = [],
  project,
  rules = [],
  onInsert,
  value,
  field,
  onApply,
  criteria,
}: {
  issues: Issue[]
  parents?: Act[]
  project?: Project
  rules?: WorkflowRule[]
  onInsert?: (template: string) => void
  value?: string
  field?: string
  onApply?: (text: string) => void
  criteria?: string
}) {
  const tr = useText()

  const dialog = useRef<HTMLDialogElement>(null)

  const [mode, setMode] = useState<'check' | 'expand'>('check')

  const [result, setResult] = useState('')

  const [review, setReview] = useState<SemanticResult[]>([])

  const [error, setError] = useState('')

  const [pending, setPending] = useState(false)

  const [original, setOriginal] = useState('')

  const active = useRef<string | null>(null)

  const enabledSemantic = semanticRules(rules)

  const reviewKey = JSON.stringify([value, field, enabledSemantic, project?.global_settings, parents])

  useEffect(() => {
    setReview([])

    const id = active.current

    active.current = null

    if (id) {
      void stop(id).catch(() => {})

      setPending(false)

      setResult('')
    }
  }, [reviewKey])

  function cancel() {
    const id = active.current

    active.current = null

    if (id) {
      void stop(id).catch(() => {})

      setResult('')
    }

    setPending(false)
  }

  useEffect(
    () => () => {
      const id = active.current

      active.current = null

      if (id) void stop(id).catch(() => {})
    },
    [],
  )

  async function request(action: 'check' | 'expand', repair?: SemanticResult[]) {
    if (active.current || !value?.trim()) return

    const id = crypto.randomUUID()

    active.current = id

    setOriginal(value)

    setResult('')

    setReview([])

    setError('')

    setPending(true)

    const context = [
      project?.name,
      project?.workflow_template && templates[project.workflow_template as keyof typeof templates],
      globalSettingsText(project),
      storyContext(project?.overview),
      project?.scene,
      ...parents.map(parent => [parent.name, storyContext(parent.overview), parent.scene].filter(Boolean).join('\n')),
      ...(action === 'expand' ? rules.map(rule => rule.name + '\n' + rule.instructions) : []),
      criteria,
      ...issues.map(issue => issue.message),
    ]
      .filter(Boolean)
      .join('\n\n')

    const instruction = repair?.length
      ? '依据已确认的问题和建议，最小范围修正原文，保留原有事实、定稿台词与 Markdown。只返回完整正文。问题：\n' + JSON.stringify(repair)
      : action === 'expand'
        ? '扩写当前字段，按适用规则补充必要细节。保留已有事实、定稿台词和 Markdown 结构，未知事实标记待确认。只返回完整正文。'
        : '检查当前字段，按模板和适用规则列出缺失、冲突、具体建议及依据。没有证据的内容标记待确认。不要改写正文。'

    try {
      if (action === 'check') {
        // 分批执行，避免本地小模型因输出过长遗漏整个规则集。
        for (let start = 0; start < enabledSemantic.length; start += 4) {
          const batch = enabledSemantic.slice(start, start + 4)

          const answer = await agentReply(id, semanticRequest(batch, context, field ?? '', storyContext(value)), 'review-rules', () => {})

          if (active.current !== id) return

          setReview(old => [...old, ...parseSemanticResults(answer, batch)])
        }

        return
      }

      const answer = await agentReply(
        id,
        [
          'Creative criteria and context:\n' + context,
          'replaceField: ' + (field ?? ''),
          'Original Markdown:\n' + storyContext(value) + '\nEnd of original',
          'latestRequest:\n' + instruction,
        ].join('\n\n'),
        'edit',
        text => {
          if (active.current === id) setResult(text)
        },
      )

      if (active.current === id) setResult(answer)
    } catch (e) {
      if (active.current === id) {
        setResult('')

        setError(String(e))
      }
    } finally {
      if (active.current === id) {
        active.current = null

        setPending(false)
      }
    }
  }

  function open(action: 'check' | 'expand') {
    setMode(action)

    setResult('')

    setReview([])

    setError('')

    dialog.current?.showModal()

    if (action === 'expand') void request(action)
  }

  return (
    <div className="workflowRules">
      {onApply && (
        <button type="button" disabled={!value?.trim() || pending} onClick={() => open('expand')}>
          {tr('扩写')}
        </button>
      )}
      <button type="button" aria-haspopup="dialog" onClick={() => open('check')}>
        {tr('检测')}
        {issues.length ? ' · ' + issues.length : ''}
      </button>
      <dialog
        ref={dialog}
        onClose={cancel}
        className="workflowPopover"
        onClick={e => {
          if (e.target === dialog.current) dialog.current?.close()
        }}
      >
        <button className="workflowClose" onClick={() => dialog.current?.close()}>
          {tr('关闭')}
        </button>
        {mode === 'expand' ? (
          <>
            <strong>{tr('扩写预览')}</strong>
            <div aria-live="polite">{pending && tr('正在扩写…')}</div>
            {result && <MarkdownText text={result} />}
            {error && <p role="alert">{error}</p>}
            <button
              disabled={pending || !result || original !== value || !onApply}
              onClick={() => { onApply?.(result); dialog.current?.close() }}
            >
              {tr('应用扩写')}
            </button>
            {pending && <button onClick={cancel}>{tr('停止')}</button>}
            {!pending && <button onClick={() => void request('expand')}>{tr('重新扩写')}</button>}
          </>
        ) : (
          <>
            <strong>{tr('当前阶段检查')}</strong>
            {issues.length ? (
              <ul>
                {issues.map((issue, index) => (
                  <li key={issue.id + index} data-severity={issue.severity}>
                    {tr(issue.message)} {issue.detail}
                  </li>
                ))}
              </ul>
            ) : (
              <p>{tr('当前轻量检查未发现问题')}</p>
            )}
            {!!rules.length && (
              <>
                <strong>{tr('适用创作规则')}</strong>
                <ul className="activeWorkflowRules">
                  {rules.map(rule => (
                    <li key={rule.id}>
                      <b>{rule.name}</b>
                      <small>
                        {tr(ruleScopes[rule.scope as keyof typeof ruleScopes] ?? rule.scope)} ·{' '}
                        {tr(ruleFields[rule.field as keyof typeof ruleFields] ?? rule.field)}
                      </small>
                      <div>{rule.instructions}</div>
                      {rule.input_template?.trim() && onInsert && (
                        <>
                          <pre>{rule.input_template}</pre>
                          <button
                            onClick={() => { onInsert(rule.input_template!); dialog.current?.close() }}
                          >
                            {tr('插入模板')}
                          </button>
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {project && (
              <>
                <strong>{tr('上级设定来源')}</strong>
                <ul>
                  <li>
                    {project.name} · {tr('全局设定')}
                  </li>
                  {parents.map(parent => (
                    <li key={parent.id}>
                      {parent.name} · {tr(nodeKinds[nodeKind(parent)])}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {value?.trim() && enabledSemantic.length > 0 && (
              <button disabled={pending} onClick={() => void request('check')}>
                {tr('AI 深度检测')} · {enabledSemantic.length}
              </button>
            )}
            {pending && (
              <small role="status">
                {tr('AI 语义检查')} {review.length}/{enabledSemantic.length}
              </small>
            )}
            {pending && <button onClick={cancel}>{tr('停止')}</button>}
            {error && <p role="alert">{error}</p>}
            {onApply && !pending && review.some(row => row.status === 'warning' || row.status === 'error') && (
              <button
                onClick={() => {
                  setMode('expand')

                  void request(
                    'expand',
                    review.filter(row => row.status === 'warning' || row.status === 'error'),
                  )
                }}
              >
                {tr('修正已发现的问题')}
              </button>
            )}
            {enabledSemantic.length > 0 && (
              <ul className="activeWorkflowRules">
                {enabledSemantic.map(rule => {
                  const row = review.find(item => item.id === rule.id)

                  const labels = { pass: '通过', warning: '警告', error: '错误', unknown: '待确认', na: '不适用' }

                  return (
                    <li key={rule.id} data-severity={row?.status === 'warning' || row?.status === 'error' ? 'warning' : undefined}>
                      <b>
                        {rule.name} · {tr(row ? labels[row.status] : '未检查')}
                      </b>
                      {row && (
                        <>
                          <small>{row.evidence}</small>
                          <div>{row.reason}</div>
                          {row.suggestion && <div>{row.suggestion}</div>}
                        </>
                      )}
                      {!row && <small>{tr(builtinDefinition(rule.id)?.engine === 'mixed' ? '程序与语义检查' : 'AI 语义检查')}</small>}
                    </li>
                  )
                })}
              </ul>
            )}
          </>
        )}
      </dialog>
    </div>
  )
}

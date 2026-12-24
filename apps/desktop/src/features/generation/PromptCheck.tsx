import { Popover } from 'radix-ui'
import { useEffect, useRef, useState } from 'react'

import { agentReply, stop, type Project, type Section } from '@studio/ipc-client'

import { useText } from '../../shared/i18n'
import { ruleEnabled, applicableBuiltins } from '../workflow/builtinRules'
import { creativePlan, priorShots, quickReview, reviewInput, shots } from '../workflow/creativeRules'
import { ancestors, matchingRules, nodeKind } from '../workflow/rules'
import { parseSemanticResults, semanticRequest, semanticRules } from '../workflow/semanticReview'

import { checkPrompt } from './checkPrompt'

import './promptCheck.css'

type Props = {
  book?: Project
  page: Section
  patch: (fields: Partial<Section>) => void
  prompt: string
  ready: boolean
  busy: boolean
  run: () => Promise<void>
  canRun: boolean
  hasPrompt: boolean
}

export default function PromptCheck({ book, page, patch, prompt, ready, busy, run, canRun, hasPrompt }: Props) {
  const tr = useText()

  const { seconds, profile } = page

  const [preset, ...extras] = (page.shot_preset || 'auto').split('+')

  const choices = priorShots(book, page)

  const plan = creativePlan(book, page, prompt, 'review')

  const rows: ReturnType<typeof checkPrompt> = [
    ...quickReview(prompt, plan),
    ...checkPrompt({ prompt, seconds, profile }).filter(row =>
      ruleEnabled(book, row.label === '格式' ? 'OUT.01' : row.label === '语音' || row.label === '时间线' ? 'TIME.01' : 'AUD.01'),
    ),
  ]

  const parentKinds = book ? ancestors(book, page.id).map(nodeKind) : []

  const rules = semanticRules([
    ...applicableBuiltins(book, 'clip', 'prompt', book?.workflow_template, [...(plan.drama ? ['film.series@1'] : []), ...(plan.comic ? ['film.comic@1'] : [])]),
    ...matchingRules(book, 'clip', ['story', ...parentKinds], 'prompt'),
  ])

  const warnings = rows.filter(r => r.warn).length

  const snapshot = JSON.stringify({ input: reviewInput(book, page, prompt), rules })

  const [report, setReport] = useState<{ snapshot: string; text: string }>()

  const [pending, setPending] = useState(false)

  const active = useRef<string | null>(null)

  const [open, setOpen] = useState(false)
  // 切换片段、语言或规则后，迟到的审读结果不能覆盖新报告。
  useEffect(() => {
    setPending(false)

    return () => {
      const id = active.current

      active.current = null

      if (id) void stop(id).catch(() => {})
    }
  }, [snapshot])

  async function review() {
    if (active.current || busy || !ready || !prompt.trim() || !rules.length) return

    const id = crypto.randomUUID()

    active.current = id

    setPending(true)

    setReport(undefined)

    function show(text: string) {
      if (active.current === id) setReport({ snapshot, text })
    }

    try {
      const reports: string[] = []

      const labels = { pass: '通过', warning: '警告', error: '错误', unknown: '待确认', na: '不适用' }

      for (let start = 0; start < rules.length; start += 4) {
        const batch = rules.slice(start, start + 4)

        const result = await agentReply(id, semanticRequest(batch, reviewInput(book, page, prompt), '提示词', prompt, profile), 'review-rules', () => {})

        if (active.current !== id) return

        reports.push(
          ...parseSemanticResults(result, batch).map(
            row => `${batch.find(rule => rule.id === row.id)?.name} · ${tr(labels[row.status])}\n${row.evidence}\n${row.reason}\n${row.suggestion}`,
          ),
        )

        show(reports.join('\n\n'))
      }
    } catch (e) {
      show(String(e))
    } finally {
      if (active.current === id) {
        active.current = null

        setPending(false)
      }
    }
  }

  const label = prompt.trim() ? '提示词检查' : '创作设置'

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger className="checkTrigger" data-warn={warnings > 0}>
        {tr(label)} <span aria-live="polite">{pending ? '…' : warnings ? tr('{{n}} 项提醒', { n: warnings }) : ''}</span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="end" sideOffset={6} collisionPadding={10} className="promptChecks" aria-label={tr(label)}>
          <div className="row">
            <strong>{tr(label)}</strong>
            <Popover.Close aria-label={tr('关闭')}>×</Popover.Close>
          </div>
          <fieldset className="creativeControls" disabled={busy || pending}>
            <label>
              {tr('镜头用途')}{' '}
              <select value={preset} onChange={e => patch({ shot_preset: [e.target.value, ...extras].join('+') })}>
                {Object.entries(shots).map(([id, title]) => (
                  <option key={id} value={id}>
                    {tr(title)}
                  </option>
                ))}
              </select>
            </label>
            {(['drama', 'comic'] as const).map(id => (
              <label key={id}>
                <input
                  type="checkbox"
                  checked={plan[id]}
                  disabled={plan[id] && !extras.includes(id)}
                  onChange={e => patch({ shot_preset: [preset, ...extras.filter(x => x !== id), ...(e.target.checked ? [id] : [])].join('+') })}
                />
                {tr(id === 'comic' ? '漫剧' : '短剧')}
              </label>
            ))}
            <select aria-label={tr('视频规则')} value={profile} onChange={e => patch({ profile: e.target.value as Section['profile'] })}>
              <option value="h3">MiniMax H3</option>
              <option value="seedance">Seedance 2.0</option>
            </select>
            <label>
              {tr('时长')} <input type="number" min="1" max="65535" value={seconds} onChange={e => patch({ seconds: e.target.value })} /> {tr('秒')}
            </label>
            {(choices.length > 0 || page.previous_shot) && (
              <label>
                {tr('前镜参考')}
                <select style={{ maxWidth: 235 }} value={page.previous_shot ?? ''} onChange={e => patch({ previous_shot: e.target.value || null })}>
                  <option value="">{tr('无前镜')}</option>
                  {page.previous_shot && !choices.some(c => c.page.id === page.previous_shot) && (
                    <option disabled value={page.previous_shot}>
                      {tr('前镜已失效')}
                    </option>
                  )}
                  {choices.map(c => (
                    <option key={c.page.id} value={c.page.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </fieldset>
          <details>
            <summary>{tr('本段创作依据')}</summary>
            <div className="creativeReport">{plan.criteria}</div>
          </details>
          <div className="creativeActions">
            {prompt.trim() &&
              (pending ? (
                <button
                  onClick={() => {
                    const id = active.current

                    active.current = null

                    if (id) void stop(id).catch(() => {})

                    setPending(false)

                    setReport(undefined)
                  }}
                >
                  {tr('停止审读')}
                </button>
              ) : (
                <button disabled={!ready || busy || !rules.length} onClick={review}>
                  {tr('AI 审读')} · {rules.length}
                </button>
              ))}
            <button
              className="primary"
              disabled={!canRun || pending}
              onClick={() => { setOpen(false); void run() }}
            >
              {tr(hasPrompt ? '优化提示词' : page.expand ? '扩写并生成' : '生成提示词')}
            </button>
          </div>
          {!ready && <small>{tr('加载本地模型后可审读和生成')}</small>}
          {report?.snapshot === snapshot && (
            <div className="creativeReport" role="status">
              {report.text}
            </div>
          )}
          {rows.map(row => (
            <div className="checkRow" key={row.label} data-warn={row.warn}>
              <b>
                {row.warn ? '!' : '✓'} {tr(row.label)}
              </b>
              <span>{tr(row.message, row.values ?? {})}</span>
            </div>
          ))}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

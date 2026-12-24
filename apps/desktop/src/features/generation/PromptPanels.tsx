import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'

import type { Stage, Inference } from '@studio/ipc-client'

import { Icon } from '../../shared/Icon'
import { MarkdownEditor, MarkdownText } from '../../shared/MarkdownEditor'
import { useText } from '../../shared/i18n'
import { Divider } from '../../shared/layouts/Divider'
import { BilingualPromptEditor } from '../project/BilingualPromptEditor'
import type { BookState } from '../project/useBook'
import { WorkflowRules } from '../workflow/WorkflowControls'
import { ancestors, fieldHints, inspectDraft, activeRules, nodeKind, appendInputTemplate, type RuleScope } from '../workflow/rules'

import { promptPatch, sectionOutput } from './sectionPrompt'
import type { Generation, Language } from './useGeneration'

const PromptCheck = lazy(() => import('./PromptCheck'))

const profiles = { h3: 'MiniMax H3', seedance: 'Seedance 2.0' }

const stages = { expand: '正在扩写场景', optimize: '正在优化中文', translate: '正在翻译英文' }

function Activity({ stage, info, expand, stopping }: { stage: Stage; info?: Inference; expand: boolean; stopping: boolean }) {
  const tr = useText()

  const [seconds, setSeconds] = useState(0)

  useEffect(() => {
    const start = Date.now()

    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - start) / 1000)), 1000)

    return () => clearInterval(timer)
  }, [])

  const steps = expand ? ['expand', 'optimize', 'translate'] : ['optimize', 'translate']

  const reading = info && info.processed < info.total

  const detail = !info?.total
    ? tr('正在分词')
    : reading
      ? tr('处理输入') + ' ' + info.processed + ' / ' + info.total + ' tokens'
      : info.tokens
        ? tr('已生成') + ' ' + info.tokens + ' tokens · ' + Array.from(info.text).length + ' ' + tr('字')
        : tr('正在生成首字')

  return (
    <div className="activity" role="status">
      <div className="row">
        <strong>
          {steps.indexOf(stage) + 1}/{steps.length}　{tr(stages[stage])}
        </strong>
        <span>
          {tr('已用')} {seconds} {tr('秒')}
        </span>
      </div>
      <progress aria-label={tr('推理进度')} max={info?.total || 1} value={reading ? info.processed : undefined} />
      <span>{stopping ? tr('收到停止请求，等待当前计算结束…') : detail}</span>
    </div>
  )
}

function Result({
  lang,
  value,
  live,
  onLanguage,
  detail,
}: {
  live: boolean
  lang: Language
  value?: string
  onLanguage: (lang: Language) => void
  detail?: string
}) {
  const tr = useText()

  const [status, setStatus] = useState('')

  const area = useRef<HTMLDivElement>(null)

  const follow = useRef(true)

  useEffect(() => { follow.current = true; setStatus('') }, [lang])

  useEffect(() => {
    if (!live) follow.current = true

    if (live && follow.current && area.current) area.current.scrollTop = area.current.scrollHeight
  }, [value, live])

  async function copy() {
    if (!value) return

    try {
      await navigator.clipboard.writeText(value)

      setStatus('已复制')
    } catch {
      setStatus('请手动选择复制')
    }

    setTimeout(() => setStatus(''), 2000)
  }

  const chinese = lang === 'zh'

  return (
    <section className="result card">
      <div className="row panelHeading">
        <h2>
          <Icon name="split" />
          {tr('提示词')}
        </h2>
        <div className="tabs" role="group" aria-label={tr('提示词语言')}>
          <button aria-pressed={chinese} onClick={() => onLanguage('zh')}>
            {tr('中文')}
          </button>
          <button aria-pressed={!chinese} onClick={() => onLanguage('en')}>
            {tr('英文')}
          </button>
        </div>
        <small title={detail}>{detail}</small>
        <button disabled={!value} onClick={copy}>
          <Icon name={status === '已复制' ? 'check' : 'copy'} />
          {status ? tr(status) : tr('复制')}
        </button>
      </div>
      {value ? (
        <div
          key={lang}
          ref={area}
          className="output"
          tabIndex={0}
          onScroll={e => {
            const el = e.currentTarget

            follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48
          }}
        >
          <MarkdownText text={value} />
        </div>
      ) : (
        <div className="empty">{chinese ? tr('优化后的中文提示词将显示在这里') : tr('对应的英文版本将显示在这里')}</div>
      )}
    </section>
  )
}

type Props = {
  state: Pick<BookState, 'page' | 'patch' | 'book'>
  generation: Generation
  language: Language
  setLanguage: (lang: Language) => void
  children?: ReactNode
}

export function PromptPanels({ state, generation, language, setLanguage, children }: Props) {
  const tr = useText()

  const { page, patch, book } = state

  const parents = book ? ancestors(book, page.id) : []

  const parentKinds: RuleScope[] = ['story', ...parents.map(nodeKind)]

  const issues = inspectDraft('clip', page.overview ?? '', page.scene, book?.workflow_template, book, page)

  const { profile, expand, seconds, result } = page

  const { busy, stage, info, stopping, stopGeneration, canRun, run, hasPrompt, activeSource, partial, display } = generation

  const values = display ?? sectionOutput(page)

  const [copyStatus, setCopyStatus] = useState('')

  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(values[language])

      setCopyStatus('已复制')
    } catch {
      setCopyStatus('请手动选择复制')
    }

    window.setTimeout(() => setCopyStatus(''), 2000)
  }

  const currentValues = useRef(values)

  currentValues.current = values

  function updatePrompt(lang: Language, value: string) {
    const output = { ...currentValues.current, [lang]: value }

    currentValues.current = output

    patch(promptPatch(page, output, lang))
  }

  return (
    <>
      <div className="workspace sectionWorkspace">
        <section className="right">
          <Divider name="rows" />
          {(['overview', 'scene'] as const).map(kind => {
            const scene = kind === 'scene'

            const label = scene ? tr('剧本 / 场景') : tr('章节概要')

            const value = page[kind] ?? ''

            return (
              <section key={kind} className="editor card sourceCard">
                <div className="row panelHeading">
                  <h2>
                    <Icon name="pen" />
                    {label}
                  </h2>
                  <WorkflowRules
                    key={page.id}
                    issues={issues.filter(issue => (scene ? issue.id !== 'INPUT.01' : issue.id === 'INPUT.01'))}
                    field={label}
                    value={value}
                    onApply={busy ? undefined : text => patch({ [kind]: text })}
                    project={book}
                    parents={parents}
                    rules={activeRules(book, 'clip', parentKinds, kind)}
                    onInsert={busy ? undefined : template => patch({ [kind]: appendInputTemplate(value, template) })}
                  />
                  <button disabled={busy || !value} aria-label={tr('清空{{label}}', { label })} onClick={() => patch({ [kind]: '' })}>
                    <Icon name="trash" />
                    {tr('清空')}
                  </button>
                </div>
                <MarkdownEditor
                  key={page.id}
                  disabled={busy}
                  aria-label={label}
                  value={value}
                  onChange={e => patch({ [kind]: e.target.value })}
                  onKeyDown={e => {
                    if (e.ctrlKey && e.key === 'Enter' && !e.nativeEvent.isComposing) {
                      e.preventDefault()

                      void run()
                    }
                  }}
                  placeholder={scene ? tr(fieldHints.clip.scene) : tr(fieldHints.clip.overview)}
                />
                <div className="row options">
                  {scene && (
                    <label>
                      <input
                        type="checkbox"
                        role="switch"
                        checked={!hasPrompt && expand}
                        disabled={busy || hasPrompt}
                        onChange={e => patch({ expand: e.target.checked })}
                      />
                      {tr('先扩写场景')}
                    </label>
                  )}
                  <small style={{ marginLeft: 'auto' }}>
                    {Array.from(value).length} {tr('字')}
                  </small>
                </div>
              </section>
            )
          })}
        </section>
        <Divider name="split" />
        <section className="left">
          {partial && !stage && result && <button onClick={() => patch({ partial: null })}>{tr('返回上次完整结果')}</button>}
          {display?.expanded && (
            <details className="card" open={stage === 'expand'}>
              <summary>{tr('查看扩写稿')}</summary>
              <div className="output">
                <MarkdownText text={display.expanded} />
              </div>
            </details>
          )}
          {stage ? (
            <Result
              key={page.id}
              lang={language}
              onLanguage={setLanguage}
              value={display?.[language]}
              detail={tr('实时预览')}
              live={stage === (language === 'zh' ? 'optimize' : 'translate')}
            />
          ) : (
            <BilingualPromptEditor
              key={page.id}
              title={tr('提示词')}
              values={values}
              language={language}
              setLanguage={setLanguage}
              busy={busy}
              modelReady={!!generation.model && !generation.loading}
              onChange={updatePrompt}
              actions={
                <>
                  <WorkflowRules
                    issues={issues.filter(issue => issue.id.startsWith('REF.'))}
                    project={book}
                    parents={parents}
                    field={language === 'zh' ? '中文提示词' : '英文提示词'}
                    value={values[language]}
                    onApply={busy ? undefined : text => updatePrompt(language, text)}
                    rules={activeRules(book, 'clip', parentKinds, 'prompt')}
                    onInsert={busy ? undefined : template => updatePrompt(language, appendInputTemplate(values[language], template))}
                  />
                  <Suspense fallback={null}>
                    <PromptCheck
                      key={page.id}
                      prompt={values[language]}
                      page={page}
                      book={book}
                      patch={patch}
                      ready={!!generation.model && !generation.loading}
                      busy={busy}
                      run={run}
                      canRun={canRun}
                      hasPrompt={hasPrompt}
                    />
                  </Suspense>
                  <button disabled={!values[language]} onClick={() => void copyPrompt()}>
                    <Icon name="copy" />
                    {tr(copyStatus || '复制')}
                  </button>
                </>
              }
            />
          )}
        </section>
      </div>
      {children}
      <section className="operationBar" hidden={!stage} aria-label={tr('生成操作')}>
        <div className="operationSettings">
          <strong>{tr('视频规则')}</strong>
          <div className="profiles">
            {(['h3', 'seedance'] as const).map(p => (
              <button key={p} aria-pressed={profile === p} onClick={() => patch({ profile: p })} disabled={busy}>
                {profiles[p]}
                {profile === p && <Icon name="check" />}
              </button>
            ))}
          </div>
          <span className="hint">{profile === 'h3' ? tr('分镜动作 · 环境声 · 配乐') : tr('主体动作 · 运镜 · 光线与声音')}</span>
          <label className="duration">
            <Icon name="clock" />
            {tr('时长')}
            <input
              aria-label={tr('时长')}
              disabled={busy}
              type="number"
              min="1"
              max="65535"
              value={seconds}
              onChange={e => patch({ seconds: e.target.value })}
            />
            {tr('秒')}
          </label>
        </div>
        <div className="operationAction">
          {stage && <Activity stage={stage} info={info} expand={activeSource === 'scene' && expand} stopping={stopping} />}
          {stage ? (
            <button className="primary" disabled={stopping} onClick={stopGeneration}>
              <Icon name="stop" />
              {stopping ? tr('正在停止…') : tr('停止生成')}
            </button>
          ) : (
            <button className="primary" disabled={!canRun} onClick={run}>
              <Icon name="magic" />
              {tr('优化提示词')}
              <kbd>Ctrl ↵</kbd>
            </button>
          )}
        </div>
      </section>
    </>
  )
}

import { useEffect, useRef, useState, type ReactNode } from 'react'

import { translateSettings, stop } from '@studio/ipc-client'

import { MarkdownEditor } from '../../shared/MarkdownEditor'
import { useText } from '../../shared/i18n'

import { matchingRange, linkedBreaks, translatedLines } from './promptAlignment'
import { translationEdit } from './translationEdit'

import './characters.css'

type Lang = 'zh' | 'en'

type Props = {
  title: string
  values: Record<Lang, string>
  language: Lang
  setLanguage: (language: Lang) => void
  busy: boolean
  modelReady?: boolean
  onChange: (language: Lang, value: string) => void
  actions?: ReactNode
}

export function BilingualPromptEditor({ title, values, language, setLanguage, busy, modelReady, onChange, actions }: Props) {
  const tr = useText()

  const active = useRef<string | null>(null)

  const [translationError, setTranslationError] = useState('')

  const [selection, setSelection] = useState<{ lang: Lang; range: [number, number] }>()

  function linkSelection(lang: Lang, box: HTMLTextAreaElement) {
    if (document.activeElement !== box) return

    const other = lang === 'zh' ? 'en' : 'zh'

    const range = matchingRange(box.value, other === 'zh' ? zh : en, box.selectionStart, box.selectionEnd)

    setSelection(range ? { lang: other, range } : undefined)
  }

  const [compare, setCompare] = useState(false)

  const [translating, setTranslating] = useState(false)

  const zh = values.zh.replace(/^\s*<\/think>\s*/i, '')

  const en = values.en.replace(/^\s*<\/think>\s*/i, '')

  const source = language === 'zh' ? zh : en

  const [live, setLive] = useState(false)

  const [partial, setPartial] = useState<{ lang: Lang; text: string }>()

  const [pending, setPending] = useState<Lang>()

  const destination = useRef<Lang | null>(null)

  const composing = useRef(false)

  const previousTask = useRef<Promise<string> | null>(null)

  function cancelTranslation() {
    const id = active.current

    active.current = null

    if (id) void stop(id).catch(() => {})
  }

  function resetTranslation() {
    cancelTranslation()

    setPending(undefined)

    setPartial(undefined)

    setTranslating(false)

    setTranslationError('')
  }

  useEffect(() => cancelTranslation, [])

  useEffect(() => {
    if (busy) resetTranslation()
  }, [busy])

  const baseline = useRef({ zh, en })

  function toggleLive() {
    baseline.current = { zh, en }

    if (!live && (zh.trim() || en.trim()) && !window.confirm(tr('开启后，编辑任一栏会自动更新另一栏的译文。继续吗？'))) return

    resetTranslation()

    composing.current = false

    setLive(!live)

    if (!live) {
      setCompare(true)

      if (zh.trim() && !en.trim()) setPending('zh')

      if (en.trim() && !zh.trim()) setPending('en')
    }
  }

  function changePrompt(lang: Lang, value: string) {
    resetTranslation()

    setSelection(undefined)

    const other = lang === 'zh' ? en : zh

    const linked = compare ? linkedBreaks(lang === 'zh' ? zh : en, value, other) : other

    onChange(lang, value)

    if (linked !== other) onChange(lang === 'zh' ? 'en' : 'zh', linked)

    if (live && value.replace(/\s/g, '') === (lang === 'zh' ? zh : en).replace(/\s/g, '') && baseline.current[lang] === (lang === 'zh' ? zh : en)) {
      baseline.current = lang === 'zh' ? { zh: value, en: linked } : { zh: linked, en: value }

      return
    }

    if (live && !composing.current && value.trim()) setPending(lang)
  }

  useEffect(() => {
    if (!pending || busy || !live) return

    const timer = window.setTimeout(() => void translate(pending, true), 350)

    return () => window.clearTimeout(timer)
  }, [pending, zh, en, busy, live, modelReady])

  async function translate(from: Lang, automatic = false) {
    const input = from === 'zh' ? zh : en

    const to = from === 'zh' ? 'en' : 'zh'

    if (busy || active.current || !input.trim() || composing.current) return

    setPending(undefined)

    if (!automatic && !modelReady) {
      setTranslationError(tr('请先选择本地模型'))

      return
    }

    if (!automatic && (to === 'zh' ? zh : en).trim() && !window.confirm(tr('目标语言已有提示词，是否用译文覆盖？'))) return

    const id = crypto.randomUUID()

    destination.current = to

    active.current = id

    setTranslationError('')

    setTranslating(true)

    try {
      // 取消只发出停止信号。等上一次推理退出并释放模型后再提交，避免新请求被判为忙碌。
      if (previousTask.current) await previousTask.current.catch(() => {})

      if (active.current !== id) return

      const other = to === 'zh' ? zh : en

      const edit = automatic ? translationEdit(baseline.current[from], input, other, to) : { part: input, combine: (text: string) => text }

      if (!edit) return

      const { part, combine } = edit

      const task = part.trim()
        ? translateSettings(
            part,
            ({ text }) => {
              if (active.current !== id || !text || (to === 'en' && /\p{Script=Han}/u.test(text))) return

              const clean = text.replace(/^[\s\S]*<\/think>/i, '').trimStart()

              if (!/<think>/i.test(clean)) setPartial({ lang: to, text: combine(clean.replace(/<[^>]*$/, '')) })
            },
            to,
            id,
            automatic,
          )
        : Promise.resolve(part)

      previousTask.current = task

      const result = await task

      if (active.current !== id) return

      if (to === 'en' && /\p{Script=Han}/u.test(result)) throw Error('英文译文包含中文，已保留原文')

      const output = combine(compare ? translatedLines(part, result) : result)

      baseline.current = { zh, en, [to]: output }

      onChange(to, output)

      if (!automatic) setLanguage(to)
    } catch (e) {
      if (active.current === id) setTranslationError(String(e))
    } finally {
      if (active.current === id) {
        active.current = null

        setPartial(undefined)

        setTranslating(false)
      }
    }
  }

  return (
    <section className="editor card characterPrompt">
      <div className="row panelHeading">
        <h2>{title}</h2>
        {!compare && (
          <div className="tabs" role="group" aria-label={tr('提示词语言')}>
            <button aria-pressed={language === 'zh'} onClick={() => setLanguage('zh')}>
              {tr('中文')}
            </button>
            <button aria-pressed={language === 'en'} onClick={() => setLanguage('en')}>
              {tr('英文')}
            </button>
          </div>
        )}
        <button style={{ marginLeft: 'auto' }} className="liveSwitch" aria-pressed={live} onClick={toggleLive}>
          {tr('实时翻译')}
        </button>
        <button
          aria-pressed={compare}
          onClick={() => {
            if (live) {
              composing.current = false

              resetTranslation()

              setLive(false)
            }

            setCompare(!compare)
          }}
        >
          {tr(compare ? '单栏' : '中英对比')}
        </button>
        {translating ? (
          <button onClick={resetTranslation}>{tr('停止翻译')}</button>
        ) : (
          <button disabled={busy || !source.trim()} onClick={() => void translate(language)}>
            {tr(language === 'zh' ? '翻译成英文' : '翻译成中文')}
          </button>
        )}
        {actions}
      </div>
      {translationError && (
        <div role="alert">
          {translationError}
          <button onClick={() => setTranslationError('')}>×</button>
        </div>
      )}
      {compare ? (
        <div className="roleCompare">
          {(['zh', 'en'] as const).map(lang => (
            <div key={lang}>
              <button aria-pressed={lang === language} onClick={() => setLanguage(lang)}>
                {tr(lang === 'zh' ? '中文' : '英文')}
              </button>
              <MarkdownEditor
                aria-label={tr(lang === 'zh' ? '中文提示词' : '英文提示词')}
                value={partial?.lang === lang ? partial.text : lang === 'zh' ? zh : en}
                highlight={!partial && selection?.lang === lang ? selection.range : undefined}
                onSelect={e => linkSelection(lang, e.currentTarget)}
                onBlur={() => setSelection(undefined)}
                disabled={busy}
                onFocus={() => {
                  if ((active.current && destination.current === lang) || (pending && pending !== lang)) resetTranslation()

                  setLanguage(lang)
                }}
                onCompositionStart={() => { composing.current = true; resetTranslation() }}
                onCompositionEnd={e => {
                  composing.current = false

                  if (live && e.currentTarget.value.trim()) setPending(lang)
                }}
                onChange={e => changePrompt(lang, e.target.value)}
                placeholder={tr(lang === 'zh' ? '输入中文提示词' : '输入英文提示词')}
              />
            </div>
          ))}
        </div>
      ) : (
        <MarkdownEditor
          key={language}
          aria-label={title}
          value={source}
          disabled={busy}
          onChange={e => changePrompt(language, e.target.value)}
          placeholder={tr(language === 'zh' ? '输入中文提示词' : '输入英文提示词')}
        />
      )}
    </section>
  )
}

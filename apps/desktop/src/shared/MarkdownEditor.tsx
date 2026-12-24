import { lazy, Suspense, useLayoutEffect, useRef, useState, type ComponentPropsWithoutRef } from 'react'

import { useText } from './i18n'

import './markdown.css'

const MarkdownBody = lazy(() => import('./MarkdownBody'))

export function MarkdownText({ text }: { text: string }) {
  if (!hasMarkdown(text)) return <span className="markdownPlain">{text}</span>

  return (
    <Suspense fallback={<span className="markdownPlain">{text}</span>}>
      <MarkdownBody text={text} />
    </Suspense>
  )
}

export function hasMarkdown(text: string) {
  return /(^|\n)[ \t]{0,3}(?:#{1,6}[ \t]+|[-+*][ \t]+|\d+[.)][ \t]+|>[ \t]?|```|~~~|(?:[-*_][ \t]*){3,}$)|\*\*[^*]+\*\*|__[^_]+__|(?:\*|_)[^\s*_][^*_\n]*?(?:\*|_)|~~[^~]+~~|`[^`\n]+`|!?\[[^\]\n]+\]\([^\)\n]+\)|\|.*\|[ \t]*\r?\n[ \t]*\|?[ \t]*:?-{1,}/m.test(
    text,
  )
}

type Props = Omit<ComponentPropsWithoutRef<'textarea'>, 'value'> & { value: string; highlight?: [number, number] }

export function MarkdownEditor({ value, highlight, onFocus, onBlur, disabled, ...props }: Props) {
  const tr = useText()

  const [editing, setEditing] = useState(false)

  const focusRequested = useRef(false)

  const input = useRef<HTMLTextAreaElement>(null)

  const formatted = !highlight && !editing && hasMarkdown(value)

  useLayoutEffect(() => {
    if (editing && focusRequested.current) {
      focusRequested.current = false

      input.current?.focus()
    }
  }, [editing])

  const layer = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const box = input.current,
      mirror = layer.current

    if (!highlight || !box || !mirror) return

    const mark = mirror.querySelector('mark')

    if (!mark) return

    const top = mark.offsetTop

    if (top < box.scrollTop || top + mark.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = Math.max(0, top - box.clientHeight / 3)

    mirror.scrollTop = box.scrollTop
  }, [highlight, value])

  function startEditing() {
    if (disabled) return

    focusRequested.current = true

    setEditing(true)
  }

  return (
    <div className="markdownEditor" data-preview={formatted} data-linked={!!highlight}>
      {highlight && (
        <div ref={layer} className="linkedText" aria-hidden="true">
          {value.slice(0, highlight[0])}
          <mark>{value.slice(...highlight)}</mark>
          {value.slice(highlight[1])}
        </div>
      )}
      <textarea
        {...props}
        onScroll={e => {
          if (layer.current) layer.current.scrollTop = e.currentTarget.scrollTop

          props.onScroll?.(e)
        }}
        value={value}
        disabled={disabled}
        ref={input}
        onFocus={event => { setEditing(true); onFocus?.(event) }}
        onBlur={event => { setEditing(false); onBlur?.(event) }}
      />
      {formatted && (
        <div
          className="markdownPreview"
          role={disabled ? undefined : 'button'}
          tabIndex={disabled ? -1 : 0}
          aria-label={tr('编辑 Markdown') + ' ' + (props['aria-label'] ?? '')}
          title={tr('点击编辑 Markdown 原文')}
          onClick={startEditing}
          onKeyDown={event => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault()

              startEditing()
            }
          }}
        >
          <MarkdownText text={value} />
        </div>
      )}
    </div>
  )
}

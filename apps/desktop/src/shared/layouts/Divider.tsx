import { useLayoutEffect, useRef } from 'react'

import { useText } from '../i18n'

const labels = {
  dock: '导航栏宽度',
  side: '侧栏宽度',
  split: '提示词与输入区宽度',
  storyMain: '故事内容与设定栏宽度',
  rows: '章节概要与剧本高度',
  images: '图片与音频宽度',
  videos: '音频与视频宽度',
  board: '项目素材配置高度',
  characterRows: '角色描述与图库高度',
}

export function Divider({ name }: { name: keyof typeof labels }) {
  const tr = useText()

  const ref = useRef<HTMLDivElement>(null)

  const offset = useRef(0)

  const vertical = name === 'rows' || name === 'board' || name === 'characterRows'

  const pixels = name === 'dock' || name === 'side' || name === 'board'

  const key = 'studio.layout.' + name

  const prop = '--size-' + name

  useLayoutEffect(() => {
    const parent = ref.current!.parentElement!

    const saved = localStorage.getItem(key)

    if (saved && /^\d+(\.\d+)?(px|%)$/.test(saved)) parent.style.setProperty(prop, saved)
  }, [name])

  function move(el: HTMLDivElement, point: number) {
    const parent = el.parentElement!

    const rect = parent.getBoundingClientRect()

    const size = vertical ? rect.height : rect.width

    if (!size) return

    let n = point - (vertical ? rect.top : rect.left)

    if (name === 'side') n -= parent.querySelector('.activityRail')!.getBoundingClientRect().width

    if (name === 'videos' || name === 'board') n = size - n

    if (name === 'board') n -= 4

    const value = pixels ? Math.max(0, Math.round(n)) + 'px' : Math.min(100, Math.max(0, (n * 100) / size)).toFixed(3) + '%'

    parent.style.setProperty(prop, value)
  }

  function save(el: HTMLDivElement) {
    const value = el.parentElement!.style.getPropertyValue(prop)

    if (value) localStorage.setItem(key, value)
  }

  function center(el: HTMLElement) {
    const r = el.getBoundingClientRect()

    return vertical ? r.top + r.height / 2 : r.left + r.width / 2
  }

  return (
    <div
      ref={ref}
      role="separator"
      tabIndex={0}
      aria-label={tr(labels[name])}
      aria-orientation={vertical ? 'horizontal' : 'vertical'}
      title={tr(labels[name]) + ' · ' + tr('拖动调整，双击恢复默认')}
      className={'divider divider-' + name}
      onPointerDown={e => {
        if (e.button !== 0) return

        e.preventDefault()

        offset.current = (vertical ? e.clientY : e.clientX) - center(e.currentTarget)

        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={e => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) move(e.currentTarget, (vertical ? e.clientY : e.clientX) - offset.current)
      }}
      onLostPointerCapture={e => save(e.currentTarget)}
      onDoubleClick={e => { e.currentTarget.parentElement!.style.removeProperty(prop); localStorage.removeItem(key) }}
      onKeyDown={e => {
        const keys = vertical ? ['ArrowUp', 'ArrowDown'] : ['ArrowLeft', 'ArrowRight']

        if (!keys.includes(e.key)) return

        e.preventDefault()

        move(e.currentTarget, center(e.currentTarget) + (e.key === keys[0] ? -8 : 8))

        save(e.currentTarget)
      }}
    />
  )
}

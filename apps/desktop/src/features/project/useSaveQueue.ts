import { useEffect, useRef, useState } from 'react'

import { saveProject, saveSection, type Section } from '@studio/ipc-client'

import type { Book } from './tree'

// 从第一笔编辑开始计时，持续输入也有固定的写入间隔。
const SAVE_DELAY = 350

type Change = Section | 'full'

// 单节保存只携带一个小节。同一批改动跨节时改为提交整个项目，避免漏写前一个小节。
function merge(previous: Change | undefined, next: Change): Change {
  if (!previous) return next

  if (previous === 'full' || next === 'full' || previous.id !== next.id) return 'full'

  return next
}

async function persist(snapshot: Book, change: Change) {
  if (change !== 'full') {
    const revision = await saveSection(snapshot.id, snapshot.revision, change)

    if (revision !== null) return revision
  }

  const saved = await saveProject(snapshot, false)

  if (!saved || saved.id !== snapshot.id) throw Error('未能保存当前节')

  return saved.revision
}

export function useSaveQueue() {
  const [book, setBook] = useState<Book>()

  const [saving, setSaving] = useState(false)

  const [failure, setFailure] = useState('')

  const latest = useRef<Book | undefined>(undefined)

  const pending = useRef<Promise<boolean> | null>(null)

  const dirty = useRef<Change | undefined>(undefined)

  const session = useRef(0)

  const timer = useRef<number | undefined>(undefined)

  function clearTimer() {
    window.clearTimeout(timer.current)

    timer.current = undefined
  }

  useEffect(() => clearTimer, [])

  function reset(next?: Book) {
    clearTimer()

    session.current++

    dirty.current = undefined

    latest.current = next

    setBook(next)

    setSaving(false)

    setFailure('')
  }

  function enqueue(next: Book, change: Change = 'full', defer = false) {
    dirty.current = merge(dirty.current, change)

    latest.current = next

    setBook(next)

    setSaving(true)

    if (!defer) void flush()
    else if (timer.current === undefined && !pending.current) {
      timer.current = window.setTimeout(() => void flush(), SAVE_DELAY)
    }
  }

  async function drain(): Promise<boolean> {
    setSaving(true)

    setFailure('')

    const owner = session.current

    try {
      while (latest.current && dirty.current) {
        const snapshot: Book = latest.current

        const change: Change = dirty.current

        dirty.current = undefined

        try {
          const revision = await persist(snapshot, change)

          if (owner !== session.current) return false

          if (revision !== snapshot.revision + 1) throw Error('保存版本异常，请重新打开项目')
          // 等待磁盘写入期间用户可能继续输入，只把已确认的版本号合并回最新内容。
          latest.current = { ...latest.current, revision }

          setBook(latest.current)
        } catch (e) {
          if (owner === session.current) {
            // 等待期间的新编辑优先。同一批次涉及多个小节时须保留全部修改。
            const newer = dirty.current

            dirty.current = newer ? merge(change, newer) : change

            setFailure(String(e))
          }

          return false
        }
      }

      return true
    } finally {
      pending.current = null

      setSaving(false)

      if (owner !== session.current && dirty.current) void flush()
    }
  }

  function flush() {
    clearTimer()

    if (pending.current) return pending.current

    if (!dirty.current) return Promise.resolve(true)

    pending.current = drain()

    return pending.current
  }

  return { book, latest, saving, failure, flush, reset, enqueue }
}

import { useEffect, useRef } from 'react'

import { desktop, getCurrentWindow, type Stage } from '@studio/ipc-client'

export function useWindowLifecycle(stage: Stage | null, flush: () => Promise<boolean>, setError: (message: string) => void, returnHome?: () => void) {
  useEffect(() => {
    const preventContextMenu = (event: MouseEvent) => event.preventDefault()

    const preventFileNavigation = (event: DragEvent) => {
      if (event.dataTransfer?.types.includes('Files')) event.preventDefault()
    }

    document.addEventListener('contextmenu', preventContextMenu)

    document.addEventListener('dragover', preventFileNavigation)

    document.addEventListener('drop', preventFileNavigation)

    return () => {
      document.removeEventListener('contextmenu', preventContextMenu)

      document.removeEventListener('dragover', preventFileNavigation)

      document.removeEventListener('drop', preventFileNavigation)
    }
  }, [])

  const closeGuard = useRef({ stage, flush, setError, returnHome })

  closeGuard.current = { stage, flush, setError, returnHome }

  const closing = useRef(false)

  // 项目首页按钮与系统关闭事件共用保存流程，避免重复关闭造成数据丢失。
  async function closeEditor(): Promise<boolean> {
    if (closing.current) return false

    const guard = closeGuard.current

    const dialog = document.querySelector('.projectDialog[open], .characterDialog[data-state="open"]')

    if (dialog) {
      window.alert('请先保存或取消当前编辑，再关闭窗口。')

      return false
    }

    if (guard.stage) {
      guard.setError('正在生成提示词，请先停止生成或等待完成后再关闭。')

      return false
    }

    closing.current = true

    const root = document.getElementById('root')

    if (root) root.inert = true

    try {
      if (!(await guard.flush())) return false

      if (guard.returnHome) {
        // 工作台打开时由宿主最大化窗口，返回首页时让系统恢复原来的普通窗口大小与位置。
        if (desktop) await getCurrentWindow().unmaximize()

        guard.returnHome()
      }

      return !guard.returnHome
    } catch (error) {
      guard.setError(String(error))

      return false
    } finally {
      closing.current = false

      if (root) root.inert = false
    }
  }

  useEffect(() => {
    if (!desktop) return

    const win = getCurrentWindow()

    const off = win.onCloseRequested(async event => {
      // 先阻止原生销毁，等待保存结束。首页关闭时才真正退出程序。
      event.preventDefault()

      if (await closeEditor()) await win.destroy()
    })

    return () => { void off.then(unlisten => unlisten()) }
  }, [])

  return closeEditor
}

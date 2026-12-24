import { useEffect, useState } from 'react'

import { desktop, getCurrentWindow } from '@studio/ipc-client'

import { useText } from '../shared/i18n'

export function WindowControls() {
  const tr = useText()

  const [max, setMax] = useState(false)

  useEffect(() => {
    if (!desktop) return

    const win = getCurrentWindow()

    const resize = () => { void win.isMaximized().then(setMax) }

    resize()

    const off = win.onResized(resize)

    return () => { void off.then(f => f()) }
  }, [])

  if (!desktop) return null

  const win = getCurrentWindow()

  return (
    <div className="windowControls">
      <button aria-label={tr('最小化')} title={tr('最小化')} onClick={() => void win.minimize()}>
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d="M3 8h10" />
        </svg>
      </button>
      <button aria-label={max ? tr('还原') : tr('最大化')} title={max ? tr('还原') : tr('最大化')} onClick={() => void win.toggleMaximize()}>
        {max ? (
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M5 3h8v8M3 5v8h8" />
          </svg>
        ) : (
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <rect x="3.5" y="3.5" width="9" height="9" />
          </svg>
        )}
      </button>
      <button className="closeWindow" aria-label={tr('关闭窗口')} title={tr('关闭')} onClick={() => void win.close()}>
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d="m4 4 8 8M12 4l-8 8" />
        </svg>
      </button>
    </div>
  )
}

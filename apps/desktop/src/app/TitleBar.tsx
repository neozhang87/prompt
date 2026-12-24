import { useEffect, useRef, useState } from 'react'

import { desktop } from '@studio/ipc-client'

import mark from '../../mark.svg'
import type { Generation } from '../features/generation/useGeneration'
import type { Layout } from '../pages/workbench/useLayout'
import { Icon } from '../shared/Icon'
import { LanguageMenu } from '../shared/LanguageMenu'
import { useText } from '../shared/i18n'

import { WindowControls } from './WindowControls'

type Props = {
  home: boolean
  onHome?: () => void
  empty: boolean
  layout: Layout
  generation: Generation
}

export function TitleBar({ home, onHome, empty, layout, generation }: Props) {
  const tr = useText()

  const { showMenu, setShowMenu, showAssets, setShowAssets } = layout

  const { busy, projectBusy, model, loading, load } = generation

  const [modelMenuOpen, setModelMenuOpen] = useState(false)

  const modelMenuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!modelMenuOpen) return

    const outside = (event: MouseEvent) => {
      if (!modelMenuRef.current?.contains(event.target as Node)) setModelMenuOpen(false)
    }

    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setModelMenuOpen(false)
    }

    document.addEventListener('mousedown', outside)

    document.addEventListener('keydown', escape)

    return () => { document.removeEventListener('mousedown', outside); document.removeEventListener('keydown', escape) }
  }, [modelMenuOpen])
  // Tauri's drag-region handler already handles native double-click maximize.
  return (
    <header className="appHeader" data-tauri-drag-region>
      <div className="brand" data-tauri-drag-region>
        <img src={mark} alt="" />
        Prompt Studio
      </div>
      {onHome && !home && (
        <button className="backHome" disabled={projectBusy} onClick={onHome}>
          <Icon name="folder" />
          {tr('项目首页')}
        </button>
      )}
      {!home && (
        <div className="model" data-tauri-drag-region ref={modelMenuRef}>
          <button
            className="modelDropdownTrigger"
            disabled={!desktop || busy || loading}
            aria-haspopup="menu"
            aria-expanded={modelMenuOpen}
            onClick={() => setModelMenuOpen(open => !open)}
          >
            <Icon name="chip" />
            <span className="modelDropdownLabel">{loading ? tr('正在加载模型…') : model?.name || tr('选择本地模型')}</span>
            <svg className="modelChevron" viewBox="0 0 16 16" aria-hidden="true">
              <path d="m4 6 4 4 4-4" />
            </svg>
          </button>
          {modelMenuOpen && (
            <div className="modelDropdownMenu" role="menu">
              <div className="modelMenuCurrent">
                <i className={model ? 'loaded' : ''} />
                <span>{model?.name || tr('尚未加载模型')}</span>
                <small>{model ? tr('当前加载') : tr('本地推理')}</small>
              </div>
              <div className="modelMenuDivider" />
              <button
                role="menuitem"
                disabled={busy || loading}
                onClick={() => { setModelMenuOpen(false); void load() }}
              >
                <Icon name="folder" />
                {tr('选择本地模型…')}
              </button>
              {model && (
                <button
                  role="menuitem"
                  disabled={busy || loading}
                  onClick={() => { setModelMenuOpen(false); void load(true) }}
                >
                  {tr('卸载模型')}
                </button>
              )}
            </div>
          )}
        </div>
      )}
      {!home && (
        <div className="windowControls panelSwitches">
          <button
            title={showMenu ? tr('隐藏菜单栏') : tr('显示菜单栏')}
            aria-label={tr('菜单栏')}
            aria-expanded={showMenu}
            onClick={() => setShowMenu(v => !v)}
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <rect x="1.5" y="1.5" width="13" height="13" rx="2" />
              <path d="M6 2v12" />
              {showMenu && <rect x="2" y="2" width="4" height="12" fill="currentColor" stroke="none" />}
            </svg>
          </button>
          <button
            disabled={empty}
            title={showAssets ? tr('隐藏项目素材配置') : tr('显示项目素材配置')}
            aria-label={tr('项目素材配置')}
            aria-expanded={!empty && showAssets}
            onClick={() => setShowAssets(!showAssets)}
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <rect x="1.5" y="1.5" width="13" height="13" rx="2" />
              <path d="M2 10h12" />
              {showAssets && <rect x="2" y="10" width="12" height="4" fill="currentColor" stroke="none" />}
            </svg>
          </button>
        </div>
      )}
      <div className={home ? 'windowControls globalAgentSwitch homeAgentSwitch' : 'windowControls globalAgentSwitch'}>
        <button title={tr('本地智能体')} aria-label={tr('本地智能体')} aria-expanded={layout.showAgent} onClick={() => layout.setShowAgent(!layout.showAgent)}>
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <rect x="1.5" y="1.5" width="13" height="13" rx="2" />
            <path d="M10 2v12" />
            {layout.showAgent && <rect x="10" y="2" width="4" height="12" fill="currentColor" stroke="none" />}
          </svg>
        </button>
      </div>
      <LanguageMenu />
      <WindowControls />
    </header>
  )
}

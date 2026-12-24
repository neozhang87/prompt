import { createRoot } from 'react-dom/client'

import { desktop, startupModel } from '@studio/ipc-client'

import { App } from './app/App'

import './shared/layouts/dividers.css'
import './shared/styles/style.css'

// 从 URL 查询参数读取运行模式：editor（独立编辑器窗口）或 launcher（启动器/首页看板）
const mode = new URLSearchParams(window.location.search).get('mode') === 'editor' ? 'editor' : 'launcher'

// 从 URL 查询参数读取运行模式：editor（独立编辑器窗口）或 launcher（启动器/首页看板）
createRoot(document.getElementById('root')!).render(<App mode={mode} startup={desktop && mode === 'editor' ? startupModel : undefined} />)

import { createRoot } from 'react-dom/client'
import { desktop, startupModel } from '@studio/ipc-client'
import { App } from './app/App'
import './shared/styles/style.css'
import './shared/layouts/dividers.css'

const mode=new URLSearchParams(window.location.search).get('mode')==='editor'?'editor':'launcher'
createRoot(document.getElementById('root')!).render(<App mode={mode} startup={desktop&&mode==='editor' ? startupModel : undefined} />)


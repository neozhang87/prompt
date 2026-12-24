import { useState, useEffect, useRef } from 'react'

import { listProjectSummaries, openProject, openEditorStartupProject, launchEditor, type Project, type LocatedProject, type LocatedSummary } from '@studio/ipc-client'

import { initialize } from './tree'

const blank: Project = { id: '', revision: 0, name: '', zh: '', en: '', assets: [] }

const recentKey = 'studio.recentProjects'

export type Tab = '全局设定' | '资源库'

export function useProjects(home: boolean, change: (project?: Project, folder?: string) => void, mode: 'launcher' | 'editor' = 'launcher') {
  const [items, setItems] = useState<LocatedSummary[]>([])

  const [root, setRoot] = useState('')

  const [folder, setFolder] = useState('')

  const [problem, setProblem] = useState('')

  const [opening, setOpening] = useState(false)

  const [recent, setRecent] = useState<string[]>(() => {
    try {
      const ids = JSON.parse(localStorage.getItem(recentKey) || 'null')

      if (Array.isArray(ids)) return ids.filter(id => typeof id === 'string')
    } catch {}

    return [localStorage.getItem('studio.activeProject') || ''].filter(Boolean)
  })

  const [edit, setEdit] = useState<{ project: Project; tab: Tab }>()

  const editorStartupRead = useRef(false)

  const launching = useRef(false)

  function create() {
    setEdit({ project: initialize(blank), tab: '全局设定' })
  }

  function manage(project: Project, tab: Tab) {
    setEdit({ project, tab })
  }

  async function launch(folder?: string, projectId?: string) {
    if (launching.current) return

    launching.current = true

    setOpening(true)

    setProblem('')

    try {
      await launchEditor(folder ?? null)

      if (projectId) rememberRecent(projectId)
    } catch (error) {
      setProblem(String(error))
    } finally {
      // 编辑器退出后重新读取项目概况，保留当前首页的窗口布局。
      try {
        const [base, all] = await listProjectSummaries()

        setRoot(base)

        setItems(all)
      } catch (error) {
        setProblem(String(error))
      }

      launching.current = false

      setOpening(false)
    }
  }

  function temporary() {
    setFolder('')

    if (mode === 'launcher') void launch()
    else change()
  }

  useEffect(() => {
    if (!home) return

    let active = true

    setProblem('')

    setOpening(true)

    listProjectSummaries()
      .then(([base, all]) => {
        if (active) {
          setRoot(base)

          setItems(all)
        }
      })
      .catch(e => {
        if (active) setProblem(String(e))
      })
      .finally(() => {
        if (active) setOpening(false)
      })

    return () => { active = false }
  }, [home])

  useEffect(() => {
    if (home || mode !== 'editor' || editorStartupRead.current) return

    editorStartupRead.current = true

    let active = true

    setOpening(true)

    openEditorStartupProject()
      .then(result => {
        if (active && result) enter(result)
      })
      .catch(error => {
        if (active) setProblem(String(error))
      })
      .finally(() => {
        if (active) setOpening(false)
      })

    return () => { active = false }
  }, [home, mode])

  function rememberRecent(projectId: string) {
    const ids = [projectId, ...recent.filter(id => id !== projectId)].slice(0, 50)

    setRecent(ids)

    localStorage.setItem(recentKey, JSON.stringify(ids))
  }

  function enter([path, p]: LocatedProject) {
    setFolder(path)

    setProblem('')

    if (mode === 'launcher') void launch(path, p.id)
    else {
      rememberRecent(p.id)

      change(p, path)
    }
  }

  async function open(id?: string) {
    setOpening(true)

    setProblem('')

    try {
      const result = await openProject(id)

      if (result) enter(result)
    } catch (e) {
      setProblem(String(e))
    } finally {
      if (!launching.current) setOpening(false)
    }
  }

  const dialog = edit && {
    ...edit,
    base: edit.project.id ? folder : root,
    close: () => setEdit(undefined),
    saved: enter,
  }

  return { dashboard: { items, recent, opening, problem, onCreate: create, onOpen: open, onTemporary: temporary }, dialog, folder, manage, create }
}

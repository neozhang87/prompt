import { useState } from 'react'

import { chooseLocation, saveLocatedProject } from '@studio/ipc-client'
import type { Asset, Project, LocatedProject } from '@studio/ipc-client'

import { resolveSettings } from '../workflow/globalSettings'

import type { Tab } from './useProjects'

export type EditorProps = { project: Project; tab: Tab; base: string; close: () => void; saved: (p: LocatedProject) => void }

export function useProjectEditor({ project, tab, base, close, saved }: EditorProps) {
  const [parent, setParent] = useState(() => localStorage.getItem('studio.lastParent') || base)

  async function browse() {
    work('选择保存位置…')

    fail('')

    try {
      const path = await chooseLocation()

      if (path) setParent(path)
    } catch (e) {
      fail(String(e))
    } finally {
      work('')
    }
  }

  const [page, setPage] = useState(tab)

  const [p, set] = useState<Project>({ ...project, workflow_template: project.workflow_template ?? (project.id ? 'film.short@1' : 'blank@1') })

  const [index, pick] = useState(0)

  const [error, fail] = useState('')

  const [task, work] = useState('')

  const [bad, setBad] = useState('')

  const [removing, remove] = useState(false)

  const asset = p.assets[index]

  const locked = !!task

  function patch(fields: Partial<Asset>) {
    set({ ...p, assets: p.assets.map((a, i) => (i === index ? { ...a, ...fields } : a)) })
  }

  async function commit(add = false) {
    fail('')

    work(add ? '正在选择和导入资源…' : '正在保存…')

    try {
      const selected = p.assets.filter(a => a.selected).map(a => a.file)

      const available = new Set(p.assets.map(a => a.file))

      const patchSectionList = (items: NonNullable<Project['sections']>): NonNullable<Project['sections']> =>
        items.map(s => ({ ...s, references: s.id === p.active ? selected : s.references?.filter(file => available.has(file)) }))

      const patchReferences = (items: NonNullable<Project['acts']>): NonNullable<Project['acts']> =>
        items.map(a => ({ ...a, sections: patchSectionList(a.sections), children: patchReferences(a.children ?? []) }))

      const acts = p.acts ? patchReferences(p.acts) : undefined

      const sections = p.sections ? patchSectionList(p.sections) : undefined

      const result = await saveLocatedProject({ ...p, global_settings: resolveSettings(p), acts, sections }, add, p.id ? null : parent.trim())

      if (!result) return

      if (!p.id) localStorage.setItem('studio.lastParent', parent.trim())

      saved(result)

      if (!add) {
        close()

        return
      }

      pick(p.assets.length)

      set(result[1])

      remove(false)
    } catch (e) {
      fail(String(e))
    } finally {
      work('')
    }
  }

  function removeAsset() {
    if (!removing) {
      remove(true)

      return
    }

    set({ ...p, assets: p.assets.filter((_, i) => i !== index) })

    pick(Math.max(0, index - 1))

    remove(false)
  }

  return {
    parent,
    setParent,
    browse,
    page,
    setPage,
    p,
    set,
    index,
    pick,
    error,
    task,
    bad,
    setBad,
    removing,
    remove,
    asset,
    locked,
    patch,
    commit,
    removeAsset,
  }
}

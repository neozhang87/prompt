import { useState } from 'react'
import { createStore, useStore } from 'zustand'

import type { Language } from '../../features/generation/useGeneration'

type View = { language?: Language; assets?: boolean }

type Panels = {
  showMenu: boolean
  sidebar: 'chapters' | 'resources' | 'characters' | 'rules'
  views: Record<string, View>
}

export function useLayout(projectId: string | undefined, sectionId: string) {
  const [showAgent, setShowAgent] = useState(false)

  const [store] = useState(() =>
    createStore<Panels>(() => ({
      showMenu: true,
      sidebar: 'chapters',
      views: {},
    })),
  )

  const key = JSON.stringify([projectId, sectionId])

  const showMenu = useStore(store, s => s.showMenu)

  const sidebar = useStore(store, s => s.sidebar)

  const view = useStore(store, s => s.views[key])

  function update(patch: View) {
    store.setState(({ views }) => ({ views: { ...views, [key]: { ...views[key], ...patch } } }))
  }

  return {
    showAgent,
    setShowAgent,
    showMenu,
    sidebar,
    language: view?.language ?? 'zh',
    showAssets: view?.assets ?? true,
    setShowMenu: (value: boolean | ((prev: boolean) => boolean)) =>
      store.setState(s => ({
        showMenu: typeof value === 'function' ? value(s.showMenu) : value,
      })),
    setSidebar: (sidebar: Panels['sidebar']) => store.setState({ sidebar }),
    setLanguage: (language: Language) => update({ language }),
    setShowAssets: (assets: boolean) => update({ assets }),
  }
}

export type Layout = ReturnType<typeof useLayout>

import { useEffect, useState } from 'react'

import { chooseModel, unloadModel, type ModelInfo } from '@studio/ipc-client'

export type Startup = () => Promise<ModelInfo | null>

export function useModel(startup: Startup | undefined, setError: (message: string) => void) {
  const [model, setModel] = useState<ModelInfo | null>(null)

  const [loading, setLoading] = useState(!!startup)

  useEffect(() => {
    if (!startup) return

    startup()
      .then(setModel)
      .catch(e => setError('自动加载失败，' + String(e)))
      .finally(() => setLoading(false))
  }, [startup])

  async function load(unload = false) {
    if (loading) return

    setLoading(true)

    setError('')

    try {
      if (unload) {
        await unloadModel()

        setModel(null)
      } else {
        const selection = await chooseModel()

        if (selection) setModel(selection)
      }
    } catch (e) {
      setError(String(e))
    } finally {
      setLoading(false)
    }
  }

  return { model, loading, load }
}

import { storyContext } from '../project/storyDraft'
import { useEffect, useRef, useState } from 'react'

import type { Output, Stage, Inference } from '@studio/ipc-client'

import type { BookState } from '../project/useBook'
import { creativePlan } from '../workflow/creativeRules'

import { GenerationTask } from './GenerationTask'
import { sectionOutput } from './sectionPrompt'
import { useModel, type Startup } from './useModel'

export type Language = 'zh' | 'en'

export function useGeneration(state: BookState, empty: boolean, setLanguage: (value: Language) => void, startup?: Startup, language: Language = 'zh') {
  const { book: project, page, patch } = state

  const { profile, expand, seconds, result } = page

  const [stage, setStage] = useState<Stage | null>(null)

  const [info, setInfo] = useState<Inference>()

  const [stopping, setStopping] = useState(false)

  const [preview, setPartial] = useState<Output | null>(null)

  const [error, setError] = useState('')

  const { model, loading, load } = useModel(startup, setError)

  useEffect(() => setError(''), [page.id, empty])

  const busy = !!stage || !!state.importing

  const projectBusy = busy || state.saving || !!state.failure

  const values = sectionOutput(page)

  const prompt = values[language].trim() ? values[language] : values[language === 'zh' ? 'en' : 'zh']

  const hasPrompt = !!prompt.trim()

  const activeSource = hasPrompt ? 'prompt' : 'scene'

  const scene = [storyContext(page.overview).trim(), page.scene.trim()].filter(Boolean).join('\n\n')

  const text = activeSource === 'scene' ? scene : prompt

  const canRun =
    !empty && !state.failure && !!model && !!(scene || prompt.trim()) && !busy && !loading && Number.isInteger(+seconds) && +seconds > 0 && +seconds <= 65535

  const current = useRef<GenerationTask | null>(null)

  useEffect(
    () => () => { current.current?.cancel(); current.current = null },
    [],
  )

  async function run() {
    if (!canRun || current.current) return

    const shouldExpand = activeSource === 'scene' && expand

    let translating = false

    const task = new GenerationTask({
      projectId: project?.id,
      sectionId: page.id,
      flush: state.flush,
      savedRevision: state.savedRevision,
      progress({ stage, inference }, draft) {
        if (current.current !== task) return

        if (stage === 'translate' && !translating) {
          translating = true

          setLanguage('en')
        }

        setStage(stage)

        setInfo(inference)

        setPartial(draft)
      },
      stopFailed(message) {
        if (current.current === task) {
          setStopping(false)

          setError(message)
        }
      },
    })

    current.current = task

    setError('')

    setStopping(false)

    setInfo(undefined)

    setPartial(task.draft)

    setLanguage('zh')

    setStage(shouldExpand ? 'expand' : 'optimize')

    try {
      const output = await task.execute({
        profile,
        source: activeSource,
        text,
        scene,
        expand: shouldExpand,
        seconds: +seconds,
        expand_guidance: shouldExpand ? creativePlan(project, page, '', 'expand').criteria : '',
        prompt_guidance: creativePlan(project, page, prompt, 'prompt').criteria,
      })

      if (output && current.current === task) patch({ result: { output, profile, seconds }, partial: null })
    } catch (e) {
      if (current.current !== task) return

      const draft = task.draft

      if (draft.zh || draft.en || draft.expanded) patch({ partial: draft })

      setError(String(e))
    } finally {
      if (current.current === task) {
        current.current = null

        setStage(null)

        setStopping(false)

        setPartial(null)
      }
    }
  }

  function stopGeneration() {
    if (!current.current) return

    setStopping(true)

    current.current.cancel()
  }

  const partial = preview ?? page.partial

  const display = partial ?? result?.output

  return {
    model,
    loading,
    load,
    busy,
    projectBusy,
    error,
    setError,
    stage,
    info,
    stopping,
    stopGeneration,
    canRun,
    run,
    hasPrompt,
    activeSource,
    partial,
    display,
  }
}

export type Generation = ReturnType<typeof useGeneration>

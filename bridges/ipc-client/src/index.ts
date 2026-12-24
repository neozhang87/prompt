import { convertFileSrc, Channel, invoke, isTauri } from '@tauri-apps/api/core'

import type { Project, ProjectSummary, Section, Inference, Request, Output, Progress, ModelInfo } from './types'

export type * from './types'

export const desktop = isTauri()

export const startupModel = () => invoke<ModelInfo | null>('startup_model')

export const chooseModel = () => invoke<ModelInfo | null>('choose_model')

export const unloadModel = () => invoke<void>('unload_model')

export const stop = (taskId: string) => invoke<void>('stop', { taskId })

export type GenerationTarget = {
  taskId: string
  sectionId: string
  projectId?: string
  revision?: number
}

export function generate(request: Request, onProgress: (stage: Progress) => void, target: GenerationTarget, onStarted: () => void) {
  const progress = new Channel<Progress>()

  progress.onmessage = onProgress

  const started = new Channel<void>()

  started.onmessage = onStarted

  return invoke<Output>('generate', {
    request,
    progress,
    started,
    taskId: target.taskId,
    sectionId: target.sectionId,
    projectId: target.projectId || null,
    revision: target.revision ?? null,
  })
}

export type LocatedSummary = [folder: string, project: ProjectSummary]

export const listProjectSummaries = () => invoke<[string, LocatedSummary[]]>('list_project_summaries')

export type LocatedProject = [folder: string, project: Project]

export const listProjects = () => invoke<[string, LocatedProject[]]>('list_projects')

export const chooseLocation = () => invoke<string | null>('choose_location')

export const openProject = (id: string | null = null) => invoke<LocatedProject | null>('open_project', { id })

export const launchEditor = (folder: string | null = null) => invoke<void>('launch_editor', { folder })

export const openEditorStartupProject = () => invoke<LocatedProject | null>('open_editor_startup_project')

export const saveLocatedProject = (
  project: Project,
  add: boolean,
  parent: string | null = null,
  stagedImport: string | null = null,
  characterImage: string | null = null,
  appearanceId: string | null = null,
) => invoke<LocatedProject | null>('save_project', { project, import: add, parent, stagedImport, characterImage, appearanceId })

export async function importDroppedMedia(project: Project, files: File[], characterImage: string | null = null, appearanceId: string | null = null) {
  const batch = crypto.randomUUID()

  const chunkSize = 512 * 1024

  try {
    for (const [index, file] of files.entries()) {
      for (let offset = 0; offset < file.size || offset === 0; offset += chunkSize) {
        const chunk = Array.from(new Uint8Array(await file.slice(offset, offset + chunkSize).arrayBuffer()))

        await invoke<void>('stage_media_chunk', { batch, index, name: file.name, offset, chunk })
      }
    }

    return await saveLocatedProject(project, false, null, batch, characterImage, appearanceId)
  } finally {
    await invoke<void>('discard_media_import', { batch }).catch(() => {})
  }
}
// null 表示需要通过完整保存迁移旧格式。
export const saveSection = (projectId: string, revision: number, section: Section) => invoke<number | null>('save_section', { projectId, revision, section })

export const saveProject = async (project: Project, add: boolean) => (await saveLocatedProject(project, add))?.[1] ?? null

export const mediaUrl = (folder: string, file: string) => convertFileSrc([folder, 'media', file].join('/'))

export function translateSettings(
  text: string,
  onUpdate: (p: Inference) => void,
  target: 'zh' | 'en' = 'en',
  taskId = crypto.randomUUID() as string,
  realtime = false,
) {
  const progress = new Channel<Inference>()

  progress.onmessage = onUpdate

  return invoke<string>('translate_settings', { text, progress, taskId, target, realtime })
}

export { getCurrentWindow } from '@tauri-apps/api/window'

export function agentReply(
  taskId: string,
  text: string,
  action: 'story-instruction' | 'route' | 'edit' | 'chat' | 'review-h3' | 'review-seedance' | 'review-rules',
  onText: (text: string) => void,
) {
  const progress = new Channel<Inference>()

  progress.onmessage = event => onText(event.text)

  return invoke<string>('agent_reply', { taskId, text, action, progress })
}

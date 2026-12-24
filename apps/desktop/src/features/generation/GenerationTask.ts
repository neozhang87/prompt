import { generate, stop, type Output, type Progress, type Request } from '@studio/ipc-client'

type Options = {
  projectId?: string
  sectionId: string
  flush: () => Promise<boolean>
  savedRevision: () => number | undefined
  progress: (event: Progress, draft: Output) => void
  stopFailed: (error: string) => void
}

// 每个实例只执行一次。宿主确认登记前，停止意图留在当前实例内。
export class GenerationTask {
  readonly id = crypto.randomUUID()
  private phase: 'waiting' | 'submitted' | 'running' | 'finished' = 'waiting'
  private cancelled = false
  draft: Output = { expanded: null, zh: '', en: '' }

  constructor(private readonly options: Options) {}

  cancel() {
    if (this.cancelled || this.phase === 'finished') return

    this.cancelled = true

    if (this.phase === 'running') this.sendStop()
  }

  private sendStop() {
    void stop(this.id).catch(error => {
      if (this.phase !== 'running') return

      this.cancelled = false

      this.options.stopFailed(String(error))
    })
  }

  private started = () => {
    if (this.phase !== 'submitted') return

    this.phase = 'running'

    if (this.cancelled) this.sendStop()
  }

  private progress = (event: Progress) => {
    if (this.phase === 'finished' || this.cancelled) return

    const field = ({ expand: 'expanded', optimize: 'zh', translate: 'en' } as const)[event.stage]

    if (event.inference.text) this.draft = { ...this.draft, [field]: event.inference.text }

    this.options.progress(event, this.draft)
  }

  async execute(request: Request) {
    const { projectId, sectionId, flush, savedRevision } = this.options

    try {
      if (!(await flush())) return null

      if (this.cancelled) throw Error('已停止生成')

      this.phase = 'submitted'

      const output = await generate(
        request,
        this.progress,
        {
          taskId: this.id,
          projectId,
          sectionId,
          revision: savedRevision(),
        },
        this.started,
      )

      if (this.cancelled) throw Error('已停止生成')

      return output
    } finally {
      this.phase = 'finished'
    }
  }
}

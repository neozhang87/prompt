import { test, expect, vi, afterEach } from 'vitest'

import { generate, stop, type Request, type Output, type Progress } from '@studio/ipc-client'

import { GenerationTask } from './GenerationTask'

vi.mock('@studio/ipc-client', () => ({ generate: vi.fn(), stop: vi.fn(async () => {}) }))

afterEach(() => vi.clearAllMocks())

const request: Request = { profile: 'h3', source: 'scene', text: '雨', expand: false, seconds: 8 }

const output: Output = { zh: '雨', en: 'rain', expanded: null }

const event: Progress = { stage: 'optimize', inference: { text: '雨', processed: 1, total: 1, tokens: 1 } }

function setup(flush = async () => true) {
  const progress = vi.fn()

  const task = new GenerationTask({ projectId: 'project', sectionId: 'section', flush, savedRevision: () => 4, progress, stopFailed: vi.fn() })

  return { task, progress }
}

test('cancel while saving never invokes inference', async () => {
  const { task } = setup()

  const result = task.execute(request)

  task.cancel()

  await expect(result).rejects.toThrow('已停止生成')

  expect(generate).not.toHaveBeenCalled()

  expect(stop).not.toHaveBeenCalled()
})

test('save failure prevents inference', async () => {
  const { task } = setup(async () => false)

  expect(await task.execute(request)).toBeNull()

  expect(generate).not.toHaveBeenCalled()
})

test('stop before acknowledgement targets only the submitted job and drops late output', async () => {
  const { task, progress } = setup()

  let acknowledge!: () => void

  let finish!: (o: Output) => void

  vi.mocked(generate).mockImplementationOnce((_, report, target, started) => {
    expect(target).toEqual({ taskId: task.id, projectId: 'project', sectionId: 'section', revision: 4 })

    acknowledge = started

    report(event)

    return new Promise(resolve => { finish = resolve })
  })

  const result = task.execute(request)

  await Promise.resolve()

  task.cancel()

  expect(stop).not.toHaveBeenCalled()

  acknowledge()

  task.cancel()

  expect(stop).toHaveBeenCalledExactlyOnceWith(task.id)

  finish(output)

  await expect(result).rejects.toThrow('已停止生成')

  vi.mocked(generate).mock.calls[0][1](event)

  expect(progress).toHaveBeenCalledTimes(1)

  expect(task.draft.zh).toBe('雨')
})

import { cleanup, renderHook } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'

import { useWindowLifecycle } from './useWindowLifecycle'

const windowMock = vi.hoisted(() => ({
  onCloseRequested: vi.fn(),
  destroy: vi.fn(async () => {}),
  unmaximize: vi.fn(async () => {}),
}))

vi.mock('@studio/ipc-client', () => ({ desktop: true, getCurrentWindow: () => windowMock }))

afterEach(() => { cleanup(); vi.clearAllMocks() })

test('关闭编辑器时等待保存，再返回首页；首页关闭退出程序', async () => {
  windowMock.onCloseRequested.mockResolvedValue(() => {})

  const flush = vi.fn(async () => true)

  const home = vi.fn()

  const { rerender } = renderHook(({ returnHome }: { returnHome?: () => void }) => useWindowLifecycle(null, flush, vi.fn(), returnHome), {
    initialProps: { returnHome: home as (() => void) | undefined },
  })

  const handler = windowMock.onCloseRequested.mock.calls[0][0]

  const event = { preventDefault: vi.fn() }

  await handler(event)

  expect(event.preventDefault).toHaveBeenCalled()

  expect(flush).toHaveBeenCalled()

  expect(home).toHaveBeenCalledOnce()

  expect(windowMock.unmaximize).toHaveBeenCalledOnce()

  expect(windowMock.destroy).not.toHaveBeenCalled()

  rerender({ returnHome: undefined })

  await handler(event)

  expect(windowMock.destroy).toHaveBeenCalledOnce()

  expect(windowMock.unmaximize).toHaveBeenCalledOnce()
})

test('保存失败时留在编辑器', async () => {
  windowMock.onCloseRequested.mockResolvedValue(() => {})

  const home = vi.fn()

  renderHook(() => useWindowLifecycle(null, async () => false, vi.fn(), home))

  await windowMock.onCloseRequested.mock.calls[0][0]({ preventDefault: vi.fn() })

  expect(home).not.toHaveBeenCalled()

  expect(windowMock.unmaximize).not.toHaveBeenCalled()

  expect(windowMock.destroy).not.toHaveBeenCalled()
})

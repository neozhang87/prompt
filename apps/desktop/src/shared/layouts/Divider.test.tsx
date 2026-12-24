import { render, fireEvent } from '@testing-library/react'
import { test, expect, vi } from 'vitest'

import { Divider } from './Divider'

test('drag, remember across mounts, adjust and reset each divider', () => {
  for (const name of ['dock', 'side', 'split', 'rows', 'images', 'videos', 'board', 'characterRows'] as const) {
    const view = () =>
      render(
        <div>
          <nav className="activityRail" />
          <Divider name={name} />
        </div>,
      )

    const a = view()

    const el = a.getByRole('separator')

    const parent = el.parentElement!

    parent.getBoundingClientRect = () => new DOMRect(0, 0, 1000, 1000)

    el.setPointerCapture = vi.fn()

    el.hasPointerCapture = () => true

    fireEvent.pointerDown(el, { button: 0, clientX: 0, clientY: 0, pointerId: 1 })

    fireEvent.pointerMove(el, { clientX: 300, clientY: 300, pointerId: 1 })

    fireEvent.lostPointerCapture(el)

    const prop = '--size-' + name

    const expected = ({ dock: '300px', side: '300px', board: '696px', videos: '70.000%' } as Record<string, string>)[name] ?? '30.000%'

    expect(parent.style.getPropertyValue(prop)).toBe(expected)

    a.unmount()

    const b = view()

    const next = b.getByRole('separator')

    expect(next.parentElement!.style.getPropertyValue(prop)).toBe(expected)

    fireEvent.doubleClick(next)

    expect(next.parentElement!.style.getPropertyValue(prop)).toBe('')

    expect(localStorage.getItem('studio.layout.' + name)).toBeNull()

    b.unmount()
  }
})

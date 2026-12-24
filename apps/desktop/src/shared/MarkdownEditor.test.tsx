import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, expect, test } from 'vitest'

import { MarkdownEditor, MarkdownText } from './MarkdownEditor'

afterEach(cleanup)

test('Markdown editor renders formatted preview, then preserves source edits', async () => {
  function Harness() {
    const [value, setValue] = useState('# 角色\n- **外形**：黄色\n- 毛绒')

    return <MarkdownEditor aria-label="描述" value={value} onChange={e => setValue(e.target.value)} />
  }

  const { container } = render(<Harness />)

  expect(await screen.findByRole('heading', { name: '角色' })).toBeTruthy()

  expect(container.querySelector('strong')?.textContent).toBe('外形')

  expect(container.querySelectorAll('li')).toHaveLength(2)

  fireEvent.click(screen.getByRole('button', { name: /编辑 Markdown/ }))

  const editor = screen.getByRole('textbox', { name: '描述' }) as HTMLTextAreaElement

  expect(editor.value).toContain('**外形**')

  fireEvent.change(editor, { target: { value: '**新版** 描述' } })

  fireEvent.blur(editor)

  await waitFor(() => expect(container.querySelector('strong')?.textContent).toBe('新版'))

  expect(editor.value).toBe('**新版** 描述')
})

test('tables and literal dialogue tags remain readable without rendering HTML elements', async () => {
  const { container } = render(<MarkdownText text={'| A | B |\n| --- | --- |\n| 1 | 2 |\n\n**对白** <d>[Chinese] 你好</d> <Picture 1>'} />)

  expect(await screen.findByRole('table')).toBeTruthy()

  expect(container.textContent).toContain('<d>[Chinese] 你好</d>')

  expect(container.textContent).toContain('<Picture 1>')

  expect(container.querySelector('d')).toBeNull()
})

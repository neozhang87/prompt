import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'

import { MaterialsBoard, ResourceSidebar } from './Projects'

vi.mock('@studio/ipc-client', () => ({ mediaUrl: (_base: string, file: string) => '/media/' + file }))

const project = { id: 'p', revision: 1, name: 'P', zh: '', en: '', assets: [] }

afterEach(cleanup)

test('resource add opens picker directly and external drop imports files', () => {
  const onImport = vi.fn()

  const onManage = vi.fn()

  const { container } = render(<ResourceSidebar project={project} base="" busy={false} importing={false} onImport={onImport} onManage={onManage} />)

  fireEvent.click(screen.getByRole('button', { name: '导入资源' }))

  expect(onImport).toHaveBeenCalledWith()

  expect(onManage).not.toHaveBeenCalled()

  const files = [new File(['image'], 'cat.png'), new File(['video'], 'shot.mp4'), new File(['audio'], 'voice.wav')]

  const transfer = { types: ['Files'], files, dropEffect: 'none' }

  const sidebar = container.querySelector('.resourceNavigator')!

  fireEvent.dragOver(sidebar, { dataTransfer: transfer })

  expect(transfer.dropEffect).toBe('copy')

  expect(sidebar.getAttribute('data-file-drop')).toBe('true')

  fireEvent.drop(sidebar, { dataTransfer: transfer })

  expect(onImport).toHaveBeenLastCalledWith(files)

  expect(sidebar.getAttribute('data-file-drop')).toBe('false')
})

test('library groups all resources, board shows only explicitly referenced assets', () => {
  const onReference = vi.fn()

  const assets = [
    { file: 'img.png', name: 'image', kind: '图片', description: '', selected: false },
    { file: 'clip.mp4', name: 'video', kind: '视频', description: '', selected: true },
    { file: 'song.wav', name: 'audio', kind: '音频', description: '', selected: false },
  ] as const

  const book = { ...project, assets: [...assets] }

  const { container } = render(
    <>
      <ResourceSidebar project={book} base="folder" busy={false} importing={false} onImport={() => {}} onManage={() => {}} />
      <MaterialsBoard project={book} base="folder" busy={false} onChoose={() => {}} onClose={() => {}} onReference={onReference} />
    </>,
  )

  const library = container.querySelector('.resourceNavigator')! as HTMLElement

  const board = container.querySelector('.materialsBoard')! as HTMLElement

  expect(library.querySelectorAll('.resourceCategory')).toHaveLength(3)

  expect(library.querySelector('img')?.getAttribute('src')).toContain('img.png')

  expect(library.querySelector('video')?.getAttribute('src')).toContain('clip.mp4')

  expect(board.querySelectorAll('.materialItem')).toHaveLength(1)

  expect(within(board).queryByText('image')).toBeNull()

  const data = new Map<string, string>()

  const transfer = {
    effectAllowed: '',
    dropEffect: 'none',
    types: ['application/x-prompt-studio-resource'],
    setData: (type: string, value: string) => data.set(type, value),
    getData: (type: string) => data.get(type) ?? '',
  }

  fireEvent.dragStart(library.querySelector('.resourceTile')!, { dataTransfer: transfer })

  fireEvent.dragOver(board, { dataTransfer: transfer })

  fireEvent.drop(board, { dataTransfer: transfer })

  expect(onReference).toHaveBeenLastCalledWith('img.png', true)

  fireEvent.click(within(board).getByRole('button', { name: '移除小节素材 video' }))

  expect(onReference).toHaveBeenLastCalledWith('clip.mp4', false)
})

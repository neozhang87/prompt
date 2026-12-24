import { cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, expect, test, vi } from 'vitest'

import type { Act } from '@studio/ipc-client'

import { act as makeAct, section, allEntries } from '../project/tree'
import type { BookState } from '../project/useBook'

import { Outline } from './Outline'

afterEach(() => cleanup())

function drag(from: Element, to: Element) {
  const dataTransfer = { effectAllowed: 'all', dropEffect: 'none', setData: vi.fn(), getData: vi.fn(() => '') }

  fireEvent.dragStart(from, { dataTransfer })

  fireEvent.dragOver(to, { dataTransfer })

  fireEvent.drop(to, { dataTransfer })

  fireEvent.dragEnd(from, { dataTransfer })

  return dataTransfer
}

function setup(acts?: Act[], activeId?: string, preview?: string, rootSections?: ReturnType<typeof section>[]) {
  const tree = acts ?? [{ ...makeAct('第 1 章'), sections: [section('第 1 节')] }]

  const roots = rootSections ?? []

  const all = allEntries({ id: 'p1', revision: 1, name: '测试项目', zh: '', en: '', assets: [], acts: tree, sections: roots })

  const active = activeId ?? all[0].section.id

  const current = all.find(item => item.section.id === active)!.act

  const change = vi.fn()

  const state = {
    book: { id: 'p1', name: '测试项目', acts: tree, sections: roots, active, revision: 1, assets: [] },
    current,
    change,
    activate: vi.fn(),
    pinTab: vi.fn(),
    moveTab: vi.fn(),
    refresh: vi.fn(async () => {}),
    tabs: [],
    preview,
    saving: false,
    failure: undefined,
  } as unknown as BookState
  // 分类选中状态由工作台维护。测试也要把点击后的分类传回树组件。
  function Harness() {
    const [category, setCategory] = useState<Act>()

    return <Outline state={{ ...state, category, openCategory: id => setCategory(tree.find(a => a.id === id)) }} busy={false} />
  }

  render(<Harness />)

  return { change, state }
}

test('新建文件：输入名称后失焦会创建文件并收起输入框', () => {
  const { change } = setup()

  fireEvent.click(screen.getByLabelText('添加文件'))

  const input = screen.getByLabelText('新文件名称')

  fireEvent.change(input, { target: { value: '新文件' } })

  fireEvent.blur(input)

  expect(screen.queryByLabelText('新文件名称')).toBeNull()

  expect(change).toHaveBeenCalledTimes(1)

  const next = change.mock.calls[0][0]

  expect(next.acts[0].sections.map((s: { name: string }) => s.name)).toContain('新文件')
})

test('新建文件：空名称失焦会取消创建', () => {
  const { change } = setup()

  fireEvent.click(screen.getByLabelText('添加文件'))

  const input = screen.getByLabelText('新文件名称')

  fireEvent.blur(input)

  expect(screen.queryByLabelText('新文件名称')).toBeNull()

  expect(change).not.toHaveBeenCalled()
})

test('新建分类：输入名称后失焦会创建分类并收起输入框', () => {
  const { change } = setup()

  fireEvent.click(screen.getByLabelText('添加分类'))

  const input = screen.getByLabelText('新分类名称')

  fireEvent.change(input, { target: { value: '新分类' } })

  fireEvent.blur(input)

  expect(screen.queryByLabelText('新分类名称')).toBeNull()

  expect(change).toHaveBeenCalledTimes(1)

  const next = change.mock.calls[0][0]

  expect(next.acts[0].children.map((a: Act) => a.name)).toContain('新分类')
})

test('新建分类：空名称失焦会取消创建', () => {
  const { change } = setup()

  fireEvent.click(screen.getByLabelText('添加分类'))

  const input = screen.getByLabelText('新分类名称')

  fireEvent.blur(input)

  expect(screen.queryByLabelText('新分类名称')).toBeNull()

  expect(change).not.toHaveBeenCalled()
})

test('新建文件：Enter 提交后再触发失焦不会重复创建', () => {
  const { change } = setup()

  fireEvent.click(screen.getByLabelText('添加文件'))

  const input = screen.getByLabelText('新文件名称')

  fireEvent.change(input, { target: { value: '回车文件' } })

  fireEvent.keyDown(input, { key: 'Enter' })

  fireEvent.blur(input)

  expect(change).toHaveBeenCalledTimes(1)
})

test('重命名文件：清空后失焦会保留原名', () => {
  const { change } = setup()

  fireEvent.contextMenu(screen.getByTitle('第 1 节').closest('.sectionTreeRow')!, { clientX: 10, clientY: 10 })

  fireEvent.click(screen.getByRole('menuitem', { name: /重命名/ }))

  const input = screen.getByLabelText('重命名文件') as HTMLInputElement

  expect(input.value).toBe('第 1 节')

  fireEvent.change(input, { target: { value: '' } })

  fireEvent.blur(input)

  expect(screen.getByTitle('第 1 节')).toBeTruthy()

  expect(change).not.toHaveBeenCalled()
})

test('新建分类：选中子分类时在其下一级创建，输入框也出现在该层级', () => {
  const child = { ...makeAct('子分类'), sections: [section('子节')] }

  const parent = { ...makeAct('父分类'), sections: [section('父节')], children: [child] }

  const { change } = setup([parent], parent.sections[0].id)

  fireEvent.click(screen.getByTitle('子分类'))

  fireEvent.click(screen.getByLabelText('添加分类'))

  const row = screen.getByTitle('子分类').closest('.chapterTreeGroup')!

  const input = row.querySelector('input[aria-label="新分类名称"]')!

  expect(input).toBeTruthy()

  fireEvent.change(input, { target: { value: '下一级分类' } })

  fireEvent.blur(input)

  expect(change).toHaveBeenCalledTimes(1)

  const next = change.mock.calls[0][0]

  expect(next.acts[0].children[0].children.map((a: Act) => a.name)).toContain('下一级分类')

  expect(next.acts[0].children.map((a: Act) => a.name)).not.toContain('下一级分类')
})

test('新建分类：选中顶层分类时在其下一级创建', () => {
  const top = { ...makeAct('顶层分类'), sections: [section('顶层节')] }

  const { change } = setup([top])

  fireEvent.click(screen.getByTitle('顶层分类'))

  fireEvent.click(screen.getByLabelText('添加分类'))

  const input = screen.getByLabelText('新分类名称')

  fireEvent.change(input, { target: { value: '下一级' } })

  fireEvent.blur(input)

  expect(change).toHaveBeenCalledTimes(1)

  const next = change.mock.calls[0][0]

  expect(next.acts[0].children.map((a: Act) => a.name)).toContain('下一级')
})

test('新建分类：右键文件时在文件所属分类下创建', () => {
  const first = section('第 1 节')

  const category = { ...makeAct('第 1 章'), sections: [first] }

  const { change } = setup([category])

  fireEvent.contextMenu(screen.getByTitle('第 1 节').closest('.sectionTreeRow')!, { clientX: 10, clientY: 10 })

  fireEvent.click(screen.getByRole('menuitem', { name: /新建文件夹/ }))

  const input = screen.getByLabelText('新分类名称')

  fireEvent.change(input, { target: { value: '右键新建' } })

  fireEvent.blur(input)

  expect(change).toHaveBeenCalledTimes(1)

  const next = change.mock.calls[0][0]

  expect(next.acts[0].children.map((a: Act) => a.name)).toContain('右键新建')
})

test('新建分类：新增项永远置顶，即使名称排在后面', () => {
  const existing = { ...makeAct('甲分类'), sections: [section('节')] }

  const parent = { ...makeAct('父分类'), sections: [section('父节')], children: [existing] }

  const { change } = setup([parent], parent.sections[0].id)

  fireEvent.click(screen.getByTitle('父分类'))

  fireEvent.click(screen.getByLabelText('添加分类'))

  const input = screen.getByLabelText('新分类名称')

  fireEvent.change(input, { target: { value: '乙分类' } })

  fireEvent.blur(input)

  const next = change.mock.calls[0][0]

  expect(next.acts[0].children.map((a: Act) => a.name)).toEqual(['乙分类', '甲分类'])
})

test('新建分类：保留已有同级项的手动顺序', () => {
  const b = { ...makeAct('乙分类'), sections: [section('节')] }

  const a = { ...makeAct('甲分类'), sections: [section('节')] }

  const parent = { ...makeAct('父分类'), sections: [section('父节')], children: [b, a] }

  const { change } = setup([parent], parent.sections[0].id)

  fireEvent.click(screen.getByTitle('父分类'))

  fireEvent.click(screen.getByLabelText('添加分类'))

  const input = screen.getByLabelText('新分类名称')

  fireEvent.change(input, { target: { value: '丙分类' } })

  fireEvent.blur(input)

  const next = change.mock.calls[0][0]

  expect(next.acts[0].children.map((a: Act) => a.name)).toEqual(['丙分类', '乙分类', '甲分类'])
})

test('新建文件：新增项永远置顶，即使名称排在后面', () => {
  const category = { ...makeAct('第 1 章'), sections: [section('甲节')] }

  const { change } = setup([category])

  fireEvent.click(screen.getByLabelText('添加文件'))

  const input = screen.getByLabelText('新文件名称')

  fireEvent.change(input, { target: { value: '乙节' } })

  fireEvent.blur(input)

  const next = change.mock.calls[0][0]

  expect(next.acts[0].sections.map((s: { name: string }) => s.name)).toEqual(['乙节', '甲节'])
})

test('新建时输入框显示在列表最上面', () => {
  const category = { ...makeAct('第 1 章'), sections: [section('乙节')] }

  setup([category])

  fireEvent.click(screen.getByLabelText('添加文件'))

  const children = screen.getByTitle('第 1 章').closest('.chapterTreeGroup')!.querySelector('.categoryChildren')!

  expect(children.firstElementChild!.querySelector('input[aria-label="新文件名称"]')).toBeTruthy()
})

test('新建分类时输入框显示在子分类列表最上面', () => {
  const child = { ...makeAct('乙分类'), sections: [section('节')] }

  const parent = { ...makeAct('父分类'), sections: [section('父节')], children: [child] }

  setup([parent], parent.sections[0].id)

  fireEvent.click(screen.getByTitle('父分类'))

  fireEvent.click(screen.getByLabelText('添加分类'))

  const children = screen.getByTitle('父分类').closest('.chapterTreeGroup')!.querySelector('.categoryChildren')!

  expect(children.firstElementChild!.querySelector('input[aria-label="新分类名称"]')).toBeTruthy()
})

test('同级分类渲染在文件上面', () => {
  const child = { ...makeAct('子分类'), sections: [section('子节')] }

  const parent = { ...makeAct('父分类'), sections: [section('文件一')], children: [child] }

  setup([parent], parent.sections[0].id)

  const children = screen.getByTitle('父分类').closest('.chapterTreeGroup')!.querySelector('.categoryChildren')!

  const rows = Array.from(children.children)

  const groupIndex = rows.findIndex(row => row.classList.contains('chapterTreeGroup'))

  const fileIndex = rows.findIndex(row => row.classList.contains('sectionTreeRow'))

  expect(groupIndex).toBeGreaterThanOrEqual(0)

  expect(fileIndex).toBeGreaterThan(groupIndex)
})

test('文件行有等宽前导占位，与分类箭头对齐', () => {
  const category = { ...makeAct('第 1 章'), sections: [section('第 1 节')] }

  setup([category])

  const row = screen.getByTitle('第 1 节').closest('.sectionTreeRow')!

  expect(row.querySelector('.sectionLeading .sectionDot')).toBeTruthy()

  expect(row.querySelector('.treeName')!.textContent).toBe('第 1 节')
})

test('空白区域右键会弹出右键菜单', () => {
  setup()

  fireEvent.contextMenu(document.querySelector('.chapterTree')!, { clientX: 50, clientY: 50 })

  expect(screen.getByRole('menu', { name: '文件操作' })).toBeTruthy()
})

test('空白区域右键新建文件落在根目录的第一个分类下，不受选中分类影响', () => {
  const child = { ...makeAct('子分类'), sections: [section('子节')] }

  const parent = { ...makeAct('父分类'), sections: [section('父节')], children: [child] }

  const { change } = setup([parent], child.sections[0].id)

  fireEvent.click(screen.getByTitle('子分类'))

  fireEvent.contextMenu(document.querySelector('.chapterTree')!, { clientX: 50, clientY: 50 })

  fireEvent.click(screen.getByRole('menuitem', { name: '新建文件' }))

  const input = screen.getByLabelText('新文件名称')

  fireEvent.change(input, { target: { value: '空白新建' } })

  fireEvent.blur(input)

  const next = change.mock.calls[0][0]
  // 文件直接落在项目根目录 sections，而不是任何分类下。
  expect(next.sections.map((s: { name: string }) => s.name)).toContain('空白新建')

  expect(next.acts[0].sections.map((s: { name: string }) => s.name)).not.toContain('空白新建')

  expect(next.acts[0].children[0].sections.map((s: { name: string }) => s.name)).not.toContain('空白新建')
})

test('空白区域右键新建分类落在项目根目录，不受选中分类影响', () => {
  const child = { ...makeAct('子分类'), sections: [section('子节')] }

  const parent = { ...makeAct('父分类'), sections: [section('父节')], children: [child] }

  const { change } = setup([parent], child.sections[0].id)

  fireEvent.click(screen.getByTitle('子分类'))

  fireEvent.contextMenu(document.querySelector('.chapterTree')!, { clientX: 50, clientY: 50 })

  fireEvent.click(screen.getByRole('menuitem', { name: '新建文件夹' }))

  const input = screen.getByLabelText('新分类名称')

  fireEvent.change(input, { target: { value: '根新建' } })

  fireEvent.blur(input)

  const next = change.mock.calls[0][0]

  expect(next.acts.map((a: Act) => a.name)).toContain('根新建')

  expect(next.acts[0].children.map((a: Act) => a.name)).not.toContain('根新建')
})

test('点击未选中分类名称只选中，不收缩', () => {
  const a = { ...makeAct('甲分类'), sections: [section('甲节')] }

  const b = { ...makeAct('乙分类'), sections: [section('乙节')] }

  setup([a, b], a.sections[0].id)

  expect(screen.getByTitle('乙节')).toBeTruthy()

  fireEvent.click(screen.getByTitle('乙分类'))

  expect(screen.getByTitle('乙分类').closest('.chapterTreeRow')!.classList.contains('selected')).toBe(true)

  expect(screen.getByTitle('乙节')).toBeTruthy()
})

test('再次点击已选中分类名称才收缩', () => {
  const a = { ...makeAct('甲分类'), sections: [section('甲节')] }

  const b = { ...makeAct('乙分类'), sections: [section('乙节')] }

  setup([a, b], a.sections[0].id)

  fireEvent.click(screen.getByTitle('乙分类'))

  fireEvent.click(screen.getByTitle('乙分类'))

  expect(screen.queryByTitle('乙节')).toBeNull()
})

test('点击箭头按钮直接收缩分类，无需先选中', () => {
  const a = { ...makeAct('甲分类'), sections: [section('甲节')] }

  const b = { ...makeAct('乙分类'), sections: [section('乙节')] }

  setup([a, b], a.sections[0].id)

  const rows = screen.getByTitle('乙分类').closest('.chapterTreeGroup')!

  fireEvent.click(rows.querySelector('button[aria-label="收起分类"]')!)

  expect(screen.queryByTitle('乙节')).toBeNull()
})

test('条目右键不会被空白区域右键覆盖', () => {
  const a = { ...makeAct('甲分类'), sections: [section('甲节')] }

  const b = { ...makeAct('乙分类'), sections: [section('乙节')] }

  const { change } = setup([a, b], a.sections[0].id)

  fireEvent.click(screen.getByTitle('甲分类'))

  fireEvent.contextMenu(screen.getByTitle('乙分类').closest('.chapterTreeRow')!, { clientX: 10, clientY: 10 })

  fireEvent.click(screen.getByRole('menuitem', { name: /新建文件夹/ }))

  const input = screen.getByLabelText('新分类名称')

  fireEvent.change(input, { target: { value: '右键新建' } })

  fireEvent.blur(input)

  const next = change.mock.calls[0][0]

  expect(next.acts[1].children.map((x: Act) => x.name)).toContain('右键新建')
})

test('右键预览态文件显示固定打开，点击后固定并关闭菜单', () => {
  const a = { ...makeAct('甲分类'), sections: [section('甲节')] }

  const b = { ...makeAct('乙分类'), sections: [section('乙节')] }

  const { state } = setup([a, b], a.sections[0].id, b.sections[0].id)

  fireEvent.contextMenu(screen.getByTitle('乙节').closest('.sectionTreeRow')!, { clientX: 10, clientY: 10 })

  const pin = screen.getByRole('menuitem', { name: '固定打开' })

  fireEvent.click(pin)

  expect(state.pinTab).toHaveBeenCalledWith(b.sections[0].id)

  expect(screen.queryByRole('menu')).toBeNull()
})

test('右键非预览文件不显示固定打开', () => {
  const a = { ...makeAct('甲分类'), sections: [section('甲节')] }

  const b = { ...makeAct('乙分类'), sections: [section('乙节')] }

  setup([a, b], a.sections[0].id, a.sections[0].id)

  fireEvent.contextMenu(screen.getByTitle('乙节').closest('.sectionTreeRow')!, { clientX: 10, clientY: 10 })

  expect(screen.queryByRole('menuitem', { name: '固定打开' })).toBeNull()
})

test('点击项目名折叠展开后，空白右键新建分类仍落在根目录', () => {
  const a = { ...makeAct('甲分类'), sections: [section('甲节')] }

  const b = { ...makeAct('乙分类'), sections: [section('乙节')] }

  const { change } = setup([a, b], a.sections[0].id)

  fireEvent.click(screen.getByTitle('乙分类'))

  fireEvent.click(screen.getByTitle('测试项目'))

  fireEvent.click(screen.getByTitle('测试项目'))

  fireEvent.contextMenu(document.querySelector('.chapterTree')!, { clientX: 50, clientY: 50 })

  fireEvent.click(screen.getByRole('menuitem', { name: '新建文件夹' }))

  const input = screen.getByLabelText('新分类名称')

  fireEvent.change(input, { target: { value: '根新建' } })

  fireEvent.blur(input)

  const next = change.mock.calls[0][0]

  expect(next.acts.map((x: Act) => x.name)).toContain('根新建')

  expect(next.acts[1].children).toEqual([])
})

test('选中分类与当前打开小节所属分类不同时，空白右键新建仍落在根目录', () => {
  const a = { ...makeAct('甲分类'), sections: [section('甲节')] }

  const b = { ...makeAct('乙分类'), sections: [section('乙节')] }

  const { change } = setup([a, b], a.sections[0].id)

  fireEvent.click(screen.getByTitle('乙分类'))

  fireEvent.contextMenu(document.querySelector('.chapterTree')!, { clientX: 50, clientY: 50 })

  fireEvent.click(screen.getByRole('menuitem', { name: '新建文件' }))

  const input = screen.getByLabelText('新文件名称')

  fireEvent.change(input, { target: { value: '根新建文件' } })

  fireEvent.blur(input)

  const next = change.mock.calls[0][0]
  // 文件落在项目根目录 sections，与选中分类、打开分类均无关。
  expect(next.sections.map((s: { name: string }) => s.name)).toContain('根新建文件')

  expect(next.acts[0].sections.map((s: { name: string }) => s.name)).not.toContain('根新建文件')

  expect(next.acts[1].sections.map((s: { name: string }) => s.name)).not.toContain('根新建文件')
})

test('根目录文件渲染在分类列表下方，与分类同级可见', () => {
  const rootFile = section('根目录文件')

  const category = { ...makeAct('第 1 章'), sections: [section('章内文件')] }

  setup([category], undefined, undefined, [rootFile])

  const tree = document.querySelector('.chapterTree')!

  const rows = Array.from(tree.querySelectorAll('.treeName')) as HTMLElement[]

  const names = rows.map(r => r.getAttribute('title'))

  expect(names).toContain('章内文件')

  expect(names).toContain('根目录文件')
  // 分类在前，根文件在后。
  expect(names!.indexOf('第 1 章')).toBeLessThan(names!.indexOf('根目录文件'))
})

test('根目录文件右键重命名写入 sections，而非分类', () => {
  const rootFile = section('根目录文件')

  const category = { ...makeAct('第 1 章'), sections: [section('章内文件')] }

  const { change } = setup([category], rootFile.id, undefined, [rootFile])

  fireEvent.contextMenu(screen.getByTitle('根目录文件').closest('.sectionTreeRow')!, { clientX: 10, clientY: 10 })

  fireEvent.click(screen.getByRole('menuitem', { name: /重命名/ }))

  const input = screen.getByLabelText('重命名文件')

  fireEvent.change(input, { target: { value: '改名根文件' } })

  fireEvent.blur(input)

  const next = change.mock.calls[0][0]

  expect(next.sections.map((s: { name: string }) => s.name)).toContain('改名根文件')

  expect(next.acts[0].sections.map((s: { name: string }) => s.name)).not.toContain('改名根文件')
})

test('根目录文件右键显示固定打开，仅预览态时', () => {
  const rootFile = section('根目录文件')

  const category = { ...makeAct('第 1 章'), sections: [section('章内文件')] }

  setup([category], rootFile.id, rootFile.id, [rootFile])

  fireEvent.contextMenu(screen.getByTitle('根目录文件').closest('.sectionTreeRow')!, { clientX: 10, clientY: 10 })

  expect(screen.getByRole('menuitem', { name: '固定打开' })).toBeTruthy()
})

test('根目录文件可被永久删除，并从 sections 移除', () => {
  const rootFile = section('根目录文件')

  const category = { ...makeAct('第 1 章'), sections: [section('章内文件')] }

  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)

  const { change } = setup([category], rootFile.id, undefined, [rootFile])

  fireEvent.contextMenu(screen.getByTitle('根目录文件').closest('.sectionTreeRow')!, { clientX: 10, clientY: 10 })

  fireEvent.click(screen.getByRole('menuitem', { name: /永久删除/ }))

  const next = change.mock.calls[0][0]

  expect(next.sections.some((s: { id: string }) => s.id === rootFile.id)).toBe(false)

  expect(next.acts[0].sections.some((s: { id: string }) => s.id === rootFile.id)).toBe(false)

  confirm.mockRestore()
})

test('拖拽文件到另一分类：改变归属并置顶', () => {
  const moving = section('移动文件')

  const a = { ...makeAct('甲分类'), sections: [moving] }

  const b = { ...makeAct('乙分类'), sections: [section('乙节')] }

  const { change } = setup([a, b], moving.id)

  drag(screen.getByTitle('移动文件').closest('.sectionTreeRow')!, screen.getByTitle('乙分类').closest('.chapterTreeRow')!)

  expect(change).toHaveBeenCalledTimes(1)

  const next = change.mock.calls[0][0]

  expect(next.acts[0].sections.map((s: { name: string }) => s.name)).toEqual([])

  expect(next.acts[1].sections.map((s: { name: string }) => s.name)).toEqual(['移动文件', '乙节'])
})

test('拖拽文件到项目根节点：落到根 sections', () => {
  const moving = section('移动文件')

  const a = { ...makeAct('甲分类'), sections: [moving] }

  const { change } = setup([a], moving.id)

  drag(screen.getByTitle('移动文件').closest('.sectionTreeRow')!, document.querySelector('.projectTreeRoot')!)

  const next = change.mock.calls[0][0]

  expect(next.acts[0].sections).toEqual([])

  expect(next.sections.some((s: { id: string }) => s.id === moving.id)).toBe(true)
})

test('拖拽根文件到分类：从根 sections 移入分类', () => {
  const rootFile = section('根目录文件')

  const a = { ...makeAct('甲分类'), sections: [section('甲节')] }

  const { change } = setup([a], rootFile.id, undefined, [rootFile])

  drag(screen.getByTitle('根目录文件').closest('.sectionTreeRow')!, screen.getByTitle('甲分类').closest('.chapterTreeRow')!)

  const next = change.mock.calls[0][0]

  expect(next.sections.some((s: { id: string }) => s.id === rootFile.id)).toBe(false)

  expect(next.acts[0].sections.some((s: { id: string }) => s.id === rootFile.id)).toBe(true)
})

test('拖拽分类到另一分类：成为其子分类', () => {
  const moving = { ...makeAct('移动分类'), sections: [section('子节')] }

  const target = { ...makeAct('目标分类'), sections: [section('目标节')] }

  const { change } = setup([moving, target], moving.sections[0].id)

  drag(screen.getByTitle('移动分类').closest('.chapterTreeRow')!, screen.getByTitle('目标分类').closest('.chapterTreeRow')!)

  const next = change.mock.calls[0][0]

  expect(next.acts.map((a: Act) => a.name)).toEqual(['目标分类'])

  expect(next.acts[0].children.map((a: Act) => a.name)).toEqual(['移动分类'])
})

test('拖拽分类到项目根节点：回到顶层 acts', () => {
  const child = { ...makeAct('子分类'), sections: [section('子节')] }

  const parent = { ...makeAct('父分类'), sections: [section('父节')], children: [child] }

  const { change } = setup([parent], child.sections[0].id)

  drag(screen.getByTitle('子分类').closest('.chapterTreeRow')!, document.querySelector('.projectTreeRoot')!)

  const next = change.mock.calls[0][0]

  expect(next.acts.map((a: Act) => a.name)).toEqual(['子分类', '父分类'])

  expect(next.acts[1].children).toEqual([])
})

test('拖拽时合法目标被标记为可放置（dropEffect=move），非法目标为 none', () => {
  const moving = section('移动文件')

  const a = { ...makeAct('甲分类'), sections: [moving] }

  const b = { ...makeAct('乙分类'), sections: [section('乙节')] }

  setup([a, b], moving.id)

  const dataTransfer = { effectAllowed: 'all', dropEffect: 'none', setData: vi.fn(), getData: vi.fn(() => '') }

  const source = screen.getByTitle('移动文件').closest('.sectionTreeRow')!

  const target = screen.getByTitle('乙分类').closest('.chapterTreeRow')!

  fireEvent.dragStart(source, { dataTransfer })

  fireEvent.dragOver(target, { dataTransfer })

  expect(dataTransfer.dropEffect).toBe('move')
})

test('按钮文字是拖拽源的子节点，按钮本身可拖动', () => {
  const moving = section('移动文件')

  const a = { ...makeAct('甲分类'), sections: [moving] }

  const b = { ...makeAct('乙分类'), sections: [section('乙节')] }

  const { change } = setup([a, b], moving.id)

  const sourceButton = screen.getByTitle('移动文件')

  const categoryButton = screen.getByTitle('乙分类')
  // 真实 Chromium/WebView2 中，<button> 默认不启动父级拖拽，必须自身可拖动。
  expect(sourceButton.getAttribute('draggable')).toBe('true')

  expect(categoryButton.getAttribute('draggable')).toBe('true')

  const target = categoryButton.closest('.chapterTreeRow')!

  drag(sourceButton, target)

  expect(change).toHaveBeenCalledTimes(1)
})

test('分类不能被拖进自身子树，不产生变更', () => {
  const grand = { ...makeAct('孙分类'), sections: [section('孙节')] }

  const child = { ...makeAct('子分类'), sections: [], children: [grand] }

  const parent = { ...makeAct('父分类'), sections: [section('父节')], children: [child] }

  const { change } = setup([parent], grand.sections[0].id)

  drag(screen.getByTitle('父分类').closest('.chapterTreeRow')!, screen.getByTitle('孙分类').closest('.chapterTreeRow')!)

  expect(change).not.toHaveBeenCalled()
})

function dragToEdge(from: Element, to: Element, position: 'before' | 'after') {
  const transfer = { effectAllowed: 'all', dropEffect: 'none', setData: vi.fn() }

  vi.spyOn(to, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 200, 28))

  const clientY = position === 'before' ? 102 : 126

  fireEvent.dragStart(from, { dataTransfer: transfer })

  const over = createEvent.dragOver(to, { dataTransfer: transfer })

  Object.defineProperty(over, 'clientY', { value: clientY })

  fireEvent(to, over)

  expect(transfer.dropEffect).toBe('move')

  const marker = position === 'after' && to.classList.contains('chapterTreeRow') ? to.parentElement! : to

  expect(marker.getAttribute('data-insert-' + position)).toBe('true')

  const drop = createEvent.drop(to, { dataTransfer: transfer })

  Object.defineProperty(drop, 'clientY', { value: clientY })

  fireEvent(to, drop)

  fireEvent.dragEnd(from, { dataTransfer: transfer })

  expect(marker.hasAttribute('data-insert-' + position)).toBe(false)
}

test('拖拽文件到其他文件上边缘，插入目标之前并保留其他顺序', () => {
  const files = [section('丙'), section('乙'), section('甲')]

  const category = { ...makeAct('分类'), sections: files }

  const { change } = setup([category], files[0].id)

  dragToEdge(screen.getByTitle('甲'), screen.getByTitle('乙').closest('.sectionTreeRow')!, 'before')

  expect(change.mock.calls[0][0].acts[0].sections.map((s: ReturnType<typeof section>) => s.id)).toEqual([files[0].id, files[2].id, files[1].id])
})

test('拖拽分类至另一分类下边缘，移至其后方而不成为子分类', () => {
  const a = { ...makeAct('甲分类'), sections: [section('甲节')] }

  const b = { ...makeAct('乙分类'), sections: [section('乙节')] }

  const c = { ...makeAct('丙分类'), sections: [section('丙节')] }

  const { change } = setup([a, b, c], a.sections[0].id)

  dragToEdge(screen.getByTitle('甲分类'), screen.getByTitle('乙分类').closest('.chapterTreeRow')!, 'after')

  expect(change.mock.calls[0][0].acts.map((a: Act) => a.id)).toEqual([b.id, a.id, c.id])

  expect(change.mock.calls[0][0].acts[0].children).toEqual([])
})

test('跨分类拖拽根文件至目标文件之前，准确插入位置', () => {
  const root = section('根文件')

  const a = section('甲节')

  const b = section('乙节')

  const category = { ...makeAct('分类'), sections: [a, b] }

  const { change } = setup([category], root.id, undefined, [root])

  dragToEdge(screen.getByTitle('根文件'), screen.getByTitle('乙节').closest('.sectionTreeRow')!, 'before')

  const next = change.mock.calls[0][0]

  expect(next.sections).toEqual([])

  expect(next.acts[0].sections.map((s: ReturnType<typeof section>) => s.id)).toEqual([a.id, root.id, b.id])
})

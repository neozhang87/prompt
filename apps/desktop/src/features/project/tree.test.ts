import { expect, test } from 'vitest'

import type { Project } from '@studio/ipc-client'

import { ROOT_ID, section, act, allEntries, initialize, sectionTitles, patchSection, moveEntry, siblingEntries, cloneCategory } from './tree'

function project(): Project {
  const root = section('根目录文件')

  const inner = section('章内文件')

  return {
    id: 'p',
    name: '项目',
    revision: 1,
    zh: '',
    en: '',
    assets: [],
    active: root.id,
    acts: [{ id: 'c', name: '第 1 章', sections: [inner], children: [] }],
    sections: [root],
  }
}

test('allEntries 同时遍历根小节与分类小节', () => {
  const entries = allEntries(project())

  expect(entries.map(e => e.section.name)).toEqual(['根目录文件', '章内文件'])

  expect(entries[0].act.id).toBe(ROOT_ID)

  expect(entries[1].act.id).toBe('c')
})

test('initialize 保留根小节并识别其为激活小节', () => {
  const p = project()

  const book = initialize(p)

  expect(book.sections.map(s => s.name)).toEqual(['根目录文件'])

  expect(book.active).toBe(p.sections![0].id)
})

test('sectionTitles 包含根小节且排在分类小节之前', () => {
  const titles = sectionTitles(project())

  expect(titles.map(t => t[1])).toEqual(['根目录文件', '第 1 章 / 章内文件'])
})

test('patchSection 对 ROOT_ID 更新根小节，对分类 id 更新分类小节', () => {
  const p = project()

  const rootId = p.sections![0].id

  const renamed = { ...p.sections![0], name: '改名根' }

  const next = patchSection(p, ROOT_ID, renamed)

  expect(next.sections![0].name).toBe('改名根')

  expect(next.acts![0].sections[0].name).toBe('章内文件')

  const innerRenamed = { ...p.acts![0].sections[0], name: '改名章内' }

  const next2 = patchSection(p, 'c', innerRenamed)

  expect(next2.acts![0].sections[0].name).toBe('改名章内')

  expect(next2.sections![0].name).toBe('根目录文件')

  expect(rootId).toBe(p.sections![0].id)
})

test('moveEntry 把文件从分类移到另一分类，置顶且保留其余顺序', () => {
  const p = project()

  const moving = section('移动文件')

  const other = section('其他文件')

  const source = { ...p.acts![0], sections: [moving, other] }

  const target = { ...act('目标分类'), sections: [section('乙')], children: [] }

  const withTarget: Project = { ...p, acts: [source, target] }

  const next = moveEntry(withTarget, { kind: 'section', id: moving.id, from: source.id }, target.id)

  expect(next.acts![0].sections.map(s => s.name)).toEqual(['其他文件'])

  expect(next.acts![1].sections.map(s => s.name)).toEqual(['移动文件', '乙'])
})

test('moveEntry 把文件移到项目根目录 sections', () => {
  const p = project()

  const inner = p.acts![0].sections[0]

  const next = moveEntry(p, { kind: 'section', id: inner.id, from: 'c' }, ROOT_ID)

  expect(next.acts![0].sections).toEqual([])

  expect(next.sections!.map(s => s.name)).toEqual(['章内文件', '根目录文件'])

  expect(next.sections!.some(s => s.id === inner.id)).toBe(true)
})

test('moveEntry 把根文件移入分类', () => {
  const p = project()

  const root = p.sections![0]

  const next = moveEntry(p, { kind: 'section', id: root.id, from: ROOT_ID }, 'c')

  expect(next.sections).toEqual([])

  expect(next.acts![0].sections.some(s => s.id === root.id)).toBe(true)
})

test('moveEntry 把分类移入另一分类的 children', () => {
  const p = project()

  const target = act('目标分类')

  const withTarget: Project = { ...p, acts: [p.acts![0], target] }

  const next = moveEntry(withTarget, { kind: 'category', id: 'c' }, target.id)

  expect(next.acts!.map(a => a.id)).toEqual([target.id])

  expect(next.acts![0].children!.map(a => a.id)).toEqual(['c'])
})

test('moveEntry 把分类移到项目根目录 acts 顶层', () => {
  const p = project()

  const parent = act('父分类')

  const child = { ...act('子分类'), sections: [section('子节')] }

  const withChild: Project = { ...p, acts: [{ ...parent, children: [child] }] }

  const next = moveEntry(withChild, { kind: 'category', id: child.id }, ROOT_ID)

  expect(next.acts!.map(a => a.name)).toEqual(['子分类', '父分类'])

  expect(next.acts![1].children).toEqual([])
})

test('moveEntry 拒绝把分类拖进自身或自身后代', () => {
  const p = project()

  const child = act('子分类')

  const grand = { ...act('孙分类'), sections: [section('节')] }

  const tree: Project = { ...p, acts: [{ ...child, children: [grand] }] }

  expect(moveEntry(tree, { kind: 'category', id: child.id }, child.id)).toBe(tree)

  expect(moveEntry(tree, { kind: 'category', id: child.id }, grand.id)).toBe(tree)
})

test('moveEntry 对不存在的来源或目标保持原项目不变', () => {
  const p = project()

  expect(moveEntry(p, { kind: 'section', id: '不存在', from: 'c' }, ROOT_ID)).toBe(p)

  expect(moveEntry(p, { kind: 'section', id: p.acts![0].sections[0].id, from: 'c' }, '不存在')).toBe(p)

  expect(moveEntry(p, { kind: 'category', id: '不存在' }, ROOT_ID)).toBe(p)
})

test('moveEntry 同分类内移动视为置顶重排', () => {
  const p = project()

  const a = section('甲')

  const b = section('乙')

  const withTwo: Project = { ...p, acts: [{ ...p.acts![0], sections: [a, b] }] }

  const next = moveEntry(withTwo, { kind: 'section', id: b.id, from: 'c' }, 'c')

  expect(next.acts![0].sections.map(s => s.name)).toEqual(['乙', '甲'])
})

test('分类与文件可在根目录及嵌套目录混合排序并重新打开', () => {
  const p = project()

  const first = section('文件一')

  const last = section('文件二')

  const group = act('子分类')

  const parent = { ...p.acts![0], sections: [first, last], children: [group] }

  const source = { ...p, acts: [parent] }

  const nested = moveEntry(source, { kind: 'category', id: group.id }, parent.id, { id: first.id, position: 'after' })

  expect(siblingEntries(nested, parent.id).map(entry => entry.item.id)).toEqual([first.id, group.id, last.id])

  const moved = moveEntry(nested, { kind: 'section', id: p.sections![0].id, from: ROOT_ID }, parent.id, { id: group.id, position: 'before' })

  expect(siblingEntries(moved, parent.id).map(entry => entry.item.id)).toEqual([first.id, p.sections![0].id, group.id, last.id])

  const restored = initialize(JSON.parse(JSON.stringify(moved)))

  expect(siblingEntries(restored, parent.id).map(entry => entry.item.id)).toEqual([first.id, p.sections![0].id, group.id, last.id])

  const copy = cloneCategory(restored.acts[0])

  expect(copy.entry_order).toEqual([copy.sections[0].id, copy.sections[1].id, copy.children![0].id, copy.sections[2].id])

  const rootOrder = moveEntry(p, { kind: 'category', id: parent.id }, ROOT_ID, { id: p.sections![0].id, position: 'after' })

  expect(siblingEntries(rootOrder, ROOT_ID).map(entry => entry.item.id)).toEqual([p.sections![0].id, parent.id])
})

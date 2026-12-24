import type { Act, Project, Section } from '@studio/ipc-client'

import { normalizeCharacterPrompts } from './characterPrompts'

export function section(name = '第 1 节'): Section {
  return {
    id: crypto.randomUUID(),
    name,
    scene: '',
    prompt: '',
    references: [],
    source: 'scene',
    profile: 'h3',
    seconds: '8',
    expand: false,
    result: null,
    partial: null,
  }
}

export function act(name = '新分类'): Act {
  return { id: crypto.randomUUID(), name, sections: [], children: [] }
}

export const ROOT_ID = '__project_root__'
// 项目根目录的虚拟分类：仅用于前端统一遍历与选中，不参与 acts 的持久化。
export function rootAct(project: Project): Act {
  return { id: ROOT_ID, name: project.name, overview: project.overview, scene: project.scene, sections: project.sections ?? [], children: [] }
}

export function categories(acts: Act[]): Act[] {
  return acts.flatMap(a => [a, ...categories(a.children ?? [])])
}

export function categoryIds(a: Act): string[] {
  return [a.id, ...(a.children ?? []).flatMap(categoryIds)]
}

export function entries(acts: Act[]): { act: Act; section: Section }[] {
  return acts.flatMap(a => [...a.sections.map(section => ({ act: a, section })), ...entries(a.children ?? [])])
}
// 遍历项目全部小节：根小节（挂在虚拟根分类下）+ 各分类树内小节。
export function allEntries(project: Project): { act: Act; section: Section }[] {
  return [...(project.sections ?? []).map(section => ({ act: rootAct(project), section })), ...entries(project.acts ?? [])]
}

export function findCategory(acts: Act[], id: string): Act | undefined {
  if (id === ROOT_ID) return undefined

  return acts.find(a => a.id === id) ?? acts.map(a => findCategory(a.children ?? [], id)).find(Boolean)
}
// 按小节所属分类更新：ROOT_ID 写入项目根 sections，其余更新分类树。
export function patchSection<T extends Project>(project: T, actId: string, section: Section): T {
  if (actId === ROOT_ID) return { ...project, sections: (project.sections ?? []).map(s => (s.id === section.id ? section : s)) } as T

  return { ...project, acts: mapCategory(project.acts ?? [], actId, a => ({ ...a, sections: a.sections.map(s => (s.id === section.id ? section : s)) })) } as T
}
// 替换某个分类（含虚拟根）下的小节列表。
export function replaceSectionList(project: Project, actId: string, sections: Section[]): Project {
  if (actId === ROOT_ID) return { ...project, sections }

  return { ...project, acts: mapCategory(project.acts ?? [], actId, a => ({ ...a, sections })) }
}

export function mapCategory(acts: Act[], id: string, update: (a: Act) => Act): Act[] {
  return acts.map(a => (a.id === id ? update(a) : { ...a, children: mapCategory(a.children ?? [], id, update) }))
}

export function removeCategory(acts: Act[], id: string): Act[] {
  return acts.filter(a => a.id !== id).map(a => ({ ...a, children: removeCategory(a.children ?? [], id) }))
}

export function cloneSection(item: Section, name = item.name + ' 副本'): Section {
  return { ...structuredClone(item), id: crypto.randomUUID(), name }
}
// 拖拽来源：分类整体，或某个分类下的文件（from 为来源分类 id，可能为 ROOT_ID）。
export type DragSource = { kind: 'category'; id: string } | { kind: 'section'; id: string; from: string }
// 改变归属：把来源移动到目标分类下（ROOT_ID 表示项目根目录）。目标无效或会把分类拖进自身子树时返回原项目。
export type EntryAnchor = { id: string; position: 'before' | 'after' }

export type TreeEntry = { kind: 'category'; item: Act } | { kind: 'section'; item: Section }

// 旧项目没有顺序表，沿用分类在前的顺序。已有顺序表时，新条目放在前面，跳过已删除或重复的编号。
export function orderedEntries(children: Act[], sections: Section[], order?: string[] | null): TreeEntry[] {
  const entries: TreeEntry[] = [...children.map(item => ({ kind: 'category' as const, item })), ...sections.map(item => ({ kind: 'section' as const, item }))]

  if (!order?.length) return entries

  const byId = new Map(entries.map(entry => [entry.item.id, entry]))

  const ordered: TreeEntry[] = []

  for (const id of order) {
    const entry = byId.get(id)

    if (entry) {
      ordered.push(entry)

      byId.delete(id)
    }
  }

  return [...byId.values(), ...ordered]
}

export function siblingEntries(project: Project, parentId: string): TreeEntry[] {
  if (parentId === ROOT_ID) return orderedEntries(project.acts ?? [], project.sections ?? [], project.entry_order)

  const parent = findCategory(project.acts ?? [], parentId)

  return parent ? orderedEntries(parent.children ?? [], parent.sections, parent.entry_order) : []
}

function entryLists(entries: TreeEntry[]) {
  return {
    children: entries.flatMap(entry => (entry.kind === 'category' ? [entry.item] : [])),
    sections: entries.flatMap(entry => (entry.kind === 'section' ? [entry.item] : [])),
    entry_order: entries.map(entry => entry.item.id),
  }
}

function replaceSiblings<T extends Project>(project: T, parentId: string, entries: TreeEntry[]): T {
  const lists = entryLists(entries)

  if (parentId === ROOT_ID) return { ...project, acts: lists.children, sections: lists.sections, entry_order: lists.entry_order }

  return { ...project, acts: mapCategory(project.acts ?? [], parentId, parent => ({ ...parent, ...lists })) }
}

// 新建、删除和粘贴也会改变同级条目，每次保存结构变更前都要补齐各层顺序。
export function normalizeEntryOrder<T extends Project>(project: T): T {
  function normalize(parent: Act): Act {
    return { ...parent, ...entryLists(orderedEntries((parent.children ?? []).map(normalize), parent.sections, parent.entry_order)) }
  }

  const entries = orderedEntries((project.acts ?? []).map(normalize), project.sections ?? [], project.entry_order)

  const lists = entryLists(entries)

  return { ...project, acts: lists.children, sections: lists.sections, entry_order: lists.entry_order }
}

export function moveEntry<T extends Project>(project: T, source: DragSource, target: string, anchor?: EntryAnchor): T {
  const acts = project.acts ?? []

  if (anchor?.id === source.id || (target !== ROOT_ID && !findCategory(acts, target))) return project

  let parentId: string

  if (source.kind === 'category') {
    const item = findCategory(acts, source.id)

    if (!item || categoryIds(item).includes(target)) return project

    parentId = categories(acts).find(parent => parent.children?.some(child => child.id === source.id))?.id ?? ROOT_ID
  } else parentId = source.from

  const sourceEntries = siblingEntries(project, parentId)

  const entry = sourceEntries.find(entry => entry.kind === source.kind && entry.item.id === source.id)

  if (!entry) return project

  const targetEntries = siblingEntries(project, target)

  if (anchor && !targetEntries.some(entry => entry.item.id === anchor.id)) return project

  const removed = replaceSiblings(
    project,
    parentId,
    sourceEntries.filter(entry => entry.item.id !== source.id),
  )

  const siblings = siblingEntries(removed, target)

  const index = anchor ? siblings.findIndex(entry => entry.item.id === anchor.id) + (anchor.position === 'after' ? 1 : 0) : 0

  return replaceSiblings(removed, target, [...siblings.slice(0, index), entry, ...siblings.slice(index)])
}

export function cloneCategory(item: Act, top = true): Act {
  const entries = orderedEntries(item.children ?? [], item.sections, item.entry_order).map(entry =>
    entry.kind === 'category'
      ? { kind: 'category' as const, item: cloneCategory(entry.item, false) }
      : { kind: 'section' as const, item: cloneSection(entry.item, entry.item.name) },
  )

  return { ...item, ...entryLists(entries), id: crypto.randomUUID(), name: top ? item.name + ' 副本' : item.name }
}

export function normalizeCategory(a: Act, legacy: string[]): Act {
  return {
    ...a,
    sections: a.sections.map(s => ({ ...s, references: s.references ?? legacy })),
    children: (a.children ?? []).map(child => normalizeCategory(child, legacy)),
  }
}

export function initialize(p: Project) {
  const legacy = p.assets.filter(a => a.selected).map(a => a.file)

  let acts = p.acts?.length ? p.acts.map(a => normalizeCategory(a, legacy)) : [{ ...act('第 1 章'), sections: [section()] }]

  const sections = (p.sections ?? []).map(s => ({ ...s, references: s.references ?? legacy }))

  const activeId = p.active ?? ''

  let all = allEntries({ ...p, acts, sections })

  if (!all.length) {
    acts = [{ ...acts[0], sections: [section()] }, ...acts.slice(1)]

    all = allEntries({ ...p, acts, sections })
  }

  const active = all.some(item => item.section.id === activeId) ? activeId : all[0].section.id

  return withSelection(normalizeEntryOrder({ ...p, characters: (p.characters ?? []).map(normalizeCharacterPrompts), acts, sections, active }))
}

export function withSelection(p: Project & { acts: Act[]; sections: Section[]; active: string }) {
  const files = new Set(allEntries(p).find(item => item.section.id === p.active)?.section.references)

  return { ...p, assets: p.assets.map(a => ({ ...a, selected: files.has(a.file) })) }
}

export type Book = ReturnType<typeof initialize>

export function sectionTitles(project: Project): Array<[string, string]> {
  const root = (project.sections ?? []).map(s => [s.id, s.name] as [string, string])

  const walk = (acts: NonNullable<Project['acts']>, prefix = ''): Array<[string, string]> =>
    acts.flatMap(a => [
      ...a.sections.map(s => [s.id, [prefix, a.name, s.name].filter(Boolean).join(' / ')] as [string, string]),
      ...walk(a.children ?? [], [prefix, a.name].filter(Boolean).join(' / ')),
    ])

  return [...root, ...walk(project.acts ?? [])]
}

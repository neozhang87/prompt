/**
 * @file useBook.ts
 * @description 项目核心状态管理 Hook。
 *
 * 负责维护当前打开的项目（book）、章节/小节树、打开与预览页签、故事根节点与分类视图、
 * 角色与素材库（图片/视频/音频）的导入与保存，以及工作流模板和自定义规则的增删改。
 * 所有内容变更均通过 `useSaveQueue` 统一入队保存，并保证异步导入/刷新时不会串写到已切换的项目。
 */
import { useRef, useState } from 'react'

import {
  openProject,
  saveLocatedProject,
  importDroppedMedia,
  type Act,
  type Asset,
  type Character,
  type LocatedProject,
  type Project,
  type Section,
  type WorkflowRule,
} from '@studio/ipc-client'

import { resolveSettings } from '../workflow/globalSettings'

import {
  type Book,
  allEntries,
  findCategory,
  initialize,
  mapCategory,
  normalizeEntryOrder,
  patchSection,
  rootAct,
  ROOT_ID,
  section,
  withSelection,
} from './tree'
import { useSaveQueue } from './useSaveQueue'

/** 页签状态：open 为已打开的小节 ID 列表，preview 为当前临时预览的小节 ID（类似 VS Code 预览页签） */
type TabState = { open: string[]; preview?: string }

/**
 * 项目核心状态管理 Hook：
 * 统一管理当前打开的项目（book）、章节/小节树、页签切换、角色与素材库导入、
 * 工作流规则编辑，以及与自动保存队列（useSaveQueue）的同步。
 */
export function useBook() {
  const { book, latest, saving, failure, flush: flushQueue, reset, enqueue } = useSaveQueue()

  // 是否正在执行素材导入或库级保存（期间禁用冲突的编辑操作）
  const [importing, setImporting] = useState(false)

  const importTask = useRef<Promise<void> | null>(null)

  /** 刷新所有待保存内容：若当前有导入任务，先等待其结束再刷空保存队列 */
  function flush() {
    return importTask.current ? importTask.current.catch(() => {}).then(flushQueue) : flushQueue()
  }

  const [tabState, setTabState] = useState<TabState>({ open: [] })

  const tabRef = useRef<TabState>({ open: [] })

  // 与 state 同步提交，保证同一事件内连续切换能读到最新的页签状态。
  function commitTabs(next: TabState) {
    tabRef.current = next

    setTabState(next)
  }

  /** 根据最新项目树过滤失效页签，并确保当前 active 小节处于打开状态 */
  function syncTabs(next: Book, resetTabs = false) {
    const ids = new Set(allEntries(next).map(item => item.section.id))

    const cur = tabRef.current

    const open = (resetTabs ? [] : cur.open).filter(id => ids.has(id))

    const preview = resetTabs || !cur.preview || !ids.has(cur.preview) ? undefined : cur.preview

    if (!open.includes(next.active)) open.push(next.active)

    commitTabs({ open, preview })
  }

  // 当前选中的分类节点 ID（ROOT_ID 表示故事根节点）
  const [categoryId, setCategoryId] = useState<string>()
  // 故事根节点页签是否保持打开
  const [storyOpen, setStoryOpen] = useState(false)

  // 根据 categoryId 解析出当前正在编辑的分类对象或故事根节点
  const category = book && categoryId ? (categoryId === ROOT_ID ? rootAct(book) : findCategory(book.acts, categoryId)) : undefined

  // 临时创作模式（未打开任何磁盘项目）使用的内存小节
  const [temp, setTemp] = useState(() => section())

  // 当前活动小节所属的分类（Act）与小节对象（Section）
  const current = book ? allEntries(book).find(item => item.section.id === book.active)?.act : undefined

  const page = current?.sections.find(s => s.id === book?.active) ?? temp

  /** 打开或切换项目；传 undefined 表示退出到临时创作模式 */
  function open(p?: Project) {
    const next = p ? initialize(p) : undefined

    if (p?.id !== book?.id) {
      setCategoryId(undefined)

      setStoryOpen(false)
    }

    if (next) syncTabs(next, p?.id !== book?.id)
    else commitTabs({ open: [] })

    reset(next)
  }

  /** 导入外部媒体文件到项目资源库；不传 files 时打开系统文件选择器 */
  async function importResources(files?: File[]) {
    if (files && !files.length) return

    await saveLibrary(snapshot => (files ? importDroppedMedia(snapshot, files) : saveLocatedProject(snapshot, true)))
  }

  /** 保存故事资产（场景/道具等）；若同时传入本地 file 则先导入再回填元数据 */
  async function saveStoryAsset(asset: Asset, file?: File) {
    await saveLibrary(async snapshot => {
      if (file) {
        const imported = await importDroppedMedia(snapshot, [file])

        if (!imported) throw Error('未能导入图片')

        const next = imported[1]

        const added = next.assets.find(item => !snapshot.assets.some(old => old.file === item.file))

        if (!added) throw Error('未找到导入的图片')

        try {
          return await saveLocatedProject(
            {
              ...next,
              assets: next.assets.map(item =>
                item.file === added.file ? { ...item, name: asset.name, description: asset.description, story_kind: asset.story_kind } : item,
              ),
            },
            false,
          )
        } catch (error) {
          // 导入已提交时同步最新版本，允许用户重新选择图片完善用途。
          if (latest.current === snapshot) open(next)

          throw error
        }
      }

      if (!snapshot.assets.some(item => item.file === asset.file)) throw Error('图片已不存在')

      return saveLocatedProject(
        {
          ...snapshot,
          assets: snapshot.assets.map(item =>
            item.file === asset.file ? { ...item, name: asset.name, description: asset.description, story_kind: asset.story_kind } : item,
          ),
        },
        false,
      )
    })
  }

  /** 新增或更新角色；若传入本地图片 file 则一并导入并绑定到角色或指定形象 */
  async function saveCharacter(character: Character, file?: File, appearanceId?: string) {
    await saveLibrary(snapshot => {
      const characters = snapshot.characters ?? []

      const next = {
        ...snapshot,
        characters: characters.some(c => c.id === character.id) ? characters.map(c => (c.id === character.id ? character : c)) : [...characters, character],
      }

      return file
        ? appearanceId
          ? importDroppedMedia(next, [file], character.id, appearanceId)
          : importDroppedMedia(next, [file], character.id)
        : saveLocatedProject(next, false)
    })
  }

  /** 更新角色的文本字段（形象描述或中/英文提示词）并加入自动保存队列 */
  function updateCharacterText(id: string, field: 'description' | 'prompt_zh' | 'prompt_en', value: string) {
    const p = latest.current

    if (!p || importTask.current || !p.characters?.some(c => c.id === id)) return

    enqueue({ ...p, characters: p.characters.map(c => (c.id === id ? { ...c, [field]: value } : c)) }, 'full', true)
  }

  /** 更新指定角色的中/英文提示词 */
  function updateCharacterPrompt(id: string, language: 'zh' | 'en', prompt: string) {
    updateCharacterText(id, language === 'zh' ? 'prompt_zh' : 'prompt_en', prompt)
  }

  /** 更新指定角色的形象描述 */
  function updateCharacterDescription(id: string, description: string) {
    updateCharacterText(id, 'description', description)
  }

  /** 从项目中移除指定角色 */
  async function removeCharacter(id: string) {
    await saveLibrary(snapshot => saveLocatedProject({ ...snapshot, characters: (snapshot.characters ?? []).filter(c => c.id !== id) }, false))
  }

  // 先写完队列中的编辑，再用最新版本导入素材。返回时项目已切换就丢弃旧界面结果。
  async function saveLibrary(save: (snapshot: Book) => Promise<LocatedProject | null>) {
    if (importTask.current || !latest.current) throw Error('项目操作正在进行，请稍后重试')

    const id = latest.current.id

    setImporting(true)

    const task = (async () => {
      if (!(await flushQueue())) throw Error('请先完成项目保存')

      const snapshot = latest.current

      if (!snapshot || snapshot.id !== id) return

      const result = await save(snapshot)

      if (result && latest.current === snapshot) open(result[1])
    })()

    importTask.current = task

    try {
      await task
    } finally {
      importTask.current = null

      setImporting(false)
    }
  }

  /** 从磁盘重新读取当前项目（刷新前会先刷空未保存队列） */
  async function refresh() {
    if (!book || !(await flush())) return

    const before = latest.current

    const result = await openProject(book.id)

    if (result && latest.current === before) open(result[1])
  }

  /** 提交整棵项目树变更：自动规范排序、同步选中态与页签并入队保存 */
  function change(next: Book) {
    next = normalizeEntryOrder(next)

    if (next.active !== latest.current?.active) {
      next = withSelection(next)

      setCategoryId(undefined)
    }

    if (categoryId && categoryId !== ROOT_ID && !findCategory(next.acts, categoryId)) setCategoryId(undefined)

    syncTabs(next)

    enqueue(next)
  }

  /** 局部更新当前小节字段（正文、名称、引用或生成结果） */
  function patch(fields: Partial<Section>) {
    const p = latest.current

    if (!p) {
      setTemp(prev => ({ ...prev, ...fields }))

      return
    }
    // 异步生成结束后仍写入发起任务的小节。
    if (p.id !== book?.id) return

    const entry = allEntries(p).find(item => item.section.id === page.id)

    if (!entry) return
    // 编辑内容会把预览页签固定下来。
    const cur = tabRef.current

    if (cur.preview === page.id) commitTabs({ open: cur.open, preview: undefined })

    const updated = { ...entry.section, ...fields }

    const next = patchSection(p, entry.act.id, updated)

    if ('name' in fields || 'id' in fields || 'references' in fields) {
      change(next)

      return
    }

    enqueue(next, updated, !('result' in fields || 'partial' in fields))
  }

  /** 添加或移除当前小节对指定资源文件的引用 */
  function setResourceReference(file: string, selected: boolean) {
    const p = latest.current

    if (!p || importTask.current || !p.assets.some(asset => asset.file === file)) return

    const entry = allEntries(p).find(item => item.section.id === p.active)

    if (!entry) return

    const references = new Set(entry.section.references ?? [])

    if (references.has(file) === selected) return

    if (selected) references.add(file)
    else references.delete(file)

    change(withSelection(patchSection(p, entry.act.id, { ...entry.section, references: [...references] })))
  }

  // 故事与分类共用编辑器。切到分类或文件时保留故事页签，只有关闭故事或切换项目才移除。
  function openCategory(id: string) {
    const p = latest.current

    if (!p || (id !== ROOT_ID && !findCategory(p.acts, id))) return

    if (id === ROOT_ID) setStoryOpen(true)

    setCategoryId(id)
  }

  /** 更新故事根节点或指定分类节点的概览、大纲或节点类型 */
  function patchCategory(id: string, fields: Pick<Partial<Act>, 'overview' | 'scene' | 'node_kind'>) {
    const p = latest.current

    if (!p || importTask.current) return

    if (id === ROOT_ID) {
      const { overview, scene } = fields

      enqueue({ ...p, ...(overview !== undefined ? { overview } : {}), ...(scene !== undefined ? { scene } : {}) }, 'full', true)

      return
    }

    if (!findCategory(p.acts, id)) return

    enqueue({ ...p, acts: mapCategory(p.acts, id, act => ({ ...act, ...fields })) }, 'full', true)
  }

  /** 保存故事工作台纯剧情阶段（如阶段 1A/1B）的独立结构化元数据，并同步干净的纯文本 overview */
  function patchStoryStage(story_stage: string, overview?: string) {
    const p = latest.current

    if (!p || importTask.current) return

    enqueue({ ...p, story_stage, ...(overview !== undefined ? { overview } : {}) }, 'full', true)
  }

  /** 切换项目工作流模板，并按新模板重新解析全局设定默认值 */
  function patchTemplate(workflow_template: string) {
    const p = latest.current

    if (p && !importTask.current) enqueue({ ...p, workflow_template, global_settings: resolveSettings(p, workflow_template) }, 'full', true)
  }

  // 规则编辑与正文使用同一 revision 和自动保存队列。
  function saveWorkflowRule(rule: WorkflowRule) {
    const p = latest.current

    if (!p || importTask.current) return

    const rules = p.workflow_rules ?? []

    const workflow_rules = rules.some(item => item.id === rule.id) ? rules.map(item => (item.id === rule.id ? rule : item)) : [...rules, rule]

    enqueue({ ...p, workflow_rules }, 'full', true)
  }

  /** 删除指定 ID 的自定义工作流规则 */
  function removeWorkflowRule(id: string) {
    const p = latest.current

    if (p && !importTask.current) enqueue({ ...p, workflow_rules: (p.workflow_rules ?? []).filter(rule => rule.id !== id) }, 'full', true)
  }

  /** 从分类/故事视图返回到最近打开的小节页签 */
  function returnToSection() {
    const open = tabRef.current.open

    if (open.length && !open.includes(latest.current?.active ?? '')) activate(open[open.length - 1])
    else setCategoryId(undefined)
  }

  /** 关闭故事根节点页签 */
  function closeStory() {
    setStoryOpen(false)

    if (categoryId === ROOT_ID) returnToSection()
  }

  /** 关闭当前分类或故事视图 */
  function closeCategory() {
    if (categoryId === ROOT_ID) {
      closeStory()

      return
    }

    if (!tabRef.current.open.length && storyOpen) setCategoryId(ROOT_ID)
    else returnToSection()
  }

  // 双击固定小节，单击新小节可替换上一次预览。
  function activate(id: string, pin = false) {
    const p = latest.current

    if (!p || !allEntries(p).some(item => item.section.id === id)) return

    setCategoryId(undefined)

    const cur = tabRef.current

    let { open, preview } = cur

    if (open.includes(id)) {
      if (pin && preview === id) preview = undefined
    } else if (pin) {
      open = [...open, id]
    } else {
      // 预览槽位复用：有预览页签就替换它的位置，否则追加到末尾。
      if (preview && open.includes(preview)) open = open.map(t => (t === preview ? id : t))
      else open = [...open, id]

      preview = id
    }

    commitTabs({ open, preview })

    if (p.active !== id) change({ ...p, active: id })
  }

  // 双击固定小节，单击新小节可替换上一次预览。
  function pinTab(id: string) {
    activate(id, true)
  }

  // 拖拽页签：移动到目标位置并固定（拖动即视为确定留下）。
  function moveTab(id: string, toIndex: number) {
    const cur = tabRef.current

    const from = cur.open.indexOf(id)

    if (from < 0) return

    const open = [...cur.open]

    open.splice(from, 1)

    open.splice(Math.max(0, Math.min(toIndex, open.length)), 0, id)

    const preview = cur.preview === id ? undefined : cur.preview

    commitTabs({ open, preview })
  }

  /** 关闭指定小节页签；若关闭的是当前活动页签则自动切换到邻近页签或故事页 */
  function closeTab(id: string) {
    const cur = tabRef.current

    const index = cur.open.indexOf(id)

    const open = cur.open.filter(t => t !== id)

    const preview = cur.preview === id ? undefined : cur.preview

    commitTabs({ open, preview })

    if (!category && id === book?.active) {
      if (open.length) activate(open[Math.min(index, open.length - 1)])
      else if (storyOpen) setCategoryId(ROOT_ID)
    }
  }

  /** 获取当前项目最新版本号，用于校验异步生成返回时是否已切换项目 */
  function savedRevision() {
    if (latest.current?.id !== book?.id) throw Error('项目已切换，请重新生成')

    return latest.current?.revision
  }

  return {
    book,
    current,
    page,
    category,
    storyOpen,
    closeStory,
    openCategory,
    closeCategory,
    patchCategory,
    patchStoryStage,
    patchTemplate,
    saveWorkflowRule,
    removeWorkflowRule,
    patch,
    open,
    change,
    saving,
    failure,
    flush,
    importing,
    importResources,
    setResourceReference,
    saveStoryAsset,
    saveCharacter,
    removeCharacter,
    updateCharacterPrompt,
    updateCharacterDescription,
    tabs: tabState.open,
    preview: tabState.preview,
    activate,
    pinTab,
    moveTab,
    closeTab,
    refresh,
    savedRevision,
  }
}

export type BookState = ReturnType<typeof useBook>

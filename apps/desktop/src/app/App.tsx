import { useState } from 'react'
import { MemoryRouter, useMatch, useNavigate } from 'react-router-dom'

import type { Project } from '@studio/ipc-client'

import { AgentPanel } from '../features/generation/AgentPanel'
import { useGeneration } from '../features/generation/useGeneration'
import type { Startup } from '../features/generation/useModel'
import { ProjectEditor } from '../features/project/ProjectEditor'
import { useBook } from '../features/project/useBook'
import { useProjects } from '../features/project/useProjects'
import { Dashboard } from '../pages/dashboard/Dashboard'
import { Workbench } from '../pages/workbench/Workbench'
import { useLayout } from '../pages/workbench/useLayout'

import { TitleBar } from './TitleBar'
import { useWindowLifecycle } from './useWindowLifecycle'

/**
 * 应用根组件：根据运行模式（launcher 启动器 / editor 独立编辑器）
 * 初始化内存路由并挂载主工作区 Studio。
 */
export function App({ startup, mode }: { startup?: Startup; mode?: 'launcher' | 'editor' }) {
  const activeMode = mode ?? 'launcher'

  return (
    <MemoryRouter initialEntries={[activeMode === 'launcher' ? '/' : '/workbench']}>
      <Studio startup={startup} mode={activeMode} />
    </MemoryRouter>
  )
}

/**
 * 主应用外壳：统一编排项目状态、布局状态、AI 生成状态、窗口生命周期以及各主要视图面板。
 */
function Studio({ startup, mode }: { startup?: Startup; mode: 'launcher' | 'editor' }) {
  const navigate = useNavigate()
  // 当前是否处于首页（项目看板 / 启动器）
  const home = !!useMatch('/')

  // 当前打开的项目（book）、正在编辑的小节页面（page）及打开的标签页（tabs）
  const state = useBook()

  const { book, page, tabs } = state

  // 工作台布局状态（侧边栏模式、语言、Agent 面板显隐等），按项目与页面持久化
  const layout = useLayout(book?.id, page.id)
  // 当前选中的角色，按 projectId 绑定避免切换项目时串选
  const [roleSelection, setRoleSelection] = useState<{
    projectId: string
    id: string
  }>()

  const selectedRole = book?.characters?.find(c => roleSelection?.projectId === book.id && c.id === roleSelection.id) ?? book?.characters?.[0]

  // 角色页和规则页保留后台的故事或分类选择，工具栏只响应当前可见的编辑器。
  const categoryVisible = layout.sidebar !== 'characters' && layout.sidebar !== 'rules' && !!state.category

  // 当前是否处于“无具体小节文本编辑器”的视图（用于控制标题栏生成按钮与 Agent 上下文）
  const empty = layout.sidebar === 'rules' || layout.sidebar === 'characters' || (!!book && (!tabs.length || categoryVisible))

  // 本地模型加载、提示词生成与翻译状态
  const generation = useGeneration(state, empty, layout.setLanguage, startup, layout.language)

  // 本地模型加载、提示词生成与翻译状态
  useWindowLifecycle(generation.stage, state.flush, generation.setError)

  /** 打开指定项目并切换到工作台路由 */
  function enter(project?: Project) {
    generation.setError('')

    state.open(project)

    navigate('/workbench', { replace: true })
  }

  // 项目列表、新建/编辑弹窗及目录管理
  const projects = useProjects(home, enter, mode)

  /** 打开当前项目的全局设定；若无项目则打开新建项目弹窗 */
  function openSettings() {
    if (book) projects.manage(book, '全局设定')
    else projects.create()
  }

  function openResources() {
    if (book && !generation.projectBusy) projects.manage(book, '资源库')
  }

  /** 导入外部媒体资源文件到当前项目 */
  function importResources(files?: File[]) {
    if (!book || generation.busy || projects.dialog) return

    generation.setError('')

    void state.importResources(files).catch(error => generation.setError(String(error)))
  }

  return (
    <>
      {/* 顶部自定义标题栏与模型状态/工具控制区 */}
      <TitleBar home={home} empty={empty} layout={layout} generation={generation} />
      <div className="studioBody">
        {/* 首页项目看板 */}
        {home && <Dashboard {...projects.dashboard} />}
        {/* 新建项目 / 全局设定 / 资源库弹窗 */}
        {projects.dialog && <ProjectEditor {...projects.dialog} />}
        {/* 主工作台（包含侧边栏、大纲、故事/角色/小节编辑器） */}
        <Workbench
          selectedRole={selectedRole}
          onSelectRole={id => {
            if (book) setRoleSelection({ projectId: book.id, id })
          }}
          home={home}
          folder={startup ? projects.folder : undefined}
          state={state}
          layout={layout}
          generation={generation}
          openSettings={openSettings}
          openResources={openResources}
          importResources={importResources}
        />
        {/* 右侧 AI 对话与辅助生成面板 */}
        <AgentPanel
          open={layout.showAgent}
          close={() => layout.setShowAgent(false)}
          state={state}
          home={home}
          role={!home && layout.sidebar === 'characters' ? selectedRole : undefined}
          category={!home && categoryVisible ? state.category : undefined}
          empty={home || empty}
          ready={!!generation.model && !generation.loading}
          busy={generation.busy}
          loading={generation.loading}
          modelError={generation.error}
          chooseModel={() => void generation.load()}
        />
      </div>
    </>
  )
}

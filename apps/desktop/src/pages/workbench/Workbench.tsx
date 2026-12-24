import { useEffect, useRef, useState } from 'react'

import type { Character } from '@studio/ipc-client'

import { Outline } from '../../features/explorer/Outline'
import { PromptPanels } from '../../features/generation/PromptPanels'
import type { Generation } from '../../features/generation/useGeneration'
import { CategoryWorkspace } from '../../features/project/CategoryWorkspace'
import { CharacterSidebar } from '../../features/project/CharacterSidebar'
import { CharacterWorkspace } from '../../features/project/CharacterWorkspace'
import { MaterialsBoard, ResourceSidebar } from '../../features/project/Projects'
import { ROOT_ID, sectionTitles } from '../../features/project/tree'
import type { BookState } from '../../features/project/useBook'
import { RuleSidebar, RuleWorkspace } from '../../features/workflow/RuleCenter'
import { useText } from '../../shared/i18n'
import { Divider } from '../../shared/layouts/Divider'

import type { Layout } from './useLayout'

type Props = {
  selectedRole?: Character
  onSelectRole: (id: string) => void
  home: boolean
  folder?: string
  state: BookState
  layout: Layout
  generation: Generation
  openSettings: () => void
  openResources: () => void
  importResources: (files?: File[]) => void
}

export function Workbench({ selectedRole, onSelectRole, home, folder, state, layout, generation, openSettings, openResources, importResources }: Props) {
  const tr = useText()

  const { book: project, page } = state

  const { showMenu, setShowMenu, sidebar, setSidebar, showAssets, setShowAssets, language, setLanguage } = layout

  const { busy, projectBusy, error, setError } = generation

  const category = sidebar === 'characters' ? undefined : state.category

  const empty = !!project && !state.tabs.length && !category

  const titles = new Map(project ? sectionTitles(project) : [])

  const [ruleSelection, setRuleSelection] = useState<{ projectId: string; id: string }>()

  const selectedRule = ruleSelection?.projectId === project?.id ? ruleSelection?.id : undefined

  const ruleProps = {
    project,
    selectedId: selectedRule,
    busy,
    onSelect: (id: string) => {
      if (project) setRuleSelection({ projectId: project.id, id })
    },
    onSave: state.saveWorkflowRule,
  }

  const activeTab = useRef<HTMLDivElement>(null)

  const dragId = useRef<string | null>(null)

  useEffect(() => {
    activeTab.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [page.id, category?.id, empty, sidebar])

  return (
    <div hidden={home} className={showMenu ? 'appFrame' : 'appFrame menuHidden'}>
      <nav className="activityRail" aria-label={tr('工作区导航')}>
        <button
          className={sidebar === 'chapters' ? 'active' : ''}
          aria-label={tr('章节管理')}
          title={tr('章节管理')}
          onClick={() => {
            setSidebar('chapters')
            setShowMenu(true)
          }}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M5 4.5h14v15H5zM8 8h8M8 12h8M8 16h5" />
          </svg>
          <small>{tr('章节')}</small>
        </button>
        <button
          className={sidebar === 'characters' ? 'active' : ''}
          aria-label={tr('角色管理')}
          title={tr('角色管理')}
          onClick={() => {
            setSidebar('characters')
            setShowMenu(true)
          }}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="8" r="3.5" />
            <path d="M5 20v-2a7 7 0 0 1 14 0v2z" />
          </svg>
          <small>{tr('角色')}</small>
        </button>
        <button
          className={sidebar === 'resources' ? 'active' : ''}
          aria-label={tr('资源管理')}
          title={tr('资源管理')}
          onClick={() => {
            setSidebar('resources')
            setShowMenu(true)
          }}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 7.5h6l2 2h8v10H4zM4 7.5v-2h6l2 2M8 15l2.5-2.5L13 15l1.5-1.5L18 17H8z" />
          </svg>
          <small>{tr('资源')}</small>
        </button>
        <button
          className={sidebar === 'rules' ? 'active' : ''}
          aria-label={tr('规则管理')}
          title={tr('规则管理')}
          onClick={() => {
            setSidebar('rules')
            setShowMenu(true)
          }}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M5 4h14v16H5zM8 9l1 1 2-2M13 9h4M8 15l1 1 2-2M13 15h4" />
          </svg>
          <small>{tr('规则')}</small>
        </button>
      </nav>
      <aside className="sidePanel">
        {sidebar === 'chapters' ? (
          <Outline onEditSettings={project && !projectBusy ? openSettings : undefined} key={project?.id} state={state} busy={busy} />
        ) : sidebar === 'characters' ? (
          <CharacterSidebar
            key={project?.id}
            project={project}
            base={folder ?? ''}
            busy={busy}
            onSave={state.saveCharacter}
            onRemove={state.removeCharacter}
            selectedId={selectedRole?.id}
            onSelect={onSelectRole}
          />
        ) : sidebar === 'rules' ? (
          <RuleSidebar key={project?.id} {...ruleProps} />
        ) : (
          <ResourceSidebar
            project={project}
            base={folder ?? ''}
            busy={busy}
            canReference={!empty && !category}
            importing={state.importing}
            onManage={openResources}
            onImport={importResources}
          />
        )}
      </aside>
      <Divider name="dock" />
      <Divider name="side" />
      <main className={empty && sidebar !== 'characters' && sidebar !== 'rules' ? 'noSection' : ''}>
        {sidebar === 'rules' ? (
          <>
            {state.failure && (
              <div role="alert">
                {tr('保存失败，')}
                {state.failure}
                <button onClick={() => void state.flush()}>{tr('重试保存')}</button>
              </div>
            )}
            <RuleWorkspace key={project?.id} {...ruleProps} onRemove={state.removeWorkflowRule} />
          </>
        ) : sidebar === 'characters' ? (
          <>
            {state.failure && (
              <div role="alert">
                {tr('保存失败，')}
                {state.failure}
                <button onClick={() => void state.flush()}>{tr('重试保存')}</button>
              </div>
            )}
            <CharacterWorkspace
              modelReady={!!generation.model && !generation.loading}
              key={selectedRole?.id ?? project?.id}
              project={project}
              character={selectedRole}
              base={folder ?? ''}
              busy={busy}
              onSave={state.saveCharacter}
              onPromptChange={state.updateCharacterPrompt}
              onDescriptionChange={state.updateCharacterDescription}
            />
          </>
        ) : (
          <>
            {project && !empty && (
              <div
                className="sectionTabs"
                role="tablist"
                aria-label={tr('打开的小节')}
                onWheel={e => {
                  if (!e.deltaX) e.currentTarget.scrollLeft += e.deltaY
                }}
              >
                {state.storyOpen && (
                  <div ref={category?.id === ROOT_ID ? activeTab : null} className="sectionTab" data-active={category?.id === ROOT_ID}>
                    <button role="tab" disabled={busy} aria-selected={category?.id === ROOT_ID} onClick={() => state.openCategory(ROOT_ID)}>
                      <span>{project.name}</span>
                    </button>
                    <button disabled={busy} aria-label={tr('关闭标签') + ' ' + project.name} title={tr('关闭标签')} onClick={state.closeStory}>
                      ×
                    </button>
                  </div>
                )}
                {state.tabs.map((id, index) => (
                  <div
                    key={id}
                    ref={!category && id === page.id ? activeTab : null}
                    className="sectionTab"
                    data-active={!category && id === page.id}
                    data-preview={id === state.preview ? '' : undefined}
                    draggable={!busy}
                    onDragStart={e => {
                      dragId.current = id

                      e.dataTransfer.effectAllowed = 'move'

                      e.dataTransfer.setData('text/plain', id)
                    }}
                    onDragOver={e => {
                      if (dragId.current && dragId.current !== id) {
                        e.preventDefault()

                        e.dataTransfer.dropEffect = 'move'
                      }
                    }}
                    onDrop={e => {
                      e.preventDefault()

                      const source = dragId.current || e.dataTransfer.getData('text/plain')

                      dragId.current = null

                      if (source && source !== id) state.moveTab(source, index)
                    }}
                    onDragEnd={() => {
                      dragId.current = null
                    }}
                  >
                    <button
                      role="tab"
                      disabled={busy}
                      aria-selected={!category && id === page.id}
                      title={id === state.preview ? titles.get(id) + tr('（预览，双击或右键固定）') : titles.get(id)}
                      onClick={() => state.activate(id)}
                      onDoubleClick={() => state.pinTab(id)}
                      onContextMenu={e => {
                        if (id === state.preview) {
                          e.preventDefault()

                          state.pinTab(id)
                        }
                      }}
                    >
                      <span>{titles.get(id)}</span>
                    </button>
                    <button disabled={busy} title={tr('关闭标签')} aria-label={tr('关闭标签') + ' ' + titles.get(id)} onClick={() => state.closeTab(id)}>
                      ×
                    </button>
                  </div>
                ))}
                {category && category.id !== ROOT_ID && (
                  <div ref={activeTab} className="sectionTab" data-active="true">
                    <button role="tab" aria-selected="true">
                      <span>{category.name}</span>
                    </button>
                    <button aria-label={tr('关闭标签') + ' ' + category.name} title={tr('关闭标签')} onClick={state.closeCategory}>
                      ×
                    </button>
                  </div>
                )}
              </div>
            )}
            {empty && (
              <div className="sectionWelcome">
                <button className="outline" onClick={() => state.activate(page.id)}>
                  {tr('重新打开')} {titles.get(page.id)}
                </button>
                <small>{tr('也可以从左侧章节管理打开其他小节')}</small>
              </div>
            )}
            {state.failure && (
              <div role="alert">
                {tr('保存失败，')}
                {state.failure}
                <button onClick={() => void state.flush()}>{tr('重试保存')}</button>
              </div>
            )}
            {error && (
              <div role="alert">
                {error}
                <button onClick={() => setError('')}>{tr('关闭')}</button>
              </div>
            )}
            {category ? (
              <CategoryWorkspace
                onSaveCharacter={state.saveCharacter}
                onSaveAsset={state.saveStoryAsset}
                base={folder ?? ''}
                onOpenRole={id => {
                  onSelectRole(id)

                  setSidebar('characters')

                  setShowMenu(true)
                }}
                onSettings={openSettings}
                key={project?.id + category.id}
                category={category}
                project={project}
                onTemplate={state.patchTemplate}
                busy={busy}
                onChange={state.patchCategory}
                onStoryStage={state.patchStoryStage}
              />
            ) : (
              <PromptPanels state={state} generation={generation} language={language} setLanguage={setLanguage}>
                {folder !== undefined && (
                  <div id="project-materials-slot" hidden={empty || !showAssets}>
                    <Divider name="board" />
                    {!home && (
                      <MaterialsBoard
                        key={project?.active}
                        project={project}
                        base={folder}
                        onChoose={() => {
                          setSidebar('resources')
                          setShowMenu(true)
                        }}
                        onReference={state.setResourceReference}
                        busy={busy}
                        onClose={() => setShowAssets(false)}
                      />
                    )}
                  </div>
                )}
              </PromptPanels>
            )}
          </>
        )}
      </main>
    </div>
  )
}

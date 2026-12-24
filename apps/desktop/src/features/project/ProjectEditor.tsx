import { useEffect, useRef } from 'react'

import { desktop, getCurrentWindow, mediaUrl } from '@studio/ipc-client'

import { MarkdownEditor } from '../../shared/MarkdownEditor'
import { useText } from '../../shared/i18n'
import { TemplateSelect } from '../workflow/WorkflowControls'

import { GlobalSettings } from './GlobalSettings'
import { ProjectTemplates } from './ProjectTemplates'
import { useProjectEditor, type EditorProps } from './useProjectEditor'

export function ProjectEditor(props: EditorProps) {
  const tr = useText()

  const { base, close } = props

  const dialog = useRef<HTMLDialogElement>(null)

  useEffect(() => { dialog.current?.showModal() }, [])

  const {
    parent,
    setParent,
    browse,
    page,
    setPage,
    p,
    set,
    index,
    pick,
    error,
    task,
    bad,
    setBad,
    removing,
    remove,
    asset,
    locked,
    patch,
    commit,
    removeAsset,
  } = useProjectEditor(props)

  const url = asset ? mediaUrl(base, asset.file) : ''

  return (
    <dialog
      ref={dialog}
      className={p.id ? (page === '全局设定' ? 'projectDialog globalSettingsDialog' : 'projectDialog') : 'projectDialog createProjectDialog'}
      onCancel={e => {
        e.preventDefault()

        if (!locked) close()
      }}
    >
      <div
        className="row"
        onMouseDown={e => {
          const target = e.target as HTMLElement

          if (desktop && e.button === 0 && !target.closest('button,input,select,textarea,a,[role="button"]')) void getCurrentWindow().startDragging()
        }}
        onDoubleClick={e => {
          const target = e.target as HTMLElement

          if (desktop && !target.closest('button,input,select,textarea,a,[role="button"]')) {
            e.preventDefault()

            void getCurrentWindow().toggleMaximize()
          }
        }}
      >
        <div className="globalDialogTitle">
          <h2>{p.id ? tr(page === '全局设定' ? '全局设定' : '项目管理') : tr('新建项目')}</h2>
        </div>
        <button disabled={locked} onClick={close} aria-label={tr('关闭')}>
          {p.id && page === '全局设定' ? '×' : tr('取消')}
        </button>
      </div>
      {!p.id ? (
        <>
          <ProjectTemplates
            value={p.workflow_template ?? 'blank@1'}
            disabled={locked}
            onChange={workflow_template => set({ ...p, workflow_template })}
            settings={p.zh}
            onSettings={zh => set({ ...p, zh })}
          />
          <div className="templateFooter">
            <label className="templateName">
              {tr('项目名称')}
              <input autoFocus disabled={locked} value={p.name} placeholder={tr('例如，森林里的英语课')} onChange={e => set({ ...p, name: e.target.value })} />
            </label>
            <div className="templateLocation">
              <label htmlFor="saveParent">{tr('保存位置')}</label>
              <div className="templateLocationInput">
                <input id="saveParent" value={parent} disabled={locked} onChange={e => setParent(e.target.value)} placeholder={tr('选择项目所在的文件夹')} />
                <button type="button" className="outline" disabled={locked} onClick={browse}>
                  {tr('浏览…')}
                </button>
              </div>
            </div>
            <button className="primary" disabled={locked || !p.name.trim() || !parent.trim()} onClick={() => commit()}>
              {tr('创建并打开')}
            </button>
            <small className="templatePath">
              {task
                ? tr(task)
                : parent.trim() && p.name.trim()
                  ? tr('将创建') + ' ' + parent.trim().replace(/[\\/]+$/, '') + '\\' + p.name.trim()
                  : tr('将在所选位置创建与项目同名的文件夹')}
            </small>
          </div>
          {error && <div role="alert">{error}</div>}
        </>
      ) : (
        <>
          {page !== '全局设定' && (
            <div className="projectEditorMeta">
              <label className="projectName">
                {tr('项目名称')}
                <input disabled={locked} value={p.name} placeholder={tr('例如，森林里的英语课')} onChange={e => set({ ...p, name: e.target.value })} />
              </label>
              <TemplateSelect value={p.workflow_template} disabled={locked} onChange={workflow_template => set({ ...p, workflow_template })} />
              <div className="tabs">
                {(['全局设定', '资源库'] as const).map(t => (
                  <button key={t} disabled={locked} aria-pressed={page === t} onClick={() => setPage(t)}>
                    {tr(t)}
                    {t === '资源库' ? ' · ' + p.assets.length : ''}
                  </button>
                ))}
              </div>
            </div>
          )}
          {page === '全局设定' ? (
            <>
              <GlobalSettings project={p} disabled={locked} onChange={set} />
            </>
          ) : (
            <>
              <div className="row importLine">
                <small>{tr('导入时保存当前修改并复制文件。生成时只参考勾选的资源描述。')}</small>
                <button className="outline" disabled={locked || !p.name.trim()} onClick={() => commit(true)}>
                  {tr('＋ 导入图片、音频或视频')}
                </button>
              </div>
              {asset ? (
                <div className="library">
                  <aside>
                    {p.assets.map((a, i) => (
                      <button
                        key={a.file}
                        disabled={locked}
                        aria-pressed={index === i}
                        onClick={() => { pick(i); remove(false) }}
                      >
                        <small>{a.kind}</small>
                        <span>{a.name}</span>
                        {a.selected ? '✓' : ''}
                      </button>
                    ))}
                  </aside>
                  <div className="assetEdit">
                    <div className="preview" key={url} onError={() => setBad(url)}>
                      {bad === url ? (
                        tr('当前格式无法预览，可继续填写描述')
                      ) : asset.kind === '图片' ? (
                        <img src={url} alt={asset.name} />
                      ) : asset.kind === '视频' ? (
                        <video controls preload="metadata" src={url} />
                      ) : (
                        <audio controls preload="metadata" src={url} />
                      )}
                    </div>
                    <input aria-label={tr('资源名称')} disabled={locked} value={asset.name} onChange={e => patch({ name: e.target.value })} />
                    <MarkdownEditor
                      aria-label={tr('资源描述')}
                      disabled={locked}
                      value={asset.description}
                      placeholder={tr('描述角色外形、声音特点、动作节奏等，说明希望在提示词中参考什么。')}
                      onChange={e => patch({ description: e.target.value })}
                    />
                    <div className="row">
                      <label>
                        <input type="checkbox" disabled={locked} checked={asset.selected} onChange={e => patch({ selected: e.target.checked })} />
                        {tr('添加到当前小节')}
                      </label>
                      <button
                        className="danger"
                        disabled={locked || !!p.characters?.some(c => c.image === asset.file || c.appearances?.some(a => a.image === asset.file))}
                        title={
                          p.characters?.some(c => c.image === asset.file || c.appearances?.some(a => a.image === asset.file))
                            ? tr('图片正在被角色使用')
                            : undefined
                        }
                        onClick={removeAsset}
                      >
                        {removing ? tr('确认移除项目副本') : tr('移除')}
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="blank">{p.name.trim() ? tr('导入第一份素材，为它添加描述。') : tr('请先填写项目名称。')}</div>
              )}
            </>
          )}
          {error && <div role="alert">{error}</div>}
          <div className="row actions">
            <small>{task ? tr(task) : p.id ? tr('保存后应用到当前项目') : tr('全局设定可稍后在「章节管理」右上角中补充')}</small>
            <button className="outline globalCancel" disabled={locked} onClick={close}>
              {tr('取消')}
            </button>
            <button className="primary" disabled={locked || !p.name.trim() || (!p.id && !parent.trim())} onClick={() => commit()}>
              {p.id ? tr(page === '全局设定' ? '保存并同步' : '保存修改') : tr('创建并打开')}
            </button>
          </div>
        </>
      )}
    </dialog>
  )
}

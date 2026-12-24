import { useState } from 'react'

import { mediaUrl, type Asset, type Project } from '@studio/ipc-client'

import { useText } from '../../shared/i18n'
import { Divider } from '../../shared/layouts/Divider'

import './projects.css'

const kinds = ['图片', '视频', '音频'] as const

const resourceDragType = 'application/x-prompt-studio-resource'

export function MaterialsBoard({
  project,
  base,
  onChoose,
  onClose,
  busy,
  onReference,
}: {
  project?: Project
  base: string
  onChoose: () => void
  onClose: () => void
  busy: boolean
  onReference: (file: string, selected: boolean) => void
}) {
  const tr = useText()

  const [dragging, setDragging] = useState(false)

  const assets = project?.assets.filter(asset => asset.selected) ?? []

  const groups = ['图片', '音频', '视频'].map(kind => ({
    kind,
    items: assets.filter(a => a.kind === kind),
  }))

  return (
    <section
      className="materialsBoard"
      data-resource-drop={dragging}
      onDragOver={event => {
        if (!project || busy || !event.dataTransfer.types.includes(resourceDragType)) return

        event.preventDefault()

        event.dataTransfer.dropEffect = 'copy'

        setDragging(true)
      }}
      onDragLeave={event => {
        if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDragging(false)
      }}
      onDrop={event => {
        setDragging(false)

        if (!project || busy || !event.dataTransfer.types.includes(resourceDragType)) return

        event.preventDefault()

        const file = event.dataTransfer.getData(resourceDragType)

        onReference(file, true)
      }}
    >
      <div className="materialsHeading">
        <div>
          <strong>{tr('项目素材配置')}</strong>
          <small>
            {assets.filter(a => a.kind === '图片').length} {tr('张图片 ·')} {assets.filter(a => a.kind === '音频').length} {tr('个音频 ·')}{' '}
            {assets.filter(a => a.kind === '视频').length} {tr('个视频')}
          </small>
        </div>
        <span className="materialsHint">{project ? tr('当前小节已添加的素材') : ''}</span>
        <button className="outline" disabled={!project || busy} onClick={onChoose}>
          ＋ {tr('添加素材')}
        </button>
        <button className="materialsClose" title={tr('关闭素材配置')} aria-label={tr('关闭素材配置')} onClick={onClose}>
          ×
        </button>
      </div>
      <div className="materialsColumns">
        <Divider name="images" />
        <Divider name="videos" />
        {groups.map(group => (
          <section
            className={'materialGroup ' + (group.kind === '图片' ? 'materialImage' : group.kind === '视频' ? 'materialVideo' : 'materialAudio')}
            key={group.kind}
          >
            <div className="materialGroupTitle">
              {tr(group.kind)} <small>({group.items.length})</small>
            </div>
            {group.items.length ? (
              <div className="materialItems">
                {group.items.map(asset => {
                  const url = mediaUrl(base, asset.file)

                  return (
                    <article className="materialItem" key={asset.file} title={asset.description || asset.name}>
                      <button
                        className="materialRemove"
                        disabled={busy}
                        aria-label={tr('移除小节素材 {{name}}', {
                          name: asset.name,
                        })}
                        onClick={() => onReference(asset.file, false)}
                      >
                        ×
                      </button>
                      {asset.kind === '图片' ? (
                        <img className="materialPreview" src={url} alt={asset.name} />
                      ) : asset.kind === '视频' ? (
                        <video className="materialPreview" controls preload="metadata" src={url} />
                      ) : (
                        <div className="audioMaterial">
                          <span>♫</span>
                          <audio controls preload="metadata" src={url} />
                        </div>
                      )}
                      <div className="materialCaption">
                        <span>{asset.name}</span>
                      </div>
                    </article>
                  )
                })}
              </div>
            ) : (
              <div className="emptyMaterialGroup">
                {tr('暂无')}
                {tr(group.kind)}
              </div>
            )}
          </section>
        ))}
      </div>
    </section>
  )
}

function ResourceThumbnail({ asset, base }: { asset: Asset; base: string }) {
  const [failed, setFailed] = useState(false)

  if (asset.kind === '音频' || failed || !base)
    return (
      <span className="resourceFallback" aria-hidden="true">
        {asset.kind === '音频' ? '♫' : asset.kind === '视频' ? '▷' : '▧'}
      </span>
    )

  const url = mediaUrl(base, asset.file)

  return asset.kind === '图片' ? (
    <img src={url} alt="" loading="lazy" draggable={false} onError={() => setFailed(true)} />
  ) : (
    <video src={url + '#t=0.001'} muted preload="metadata" playsInline aria-hidden="true" onError={() => setFailed(true)} />
  )
}

export function ResourceSidebar({
  project,
  base,
  busy,
  importing,
  onManage,
  onImport,
  canReference = true,
}: {
  project?: Project
  base: string
  busy: boolean
  importing: boolean
  onManage: () => void
  onImport: (files?: File[]) => void
  canReference?: boolean
}) {
  const tr = useText()

  const [dragging, setDragging] = useState(false)

  return (
    <div
      className="resourceNavigator"
      data-file-drop={dragging && !!project && !busy}
      onDragOver={event => {
        if (!event.dataTransfer.types.includes('Files')) return

        event.preventDefault()

        event.dataTransfer.dropEffect = project && !busy ? 'copy' : 'none'

        setDragging(!!project && !busy)
      }}
      onDragLeave={event => {
        if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDragging(false)
      }}
      onDrop={event => {
        setDragging(false)

        if (!event.dataTransfer.types.includes('Files')) return

        event.preventDefault()

        event.stopPropagation()

        if (project && !busy && event.dataTransfer.files.length) onImport(Array.from(event.dataTransfer.files))
      }}
    >
      <div className="sidebarHeading">
        <h2>{tr('资源管理')}</h2>
        <button title={tr('导入资源')} aria-label={tr('导入资源')} disabled={!project || busy} onClick={() => onImport()}>
          ＋
        </button>
      </div>

      {!project ? (
        <div className="sidebarEmpty">{tr('先选择或新建一个项目，再管理项目资源。')}</div>
      ) : (
        <>
          {(importing || !project.assets.length) && (
            <div className="resourceHint" role="status">
              {tr(importing ? '正在导入资源…' : '点击＋或拖入图片、视频、音频')}
            </div>
          )}

          <div className="resourceList">
            {kinds.map(kind => {
              const assets = project.assets.filter(asset => asset.kind === kind)

              return (
                <section className="resourceCategory" key={kind}>
                  <h3>
                    {tr(kind)} <small>({assets.length})</small>
                  </h3>
                  <div className="resourceGrid">
                    {assets.map(asset => (
                      <article
                        className="resourceTile"
                        key={asset.file}
                        data-selected={asset.selected}
                        draggable={!busy && canReference}
                        onDragStart={event => { event.dataTransfer.effectAllowed = 'copy'; event.dataTransfer.setData(resourceDragType, asset.file) }}
                      >
                        <button className="resourceThumbnail" disabled={busy} onClick={onManage} title={asset.description || asset.name}>
                          <ResourceThumbnail asset={asset} base={base} />
                          {asset.kind === '视频' && (
                            <span className="resourcePlay" aria-hidden="true">
                              ▶
                            </span>
                          )}
                        </button>
                        <span className="resourceTileName" title={asset.name}>
                          {asset.name}
                        </span>
                      </article>
                    ))}
                  </div>
                </section>
              )
            })}
          </div>

          {!!project.assets.length && (
            <button className="resourceManage" disabled={busy} onClick={onManage}>
              {tr('管理资源与描述')}
            </button>
          )}
        </>
      )}
    </div>
  )
}

/**
 * @file StoryAssets.tsx
 * @description 故事界面的「项目角色与资产」管理面板。
 *
 * 按「角色 / 场景 / 道具」三个分类切换展示项目内已绑定的角色与图片资产；
 * 支持点击角色跳转至角色详情页，点击场景/道具直接编辑或移出分类，
 * 并通过弹窗支持从已有素材库选择图片或上传本地图片来新增角色/资产。
 */

import { Dialog } from 'radix-ui'
import { useState } from 'react'

import { mediaUrl, type Asset, type Character, type Project } from '@studio/ipc-client'

import { useText } from '../../shared/i18n'

/** 故事资产分类标签 */
const kinds = ['角色', '场景', '道具'] as const

type Kind = (typeof kinds)[number]

/** 新增/编辑弹窗的草稿数据结构；id 存在时表示正在编辑已有资产 */
type Draft = { kind: Kind; id?: string; name: string; description: string; image: string }

type Props = {
  /** 当前项目数据 */
  project: Project
  /** 项目本地资源基准路径（用于拼接 mediaUrl） */
  base: string
  /** 外部是否处于忙碌/保存状态 */
  busy: boolean
  /** 点击角色卡片时打开角色详情编辑区 */
  onOpenRole: (id: string) => void
  /** 保存新建角色（可附带待导入的本地图片文件） */
  onSaveCharacter: (character: Character, file?: File) => Promise<void>
  /** 保存或移出场景/道具资产（可附带待导入的本地图片文件） */
  onSaveAsset: (asset: Asset, file?: File) => Promise<void>
}

/**
 * 项目角色与资产面板组件
 */
export function StoryAssets({ project, base, busy, onOpenRole, onSaveCharacter, onSaveAsset }: Props) {
  const tr = useText()

  // 当前选中的分类页签（默认「角色」）
  const [kind, setKind] = useState<Kind>('角色')

  // 弹窗草稿；为 undefined 时表示弹窗关闭
  const [draft, setDraft] = useState<Draft>()

  // 待上传的本地图片文件（与 draft.image 已有图片路径互斥）
  const [file, setFile] = useState<File>()

  // 弹窗内正在提交保存的局部状态
  const [saving, setSaving] = useState(false)

  // 保存失败时的错误提示
  const [error, setError] = useState('')

  // 过滤项目资源库中的图片类素材
  const images = project.assets.filter(asset => asset.kind === '图片')

  // 项目角色列表
  const roles = project.characters ?? []

  // 当前分类（场景 / 道具）下已归类的图片资产
  const assets = images.filter(asset => asset.story_kind === kind)

  // 当前分类（场景 / 道具）下已归类的图片资产
  function edit(next: Draft) {
    setDraft(next)

    setFile(undefined)

    setError('')
  }

  /**
   * 保存角色或资产；当 remove 为 true 时，仅清除资产的 story_kind 归类（不删除原文件）
   */
  async function save(remove = false) {
    if (!draft || saving || busy) return

    setSaving(true)

    setError('')

    try {
      if (draft.kind === '角色') {
        await onSaveCharacter({ id: crypto.randomUUID(), name: draft.name.trim(), description: draft.description.trim(), image: draft.image }, file)
      } else {
        const image = images.find(item => item.file === draft.image)

        const asset: Asset = {
          file: draft.image,
          name: draft.name.trim(),
          description: draft.description,
          kind: '图片',
          selected: image?.selected ?? false,
          story_kind: remove ? null : draft.kind,
        }

        await onSaveAsset(asset, file)
      }

      setDraft(undefined)
    } catch (err) {
      setError(String(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="storyBlock storyRoles">
      {/* 顶部标题栏：分类切换页签 + 新增入口 */}
      <div className="projectPanelHeading storyAssetHeading">
        <strong>{tr('项目角色与资产')}</strong>
        <div className="storyAssetTabs">
          {kinds.map(item => (
            <button type="button" key={item} aria-pressed={kind === item} onClick={() => setKind(item)}>
              {tr(item)} · {item === '角色' ? roles.length : images.filter(asset => asset.story_kind === item).length}
            </button>
          ))}
        </div>
        <button disabled={busy} onClick={() => edit({ kind, name: '', description: '', image: '' })}>
          ＋ {tr('上传 / 新增')}
        </button>
      </div>

      {/* 横向卡片列表：角色跳转到角色工作区，场景/道具直接弹出编辑框 */}
      <div className="storyRoleList">
        {kind === '角色'
          ? roles.map(role => (
              <button key={role.id} disabled={busy} title={role.name} onClick={() => onOpenRole(role.id)}>
                <img src={mediaUrl(base, role.image)} alt="" loading="lazy" />
                <span>{role.name}</span>
              </button>
            ))
          : assets.map(asset => (
              <button
                key={asset.file}
                disabled={busy}
                title={asset.description || asset.name}
                onClick={() => edit({ kind, id: asset.file, name: asset.name, description: asset.description, image: asset.file })}
              >
                <img src={mediaUrl(base, asset.file)} alt="" loading="lazy" />
                <span>{asset.name}</span>
              </button>
            ))}
        {!(kind === '角色' ? roles.length : assets.length) && <p>{tr('暂无资产')}</p>}
      </div>

      {/* 新增 / 编辑角色与资产弹窗 */}
      <Dialog.Root
        open={!!draft}
        onOpenChange={open => {
          if (!open && !saving) setDraft(undefined)
        }}
      >
        <Dialog.Portal>
          {draft && (
            <>
              <Dialog.Overlay className="characterOverlay" />
              <Dialog.Content className="characterDialog storyAssetDialog" aria-describedby={undefined} onPointerDownOutside={event => event.preventDefault()}>
                <div className="characterDialogHeading">
                  <Dialog.Title>
                    {tr(draft.id ? '编辑' : '新增')} {tr(draft.kind)}
                  </Dialog.Title>
                  <Dialog.Close disabled={saving} aria-label={tr('关闭')}>
                    ×
                  </Dialog.Close>
                </div>
                <div className="characterForm">
                  <label>
                    {tr('名称')}
                    <input disabled={saving} value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })} />
                  </label>
                  <label>
                    {tr('描述')}
                    <textarea disabled={saving} value={draft.description} onChange={event => setDraft({ ...draft, description: event.target.value })} />
                  </label>

                  {/* 编辑已有资产时仅预览图片；新增时允许从已有素材选择或上传本地图片 */}
                  {draft.id ? (
                    <img className="characterPreview" src={mediaUrl(base, draft.image)} alt="" />
                  ) : (
                    <>
                      <label>
                        {tr('选择已有图片')}
                        <select
                          disabled={saving}
                          value={file ? '' : draft.image}
                          onChange={event => { setFile(undefined); setDraft({ ...draft, image: event.target.value }) }}
                        >
                          <option value="">{tr('选择已有图片')}</option>
                          {images
                            .filter(image => draft.kind === '角色' || !image.story_kind)
                            .map(image => (
                              <option key={image.file} value={image.file}>
                                {image.name}
                              </option>
                            ))}
                        </select>
                      </label>
                      <label>
                        {tr('选择本地图片')}
                        <input
                          type="file"
                          accept="image/*"
                          disabled={saving}
                          onChange={event => {
                            const selected = event.target.files?.[0]

                            if (selected) {
                              setFile(selected)

                              setDraft({ ...draft, image: '', name: draft.name || selected.name.replace(/\.[^.]+$/, '') })
                            }
                          }}
                        />
                      </label>
                    </>
                  )}
                  {error && <div role="alert">{error}</div>}
                </div>

                {/* 底部操作栏：移出分类 / 取消 / 保存 */}
                <div className="characterActions">
                  {draft.id && (
                    <button disabled={saving || busy} onClick={() => void save(true)}>
                      {tr('移出分类')}
                    </button>
                  )}
                  <button disabled={saving} onClick={() => setDraft(undefined)}>
                    {tr('取消')}
                  </button>
                  <button
                    className="primary"
                    disabled={saving || busy || !draft.name.trim() || (!draft.image && !file) || (draft.kind === '角色' && !draft.description.trim())}
                    onClick={() => void save()}
                  >
                    {tr('保存')}
                  </button>
                </div>
              </Dialog.Content>
            </>
          )}
        </Dialog.Portal>
      </Dialog.Root>
    </section>
  )
}

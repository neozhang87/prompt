import { ContextMenu, Dialog } from 'radix-ui'
import { useEffect, useState } from 'react'

import { mediaUrl, type Character, type Project } from '@studio/ipc-client'

import { MarkdownEditor, MarkdownText } from '../../shared/MarkdownEditor'
import { useText } from '../../shared/i18n'

import './characters.css'

type Props = {
  project?: Project
  base: string
  busy: boolean
  onSave: (character: Character, file?: File) => Promise<void>
  onRemove: (id: string) => Promise<void>
  selectedId?: string
  onSelect?: (id: string) => void
}

export function CharacterSidebar({ project, base, busy, onSave, onRemove, selectedId, onSelect }: Props) {
  const tr = useText()

  const [draft, setDraft] = useState<Character>()

  const [file, setFile] = useState<File>()

  const [preview, setPreview] = useState('')

  const [error, setError] = useState('')

  const [contextId, setContextId] = useState<string>()

  const contextCharacter = project?.characters?.find(c => c.id === contextId)

  const selected = project?.characters?.find(c => c.id === selectedId)

  const images = project?.assets.filter(asset => asset.kind === '图片') ?? []

  useEffect(() => {
    if (!file) {
      setPreview('')

      return
    }

    const url = URL.createObjectURL(file)

    setPreview(url)

    return () => URL.revokeObjectURL(url)
  }, [file])

  function edit(character?: Character) {
    setDraft(character ? { ...character } : { id: crypto.randomUUID(), name: '', description: '', image: '', prompt_zh: '', prompt_en: '' })

    setFile(undefined)

    setError('')
  }

  function cancel() {
    setDraft(undefined)

    setFile(undefined)

    setError('')
  }

  async function save() {
    if (!draft || busy) return

    setError('')

    try {
      const appearances = draft.appearances?.map((a, index) => (index === 0 && !file ? { ...a, image: draft.image } : a))

      await onSave({ ...draft, name: draft.name.trim(), description: draft.description.trim(), appearances }, file)

      onSelect?.(draft.id)

      cancel()
    } catch (e) {
      setError(String(e))
    }
  }

  async function remove(character: Character) {
    if (busy || !window.confirm(tr('确定移除角色“{{name}}”吗？', { name: character.name }))) return

    setError('')

    try {
      await onRemove(character.id)

      cancel()
    } catch (e) {
      setError(String(e))
    }
  }

  return (
    <section className="characterNavigator">
      <div className="sidebarHeading">
        <h2>{tr('角色管理')}</h2>
        <div className="characterSidebarActions">
          {selected && (
            <button title={tr('编辑角色')} aria-label={tr('编辑角色')} disabled={busy || !!draft} onClick={() => edit(selected)}>
              ✎
            </button>
          )}
          <button title={tr('新建角色')} aria-label={tr('新建角色')} disabled={!project || busy || !!draft} onClick={() => edit()}>
            ＋
          </button>
        </div>
      </div>
      {!project ? (
        <div className="resourceHint">{tr('请先选择项目')}</div>
      ) : (
        <>
          <Dialog.Root
            open={!!draft}
            onOpenChange={open => {
              if (!open && !busy) cancel()
            }}
          >
            <Dialog.Portal>
              {draft && (
                <>
                  <Dialog.Overlay className="characterOverlay" />
                  <Dialog.Content
                    className="characterDialog"
                    aria-describedby={undefined}
                    onEscapeKeyDown={event => {
                      if (busy) event.preventDefault()
                    }}
                    onPointerDownOutside={event => event.preventDefault()}
                  >
                    <div className="characterDialogHeading">
                      <Dialog.Title>{tr((project.characters ?? []).some(c => c.id === draft.id) ? '编辑角色' : '新建角色')}</Dialog.Title>
                      <Dialog.Close disabled={busy} aria-label={tr('关闭')}>
                        ×
                      </Dialog.Close>
                    </div>
                    <div className="characterForm">
                      <label>
                        {tr('角色名称')}
                        <input value={draft.name} disabled={busy} onChange={e => setDraft({ ...draft, name: e.target.value })} />
                      </label>
                      <div className="characterFields">
                        <div className="characterImageFields">
                          <label>
                            {tr('角色图')}
                            <select
                              aria-label={tr('选择已有图片')}
                              value={file ? '' : draft.image}
                              disabled={busy}
                              onChange={e => { setFile(undefined); setDraft({ ...draft, image: e.target.value }) }}
                            >
                              <option value="">{tr('选择已有图片')}</option>
                              {images.map(asset => (
                                <option key={asset.file} value={asset.file}>
                                  {asset.name}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="characterFile">
                            {tr('选择本地图片')}
                            <input
                              aria-label={tr('选择本地图片')}
                              type="file"
                              accept=".jpg,.jpeg,.png,.webp,.gif,.bmp,.avif"
                              disabled={busy}
                              onChange={e => {
                                const next = e.target.files?.[0]

                                if (next) {
                                  setFile(next)

                                  setDraft({ ...draft, image: '' })
                                }
                              }}
                            />
                          </label>
                          {(preview || draft.image) && <img className="characterPreview" src={preview || mediaUrl(base, draft.image)} alt={tr('角色图')} />}
                        </div>
                        <label className="characterDescription">
                          {tr('角色描述')}
                          <MarkdownEditor
                            value={draft.description}
                            disabled={busy}
                            placeholder={tr('描述角色外形、服装等特征')}
                            onChange={e => setDraft({ ...draft, description: e.target.value })}
                          />
                        </label>
                      </div>
                      {error && <div role="alert">{error}</div>}
                      <div className="characterActions">
                        {(project.characters ?? []).some(c => c.id === draft.id) && (
                          <button className="danger" disabled={busy} onClick={() => void remove(draft)}>
                            {tr('移除角色')}
                          </button>
                        )}
                        <button disabled={busy} onClick={cancel}>
                          {tr('取消')}
                        </button>
                        <button
                          className="primary"
                          disabled={busy || !draft.name.trim() || !draft.description.trim() || (!draft.image && !file)}
                          onClick={() => void save()}
                        >
                          {tr(busy ? '正在保存…' : '保存角色')}
                        </button>
                      </div>
                    </div>
                  </Dialog.Content>
                </>
              )}
            </Dialog.Portal>
          </Dialog.Root>
          <ContextMenu.Root modal={false}>
            <ContextMenu.Trigger asChild disabled={busy || !!draft}>
              <div
                className="characterList"
                onContextMenuCapture={event => {
                  const card = (event.target as HTMLElement).closest<HTMLElement>('[data-character-id]')

                  setContextId(card?.dataset.characterId)
                }}
              >
                {(project.characters ?? []).map(character => (
                  <button
                    className="characterCard"
                    key={character.id}
                    data-character-id={character.id}
                    disabled={busy}
                    aria-pressed={selectedId === character.id}
                    onClick={() => (onSelect ? onSelect(character.id) : edit(character))}
                  >
                    <img src={mediaUrl(base, character.image)} alt="" loading="lazy" />
                    <div className="characterInfo">
                      <strong>{character.name}</strong>
                      <div className="characterSummary">
                        <MarkdownText text={character.description} />
                      </div>
                    </div>
                  </button>
                ))}
                {!project.characters?.length && <div className="resourceHint">{tr('点击＋创建角色')}</div>}
              </div>
            </ContextMenu.Trigger>
            <ContextMenu.Portal>
              <ContextMenu.Content className="characterContextMenu" aria-label={tr('角色管理')}>
                <ContextMenu.Item disabled={busy} onSelect={() => edit()}>
                  {tr('新建角色')}
                </ContextMenu.Item>
                <ContextMenu.Item
                  disabled={busy || !contextCharacter}
                  onSelect={() => {
                    if (contextCharacter) edit(contextCharacter)
                  }}
                >
                  {tr('编辑角色')}
                </ContextMenu.Item>
                <ContextMenu.Separator />
                <ContextMenu.Item
                  className="danger"
                  disabled={busy || !contextCharacter}
                  onSelect={() => {
                    if (contextCharacter) void remove(contextCharacter)
                  }}
                >
                  {tr('删除角色')}
                </ContextMenu.Item>
              </ContextMenu.Content>
            </ContextMenu.Portal>
          </ContextMenu.Root>
          {!draft && error && (
            <div className="resourceHint" role="alert">
              {error}
            </div>
          )}
        </>
      )}
    </section>
  )
}

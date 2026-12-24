import { Dialog } from 'radix-ui'
import { useEffect, useState } from 'react'

import { mediaUrl, type Character, type CharacterAppearance, type Project } from '@studio/ipc-client'

import { MarkdownText } from '../../shared/MarkdownEditor'
import { useText } from '../../shared/i18n'
import { Divider } from '../../shared/layouts/Divider'
import { WorkflowRules } from '../workflow/WorkflowControls'
import { activeRules, appendInputTemplate } from '../workflow/rules'

import { BilingualPromptEditor } from './BilingualPromptEditor'
import { normalizeCharacterPrompts } from './characterPrompts'

import './characters.css'

// Older projects stored a single image. Give that image a stable appearance ID.
export function characterAppearances(character: Character): CharacterAppearance[] {
  return character.appearances?.length ? character.appearances : [{ id: character.id + '-default', name: '普通形象', image: character.image }]
}

type Props = {
  project?: Project
  character?: Character
  base: string
  busy: boolean
  onSave: (character: Character, file?: File, appearanceId?: string) => Promise<void>
  onPromptChange: (id: string, language: 'zh' | 'en', prompt: string) => void
  onDescriptionChange: (id: string, description: string) => void
  modelReady?: boolean
}

export function CharacterWorkspace({ project, character, base, busy, onSave, onPromptChange, onDescriptionChange, modelReady }: Props) {
  const tr = useText()

  const [editingDescription, setEditingDescription] = useState(false)

  const prompts = character ? normalizeCharacterPrompts(character) : undefined

  const [language, setLanguage] = useState<'zh' | 'en'>(() => (prompts?.prompt_en && !prompts.prompt_zh ? 'en' : 'zh'))

  const [draft, setDraft] = useState<CharacterAppearance>()

  const [file, setFile] = useState<File>()

  const [preview, setPreview] = useState('')

  const [error, setError] = useState('')

  const appearances = character ? characterAppearances(character) : []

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

  function openAppearance(appearance?: CharacterAppearance) {
    setError('')

    setFile(undefined)

    setDraft(appearance ? { ...appearance } : { id: crypto.randomUUID(), name: '', image: '' })
  }

  function closeAppearance() {
    setDraft(undefined)

    setFile(undefined)

    setError('')
  }

  async function saveAppearance() {
    if (!character || !draft || busy) return

    const item = { ...draft, name: draft.name.trim() }

    const next = appearances.some(a => a.id === item.id) ? appearances.map(a => (a.id === item.id ? item : a)) : [...appearances, item]

    try {
      await onSave({ ...character, image: next[0].image || character.image, appearances: next }, file, item.id)

      closeAppearance()
    } catch (e) {
      setError(String(e))
    }
  }

  async function removeAppearance() {
    if (!character || !draft || busy || appearances.length <= 1) return

    const next = appearances.filter(a => a.id !== draft.id)

    try {
      await onSave({ ...character, image: next[0].image, appearances: next })

      closeAppearance()
    } catch (e) {
      setError(String(e))
    }
  }

  if (!character)
    return (
      <div className="sectionWelcome">
        <small>{tr('请选择或创建角色')}</small>
      </div>
    )

  return (
    <>
      <div className="sectionTabs">
        <div className="sectionTab" data-active="true">
          <span className="characterTabName">{character.name}</span>
        </div>
      </div>
      <div className="workspace characterWorkspace">
        <section className="characterEditors">
          <section className="editor card characterDescriptionPanel">
            <div className="row panelHeading">
              <h2>{tr('角色形象描述')}</h2>
              <WorkflowRules
                issues={[]}
                project={project}
                field="角色形象描述"
                value={character.description}
                rules={activeRules(project, 'character', [], 'description')}
                onApply={busy ? undefined : text => onDescriptionChange(character.id, text)}
                onInsert={busy ? undefined : template => onDescriptionChange(character.id, appendInputTemplate(character.description, template))}
              />
              <button disabled={busy} onClick={() => setEditingDescription(!editingDescription)}>
                {tr(editingDescription ? '完成' : '编辑')}
              </button>
            </div>
            {editingDescription ? (
              <textarea
                autoFocus
                aria-label={tr('角色形象描述')}
                value={character.description}
                disabled={busy}
                onChange={e => onDescriptionChange(character.id, e.target.value)}
                placeholder={tr('描述角色外形、服装等特征')}
              />
            ) : (
              <div className="markdownEditor">
                <div className="markdownPreview" style={{ cursor: 'auto' }}>
                  {character.description ? <MarkdownText text={character.description} /> : <span className="empty">{tr('暂无角色描述')}</span>}
                </div>
              </div>
            )}
            {error && !draft && <div role="alert">{error}</div>}
          </section>
          <Divider name="characterRows" />
          <section className="card characterGallery">
            <div className="row panelHeading">
              <h2>{tr('角色形象')}</h2>
              <button disabled={busy} onClick={() => openAppearance()}>
                ＋ {tr('添加形象')}
              </button>
            </div>
            <div className="appearanceGrid">
              {appearances.map(appearance => (
                <button key={appearance.id} className="appearanceCard" disabled={busy} onClick={() => openAppearance(appearance)}>
                  <img src={mediaUrl(base, appearance.image)} alt={appearance.name} loading="lazy" />
                  <span>{appearance.id === character.id + '-default' && appearance.name === '普通形象' ? tr('普通形象') : appearance.name}</span>
                </button>
              ))}
            </div>
          </section>
        </section>
        <Divider name="split" />
        <BilingualPromptEditor
          title={tr('角色提示词')}
          values={{ zh: prompts?.prompt_zh ?? '', en: prompts?.prompt_en ?? '' }}
          language={language}
          setLanguage={setLanguage}
          busy={busy}
          modelReady={modelReady}
          actions={
            <WorkflowRules
              issues={[]}
              project={project}
              field={language === 'zh' ? '中文提示词' : '英文提示词'}
              value={language === 'zh' ? (prompts?.prompt_zh ?? '') : (prompts?.prompt_en ?? '')}
              rules={activeRules(project, 'character', [], 'prompt')}
              onApply={busy ? undefined : text => onPromptChange(character.id, language, text)}
              onInsert={
                busy
                  ? undefined
                  : template =>
                      onPromptChange(
                        character.id,
                        language,
                        appendInputTemplate(language === 'zh' ? (prompts?.prompt_zh ?? '') : (prompts?.prompt_en ?? ''), template),
                      )
              }
            />
          }
          onChange={(lang, value) => onPromptChange(character.id, lang, value)}
        />
      </div>

      <Dialog.Root
        open={!!draft}
        onOpenChange={open => {
          if (!open && !busy) closeAppearance()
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
                  <Dialog.Title>{tr(appearances.some(a => a.id === draft.id) ? '编辑形象' : '添加形象')}</Dialog.Title>
                  <Dialog.Close disabled={busy} aria-label={tr('关闭')}>
                    ×
                  </Dialog.Close>
                </div>
                <div className="characterForm">
                  <label>
                    {tr('形象名称')}
                    <input
                      value={draft.name}
                      disabled={busy}
                      placeholder={tr('例如普通形象、施法形象、思考图')}
                      onChange={e => setDraft({ ...draft, name: e.target.value })}
                    />
                  </label>
                  <label>
                    {tr('选择已有图片')}
                    <select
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
                  {error && <div role="alert">{error}</div>}
                  <div className="characterActions">
                    {appearances.length > 1 && appearances.some(a => a.id === draft.id) && (
                      <button className="danger" disabled={busy} onClick={() => void removeAppearance()}>
                        {tr('移除形象')}
                      </button>
                    )}
                    <button disabled={busy} onClick={closeAppearance}>
                      {tr('取消')}
                    </button>
                    <button className="primary" disabled={busy || !draft.name.trim() || (!draft.image && !file)} onClick={() => void saveAppearance()}>
                      {tr('保存形象')}
                    </button>
                  </div>
                </div>
              </Dialog.Content>
            </>
          )}
        </Dialog.Portal>
      </Dialog.Root>
    </>
  )
}

import { useState } from 'react'

import { type Asset, type Character, type Act, type Project } from '@studio/ipc-client'

import { MarkdownEditor } from '../../shared/MarkdownEditor'
import { useText } from '../../shared/i18n'
import { Divider } from '../../shared/layouts/Divider'
import { TemplateSelect, WorkflowRules } from '../workflow/WorkflowControls'
import { resolveSettings } from '../workflow/globalSettings'
import { appendInputTemplate, activeRules, type Issue } from '../workflow/rules'

import { StoryAssets } from './StoryAssets'
import { Stage1Workspace } from './Stage1Workspace'
import { runStage1Checks } from './stage1Checks'
import { buildCleanOverview, getStage1Profile, readStage1State, serializeStage1State, supportsStage1Pipeline, type Stage1State } from './stage1Model'

import './story.css'

const tabs = { overview: '故事概览', scene: '故事大纲', checks: '规则与检查' }

type Props = {
  project: Project
  base: string
  onOpenRole: (id: string) => void
  onSaveCharacter: (character: Character, file?: File) => Promise<void>
  onSaveAsset: (asset: Asset, file?: File) => Promise<void>
  category: Act
  busy: boolean
  issues: Issue[]
  onTemplate: (value: string) => void
  onSettings: () => void
  onChange: (id: string, fields: Partial<Pick<Act, 'overview' | 'scene'>>) => void
  /** 保存独立于 overview 的阶段 1 结构化元数据 */
  onStoryStage?: (storyStage: string, overview?: string) => void
  /** 预留给后端：触发外部 AI 协同（复制拼装好的提示词） */
  onExternalAi?: (field: 'overview' | 'scene', value: string) => void
  /** 预留给后端：触发内部本地模型 AI 扩写 */
  onAiExpand?: (field: 'overview' | 'scene', value: string) => void
}

// 切换视图仅改变显示区域，沿用故事根节点的两个原始文档和保存流程。
export function StoryWorkspace({
  project,
  category,
  busy,
  issues,
  onTemplate,
  onSettings,
  onChange,
  onStoryStage,
  base,
  onOpenRole,
  onSaveCharacter,
  onSaveAsset,
  onExternalAi,
  onAiExpand,
}: Props) {
  const tr = useText()

  const [tab, select] = useState<keyof typeof tabs>('overview')

  const field = tab === 'scene' ? 'scene' : 'overview'

  const value = category[field] ?? ''

  const rules = activeRules(project, 'story', [], field)

  const update = (text: string) => onChange(category.id, { [field]: text })

  const title = tr(field === 'overview' ? '故事简介与创作目标' : '故事大纲')

  const settings = resolveSettings(project)

  const readSetting = (key: string) => {
    const val = settings[key]?.value?.trim()

    return val && !['自动', '未设置', '未限制'].includes(val) ? val : ''
  }

  const specTags = Array.from(
    new Set(
      [
        readSetting('video.aspectRatio'),
        readSetting('camera.cameraSupport'),
        readSetting('art.medium'),
        readSetting('video.episodeDuration') ? tr('正片') + ' ' + readSetting('video.episodeDuration') + 's' : '',
        ...readSetting('business.tags')
          .split(/[,，、]/)
          .map(tag => tag.trim()),
      ].filter(Boolean),
    ),
  )

  const styleAnchor = readSetting('art.styleAnchor')

  const prohibitions = readSetting('business.prohibitions')

  const useStage1 = tab === 'overview' && supportsStage1Pipeline(project.workflow_template)

  const stage1Profile = getStage1Profile(project.workflow_template)

  const stage1State = useStage1 ? readStage1State(project.story_stage, category.overview) : undefined

  const stage1Report = stage1State ? runStage1Checks(stage1State, stage1Profile) : undefined

  function handleStage1Change(next: Stage1State) {
    const serialized = serializeStage1State(next)
    const cleanOverview = buildCleanOverview(next, stage1Profile)
    if (onStoryStage) onStoryStage(serialized, cleanOverview)
    else onChange(category.id, { overview: cleanOverview })
  }

  const checks = (
    <section className="storyBlock">
      <h3>
        {tr('当前阶段检查')}
        <span style={{ marginLeft: 'auto', fontSize: 11, fontWeight: 500, color: issues.length ? '#9a5a0a' : '#2e7d57' }}>
          {issues.length ? `${issues.length} ${tr('项提醒')}` : tr('通过')}
        </span>
      </h3>
      {issues.length ? (
        issues.map(issue => (
          <p key={issue.id} data-level={issue.severity}>
            {tr(issue.message)} {issue.detail}
          </p>
        ))
      ) : (
        <p>{tr('当前轻量检查未发现问题')}</p>
      )}
    </section>
  )

  return (
    <div className="storyRoot">
      <div className="storyBar">
        {(Object.keys(tabs) as (keyof typeof tabs)[]).map(key => (
          <button key={key} aria-pressed={key === tab} onClick={() => select(key)}>
            {tr(tabs[key])}
          </button>
        ))}
        <TemplateSelect value={project.workflow_template} disabled={busy} onChange={onTemplate} />
      </div>

      <div className="workspace storyBody" data-view={tab}>
        {tab === 'checks' ? (
          <section className="storyInfo">
            {checks}
            {(['overview', 'scene'] as const).map(key => {
              const list = activeRules(project, 'story', [], key)

              return (
                <section key={key} className="storyBlock">
                  <h3>
                    {tr(tabs[key])} · {tr('适用创作规则')}
                  </h3>
                  {!list.length && <p>{tr('暂无适用的自定义规则')}</p>}
                  {list.map(rule => (
                    <div key={rule.id}>
                      <strong>{rule.name}</strong>
                      <p>{rule.instructions || rule.input_template}</p>
                    </div>
                  ))}
                </section>
              )
            })}
          </section>
        ) : (
          <section className="left">
            {useStage1 && stage1State && stage1Report ? (
              <Stage1Workspace
                key={project.id}
                project={project}
                state={stage1State}
                profile={stage1Profile}
                report={stage1Report}
                busy={busy}
                onChange={handleStage1Change}
                onSendToOutline={text => {
                  if (!category.scene?.includes(text)) onChange(category.id, { scene: [category.scene, text].filter(Boolean).join('\n\n') })

                  select('scene')
                }}
              />
            ) : (
              <section className="editor card sourceCard">
                <div className="row panelHeading">
                  <h2>{title}</h2>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginLeft: 'auto', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onExternalAi?.(field, value)}
                      title={tr('生成给外部 AI 使用的提示词')}
                      style={{
                        border: '1px solid var(--line, #e2e7e2)',
                        background: 'var(--surface-soft, #f7f9f6)',
                        color: 'var(--text-secondary, #4e5d55)',
                        height: 28,
                        padding: '0 10px',
                        borderRadius: 6,
                        fontSize: 12,
                        fontWeight: 500,
                      }}
                    >
                      {tr('外部 AI 协同')}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onAiExpand?.(field, value)}
                      title={tr('调用本地模型扩写当前内容')}
                      style={{
                        background: 'var(--green, #1f5c45)',
                        color: '#fff',
                        height: 28,
                        padding: '0 10px',
                        borderRadius: 6,
                        fontSize: 12,
                        fontWeight: 600,
                      }}
                    >
                      {tr('AI 扩写')}
                    </button>
                    <WorkflowRules
                      key={field}
                      issues={issues.filter(issue => issue.id !== (field === 'overview' ? 'INPUT.02' : 'INPUT.01'))}
                      rules={rules}
                      project={project}
                      field={title}
                      value={value}
                      onApply={busy ? undefined : update}
                      onInsert={busy ? undefined : text => update(appendInputTemplate(value, text))}
                    />
                  </div>
                </div>

                <MarkdownEditor
                  key={field}
                  value={value}
                  aria-label={title}
                  disabled={busy}
                  onChange={event => update(event.target.value)}
                  placeholder={tr(field === 'overview' ? '写下故事主题、目标受众和创作目标…' : '填写整体规划、剧情结构或逐章大纲…')}
                />
              </section>
            )}

            {tab === 'overview' && (
              <StoryAssets project={project} base={base} busy={busy} onOpenRole={onOpenRole} onSaveCharacter={onSaveCharacter} onSaveAsset={onSaveAsset} />
            )}
          </section>
        )}

        {tab === 'overview' && <Divider name="storyMain" />}

        {tab === 'overview' && (
          <section className="storyInfo">
            <section className="storyBlock">
              <h3>
                {tr('全局设定')}
                <button disabled={busy} onClick={onSettings}>
                  {tr('编辑')}
                </button>
              </h3>
              <strong>{project.name}</strong>
              {!!specTags.length && (
                <div className="storySpecTags">
                  {specTags.map(tag => (
                    <span key={tag}>{tag}</span>
                  ))}
                </div>
              )}
              {useStage1 && (
                <div className="stage1IsolationNote">
                  {tr('纯剧情隔离已生效：画面与美术风格、制作禁令及角色头像不会注入阶段 1～6 提示词，仅在「5. 出片段（制作层）」汇合注入。')}
                </div>
              )}
              <div className="storySpecField">
                <small>
                  {tr('画面与美术风格')}
                  {useStage1 ? `（${tr('制作层隔离')}）` : ''}
                </small>
                <p>{styleAnchor || tr('未设置画面与美术风格')}</p>
              </div>
              <div className="storySpecField storySpecAvoid">
                <small>
                  {tr('禁止出现的内容')}
                  {useStage1 ? `（${tr('制作层隔离')}）` : ''}
                </small>
                <p>{prohibitions || tr('未设置禁止内容')}</p>
              </div>
            </section>
            {useStage1 && stage1Report ? (
              <section className="storyBlock">
                <h3>
                  {tr('阶段 1 质检门')}
                  <span
                    style={{
                      marginLeft: 'auto',
                      fontSize: 11,
                      fontWeight: 600,
                      color: stage1Report.p0Count ? '#a23b28' : stage1Report.p1Count ? '#9a5a0a' : '#2e7d57',
                    }}
                  >
                    {stage1Report.p0Count ? `${stage1Report.p0Count} 项 P0 阻断` : stage1Report.p1Count ? `${stage1Report.p1Count} 项提醒` : tr('通过')}
                  </span>
                </h3>
                {stage1Report.issues.length ? (
                  stage1Report.issues.map(issue => (
                    <div key={issue.id} className="stage1CheckItem" data-severity={issue.severity}>
                      <span>
                        <strong>[{issue.severity}]</strong> {issue.message}
                      </span>
                      <small>{issue.suggestion}</small>
                    </div>
                  ))
                ) : (
                  <p>{tr('当前阶段确定性硬检全部通过')}</p>
                )}
              </section>
            ) : (
              checks
            )}
          </section>
        )}
      </div>
    </div>
  )
}

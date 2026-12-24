import type { Asset, Character, Project, Act } from '@studio/ipc-client'

import { Icon } from '../../shared/Icon'
import { MarkdownEditor } from '../../shared/MarkdownEditor'
import { useText } from '../../shared/i18n'
import { Divider } from '../../shared/layouts/Divider'
import { TemplateSelect, NodeSelect, WorkflowRules } from '../workflow/WorkflowControls'
import { fieldHints, nodeKind, inspectDraft, activeRules, categoryAncestors, appendInputTemplate, type RuleScope } from '../workflow/rules'

import { StoryWorkspace } from './StoryWorkspace'
import { ROOT_ID } from './tree'

type Props = {
  onSettings: () => void
  base: string
  onOpenRole: (id: string) => void
  onSaveCharacter: (character: Character, file?: File) => Promise<void>
  onSaveAsset: (asset: Asset, file?: File) => Promise<void>
  category: Act
  project?: Project
  onTemplate: (value: string) => void
  busy: boolean
  onChange: (id: string, fields: Pick<Partial<Act>, 'overview' | 'scene' | 'node_kind'>) => void
  onStoryStage?: (storyStage: string, overview?: string) => void
}

export function CategoryWorkspace({
  category,
  project,
  onTemplate,
  busy,
  onChange,
  onStoryStage,
  onSettings,
  base,
  onOpenRole,
  onSaveCharacter,
  onSaveAsset,
}: Props) {
  const tr = useText()

  const kind = category.id === ROOT_ID ? 'story' : nodeKind(category)

  const issues = inspectDraft(kind, category.overview ?? '', category.scene ?? '', project?.workflow_template, project)

  const parents = project ? categoryAncestors(project, category.id) : []

  const parentKinds: RuleScope[] = category.id === ROOT_ID ? [] : ['story', ...parents.map(nodeKind)]

  if (category.id === ROOT_ID && project)
    return (
      <StoryWorkspace
        onSaveCharacter={onSaveCharacter}
        onSaveAsset={onSaveAsset}
        base={base}
        onOpenRole={onOpenRole}
        project={project}
        category={category}
        busy={busy}
        issues={issues}
        onTemplate={onTemplate}
        onSettings={onSettings}
        onChange={onChange}
        onStoryStage={onStoryStage}
      />
    )

  return (
    <div className="workspace categoryWorkspace">
      {(['overview', 'scene'] as const).map((field, index) => {
        const label = tr(field === 'overview' ? '章节概要' : '剧本 / 场景')

        const value = category[field] ?? ''

        return (
          <section key={field} className={index === 0 ? 'left' : 'right'}>
            <section className="editor card sourceCard">
              <div className="row panelHeading">
                <h2>
                  <Icon name="pen" />
                  {label}
                </h2>
                {index === 0 && (
                  <>
                    {category.id === ROOT_ID ? (
                      <TemplateSelect value={project?.workflow_template} disabled={busy} onChange={onTemplate} />
                    ) : (
                      <NodeSelect category={category} disabled={busy} onChange={node_kind => onChange(category.id, { node_kind })} />
                    )}
                  </>
                )}
                <WorkflowRules
                  key={category.id}
                  issues={issues.filter(issue => issue.id !== (field === 'overview' ? 'INPUT.02' : 'INPUT.01'))}
                  field={label}
                  value={value}
                  onApply={busy ? undefined : text => onChange(category.id, { [field]: text })}
                  rules={activeRules(project, kind, parentKinds, field)}
                  project={project}
                  parents={parents}
                  onInsert={busy ? undefined : template => onChange(category.id, { [field]: appendInputTemplate(value, template) })}
                />
                <button disabled={busy || !value} onClick={() => onChange(category.id, { [field]: '' })}>
                  <Icon name="trash" />
                  {tr('清空')}
                </button>
              </div>
              <MarkdownEditor
                key={category.id}
                value={value}
                aria-label={label}
                disabled={busy}
                onChange={event => onChange(category.id, { [field]: event.target.value })}
                placeholder={tr(fieldHints[kind][field])}
              />
            </section>
          </section>
        )
      })}
      <Divider name="split" />
    </div>
  )
}

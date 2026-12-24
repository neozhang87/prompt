import type { GlobalSetting, Project } from '@studio/ipc-client'

import common from './templates/common.json'

export type Field = {
  id: string
  label: string
  type: string
  default: string
  constraint: string
  key?: string
  options?: string[]
  description?: string
  unit?: string
  min?: number
  step?: number
  visibleWhen?: { field: string; not: string }
  retired?: boolean
}

type Group = { id: string; name: string; fields: Field[]; sections?: Group[] }

type Template = {
  id: string
  name: string
  description?: string
  use?: string
  baseTemplate?: string
  basicFields?: string[]
  basicGroups?: { id: string; name: string; fields: string[] }[]
  defaults: Record<string, string>
  constraints?: Record<string, string>
  businessFields: Field[]
}

const modules = import.meta.glob<{ default: Template }>('./templates/*.json', { eager: true })

const definitions = Object.entries(modules)
  .filter(([path]) => !path.endsWith('/common.json'))
  .map(([, module]) => module.default)

export const settingsTemplates = Object.fromEntries(definitions.map(item => [item.id, item]))

export function ruleTemplate(id?: string | null) {
  return settingsTemplates[id ?? '']?.baseTemplate ?? id
}

export function settingGroups(id?: string | null): Group[] {
  const template = settingsTemplates[id ?? 'blank@1'] ?? settingsTemplates['blank@1']

  return (common.groups as Group[]).map(group => ({
    ...group,
    fields: [...group.fields, ...(group.id === 'business' ? template.businessFields : [])].map(field => ({
      ...field,
      default: template.defaults[group.id + '.' + field.id] ?? field.default,
      constraint: template.constraints?.[group.id + '.' + field.id] ?? field.constraint,
    })),
  }))
}
/** 基本设定是字段的界面分组，保留原有的存储路径和规则匹配范围。 */
export function editorSettingGroups(templateId?: string | null) {
  const all = settingGroups(templateId).map(group => ({
    ...group,
    fields: group.fields.filter(field => !field.retired).map(field => ({ ...field, key: group.id + '.' + field.id })),
  }))

  const fieldsByKey = new Map(all.flatMap(group => group.fields.map(field => [field.key, field] as const)))

  const selectedTemplate = settingsTemplates[templateId ?? '']

  const configuredKeys = selectedTemplate?.basicFields ?? (selectedTemplate?.basicGroups ?? common.basicGroups).flatMap(section => section.fields)

  const basicKeySet = new Set(configuredKeys)

  const basicSections = (selectedTemplate?.basicGroups ?? common.basicGroups)
    .map(section => ({
      id: section.id,
      name: section.name,
      fields: Array.from(new Set(section.fields))
        .filter(key => basicKeySet.has(key))
        .flatMap(key => {
          const field = fieldsByKey.get(key)

          return field ? [field] : []
        }),
    }))
    .filter(section => section.fields.length > 0)

  const basicKeys = configuredKeys

  const groupedKeys = new Set(basicSections.flatMap(section => section.fields.map(field => field.key)))

  const ungrouped = Array.from(new Set(basicKeys))
    .filter(key => !groupedKeys.has(key))
    .flatMap(key => {
      const field = fieldsByKey.get(key)

      return field ? [field] : []
    })

  if (ungrouped.length) basicSections.push({ id: 'other', name: '其他常用设定', fields: ungrouped })

  const basic = basicSections.flatMap(section => section.fields)

  const basicSet = new Set(basic.map(field => field.key))

  return [
    { id: 'basic', name: '基本设定', fields: basic, sections: basicSections },
    ...all.map(group => ({ ...group, fields: group.fields.filter(field => !basicSet.has(field.key)) })).filter(group => group.fields.length > 0),
  ]
}

export function resolveSettings(project: Project, templateId = project.workflow_template): Record<string, GlobalSetting> {
  const settings: Record<string, GlobalSetting> = {}

  for (const group of settingGroups(templateId)) {
    for (const field of group.fields) {
      const key = group.id + '.' + field.id

      const previous = project.global_settings?.[key]

      settings[key] =
        previous?.custom !== false && previous
          ? previous
          : {
              label: group.name + ' / ' + field.label + (field.unit ? ' (' + field.unit + ')' : ''),
              value: field.default ?? '',
              constraint: field.constraint,
              custom: false,
            }
    }
  }

  for (const group of settingGroups(templateId))
    for (const field of group.fields) {
      const key = group.id + '.' + field.id

      settings[key] = { ...settings[key], active: settingVisible(field, settings) }
    }

  return settings
}

export function settingVisible(field: Field, values: Record<string, GlobalSetting>) {
  return !field.retired && (!field.visibleWhen || values[field.visibleWhen.field]?.value !== field.visibleWhen.not)
}

export function globalSettingsText(project?: Project) {
  if (!project) return ''

  const values = resolveSettings(project)

  const lines = settingGroups(project.workflow_template).flatMap(group =>
    group.fields.flatMap(field => {
      if (!settingVisible(field, values)) return []

      const setting = values[group.id + '.' + field.id]

      if (!setting?.value.trim() || ['自动', '未设置', '未限制'].includes(setting.value)) return []

      const value =
        field.type === 'asset'
          ? setting.value
              .split('、')
              .map(file => project.assets.find(asset => asset.file === file)?.name ?? file)
              .join('、')
          : setting.value

      const constraint = setting.constraint === 'locked' ? '强制' : setting.constraint === 'reference' ? '参考' : '默认'

      return [setting.label + '（' + constraint + '）：' + value]
    }),
  )

  return [project.zh, ...lines].filter(Boolean).join('\n')
}

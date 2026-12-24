import { useState } from 'react'

import type { Project, GlobalSetting } from '@studio/ipc-client'

import { MarkdownEditor } from '../../shared/MarkdownEditor'
import { useText } from '../../shared/i18n'
import { resolveSettings, editorSettingGroups, settingVisible, type Field } from '../workflow/globalSettings'

import './globalSettings.css'

type Props = { project: Project; disabled: boolean; onChange: (project: Project) => void }

const constraints = [
  ['locked', '强制锁定'],
  ['default', '默认继承'],
  ['reference', '参考设定'],
] as const

function FieldInput({
  field,
  setting,
  project,
  disabled,
  onChange,
}: {
  field: Field
  setting: GlobalSetting
  project: Project
  disabled: boolean
  onChange: (value: string) => void
}) {
  const tr = useText()

  const value = setting.value

  const label = tr(field.label)

  if (field.type === 'boolean') {
    return (
      <div className="globalBoolean">
        <label>
          <input type="checkbox" aria-label={label} disabled={disabled} checked={value === 'true'} onChange={event => onChange(String(event.target.checked))} />
          {tr(value === '' ? '未设置' : value === 'true' ? '已开启' : '已关闭')}
        </label>
        {value !== '' && (
          <button type="button" disabled={disabled} onClick={() => onChange('')}>
            {tr('清除')}
          </button>
        )}
      </div>
    )
  }

  if (field.type === 'select') {
    const options = field.options ?? []

    return (
      <select aria-label={label} disabled={disabled} value={value} onChange={event => onChange(event.target.value)}>
        <option value="">{tr('未设置')}</option>
        {value && !options.includes(value) && <option value={value}>{value}</option>}
        {options.map(option => (
          <option key={option} value={option}>
            {tr(option === 'true' ? '是' : option === 'false' ? '否' : option)}
          </option>
        ))}
      </select>
    )
  }

  if (field.type === 'multiSelect' || field.type === 'asset') {
    const selected = new Set(value.split('、').filter(Boolean))

    const options =
      field.type === 'asset'
        ? project.assets.filter(asset => asset.kind === '图片').map(asset => ({ id: asset.file, label: asset.name }))
        : (field.options ?? []).map(option => ({ id: option, label: option }))

    return (
      <div className="globalOptionList" role="group" aria-label={label}>
        {options.map(option => (
          <label key={option.id}>
            <input
              type="checkbox"
              disabled={disabled}
              checked={selected.has(option.id)}
              onChange={event => {
                if (event.target.checked) selected.add(option.id)
                else selected.delete(option.id)

                onChange([...selected].join('、'))
              }}
            />
            {option.label}
          </label>
        ))}
        {!options.length && <small>{tr('暂无可选项')}</small>}
      </div>
    )
  }

  if (field.type === 'textarea' || field.type === 'fieldGroup') {
    return (
      <textarea
        aria-label={label}
        disabled={disabled}
        value={value}
        placeholder={field.type === 'fieldGroup' ? '例如：主色 #F4D9B7，辅助色 #8CBBAA' : ''}
        onChange={event => onChange(event.target.value)}
      />
    )
  }

  if (field.type === 'number')
    return (
      <div className="globalNumber">
        <input
          type="number"
          aria-label={label}
          disabled={disabled}
          value={value}
          min={field.min ?? 0}
          step={field.step ?? 'any'}
          onChange={event => onChange(event.target.value)}
        />
        <span>{field.unit}</span>
      </div>
    )

  return (
    <input
      aria-label={label}
      disabled={disabled}
      value={value}
      placeholder={field.type === 'tags' ? '用逗号分隔多个标签' : ''}
      onChange={event => onChange(event.target.value)}
    />
  )
}

export function GlobalSettings({ project, disabled, onChange }: Props) {
  const tr = useText()

  const groups = editorSettingGroups(project.workflow_template)

  const basicGroups = (groups.find(item => item.id === 'basic')?.sections ?? []).map(item => ({ ...item, id: 'basic:' + item.id }))

  const advancedGroups = groups.filter(item => item.id !== 'basic')

  const [selection, setSelected] = useState(() => basicGroups[0]?.id ?? advancedGroups[0]?.id ?? 'legacy')

  const selected =
    selection === 'legacy' || [...basicGroups, ...advancedGroups].some(item => item.id === selection)
      ? selection
      : (basicGroups[0]?.id ?? advancedGroups[0]?.id ?? 'legacy')

  const basic = selected.startsWith('basic:')

  const values = resolveSettings(project)

  const group = [...basicGroups, ...advancedGroups].find(item => item.id === selected)

  const hiddenCount = group?.fields.filter(field => !settingVisible(field, values)).length ?? 0

  function update(key: string, patch: Partial<GlobalSetting>) {
    onChange({ ...project, global_settings: { ...values, [key]: { ...values[key], ...patch, custom: true } } })
  }

  return (
    <div className="globalSettings">
      <nav aria-label={tr('全局设定分类')}>
        <div className="globalBasicLabel">{tr('基本设定')}</div>
        {basicGroups.map(item => (
          <button type="button" className="globalAdvancedNav" key={item.id} aria-pressed={selected === item.id} onClick={() => setSelected(item.id)}>
            {tr(item.name)}
          </button>
        ))}
        <div className="globalAdvancedLabel">{tr('高级设定')}</div>
        {advancedGroups.map(item => {
          const lockedCount = item.fields.filter(field => settingVisible(field, values) && values[field.key]?.constraint === 'locked').length

          return (
            <button type="button" className="globalAdvancedNav" key={item.id} aria-pressed={selected === item.id} onClick={() => setSelected(item.id)}>
              <span>{tr(item.name)}</span>
              {lockedCount > 0 && (
                <small className="globalLockedCount">
                  {lockedCount} {tr('锁')}
                </small>
              )}
            </button>
          )
        })}
        <button type="button" className="globalAdvancedNav" aria-pressed={selected === 'legacy'} onClick={() => setSelected('legacy')}>
          {tr('补充设定')}
        </button>
      </nav>
      <section className="globalSettingsContent" key={selected} data-basic={basic} data-advanced={!basic}>
        {group ? (
          <>
            <div className="globalGroupTitle">
              <div>
                <h3>{tr(group.name)}</h3>
                {hiddenCount > 0 && (
                  <small className="globalHiddenCount">
                    {tr('已按条件隐藏')} {hiddenCount} {tr('项，数据保留')}
                  </small>
                )}
              </div>
              <button
                type="button"
                disabled={disabled}
                onClick={() => {
                  const next = { ...values }

                  for (const field of group.fields) {
                    const key = field.key as string

                    next[key] = { ...next[key], value: field.default, constraint: field.constraint, custom: false }
                  }

                  onChange({ ...project, global_settings: next })
                }}
              >
                {tr('恢复本组默认值')}
              </button>
            </div>
            <div className="globalSettingsGrid">
              {group.fields
                .filter(field => settingVisible(field, values))
                .map(field => {
                  const key = field.key as string

                  const setting = values[key]

                  return (
                    <div
                      key={key}
                      className="globalField"
                      data-field={field.key}
                      data-wide={['textarea', 'fieldGroup', 'multiSelect', 'asset'].includes(field.type)}
                    >
                      <div className="globalFieldHeading" title={field.description}>
                        <strong>{tr(field.label)}</strong>
                      </div>
                      <div className="globalFieldControl">
                        <FieldInput field={field} setting={setting} project={project} disabled={disabled} onChange={value => update(key, { value })} />
                      </div>
                      {!basic && (
                        <select
                          className="globalConstraint"
                          data-constraint={setting.constraint}
                          aria-label={tr(field.label) + ' · ' + tr('约束级别')}
                          disabled={disabled}
                          value={setting.constraint}
                          onChange={event => update(key, { constraint: event.target.value })}
                        >
                          {constraints.map(([id, label]) => (
                            <option key={id} value={id}>
                              {tr(label)}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  )
                })}
            </div>
          </>
        ) : (
          <>
            <h3>{tr('补充设定')}</h3>
            <MarkdownEditor
              aria-label={tr('中文设定')}
              disabled={disabled}
              value={project.zh}
              onChange={event => onChange({ ...project, zh: event.target.value })}
              placeholder={tr('补充贯穿项目的设定和未涵盖的制作要求…')}
            />
          </>
        )}
      </section>
    </div>
  )
}

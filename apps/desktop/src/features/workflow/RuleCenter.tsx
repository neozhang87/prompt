import { Dialog } from 'radix-ui'
import { useState } from 'react'

import type { Project, WorkflowRule } from '@studio/ipc-client'

import { useText } from '../../shared/i18n'

import { builtinDefinition, managedRules } from './builtinRules'
import { ruleScopes, ruleFields } from './rules'

import './workflow.css'

type Props = {
  project?: Project
  selectedId?: string
  busy: boolean
  onSelect: (id: string) => void
  onSave: (rule: WorkflowRule) => void
}

const categoryOf = (rule: WorkflowRule) => builtinDefinition(rule.id)?.category ?? '自定义规则'

const isBaseline = (rule: WorkflowRule) => !builtinDefinition(rule.id) && rule.scope === 'story' && rule.field === 'overview' && rule.input_template != null

// 左侧筛选规则分类，主区域以卡片展示规则及其启用状态。
export function RuleSidebar({ project, selectedId, onSelect }: Props) {
  const tr = useText()

  const rules = project ? managedRules(project) : []

  const categories = Array.from(new Set(rules.map(categoryOf)))

  return (
    <>
      <div className="sidebarHeading">
        <h2>{tr('规则管理')}</h2>
      </div>
      {project ? (
        <div className="ruleSidebarList ruleCategoryList">
          {['all', ...categories].map(category => (
            <button
              key={category}
              type="button"
              className="ruleCategoryItem"
              aria-pressed={(selectedId ?? 'all') === category}
              onClick={() => onSelect(category)}
            >
              <span>{tr(category === 'all' ? '全部规则' : category)}</span>
              <small>{category === 'all' ? rules.length : rules.filter(rule => categoryOf(rule) === category).length}</small>
            </button>
          ))}
        </div>
      ) : (
        <p className="ruleEmpty">{tr('请先打开项目')}</p>
      )}
    </>
  )
}

export function RuleWorkspace({ project, selectedId, busy, onSave, onRemove, onSelect }: Props & { onRemove: (id: string) => void }) {
  const tr = useText()

  const [draft, setDraft] = useState<WorkflowRule>()

  const [deleteId, setDeleteId] = useState<string>()

  const [query, setQuery] = useState('')

  if (!project)
    return (
      <div className="sectionWelcome">
        <small>{tr('请先打开项目')}</small>
      </div>
    )

  const rules = managedRules(project)

  const selected = selectedId ?? 'all'

  const visible = rules.filter(
    rule =>
      (selected === 'all' || categoryOf(rule) === selected) &&
      [rule.name, rule.instructions, rule.id].some(text => text.toLowerCase().includes(query.trim().toLowerCase())),
  )

  const baselines = visible.filter(isBaseline)

  const checks = visible.filter(rule => !isBaseline(rule))

  const builtin = draft ? builtinDefinition(draft.id) : undefined

  function create(baseline: boolean) {
    setDraft({
      id: crypto.randomUUID(),
      name: baseline ? tr('新建基准区块') : tr('新规则'),
      scope: baseline ? 'story' : 'project',
      field: baseline ? 'overview' : 'all',
      enabled: true,
      inherit: true,
      instructions: '',
      ...(baseline ? { input_template: '' } : {}),
    })
  }

  function patch(fields: Partial<WorkflowRule>) {
    setDraft(previous => (previous ? { ...previous, ...fields } : previous))
  }

  function card(rule: WorkflowRule) {
    const definition = builtinDefinition(rule.id)

    const baseline = isBaseline(rule)

    const scopes = definition?.scopes ?? [rule.scope]

    const engine = definition?.engine ?? 'semantic'

    return (
      <article key={rule.id} className="ruleCard" data-enabled={rule.enabled} data-baseline={baseline}>
        <header>
          <strong>{rule.name || tr('新规则')}</strong>
          <button
            type="button"
            className="ruleCardSwitch"
            role="switch"
            aria-label={rule.name + ' · ' + tr('启用规则')}
            aria-checked={rule.enabled}
            disabled={busy}
            onClick={() => onSave({ ...rule, enabled: !rule.enabled })}
          >
            <span />
          </button>
        </header>
        {!baseline && (
          <div className="ruleCardTags">
            <span data-engine={engine}>{tr(engine === 'code' ? '程序检查' : engine === 'mixed' ? '程序与语义检查' : 'AI 语义检查')}</span>
            <span>{scopes.map(scope => tr(ruleScopes[scope as keyof typeof ruleScopes] ?? scope)).join(' · ')}</span>
            {!!definition?.templates?.length && <span title={definition.templates.join(' / ')}>{tr('模板专项')}</span>}
          </div>
        )}
        <p>{rule.instructions || tr('尚未填写规则内容')}</p>
        {baseline && rule.input_template && <p className="ruleCardTemplate">{rule.input_template}</p>}
        <footer>
          <small>{definition ? definition.id + ' · ' + tr(definition.category) : tr(rule.enabled ? '已启用' : '已停用')}</small>
          <button disabled={busy} onClick={() => setDraft({ ...rule })}>
            {tr('编辑规则')}
          </button>
          {!definition && (
            <button className="danger" disabled={busy} onClick={() => setDeleteId(rule.id)}>
              {tr('删除')}
            </button>
          )}
        </footer>
      </article>
    )
  }

  return (
    <section className="ruleBoard">
      <div className="ruleBoardToolbar">
        <h2>{tr(selected === 'all' ? '规则管理' : selected)}</h2>
        <small>
          {visible.filter(rule => rule.enabled).length} / {visible.length} {tr('已启用')}
        </small>
        <input aria-label={tr('搜索规则')} placeholder={tr('搜索规则')} value={query} onChange={event => setQuery(event.target.value)} />
        <button className="outline" disabled={busy} onClick={() => create(false)}>
          ＋ {tr('新增规则')}
        </button>
      </div>
      <div className="ruleBoardScroll">
        {(selected === 'all' || selected === '自定义规则') && (
          <section className="ruleBoardSection">
            <div className="ruleBoardSectionTitle">
              <h3>{tr('创作基准与输入模板')}</h3>
              <small>
                {baselines.length} {tr('项')}
              </small>
              <button className="outline" disabled={busy} onClick={() => create(true)}>
                ＋ {tr('新增基准区块')}
              </button>
            </div>
            {baselines.length ? <div className="ruleCardGrid">{baselines.map(card)}</div> : <div className="ruleBoardEmpty">{tr('暂无基准区块')}</div>}
          </section>
        )}
        <section className="ruleBoardSection">
          <div className="ruleBoardSectionTitle">
            <h3>{tr('质检检查规则')}</h3>
            <small>
              {checks.length} {tr('项')}
            </small>
          </div>
          {checks.length ? <div className="ruleCardGrid">{checks.map(card)}</div> : <div className="ruleBoardEmpty">{tr('没有匹配的规则')}</div>}
        </section>
      </div>
      <Dialog.Root
        open={!!draft}
        onOpenChange={open => {
          if (!open) setDraft(undefined)
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="ruleDialogOverlay" />
          {draft && (
            <Dialog.Content className="ruleEditDialog" aria-describedby={undefined}>
              <header>
                <Dialog.Title>{tr('编辑规则')}</Dialog.Title>
                <Dialog.Close aria-label={tr('关闭')}>×</Dialog.Close>
              </header>
              <div className="ruleForm">
                <label>
                  {tr('规则名称')}
                  <input disabled={busy} readOnly={!!builtin} value={draft.name} onChange={event => patch({ name: event.target.value })} />
                </label>
                <div className="ruleFormGrid">
                  <label>
                    {tr('执行引擎')}
                    <input readOnly value={tr(builtin?.engine === 'code' ? '程序检查' : builtin?.engine === 'mixed' ? '程序与语义检查' : 'AI 语义检查')} />
                  </label>
                  <label>
                    {tr('作用域')}
                    {builtin ? (
                      <input
                        readOnly
                        value={builtin.scopes.map(scope => tr(ruleScopes[scope as keyof typeof ruleScopes] ?? scope)).join(' / ')}
                        title={builtin.scopes.map(scope => tr(ruleScopes[scope as keyof typeof ruleScopes] ?? scope)).join(' / ')}
                      />
                    ) : (
                      <select disabled={busy} value={draft.scope} onChange={event => patch({ scope: event.target.value })}>
                        {Object.entries(ruleScopes).map(([id, label]) => (
                          <option key={id} value={id}>
                            {tr(label)}
                          </option>
                        ))}
                      </select>
                    )}
                  </label>
                </div>
                <label className="ruleInstructionsLabel">
                  {tr('规则说明')}
                  <textarea
                    aria-label={tr('规则说明')}
                    rows={3}
                    readOnly={!!builtin}
                    disabled={busy}
                    value={draft.instructions}
                    onChange={event => patch({ instructions: event.target.value })}
                  />
                </label>
                <details className="ruleEditAdvanced" open={isBaseline(draft) || undefined}>
                  <summary>{tr('更多设置')}</summary>
                  <label>
                    {tr('适用字段')}
                    {builtin ? (
                      <input readOnly value={builtin.fields.map(field => tr(ruleFields[field as keyof typeof ruleFields] ?? field)).join(' / ')} />
                    ) : (
                      <select disabled={busy} value={draft.field} onChange={event => patch({ field: event.target.value })}>
                        {Object.entries(ruleFields).map(([id, label]) => (
                          <option key={id} value={id}>
                            {tr(label)}
                          </option>
                        ))}
                      </select>
                    )}
                  </label>
                  <div className="ruleSwitches">
                    <label>
                      <input
                        type="checkbox"
                        role="switch"
                        disabled={busy}
                        checked={draft.enabled}
                        onChange={event => patch({ enabled: event.target.checked })}
                      />
                      {tr('启用规则')}
                    </label>
                    {!builtin && (
                      <label>
                        <input
                          type="checkbox"
                          role="switch"
                          disabled={busy || ['project', 'character', 'clip'].includes(draft.scope)}
                          checked={draft.scope === 'project' || draft.inherit}
                          onChange={event => patch({ inherit: event.target.checked })}
                        />
                        {tr('下级继承')}
                      </label>
                    )}
                  </div>
                  {!builtin && (
                    <label>
                      {tr('输入模板（可选）')}
                      <textarea
                        aria-label={tr('输入模板（可选）')}
                        value={draft.input_template ?? ''}
                        disabled={busy}
                        onChange={event => patch({ input_template: event.target.value })}
                      />
                    </label>
                  )}
                  {builtin && (
                    <small>
                      {builtin.id} · {tr(builtin.category)}
                      {builtin.templates?.length ? ' · ' + builtin.templates.join(' / ') : ''}
                    </small>
                  )}
                </details>
              </div>
              <footer>
                <Dialog.Close className="outline">{tr('取消')}</Dialog.Close>
                <button
                  className="primary"
                  disabled={busy || !draft.name.trim()}
                  onClick={() => {
                    onSave(draft)

                    setDraft(undefined)

                    if (!rules.some(rule => rule.id === draft.id)) {
                      onSelect('all')

                      setQuery('')
                    }
                  }}
                >
                  {tr('保存规则')}
                </button>
              </footer>
            </Dialog.Content>
          )}
        </Dialog.Portal>
      </Dialog.Root>
      <Dialog.Root
        open={!!deleteId}
        onOpenChange={open => {
          if (!open) setDeleteId(undefined)
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="ruleDialogOverlay" />
          <Dialog.Content className="ruleEditDialog ruleDeleteDialog" aria-describedby={undefined}>
            <header>
              <Dialog.Title>{tr('确认删除规则')}</Dialog.Title>
            </header>
            <p>{rules.find(rule => rule.id === deleteId)?.name}</p>
            <footer>
              <Dialog.Close className="outline">{tr('取消')}</Dialog.Close>
              <button
                className="danger"
                disabled={busy}
                onClick={() => {
                  if (deleteId) onRemove(deleteId)

                  setDeleteId(undefined)
                }}
              >
                {tr('删除')}
              </button>
            </footer>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </section>
  )
}

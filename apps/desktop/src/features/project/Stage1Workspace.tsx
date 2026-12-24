/**
 * @file Stage1Workspace.tsx
 * @description 阶段 1 纯剧情工作台：1A 极简种子与方向提案卡 → 1B 立项设定包（story_bible.md，唯一真相源）。
 *
 * 彻底解决「只有一句话却面对多个空白框」的问题：
 * - 用户输入区只保留必填 1 句想法 + 少量选填纯剧情约束；
 * - AI 输出区由本地扩写或外部 AI 协同按统一 JSON Schema 产出提案卡 / 立项设定包；
 * - 用户只需挑选、行内微调、单卡/单模块重绘与拍板锁定。
 */
import { Dialog } from 'radix-ui'
import { useState } from 'react'

import type { Project } from '@studio/ipc-client'

import { ExternalCollabDrawer } from './ExternalCollabDrawer'
import { type Stage1CheckReport } from './stage1Checks'
import {
  BIBLE_MODULES,
  SOURCE_LABELS,
  createCharacter,
  createProposal,
  ensureBibleShape,
  hasBibleContent,
  renderStoryBibleMarkdown,
  resolvePureStoryDefaults,
  type BibleModuleKey,
  type Stage1Bible,
  type Stage1Character,
  type Stage1CharacterRole,
  type Stage1Profile,
  type Stage1Proposal,
  type Stage1State,
  type Stage1StepId,
} from './stage1Model'

import './stage1.css'

type Props = {
  project: Project
  state: Stage1State
  profile: Stage1Profile
  report: Stage1CheckReport
  busy: boolean
  onChange: (next: Stage1State) => void
  onSendToOutline?: (markdown: string) => void
}

type DrawerTarget = {
  step: Stage1StepId
  redrawProposalId?: string
  redrawModule?: BibleModuleKey
  autoRunLocal?: boolean
}

export function Stage1Workspace({ project, state, profile, report, busy, onChange, onSendToOutline }: Props) {
  const [drawer, setDrawer] = useState<DrawerTarget | null>(null)
  const [editingProposalId, setEditingProposalId] = useState<string | null>(null)
  const [showOptional, setShowOptional] = useState(Boolean(state.seed.scale || state.seed.toneAudience || state.seed.preferencesAvoid))
  const [exportOpen, setExportOpen] = useState(false)
  const [copyStatus, setCopyStatus] = useState('')
  const [checkedNotice, setCheckedNotice] = useState(false)

  const defaults = resolvePureStoryDefaults(project)
  const bible = ensureBibleShape(state.bible)
  const selectedProposal = state.proposals.find(p => p.id === state.selectedProposalId)
  const bibleFilled = hasBibleContent(bible)
  const blockedCharIds = new Set(report.issues.filter(i => i.severity === 'P0' && i.module === 'characters' && i.targetId).map(i => i.targetId!))
  const step1bP0Issues = report.issues.filter(i => i.step === '1b' && i.severity === 'P0')

  function updateSeed(patch: Partial<Stage1State['seed']>) {
    onChange({ ...state, seed: { ...state.seed, ...patch }, locked: false })
  }

  function updateProposal(id: string, patch: Partial<Stage1Proposal>) {
    onChange({
      ...state,
      proposals: state.proposals.map(p => (p.id === id ? { ...p, ...patch, source: 'manual', edited: true } : p)),
      locked: false,
    })
  }

  function removeProposal(id: string) {
    const nextProposals = state.proposals.filter(p => p.id !== id)
    onChange({
      ...state,
      proposals: nextProposals,
      selectedProposalId: state.selectedProposalId === id ? (nextProposals[0]?.id ?? '') : state.selectedProposalId,
      locked: false,
    })
    if (editingProposalId === id) setEditingProposalId(null)
  }

  function addManualProposal() {
    const fresh = createProposal('manual')
    fresh.title = `备选方向 ${state.proposals.length + 1}`
    fresh.logline = state.seed.idea.trim()
    onChange({
      ...state,
      proposals: [...state.proposals, fresh],
      selectedProposalId: state.selectedProposalId || fresh.id,
      locked: false,
    })
    setEditingProposalId(fresh.id)
  }

  function updateBibleModule<K extends BibleModuleKey>(key: K, value: Stage1Bible[K]) {
    const manualSet = new Set(state.manualModules)
    manualSet.add(key)
    onChange({
      ...state,
      bible: { ...bible, [key]: value },
      moduleSources: { ...state.moduleSources, [key]: 'manual' },
      manualModules: Array.from(manualSet),
      locked: false,
    })
  }

  function updateCharacter(id: string, patch: Partial<Stage1Character>) {
    updateBibleModule(
      'characters',
      bible.characters.map(c => (c.id === id ? { ...c, ...patch } : c)),
    )
  }

  function addCharacter(role: Stage1CharacterRole) {
    updateBibleModule('characters', [...bible.characters, createCharacter(role)])
  }

  function removeCharacter(id: string) {
    updateBibleModule(
      'characters',
      bible.characters.filter(c => c.id !== id),
    )
  }

  function enterStage1B(openCollab = false) {
    // 若 1B 定位表为空且已选定 1A 提案卡，自动预填定位起点（仍保留来源为手改或等待外部/本地展开）
    let nextState: Stage1State = { ...state, activePhase: '1b' }
    if (selectedProposal && !bible.positioning.title && !bible.positioning.logline) {
      nextState = {
        ...nextState,
        bible: {
          ...bible,
          positioning: {
            ...bible.positioning,
            title: selectedProposal.title,
            logline: selectedProposal.logline,
            genre: selectedProposal.genreTags.join(' / '),
            scale: state.seed.scale || defaults.scale || profile.defaultScale,
            coreHook: selectedProposal.openingHook,
          },
          progression: {
            ...bible.progression,
            coreLoop: bible.progression.coreLoop || selectedProposal.coreLoop,
          },
        },
      }
    }
    onChange(nextState)
    if (openCollab) setDrawer({ step: 'stage1b' })
  }

  function toggleLock() {
    if (!state.locked) {
      if (!report.canLockBible) {
        setCheckedNotice(true)
        return
      }
      onChange({ ...state, locked: true, lockedAt: new Date().toISOString() })
    } else {
      onChange({ ...state, locked: false, lockedAt: undefined })
    }
  }

  const bibleMarkdown = renderStoryBibleMarkdown(state, profile)
  const currentStep: Stage1StepId = state.activePhase === '1b' ? 'stage1b' : 'stage1a'

  return (
    <section className="stage1Card">
      <header className="stage1Header">
        <div className="stage1TitleGroup">
          <strong>故事简介与创作目标 · 阶段 1</strong>
          <span className="stage1PureBadge">纯剧情层 · 隔离画风与资产</span>
        </div>
        <div className="stage1Actions">
          <button type="button" className="stage1Btn" disabled={busy} onClick={() => setDrawer({ step: currentStep })}>
            外部 AI 协同
          </button>
          <button
            type="button"
            className="stage1Btn stage1BtnPrimary"
            disabled={busy || !state.seed.idea.trim()}
            onClick={() => setDrawer({ step: currentStep, autoRunLocal: true })}
          >
            扩写
          </button>
          {bibleFilled && (
            <button
              type="button"
              className="stage1Btn"
              disabled={busy}
              onClick={() => {
                setCopyStatus('')
                setExportOpen(true)
              }}
            >
              导出 story_bible.md
            </button>
          )}
          <button type="button" className="stage1Btn" onClick={() => setCheckedNotice(true)}>
            检测{report.p0Count ? ` · ${report.p0Count} 阻断` : report.p1Count ? ` · ${report.p1Count} 提醒` : ' · 通过'}
          </button>
        </div>
      </header>

      <div className="stage1PhaseBar">
        <button type="button" className="stage1PhaseTab" aria-pressed={state.activePhase === '1a'} onClick={() => onChange({ ...state, activePhase: '1a' })}>
          <span>1A · 方向提案</span>
          <small>({state.proposals.length} 张)</small>
        </button>
        <span className="stage1PhaseArrow">→</span>
        <button type="button" className="stage1PhaseTab" aria-pressed={state.activePhase === '1b'} onClick={() => enterStage1B(false)}>
          <span>1B · 立项设定包 story_bible</span>
          {state.locked && <small>· 已锁定</small>}
        </button>
        <div className="stage1PhaseStatus">
          {state.locked ? (
            <span className="stage1PureBadge">已锁定唯一真相源</span>
          ) : selectedProposal ? (
            <span>已拍板：《{selectedProposal.title || '未命名方向'}》</span>
          ) : (
            <span>先填 1 句想法，再生成或协同方向提案</span>
          )}
        </div>
      </div>

      <div className="stage1Scroll">
        {checkedNotice && (
          <div className="stage1Banner" data-tone={report.p0Count ? 'error' : report.p1Count ? 'warn' : 'ok'} role="status">
            <strong>
              {report.p0Count
                ? `确定性硬检发现 ${report.p0Count} 项 P0 阻断、${report.p1Count} 项 P1 提醒`
                : report.p1Count
                  ? `P0 硬检全部通过，另有 ${report.p1Count} 项 P1 优化建议`
                  : '阶段 1 确定性硬检全部通过'}
            </strong>
            {report.issues.slice(0, 3).map(issue => (
              <span key={issue.id}>
                [{issue.severity}] {issue.message}
              </span>
            ))}
          </div>
        )}

        {state.activePhase === '1a' ? (
          <>
            {/* 1A Minimal Seed Input */}
            <section className="stage1SeedCard">
              <div className="stage1Field">
                <label htmlFor="stage1-seed-idea">
                  一句话想法（必填）
                  <span style={{ fontWeight: 400, color: '#6b7d74' }}>仅写核心人物、异常起点与冲突，不必填满所有框</span>
                </label>
                <textarea
                  id="stage1-seed-idea"
                  rows={2}
                  disabled={busy}
                  value={state.seed.idea}
                  placeholder={profile.ideaPlaceholder}
                  onChange={e => updateSeed({ idea: e.target.value })}
                />
              </div>

              <div className="stage1SeedRow">
                <div className="stage1Segmented" role="group" aria-label="提案生成模式">
                  <button type="button" disabled={busy} aria-pressed={state.seed.mode === 'diverge'} onClick={() => updateSeed({ mode: 'diverge' })}>
                    发散对比（2～3 套）
                  </button>
                  <button type="button" disabled={busy} aria-pressed={state.seed.mode === 'deepen'} onClick={() => updateSeed({ mode: 'deepen' })}>
                    仅深化当前想法
                  </button>
                </div>

                <button type="button" className="stage1Btn" onClick={() => setShowOptional(v => !v)}>
                  {showOptional ? '收起选填约束' : '展开选填约束（体量 / 基调 / 纯剧情雷区）'}
                </button>
              </div>

              {showOptional && (
                <div className="stage1OptionalGrid">
                  <div className="stage1Field">
                    <label htmlFor="stage1-seed-scale">体量规格（选填）</label>
                    <input
                      id="stage1-seed-scale"
                      disabled={busy}
                      value={state.seed.scale}
                      placeholder={defaults.scale ? `默认沿用全局设定：${defaults.scale}` : profile.scalePlaceholder}
                      onChange={e => updateSeed({ scale: e.target.value })}
                    />
                  </div>
                  <div className="stage1Field">
                    <label htmlFor="stage1-seed-tone">情绪基调与受众（选填）</label>
                    <input
                      id="stage1-seed-tone"
                      disabled={busy}
                      value={state.seed.toneAudience}
                      placeholder={defaults.toneAudience ? `默认沿用：${defaults.toneAudience}` : profile.tonePlaceholder}
                      onChange={e => updateSeed({ toneAudience: e.target.value })}
                    />
                  </div>
                  <div className="stage1Field">
                    <label htmlFor="stage1-seed-avoid">创作偏好与纯剧情雷区（选填）</label>
                    <input
                      id="stage1-seed-avoid"
                      disabled={busy}
                      value={state.seed.preferencesAvoid}
                      placeholder={profile.avoidPlaceholder}
                      onChange={e => updateSeed({ preferencesAvoid: e.target.value })}
                    />
                  </div>
                </div>
              )}

              {state.legacyDraft && (
                <details style={{ fontSize: 12, color: '#53665c' }}>
                  <summary style={{ cursor: 'pointer' }}>查看旧版草案原文（已安全剥离内部标记并迁移）</summary>
                  <pre style={{ whiteSpace: 'pre-wrap', margin: '6px 0 0', fontSize: 12 }}>{state.legacyDraft}</pre>
                </details>
              )}
            </section>

            {/* 1A Proposals Deck */}
            <div className="stage1SectionHead">
              <h3>
                方向提案卡（AI 产出 / 挑选拍板）
                <span style={{ fontWeight: 400, color: '#6b7d74', fontSize: 12 }}>{state.proposals.length} 套候选</span>
              </h3>
              <div className="stage1Actions">
                <button type="button" className="stage1Btn" disabled={busy} onClick={addManualProposal}>
                  + 手动新增提案卡
                </button>
              </div>
            </div>

            {state.proposals.length === 0 ? (
              <div className="stage1EmptyGuide">
                <strong>只需一句想法，即可产出 2～3 套差异化方向提案卡</strong>
                <p>
                  不再面对一堆空白输入框：填好上方「一句话想法」后，点击「外部 AI 协同」（推荐用于创意发散）或「扩写」（本地 4B 模型），自动按统一 JSON Schema
                  生成提案卡供你对比、微调与拍板。
                </p>
                <div className="stage1Actions">
                  <button type="button" className="stage1Btn stage1BtnPrimary" disabled={busy} onClick={() => setDrawer({ step: 'stage1a' })}>
                    打开外部 AI 协同（1A）
                  </button>
                  <button
                    type="button"
                    className="stage1Btn"
                    disabled={busy || !state.seed.idea.trim()}
                    onClick={() => setDrawer({ step: 'stage1a', autoRunLocal: true })}
                  >
                    本地 4B 生成提案卡
                  </button>
                </div>
              </div>
            ) : (
              <div className="stage1ProposalGrid">
                {state.proposals.map((proposal, index) => {
                  const selected = proposal.id === state.selectedProposalId
                  const editing = editingProposalId === proposal.id
                  return (
                    <article key={proposal.id} className="stage1ProposalCard" data-selected={selected}>
                      <div className="stage1ProposalTop">
                        <h4>
                          {index + 1}. {proposal.title || '未命名方向'}
                        </h4>
                        <div className="stage1Actions">
                          <span className="stage1SourceBadge" data-source={proposal.source}>
                            {SOURCE_LABELS[proposal.source]}
                          </span>
                          {proposal.edited && <span className="stage1ProtectedBadge">手改保护</span>}
                        </div>
                      </div>

                      {editing ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                          <div className="stage1Field">
                            <span>暂定剧名</span>
                            <input aria-label="提案暂定剧名" value={proposal.title} onChange={e => updateProposal(proposal.id, { title: e.target.value })} />
                          </div>
                          <div className="stage1Field">
                            <span>题材标签（用顿号或逗号分隔）</span>
                            <input
                              aria-label="提案题材标签"
                              value={proposal.genreTags.join('、')}
                              onChange={e =>
                                updateProposal(proposal.id, {
                                  genreTags: e.target.value
                                    .split(/[,，、/|]/)
                                    .map(s => s.trim())
                                    .filter(Boolean),
                                })
                              }
                            />
                          </div>
                          <div className="stage1Field">
                            <span>核心 Logline</span>
                            <textarea
                              aria-label="提案 Logline"
                              rows={2}
                              value={proposal.logline}
                              onChange={e => updateProposal(proposal.id, { logline: e.target.value })}
                            />
                          </div>
                          <div className="stage1Field">
                            <span>{profile.coreLoopLabel}</span>
                            <textarea
                              aria-label={profile.coreLoopLabel}
                              rows={2}
                              value={proposal.coreLoop}
                              onChange={e => updateProposal(proposal.id, { coreLoop: e.target.value })}
                            />
                          </div>
                          <div className="stage1Field">
                            <span>{profile.openingHookLabel}</span>
                            <textarea
                              aria-label={profile.openingHookLabel}
                              rows={2}
                              value={proposal.openingHook}
                              onChange={e => updateProposal(proposal.id, { openingHook: e.target.value })}
                            />
                          </div>
                        </div>
                      ) : (
                        <>
                          {proposal.genreTags.length > 0 && (
                            <div className="stage1TagRow">
                              {proposal.genreTags.map(tag => (
                                <span key={tag} className="stage1Tag">
                                  {tag}
                                </span>
                              ))}
                            </div>
                          )}
                          <div className="stage1ProposalMeta">
                            <div>
                              <small>核心 Logline</small>
                              <span>{proposal.logline || '（待补充）'}</span>
                            </div>
                            <div>
                              <small>{profile.coreLoopLabel}</small>
                              <span>{proposal.coreLoop || '（待补充）'}</span>
                            </div>
                            <div>
                              <small>{profile.openingHookLabel}</small>
                              <span>{proposal.openingHook || '（待补充）'}</span>
                            </div>
                            {proposal.differentiator && (
                              <div>
                                <small>差异化看点</small>
                                <span>{proposal.differentiator}</span>
                              </div>
                            )}
                          </div>
                        </>
                      )}

                      <div className="stage1ProposalFoot">
                        <button
                          type="button"
                          className={selected ? 'stage1Btn stage1BtnPrimary' : 'stage1Btn'}
                          disabled={busy}
                          onClick={() => onChange({ ...state, selectedProposalId: proposal.id, locked: false })}
                        >
                          {selected ? '✓ 已选定此方向' : '选定此方向'}
                        </button>
                        <button type="button" className="stage1Btn" disabled={busy} onClick={() => setEditingProposalId(editing ? null : proposal.id)}>
                          {editing ? '完成微调' : '微调'}
                        </button>
                        <button
                          type="button"
                          className="stage1Btn"
                          disabled={busy}
                          onClick={() => setDrawer({ step: 'stage1a', redrawProposalId: proposal.id })}
                        >
                          单卡重绘
                        </button>
                        <button type="button" className="stage1Btn stage1BtnDanger" disabled={busy} onClick={() => removeProposal(proposal.id)}>
                          删除
                        </button>
                      </div>
                    </article>
                  )
                })}
              </div>
            )}

            {selectedProposal && (
              <div className="stage1AdvanceBar">
                <div>
                  <strong>已拍板方向：《{selectedProposal.title || '未命名方向'}》</strong>
                  <div style={{ fontSize: 12, color: '#456355', marginTop: 2 }}>
                    下一步将展开 5 大模块立项设定包（story_bible.md），作为阶段 2 总大纲与后续分集的唯一真相源。
                  </div>
                </div>
                <div className="stage1Actions">
                  <button type="button" className="stage1Btn" disabled={busy} onClick={() => enterStage1B(false)}>
                    进入 1B 编辑设定包
                  </button>
                  <button type="button" className="stage1Btn stage1BtnPrimary" disabled={busy} onClick={() => enterStage1B(true)}>
                    基于此方向生成立项设定包 (1B) →
                  </button>
                </div>
              </div>
            )}
          </>
        ) : (
          <>
            {/* 1B Top Lock Bar */}
            <div className="stage1AdvanceBar">
              <div>
                <strong>立项设定包（story_bible.md · 唯一真相源）</strong>
                <div style={{ fontSize: 12, color: '#456355', marginTop: 2 }}>
                  {selectedProposal
                    ? `承接方向：《${selectedProposal.title || '未命名'}》`
                    : '提示：建议先在 1A 选定方向提案卡，也可直接通过外部 AI 协同或手动完善 5 大模块。'}
                </div>
              </div>
              <div className="stage1Actions">
                <button type="button" className="stage1Btn" onClick={() => onChange({ ...state, activePhase: '1a' })}>
                  ← 返回 1A 提案
                </button>
                <button type="button" className="stage1Btn" disabled={busy} onClick={() => setDrawer({ step: 'stage1b' })}>
                  外部 AI 协同生成 / 修订 1B
                </button>
                <button
                  type="button"
                  className={state.locked ? 'stage1Btn' : 'stage1Btn stage1BtnPrimary'}
                  disabled={busy || (!state.locked && !report.canLockBible)}
                  onClick={toggleLock}
                >
                  {state.locked ? '解锁修订' : '锁定真相源'}
                </button>
                {state.locked && onSendToOutline && (
                  <button type="button" className="stage1Btn stage1BtnPrimary" disabled={busy} onClick={() => onSendToOutline(bibleMarkdown)}>
                    同步到故事大纲（阶段 2）→
                  </button>
                )}
              </div>
            </div>

            {step1bP0Issues.length > 0 && (
              <div className="stage1Banner" data-tone="error" role="alert">
                <strong>锁定门禁：还有 {step1bP0Issues.length} 项 P0 阻断未清零（全部清零后方可锁定为唯一真相源）</strong>
                {step1bP0Issues.map(issue => (
                  <span key={issue.id}>• {issue.message}</span>
                ))}
              </div>
            )}

            {/* Module 1: Positioning */}
            <section className="stage1ModuleCard">
              <div className="stage1ModuleHead">
                <h4>
                  {BIBLE_MODULES[0].label}
                  <span className="stage1SourceBadge" data-source={state.moduleSources.positioning}>
                    {SOURCE_LABELS[state.moduleSources.positioning]}
                  </span>
                  {state.manualModules.includes('positioning') && <span className="stage1ProtectedBadge">手改保护</span>}
                </h4>
                <button
                  type="button"
                  className="stage1Btn"
                  disabled={busy || state.locked}
                  onClick={() => setDrawer({ step: 'stage1b', redrawModule: 'positioning' })}
                >
                  单模块重绘
                </button>
              </div>
              <div className="stage1Grid2">
                <div className="stage1Field">
                  <label htmlFor="bible-pos-title">剧名</label>
                  <input
                    id="bible-pos-title"
                    disabled={busy || state.locked}
                    value={bible.positioning.title}
                    onChange={e => updateBibleModule('positioning', { ...bible.positioning, title: e.target.value })}
                  />
                </div>
                <div className="stage1Field">
                  <label htmlFor="bible-pos-genre">题材与类型</label>
                  <input
                    id="bible-pos-genre"
                    disabled={busy || state.locked}
                    value={bible.positioning.genre}
                    onChange={e => updateBibleModule('positioning', { ...bible.positioning, genre: e.target.value })}
                  />
                </div>
                <div className="stage1Field">
                  <label htmlFor="bible-pos-audience">目标受众</label>
                  <input
                    id="bible-pos-audience"
                    disabled={busy || state.locked}
                    value={bible.positioning.audience}
                    onChange={e => updateBibleModule('positioning', { ...bible.positioning, audience: e.target.value })}
                  />
                </div>
                <div className="stage1Field">
                  <label htmlFor="bible-pos-scale">体量规格</label>
                  <input
                    id="bible-pos-scale"
                    disabled={busy || state.locked}
                    value={bible.positioning.scale}
                    placeholder={state.seed.scale || defaults.scale || profile.defaultScale}
                    onChange={e => updateBibleModule('positioning', { ...bible.positioning, scale: e.target.value })}
                  />
                </div>
              </div>
              <div className="stage1Field">
                <label htmlFor="bible-pos-logline">核心 Logline</label>
                <textarea
                  id="bible-pos-logline"
                  rows={2}
                  disabled={busy || state.locked}
                  value={bible.positioning.logline}
                  onChange={e => updateBibleModule('positioning', { ...bible.positioning, logline: e.target.value })}
                />
              </div>
              <div className="stage1Grid2">
                <div className="stage1Field">
                  <label htmlFor="bible-pos-tone">情绪基调</label>
                  <input
                    id="bible-pos-tone"
                    disabled={busy || state.locked}
                    value={bible.positioning.tone}
                    onChange={e => updateBibleModule('positioning', { ...bible.positioning, tone: e.target.value })}
                  />
                </div>
                <div className="stage1Field">
                  <label htmlFor="bible-pos-hook">核心卖点 / 追看钩子</label>
                  <input
                    id="bible-pos-hook"
                    disabled={busy || state.locked}
                    value={bible.positioning.coreHook}
                    onChange={e => updateBibleModule('positioning', { ...bible.positioning, coreHook: e.target.value })}
                  />
                </div>
              </div>
            </section>

            {/* Module 2: Core Rules */}
            <section className="stage1ModuleCard">
              <div className="stage1ModuleHead">
                <h4>
                  {BIBLE_MODULES[1].label}
                  <span className="stage1SourceBadge" data-source={state.moduleSources.coreRules}>
                    {SOURCE_LABELS[state.moduleSources.coreRules]}
                  </span>
                  {state.manualModules.includes('coreRules') && <span className="stage1ProtectedBadge">手改保护</span>}
                </h4>
                <button
                  type="button"
                  className="stage1Btn"
                  disabled={busy || state.locked}
                  onClick={() => setDrawer({ step: 'stage1b', redrawModule: 'coreRules' })}
                >
                  单模块重绘
                </button>
              </div>
              <div className="stage1Grid2">
                <div className="stage1Field">
                  <label htmlFor="bible-rules-premise">核心设定 / 能力规则</label>
                  <textarea
                    id="bible-rules-premise"
                    rows={2}
                    disabled={busy || state.locked}
                    value={bible.coreRules.premise}
                    onChange={e => updateBibleModule('coreRules', { ...bible.coreRules, premise: e.target.value })}
                  />
                </div>
                <div className="stage1Field">
                  <label htmlFor="bible-rules-trigger">触发机制</label>
                  <textarea
                    id="bible-rules-trigger"
                    rows={2}
                    disabled={busy || state.locked}
                    value={bible.coreRules.trigger}
                    onChange={e => updateBibleModule('coreRules', { ...bible.coreRules, trigger: e.target.value })}
                  />
                </div>
                <div className="stage1Field">
                  <label htmlFor="bible-rules-cost">代价与上限</label>
                  <textarea
                    id="bible-rules-cost"
                    rows={2}
                    disabled={busy || state.locked}
                    value={bible.coreRules.costLimit}
                    onChange={e => updateBibleModule('coreRules', { ...bible.coreRules, costLimit: e.target.value })}
                  />
                </div>
                <div className="stage1Field">
                  <label htmlFor="bible-rules-taboos">绝对禁区（纯剧情红线）</label>
                  <textarea
                    id="bible-rules-taboos"
                    rows={2}
                    disabled={busy || state.locked}
                    value={bible.coreRules.hardTaboos}
                    onChange={e => updateBibleModule('coreRules', { ...bible.coreRules, hardTaboos: e.target.value })}
                  />
                </div>
              </div>
            </section>

            {/* Module 3: Characters (Pure Story Only + Antagonist Motivation Gate) */}
            <section className="stage1ModuleCard">
              <div className="stage1ModuleHead">
                <h4>
                  {BIBLE_MODULES[2].label}
                  <span className="stage1SourceBadge" data-source={state.moduleSources.characters}>
                    {SOURCE_LABELS[state.moduleSources.characters]}
                  </span>
                  {state.manualModules.includes('characters') && <span className="stage1ProtectedBadge">手改保护</span>}
                </h4>
                <div className="stage1Actions">
                  <button type="button" className="stage1Btn" disabled={busy || state.locked} onClick={() => addCharacter('protagonist')}>
                    + 主角
                  </button>
                  <button type="button" className="stage1Btn" disabled={busy || state.locked} onClick={() => addCharacter('antagonist')}>
                    + 反派
                  </button>
                  <button type="button" className="stage1Btn" disabled={busy || state.locked} onClick={() => addCharacter('ally')}>
                    + 盟友
                  </button>
                  <button
                    type="button"
                    className="stage1Btn"
                    disabled={busy || state.locked}
                    onClick={() => setDrawer({ step: 'stage1b', redrawModule: 'characters' })}
                  >
                    单模块重绘
                  </button>
                </div>
              </div>

              {bible.characters.length === 0 ? (
                <div className="stage1EmptyGuide" style={{ padding: 14 }}>
                  <p>仅记录纯剧情职能、真实动机、冲突关系与语言指纹（voice_sheet）；人物外貌与定妆图请留在制作层「角色管理」。</p>
                </div>
              ) : (
                <div className="stage1CharList">
                  {bible.characters.map((char, idx) => {
                    const isBlocked = blockedCharIds.has(char.id)
                    return (
                      <div key={char.id} className="stage1CharCard" data-blocked={isBlocked}>
                        <div className="stage1SeedRow">
                          <strong style={{ fontSize: 12.5 }}>
                            人物 #{idx + 1} · {char.name || '未命名'}（{profile.roleLabels[char.role]}）
                          </strong>
                          <button type="button" className="stage1Btn stage1BtnDanger" disabled={busy || state.locked} onClick={() => removeCharacter(char.id)}>
                            移除
                          </button>
                        </div>

                        {isBlocked && (
                          <div className="stage1CharAlert" role="alert">
                            P0 阻断：{char.role === 'antagonist' ? '反派必须填写具体真实的利益或情感动机（至少 6 字）' : '请补全人物必填信息'}
                          </div>
                        )}

                        <div className="stage1Grid2">
                          <div className="stage1Field">
                            <span>姓名</span>
                            <input
                              aria-label={`人物${idx + 1}姓名`}
                              disabled={busy || state.locked}
                              value={char.name}
                              onChange={e => updateCharacter(char.id, { name: e.target.value })}
                            />
                          </div>
                          <div className="stage1Field">
                            <span>纯剧情职能</span>
                            <select
                              aria-label={`人物${idx + 1}职能`}
                              disabled={busy || state.locked}
                              value={char.role}
                              onChange={e => updateCharacter(char.id, { role: e.target.value as Stage1CharacterRole })}
                            >
                              {(Object.keys(profile.roleLabels) as Stage1CharacterRole[]).map(role => (
                                <option key={role} value={role}>
                                  {profile.roleLabels[role]}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="stage1Field">
                            <span>核心目标</span>
                            <input
                              aria-label={`人物${idx + 1}核心目标`}
                              disabled={busy || state.locked}
                              value={char.goal}
                              onChange={e => updateCharacter(char.id, { goal: e.target.value })}
                            />
                          </div>
                          <div className="stage1Field">
                            <span>缺陷 / 隐秘</span>
                            <input
                              aria-label={`人物${idx + 1}缺陷隐秘`}
                              disabled={busy || state.locked}
                              value={char.flawOrSecret}
                              onChange={e => updateCharacter(char.id, { flawOrSecret: e.target.value })}
                            />
                          </div>
                        </div>

                        <div className="stage1Field">
                          <span>
                            真实利益 / 情感动机
                            {char.role === 'antagonist' && profile.requireAntagonistMotivation && (
                              <strong style={{ color: '#a23b28', fontSize: 11 }}>（反派必填 · P0 门禁）</strong>
                            )}
                          </span>
                          <input
                            aria-label={`人物${idx + 1}真实动机`}
                            disabled={busy || state.locked}
                            value={char.motivation}
                            placeholder="例：为保住家族典当行不破产，必须在季度结算前收齐三件真品抵债"
                            onChange={e => updateCharacter(char.id, { motivation: e.target.value })}
                          />
                        </div>

                        <div className="stage1Grid2">
                          <div className="stage1Field">
                            <span>冲突关系网</span>
                            <input
                              aria-label={`人物${idx + 1}冲突关系`}
                              disabled={busy || state.locked}
                              value={char.relationship}
                              onChange={e => updateCharacter(char.id, { relationship: e.target.value })}
                            />
                          </div>
                          <div className="stage1Field">
                            <span>语言指纹（voice_sheet）</span>
                            <input
                              aria-label={`人物${idx + 1}语言指纹`}
                              disabled={busy || state.locked}
                              value={char.voiceSheet}
                              placeholder="短句直给、称呼习惯、口头禅与禁忌词"
                              onChange={e => updateCharacter(char.id, { voiceSheet: e.target.value })}
                            />
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </section>

            {/* Module 4: Progression */}
            <section className="stage1ModuleCard">
              <div className="stage1ModuleHead">
                <h4>
                  {BIBLE_MODULES[3].label}
                  <span className="stage1SourceBadge" data-source={state.moduleSources.progression}>
                    {SOURCE_LABELS[state.moduleSources.progression]}
                  </span>
                  {state.manualModules.includes('progression') && <span className="stage1ProtectedBadge">手改保护</span>}
                </h4>
                <button
                  type="button"
                  className="stage1Btn"
                  disabled={busy || state.locked}
                  onClick={() => setDrawer({ step: 'stage1b', redrawModule: 'progression' })}
                >
                  单模块重绘
                </button>
              </div>
              <div className="stage1Field">
                <label htmlFor="bible-prog-loop">{profile.coreLoopLabel}</label>
                <textarea
                  id="bible-prog-loop"
                  rows={2}
                  disabled={busy || state.locked}
                  value={bible.progression.coreLoop}
                  onChange={e => updateBibleModule('progression', { ...bible.progression, coreLoop: e.target.value })}
                />
              </div>
              <div className="stage1Grid2">
                <div className="stage1Field">
                  <label htmlFor="bible-prog-escalation">阶梯升级路线（前 → 中 → 后）</label>
                  <textarea
                    id="bible-prog-escalation"
                    rows={2}
                    disabled={busy || state.locked}
                    value={bible.progression.escalationPath}
                    onChange={e => updateBibleModule('progression', { ...bible.progression, escalationPath: e.target.value })}
                  />
                </div>
                <div className="stage1Field">
                  <label htmlFor="bible-prog-tension">持续追看张力机制</label>
                  <textarea
                    id="bible-prog-tension"
                    rows={2}
                    disabled={busy || state.locked}
                    value={bible.progression.tensionMechanism}
                    onChange={e => updateBibleModule('progression', { ...bible.progression, tensionMechanism: e.target.value })}
                  />
                </div>
              </div>
            </section>

            {/* Module 5: Rhythm Anchors */}
            <section className="stage1ModuleCard">
              <div className="stage1ModuleHead">
                <h4>
                  {BIBLE_MODULES[4].label}
                  <span className="stage1SourceBadge" data-source={state.moduleSources.rhythmAnchors}>
                    {SOURCE_LABELS[state.moduleSources.rhythmAnchors]}
                  </span>
                  {state.manualModules.includes('rhythmAnchors') && <span className="stage1ProtectedBadge">手改保护</span>}
                </h4>
                <button
                  type="button"
                  className="stage1Btn"
                  disabled={busy || state.locked}
                  onClick={() => setDrawer({ step: 'stage1b', redrawModule: 'rhythmAnchors' })}
                >
                  单模块重绘
                </button>
              </div>
              <div className="stage1Field">
                <label htmlFor="bible-anchor-open">{profile.anchorLabels.goldenOpening}</label>
                <textarea
                  id="bible-anchor-open"
                  rows={2}
                  disabled={busy || state.locked}
                  value={bible.rhythmAnchors.goldenOpening}
                  onChange={e => updateBibleModule('rhythmAnchors', { ...bible.rhythmAnchors, goldenOpening: e.target.value })}
                />
              </div>
              <div className="stage1Grid2">
                <div className="stage1Field">
                  <label htmlFor="bible-anchor-paywall">{profile.anchorLabels.paywallHooks}</label>
                  <textarea
                    id="bible-anchor-paywall"
                    rows={2}
                    disabled={busy || state.locked}
                    value={bible.rhythmAnchors.paywallHooks}
                    onChange={e => updateBibleModule('rhythmAnchors', { ...bible.rhythmAnchors, paywallHooks: e.target.value })}
                  />
                </div>
                <div className="stage1Field">
                  <label htmlFor="bible-anchor-finale">{profile.anchorLabels.finaleTone}</label>
                  <textarea
                    id="bible-anchor-finale"
                    rows={2}
                    disabled={busy || state.locked}
                    value={bible.rhythmAnchors.finaleTone}
                    onChange={e => updateBibleModule('rhythmAnchors', { ...bible.rhythmAnchors, finaleTone: e.target.value })}
                  />
                </div>
              </div>
            </section>
          </>
        )}
      </div>

      {/* Right Slide-Over External AI Collab Drawer */}
      <ExternalCollabDrawer
        open={drawer !== null}
        onOpenChange={open => {
          if (!open) setDrawer(null)
        }}
        step={drawer?.step ?? currentStep}
        state={state}
        profile={profile}
        project={project}
        busy={busy}
        redrawProposalId={drawer?.redrawProposalId}
        redrawModule={drawer?.redrawModule}
        autoRunLocal={drawer?.autoRunLocal}
        onMerge={next => {
          onChange(next)
          setCheckedNotice(true)
        }}
      />

      {/* Export story_bible.md Modal */}
      <Dialog.Root open={exportOpen} onOpenChange={setExportOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="collabOverlay" />
          <Dialog.Content className="stage1ExportModal" aria-describedby={undefined}>
            <header className="collabDrawerHeader">
              <Dialog.Title>导出立项设定包（story_bible.md）</Dialog.Title>
              <Dialog.Close className="stage1Btn" aria-label="关闭导出弹窗">
                ×
              </Dialog.Close>
            </header>
            <div className="collabDrawerBody">
              <textarea className="collabCodeArea" aria-label="story_bible.md 内容" rows={18} readOnly value={bibleMarkdown} />
              {copyStatus && (
                <div className="stage1Banner" data-tone="ok" role="status">
                  {copyStatus}
                </div>
              )}
            </div>
            <footer className="collabDrawerFooter">
              <Dialog.Close className="stage1Btn">关闭</Dialog.Close>
              <div className="stage1Actions">
                <button
                  type="button"
                  className="stage1Btn"
                  onClick={() =>
                    navigator.clipboard.writeText(bibleMarkdown).then(
                      () => setCopyStatus('已复制 story_bible.md 到剪贴板'),
                      () => setCopyStatus('无法访问剪贴板，请手动全选复制'),
                    )
                  }
                >
                  复制 Markdown
                </button>
                {onSendToOutline && (
                  <button
                    type="button"
                    className="stage1Btn stage1BtnPrimary"
                    onClick={() => {
                      onSendToOutline(bibleMarkdown)
                      setExportOpen(false)
                    }}
                  >
                    同步到故事大纲（阶段 2）
                  </button>
                )}
              </div>
            </footer>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </section>
  )
}

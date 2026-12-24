/**
 * @file ExternalCollabDrawer.tsx
 * @description 阶段 1（1A/1B）右侧滑出式「外部 AI 协同」抽屉。
 *
 * 4 步闭环：
 * 1. 生成并复制带 [PROMPT_STUDIO_TASK] 信封的纯净提示词（支持直出协议版 / 多轮共创版，共用本地扩写协议）；
 * 2. 整段粘贴外部 AI 回复或触发本地 4B 扩写；
 * 3. 三层容错解析（Layer 1 代码硬解析 → Layer 2 本地 4B 无损抽取 → Layer 3 防串台与过期哈希校验）；
 * 4. 字段级差异预览与勾选合入（支持手改保护、来源角标、保留 rawReply 原始备份）。
 */
import { Dialog } from 'radix-ui'
import { useEffect, useMemo, useRef, useState } from 'react'

import { agentReply, stop, type Project } from '@studio/ipc-client'

import { BIBLE_MODULES, type BibleModuleKey, type Stage1Profile, type Stage1State, type Stage1StepId } from './stage1Model'
import {
  applyStage1AMerge,
  applyStage1BMerge,
  buildLocalExtractionPrompt,
  compileStage1Prompt,
  computeStage1ADiff,
  computeStage1BDiff,
  parseStage1Reply,
  type ParsedStage1Reply,
  type PromptMode,
  type Stage1DiffItem,
} from './stage1Protocol'

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  step: Stage1StepId
  state: Stage1State
  profile: Stage1Profile
  project?: Project
  busy: boolean
  redrawProposalId?: string
  redrawModule?: BibleModuleKey
  autoRunLocal?: boolean
  onMerge: (next: Stage1State) => void
}

const DIFF_LABELS: Record<Stage1DiffItem['status'], string> = {
  new: '新增',
  overwrite: '将覆盖',
  protected: '手改保护',
  missing: '缺失跳过',
}

export function ExternalCollabDrawer({
  open,
  onOpenChange,
  step,
  state,
  profile,
  project,
  busy,
  redrawProposalId,
  redrawModule,
  autoRunLocal,
  onMerge,
}: Props) {
  const [mode, setMode] = useState<PromptMode>('direct')
  const [rawReply, setRawReply] = useState('')
  const [replySource, setReplySource] = useState<'external' | 'local'>('external')
  const [layer2Parsed, setLayer2Parsed] = useState<ParsedStage1Reply | null>(null)
  const [running, setRunning] = useState<'expand' | 'extract' | null>(null)
  const [notice, setNotice] = useState('')
  const [checkedKeys, setCheckedKeys] = useState<string[]>([])
  const activeTask = useRef('')

  const compiled = useMemo(
    () => compileStage1Prompt(step, state, profile, project, { redrawProposalId, redrawModule }),
    [step, state, profile, project, redrawProposalId, redrawModule],
  )

  const parsed = useMemo(() => {
    if (layer2Parsed) return layer2Parsed
    return parseStage1Reply(rawReply, step, compiled.envelope.inputHash, replySource, 1)
  }, [layer2Parsed, rawReply, step, compiled.envelope.inputHash, replySource])

  const diffs = useMemo<Stage1DiffItem[]>(() => {
    if (!parsed.ok || parsed.stepMismatch) return []
    if (step === 'stage1a' && parsed.proposals) return computeStage1ADiff(state, parsed.proposals, redrawProposalId)
    if (step === 'stage1b') return computeStage1BDiff(state, parsed)
    return []
  }, [parsed, step, state, redrawProposalId])

  useEffect(() => {
    setCheckedKeys(diffs.filter(item => item.defaultChecked).map(item => item.key))
  }, [diffs])

  function cancelTask() {
    const id = activeTask.current
    activeTask.current = ''
    if (id) void stop(id).catch(() => {})
    setRunning(null)
  }

  useEffect(() => {
    if (!open) {
      cancelTask()
      setNotice('')
      setLayer2Parsed(null)
    }
  }, [open])

  useEffect(() => () => cancelTask(), [])

  useEffect(() => {
    if (open && autoRunLocal && !rawReply && !running && !busy) {
      void runLocalExpand()
    }
  }, [open, autoRunLocal])

  async function copyText(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text)
      setNotice(`已复制「${label}」`)
    } catch {
      setNotice('无法访问剪贴板，请手动全选复制')
    }
  }

  async function runLocalExpand() {
    if (running || busy) return
    const id = crypto.randomUUID()
    activeTask.current = id
    setRunning('expand')
    setLayer2Parsed(null)
    setReplySource('local')
    setNotice('正在调用本地模型按同一协议生成草稿…')
    try {
      const answer = await agentReply(id, compiled.localExpandPrompt, 'chat', () => {})
      if (activeTask.current !== id) return
      setRawReply(answer.trim())
      setNotice('本地模型已返回结果，已自动执行解析与差异预览。')
    } catch (e) {
      if (activeTask.current === id) setNotice('本地模型扩写未完成：' + String(e))
    } finally {
      if (activeTask.current === id) {
        activeTask.current = ''
        setRunning(null)
      }
    }
  }

  async function runLocalExtractLayer2() {
    if (running || busy || !rawReply.trim()) return
    const id = crypto.randomUUID()
    activeTask.current = id
    setRunning('extract')
    setNotice('正在调用本地模型执行 Layer 2 兜底抽取归位…')
    try {
      const extractPrompt = buildLocalExtractionPrompt(rawReply, step, compiled.envelope.inputHash, profile, redrawModule)
      const answer = await agentReply(id, extractPrompt, 'chat', () => {})
      if (activeTask.current !== id) return
      const result = parseStage1Reply(answer, step, compiled.envelope.inputHash, replySource, 2)
      setLayer2Parsed(result)
      setNotice(result.ok ? 'Layer 2 本地模型已完成结构化抽取，请核对下方差异后合入。' : 'Layer 2 仍未能抽取有效结构：' + (result.error ?? ''))
    } catch (e) {
      if (activeTask.current === id) setNotice('Layer 2 本地整理未完成：' + String(e))
    } finally {
      if (activeTask.current === id) {
        activeTask.current = ''
        setRunning(null)
      }
    }
  }

  function toggleKey(key: string, checked: boolean) {
    setCheckedKeys(prev => (checked ? Array.from(new Set([...prev, key])) : prev.filter(k => k !== key)))
  }

  function handleMerge() {
    if (!parsed.ok || parsed.stepMismatch || !checkedKeys.length) return
    const meta = {
      raw: rawReply,
      source: replySource,
      inputHash: compiled.envelope.inputHash,
      redrawProposalId,
    }
    const next =
      step === 'stage1a' && parsed.proposals
        ? applyStage1AMerge(state, parsed.proposals, checkedKeys, meta)
        : step === 'stage1b' && parsed.biblePartial
          ? applyStage1BMerge(state, parsed.biblePartial, checkedKeys, meta)
          : state
    onMerge(next)
    setRawReply('')
    setLayer2Parsed(null)
    onOpenChange(false)
  }

  const titleSuffix = redrawModule
    ? `单模块重绘 · ${BIBLE_MODULES.find(m => m.key === redrawModule)?.shortLabel ?? redrawModule}`
    : redrawProposalId
      ? '单卡重绘 · 方向提案'
      : step === 'stage1a'
        ? '阶段 1A · 方向提案'
        : '阶段 1B · 立项设定包'

  const locked = busy || running !== null
  const recentBackups = state.rawReplies.filter(r => r.step === step).slice(0, 3)

  return (
    <Dialog.Root
      open={open}
      onOpenChange={next => {
        if (!next) cancelTask()
        onOpenChange(next)
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="collabOverlay" />
        <Dialog.Content className="collabDrawer" aria-describedby={undefined} onPointerDownOutside={e => e.preventDefault()}>
          <header className="collabDrawerHeader">
            <div>
              <Dialog.Title>外部 AI 协同 · {titleSuffix}</Dialog.Title>
              <div className="collabDrawerSub">
                <span className="stage1PureBadge">纯净隔离 · 不含画风/禁令/头像</span>
                <span>step: {compiled.envelope.step}</span>
                <span>hash: {compiled.envelope.inputHash}</span>
              </div>
            </div>
            <Dialog.Close className="stage1Btn" aria-label="关闭协同抽屉">
              ×
            </Dialog.Close>
          </header>

          <div className="collabDrawerBody">
            {/* Step 1: Pure Prompt */}
            <section className="collabStepBox">
              <div className="collabStepTitle">
                <strong>① 生成并复制纯净提示词</strong>
                <div className="stage1Segmented" role="group" aria-label="协同提示词模式">
                  <button type="button" aria-pressed={mode === 'direct'} onClick={() => setMode('direct')}>
                    直出协议版（1 轮 JSON）
                  </button>
                  <button type="button" aria-pressed={mode === 'co_create'} onClick={() => setMode('co_create')}>
                    多轮共创版
                  </button>
                </div>
              </div>

              <div className="stage1TagRow">
                {compiled.pureContextSummary.map(item => (
                  <span key={item} className="stage1Tag">
                    {item}
                  </span>
                ))}
              </div>

              {mode === 'direct' ? (
                <>
                  <textarea className="collabCodeArea" aria-label="直出协议提示词" rows={7} readOnly value={compiled.directPrompt} />
                  <div className="stage1Actions">
                    <button type="button" className="stage1Btn stage1BtnPrimary" onClick={() => void copyText(compiled.directPrompt, '直出协议提示词')}>
                      一键复制提示词
                    </button>
                    {running === 'expand' ? (
                      <button type="button" className="stage1Btn stage1BtnDanger" onClick={cancelTask}>
                        停止本地扩写
                      </button>
                    ) : (
                      <button type="button" className="stage1Btn" disabled={locked} onClick={() => void runLocalExpand()}>
                        本地 4B 直接扩写
                      </button>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <div className="stage1Field">
                    <span>开聊共创提示词（先自由讨论打磨方向）</span>
                    <textarea className="collabCodeArea" aria-label="开聊共创提示词" rows={4} readOnly value={compiled.coCreateOpening} />
                    <div className="stage1Actions">
                      <button type="button" className="stage1Btn" onClick={() => void copyText(compiled.coCreateOpening, '开聊共创提示词')}>
                        复制开聊提示词
                      </button>
                    </div>
                  </div>
                  <div className="stage1Field">
                    <span>收口指令（讨论定稿后发送，令其按 JSON Schema 汇总）</span>
                    <textarea className="collabCodeArea" aria-label="多轮共创收口指令" rows={5} readOnly value={compiled.coCreateClosing} />
                    <div className="stage1Actions">
                      <button type="button" className="stage1Btn stage1BtnPrimary" onClick={() => void copyText(compiled.coCreateClosing, '收口指令')}>
                        复制收口指令
                      </button>
                    </div>
                  </div>
                </>
              )}
            </section>

            {/* Step 2: Paste Reply */}
            <section className="collabStepBox">
              <div className="collabStepTitle">
                <strong>② 粘贴外部 AI 回复（整段粘贴即可，不必手删客套话）</strong>
                <div className="stage1Actions">
                  {rawReply && (
                    <button
                      type="button"
                      className="stage1Btn"
                      disabled={locked}
                      onClick={() => {
                        setRawReply('')
                        setLayer2Parsed(null)
                        setNotice('')
                      }}
                    >
                      清空
                    </button>
                  )}
                </div>
              </div>
              <textarea
                className="collabCodeArea"
                aria-label="粘贴外部 AI 回复"
                rows={6}
                disabled={locked}
                value={rawReply}
                placeholder="直接粘贴外部强模型（Claude / GPT / DeepSeek 等）的完整回复，支持自动剥离寒暄与修复脏 JSON…"
                onChange={e => {
                  setReplySource('external')
                  setLayer2Parsed(null)
                  setRawReply(e.target.value)
                }}
              />
              {notice && (
                <div className="stage1Banner" data-tone="ok" role="status">
                  {notice}
                </div>
              )}
            </section>

            {/* Step 3: 3-Layer Parse Status */}
            {rawReply.trim() && (
              <section className="collabStepBox">
                <div className="collabStepTitle">
                  <strong>③ 三层容错解析与安全核对</strong>
                  {parsed.ok && <span className="stage1PureBadge">{parsed.layer === 2 ? 'Layer 2 · 本地模型兜底归位' : 'Layer 1 · 代码硬解析通过'}</span>}
                </div>

                {parsed.stepMismatch && (
                  <div className="stage1Banner" data-tone="error" role="alert">
                    <strong>步骤串台拦截</strong>
                    <span>{parsed.error}</span>
                  </div>
                )}

                {!parsed.ok && !parsed.stepMismatch && (
                  <div className="stage1Banner" data-tone="warn" role="alert">
                    <strong>{parsed.error || '未能直接解析 JSON'}</strong>
                    <span>若粘贴的是纯中文总结，可点击下方按钮调用本地 4B 模型无损抽取归位（Layer 2）。</span>
                    <div className="stage1Actions" style={{ marginTop: 4 }}>
                      {running === 'extract' ? (
                        <button type="button" className="stage1Btn stage1BtnDanger" onClick={cancelTask}>
                          停止抽取
                        </button>
                      ) : (
                        <button type="button" className="stage1Btn stage1BtnPrimary" disabled={locked} onClick={() => void runLocalExtractLayer2()}>
                          本地 4B 兜底整理（Layer 2）
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {parsed.staleHash && (
                  <div className="stage1Banner" data-tone="warn" role="status">
                    <strong>输入指纹过期告警</strong>
                    <span>
                      回复指纹为 {parsed.replyHash}，当前输入指纹为 {compiled.envelope.inputHash}。如你刚改过想法，建议重新复制提示词。
                    </span>
                  </div>
                )}

                {parsed.repairs.length > 0 && (
                  <div className="stage1Banner" data-tone="ok">
                    <strong>自动语法清洗：</strong>
                    <span>{parsed.repairs.join('；')}</span>
                  </div>
                )}

                {parsed.warnings
                  .filter(w => !w.includes('输入指纹已变更'))
                  .map((w, i) => (
                    <div key={i} className="stage1Banner" data-tone="warn">
                      {w}
                    </div>
                  ))}
              </section>
            )}

            {/* Step 4: Field-Level Diff & Protected Merge */}
            {diffs.length > 0 && (
              <section className="collabStepBox">
                <div className="collabStepTitle">
                  <strong>④ 字段级差异预览与勾选合入</strong>
                  <span style={{ fontSize: 11.5, color: '#5b6d64' }}>
                    已选 {checkedKeys.length} / {diffs.filter(d => d.status !== 'missing').length} 项（手改槽位默认保护不覆盖）
                  </span>
                </div>
                <div className="collabDiffList">
                  {diffs.map(item => {
                    const disabled = item.status === 'missing'
                    const checked = checkedKeys.includes(item.key)
                    return (
                      <div key={item.key} className="collabDiffRow">
                        <label className="collabDiffTop">
                          <input type="checkbox" disabled={disabled} checked={checked} onChange={e => toggleKey(item.key, e.target.checked)} />
                          <span>{item.label}</span>
                          <span className="collabDiffBadge" data-status={item.status}>
                            {DIFF_LABELS[item.status]}
                          </span>
                        </label>
                        <div className="collabDiffCompare">
                          <span>当前：{item.currentSummary}</span>
                          <span>合入：{item.incomingSummary}</span>
                          {item.note && <span style={{ color: '#9a5a0a' }}>{item.note}</span>}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </section>
            )}

            {/* Raw Reply History Backup */}
            {recentBackups.length > 0 && (
              <details style={{ fontSize: 12, color: '#53665c' }}>
                <summary style={{ cursor: 'pointer' }}>查看历史原始回复备份（rawReply · {recentBackups.length} 条）</summary>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 8 }}>
                  {recentBackups.map(backup => (
                    <div key={backup.id} className="collabDiffRow">
                      <span style={{ fontSize: 11, color: '#64766c' }}>
                        {backup.source === 'external' ? '外部 AI' : '本地 4B'} · hash {backup.inputHash} · {backup.savedAt.slice(0, 19).replace('T', ' ')}
                      </span>
                      <pre style={{ margin: 0, maxHeight: 120, overflow: 'auto', whiteSpace: 'pre-wrap', fontSize: 11.5 }}>{backup.raw}</pre>
                    </div>
                  ))}
                </div>
              </details>
            )}
          </div>

          <footer className="collabDrawerFooter">
            <Dialog.Close className="stage1Btn">关闭</Dialog.Close>
            <button
              type="button"
              className="stage1Btn stage1BtnPrimary"
              disabled={locked || !parsed.ok || parsed.stepMismatch || checkedKeys.length === 0}
              onClick={handleMerge}
            >
              合入所选（{checkedKeys.length} 项）并执行检测
            </button>
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

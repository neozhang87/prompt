import { describe, expect, it } from 'vitest'

import type { Project } from '@studio/ipc-client'

import { runStage1Checks } from './stage1Checks'
import {
  buildCleanOverview,
  emptyStage1State,
  ensureBibleShape,
  getStage1Profile,
  readStage1State,
  renderStoryBibleMarkdown,
  serializeStage1State,
  supportsStage1Pipeline,
} from './stage1Model'
import {
  applyStage1AMerge,
  applyStage1BMerge,
  buildLocalExtractionPrompt,
  compileStage1Prompt,
  computeStage1ADiff,
  computeStage1BDiff,
  parseStage1Reply,
} from './stage1Protocol'
import { readDirection, serialize as serializeLegacy } from './storyDraft'

const dramaProject: Project = {
  id: 'drama-1',
  name: '破眼鉴真',
  revision: 2,
  zh: '赛博朋克厚涂',
  en: 'cyberpunk',
  assets: [{ file: 'a.png', name: '林澈定妆', kind: 'image', description: '黑色夹克', selected: true }],
  characters: [{ id: 'c1', name: '林澈', image: 'a.png', description: '短发黑色外套', appearances: [] }],
  acts: [],
  sections: [],
  active: '',
  workflow_template: 'film.series@1',
  global_settings: {
    'business.episodeCount': { label: '计划集数', value: '60', constraint: 'default' },
    'video.episodeDuration': { label: '单集目标时长', value: '75', constraint: 'default' },
    'business.audience': { label: '目标受众', value: '都市爽剧观众', constraint: 'default' },
    'business.emotion': { label: '情绪基调', value: '快节奏逆袭悬疑', constraint: 'default' },
    'art.styleAnchor': { label: '画风', value: '@craft_plush_diorama 羊毛毡微缩质感', constraint: 'locked' },
    'business.prohibitions': { label: '禁止', value: '禁止出现真实商标与血腥画面', constraint: 'locked' },
  },
}

describe('stage1Model & legacy migration', () => {
  it('migrates legacy story:2 overview without leaking HTML comments into seed idea', () => {
    const legacy = readDirection('外卖员林澈觉醒每日限3次鉴真能力')
    legacy.approved = 1
    legacy.parts[1] = '60'
    legacy.parts[2] = '75'
    legacy.fields[0].core_concept = '外卖员在古玩黑市用鉴真眼破局'
    legacy.fields[0].directions = '每集一次真伪赌局反转'
    const rawLegacy = serializeLegacy(legacy)

    const migrated = readStage1State(null, rawLegacy)
    expect(migrated.seed.idea).toBe('外卖员林澈觉醒每日限3次鉴真能力')
    expect(migrated.seed.idea).not.toMatch(/prompt-studio|已确认步骤|story-field/)
    expect(migrated.proposals).toHaveLength(1)
    expect(migrated.proposals[0].logline).toContain('古玩黑市')
    expect(migrated.legacyDraft).toContain('每集一次真伪赌局反转')

    const cleanOverview = buildCleanOverview(migrated, getStage1Profile('film.series@1'))
    expect(cleanOverview).not.toMatch(/<!--|prompt-studio|已确认步骤/)
  })

  it('supports generic template profiles including english micro-lesson compatibility', () => {
    expect(supportsStage1Pipeline('film.series@1')).toBe(true)
    const drama = getStage1Profile('film.series@1')
    const edu = getStage1Profile('education.vocabulary@1')
    expect(drama.requireAntagonistMotivation).toBe(true)
    expect(edu.requireAntagonistMotivation).toBe(false)
    expect(edu.coreLoopLabel).toContain('教学')
  })

  it('guards partial bible shapes safely and round-trips JSON serialization', () => {
    const shaped = ensureBibleShape({ positioning: { title: '破眼鉴真' }, characters: [{ name: '周老板', role: '反派' }] })
    expect(shaped.positioning.title).toBe('破眼鉴真')
    expect(shaped.coreRules.hardTaboos).toBe('')
    expect(shaped.characters[0].role).toBe('antagonist')

    const state = emptyStage1State()
    state.seed.idea = '鉴真眼'
    state.bible = shaped
    const restored = readStage1State(serializeStage1State(state), null)
    expect(restored.bible.positioning.title).toBe('破眼鉴真')
    expect(restored.bible.characters[0].name).toBe('周老板')
  })
})

describe('stage1Protocol prompt isolation & 3-layer tolerant parsing', () => {
  const profile = getStage1Profile('film.series@1')

  it('compiles pure-story prompt with envelope while strictly isolating visual style, prohibitions and avatars', () => {
    const state = emptyStage1State()
    state.seed.idea = '外卖员林澈觉醒每日限 3 次辨识待交易物真伪的能力'

    const compiled = compileStage1Prompt('stage1a', state, profile, dramaProject)
    expect(compiled.directPrompt).toContain('[PROMPT_STUDIO_TASK]')
    expect(compiled.directPrompt).toContain('step: stage1a')
    expect(compiled.directPrompt).toContain(`input_hash: ${compiled.envelope.inputHash}`)
    expect(compiled.directPrompt).toContain('60 集')
    expect(compiled.directPrompt).toContain('75 秒')
    // Pure-story isolation check
    expect(compiled.directPrompt).not.toMatch(/craft_plush_diorama|羊毛毡|真实商标|血腥画面|黑色夹克|短发黑色外套|prompt-studio:story/)
    expect(compiled.coCreateOpening).toContain('多轮共创模式')
    expect(compiled.coCreateClosing).toContain('[PROMPT_STUDIO_TASK]')
  })

  it('handles all 5 dirty reply scenarios across Layers 1, 2 and 3', () => {
    const state = emptyStage1State()
    state.seed.idea = '外卖员林澈觉醒每日限 3 次鉴真能力'
    const compiled1A = compileStage1Prompt('stage1a', state, profile, dramaProject)
    const hash1A = compiled1A.envelope.inputHash

    // Scenario 1: Standard JSON
    const standard = JSON.stringify({
      meta: { step: 'stage1a', schema_version: '1.0', input_hash: hash1A },
      data: {
        proposals: [
          {
            title: '破眼鉴真',
            genreTags: ['都市异能', '鉴宝'],
            logline: '外卖员每日限 3 次辨真伪，反杀古玩黑市大佬。',
            coreLoop: '被看轻→3次限制内拆穿赝品→反赚筹码引出更大局',
            openingHook: '送餐撞见周老板用假翡翠骗走孤寡老人拆迁款，第1次鉴真触发。',
          },
        ],
      },
    })
    const res1 = parseStage1Reply(standard, 'stage1a', hash1A)
    expect(res1.ok).toBe(true)
    expect(res1.layer).toBe(1)
    expect(res1.staleHash).toBe(false)
    expect(res1.proposals?.[0].title).toBe('破眼鉴真')

    // Scenario 2: Dirty syntax (pleasantries + Chinese quotes + full-width colon + trailing comma) + missing modules
    const dirty1B = `好的，这是为您整理的立项设定包初稿：
\`\`\`json
{
  “meta”：{ “step”：“stage1b”， “schema_version”：“1.0”， “input_hash”：“${hash1A}”， },
  “data”：{
    “positioning”：{
      “title”：“破眼鉴真”，
      “logline”：“外卖员每日限3次辨真伪对抗周老板”，
    }，
    “coreRules”：{
      “premise”：“每日限3次识别待交易物真伪”，
      “trigger”：“触碰待交易物并默念估价”，
      “costLimit”：“超3次则暂时失明6小时”，
      “hardTaboos”：“不可对无交易意图物品生效”，
    }，
  }，
}
\`\`\`
希望能帮到您！`
    const res2 = parseStage1Reply(dirty1B, 'stage1b', hash1A)
    expect(res2.ok).toBe(true)
    expect(res2.repairs.length).toBeGreaterThan(0)
    expect(res2.presentModules).toEqual(['positioning', 'coreRules'])
    const diff2 = computeStage1BDiff(state, res2)
    expect(diff2.find(d => d.key === 'positioning')?.status).toBe('new')
    expect(diff2.find(d => d.key === 'characters')?.status).toBe('missing')

    // Scenario 3: Plain Chinese prose → Layer 1 fails cleanly and provides Layer 2 extraction prompt
    const prose = '我觉得这个故事可以叫《破眼鉴真》，主角林澈是个外卖员，每天只能鉴真三次，对手是古玩街周老板。'
    const res3 = parseStage1Reply(prose, 'stage1a', hash1A)
    expect(res3.ok).toBe(false)
    expect(res3.stepMismatch).toBe(false)
    const extractPrompt = buildLocalExtractionPrompt(prose, 'stage1a', hash1A, profile)
    expect(extractPrompt).toContain(prose)
    expect(extractPrompt).toContain(`"input_hash": "${hash1A}"`)

    // Scenario 4: Stale input_hash warning
    const stale = JSON.stringify({
      meta: { step: 'stage1a', schema_version: '1.0', input_hash: 'deadbeef' },
      data: { proposals: [{ title: '旧版提案', logline: '旧版' }] },
    })
    const res4 = parseStage1Reply(stale, 'stage1a', hash1A)
    expect(res4.ok).toBe(true)
    expect(res4.staleHash).toBe(true)

    // Scenario 5: Step mismatch blocking (1A payload pasted into 1B)
    const res5 = parseStage1Reply(standard, 'stage1b', hash1A)
    expect(res5.ok).toBe(false)
    expect(res5.stepMismatch).toBe(true)
    expect(res5.error).toContain('串台')
  })

  it('protects manually edited slots by default and preserves rawReply backups on merge', () => {
    let state = emptyStage1State()
    state.seed.idea = '鉴真眼'
    state.bible.positioning.title = '手改剧名'
    state.manualModules = ['positioning']

    const incoming = parseStage1Reply(
      JSON.stringify({
        meta: { step: 'stage1b', schema_version: '1.0', input_hash: '11112222' },
        data: {
          positioning: { title: 'AI 覆盖剧名', logline: '新 logline' },
          coreRules: { premise: '鉴真眼', trigger: '触碰', costLimit: '每日3次', hardTaboos: '非交易物无效' },
        },
      }),
      'stage1b',
      '11112222',
    )

    const diff = computeStage1BDiff(state, incoming)
    const posDiff = diff.find(d => d.key === 'positioning')!
    const ruleDiff = diff.find(d => d.key === 'coreRules')!
    expect(posDiff.status).toBe('protected')
    expect(posDiff.defaultChecked).toBe(false)
    expect(ruleDiff.status).toBe('new')
    expect(ruleDiff.defaultChecked).toBe(true)

    // Merge only default-checked keys
    const defaultKeys = diff.filter(d => d.defaultChecked).map(d => d.key)
    state = applyStage1BMerge(state, incoming.biblePartial!, defaultKeys, {
      raw: '{"raw":true}',
      source: 'external',
      inputHash: '11112222',
    })
    expect(state.bible.positioning.title).toBe('手改剧名')
    expect(state.bible.coreRules.premise).toBe('鉴真眼')
    expect(state.moduleSources.coreRules).toBe('external')
    expect(state.rawReplies).toHaveLength(1)
    expect(state.rawReplies[0].raw).toBe('{"raw":true}')

    // Stage 1A protected proposal card check
    const s1a = applyStage1AMerge(
      {
        ...emptyStage1State(),
        proposals: [
          {
            id: 'p1',
            title: '用户手改标题',
            genreTags: [],
            logline: '手改',
            coreLoop: '',
            openingHook: '',
            differentiator: '',
            source: 'manual',
            edited: true,
          },
        ],
      },
      [
        {
          id: 'new1',
          title: 'AI 新标题',
          genreTags: [],
          logline: '新',
          coreLoop: '',
          openingHook: '',
          differentiator: '',
          source: 'external',
          edited: false,
        },
      ],
      [],
      { raw: 'raw', source: 'external', inputHash: 'aaaa1111' },
    )
    expect(s1a.proposals[0].title).toBe('用户手改标题')
    const diff1a = computeStage1ADiff(s1a, [
      {
        id: 'new1',
        title: 'AI 新标题',
        genreTags: [],
        logline: '新',
        coreLoop: '',
        openingHook: '',
        differentiator: '',
        source: 'external',
        edited: false,
      },
    ])
    expect(diff1a[0].status).toBe('protected')
    expect(diff1a[0].defaultChecked).toBe(false)
  })
})

describe('stage1Checks deterministic hard gates', () => {
  const profile = getStage1Profile('film.series@1')

  it('blocks locking when antagonist lacks real motivation or boundary words leak in, and passes once fixed', () => {
    const state = emptyStage1State()
    state.seed.idea = '外卖员林澈觉醒每日限 3 次辨真伪能力'
    state.bible = {
      positioning: {
        title: '破眼鉴真',
        logline: '外卖员凭每日限3次鉴真眼掀翻古玩黑市。',
        genre: '都市异能',
        audience: '短剧观众',
        tone: '爽感悬疑',
        scale: '60集×75秒',
        coreHook: '3次上限下的高风险赌局',
      },
      coreRules: {
        premise: '辨识待交易物品真伪',
        trigger: '徒手接触且存在真实买卖意图',
        costLimit: '每日限3次，超限致盲6小时',
        hardTaboos: '不可鉴定人心与非交易物',
      },
      characters: [
        {
          id: 'c1',
          name: '林澈',
          role: 'protagonist',
          goal: '替父还清古玩假货债',
          flawOrSecret: '过度自信易中连环套',
          motivation: '守住家里唯一老宅',
          relationship: '被周老板陷害',
          voiceSheet: '短句直球，爱用跑单计时比喻',
        },
        {
          id: 'c2',
          name: '周老板',
          role: 'antagonist',
          goal: '垄断古玩夜市定价权',
          flawOrSecret: '暗中欠顾爷巨额货款',
          motivation: '纯坏',
          relationship: '林澈死敌',
          voiceSheet: '笑里藏刀，爱喊“小兄弟”',
        },
      ],
      progression: {
        coreLoop: '接单遇局→限次鉴真→借势反杀',
        escalationPath: '夜市摊贩→古玩行会→拍卖幕后顾爷',
        tensionMechanism: '每日剩余次数倒计时',
      },
      rhythmAnchors: {
        goldenOpening: '第1集送外卖识破假玉镯救下老人',
        paywallHooks: '第10集次数用尽遭反杀设局',
        finaleTone: '公开直播拆穿顾爷赝品链条',
      },
    }

    const blocked = runStage1Checks(state, profile)
    expect(blocked.canLockBible).toBe(false)
    expect(blocked.issues.some(i => i.id.startsWith('S1B.ANTAGONIST_MOTIVATION'))).toBe(true)

    // Fix antagonist motivation, then inject forbidden production term
    state.bible.characters[1].motivation = '为在季度结算前填平顾爷追讨的三千万亏空，只能靠高仿古玩回血'
    state.bible.rhythmAnchors.goldenOpening += '，采用9:16竖屏广角镜头布光'
    const boundaryBlocked = runStage1Checks(state, profile)
    expect(boundaryBlocked.canLockBible).toBe(false)
    expect(boundaryBlocked.issues.some(i => i.id === 'S1B.BOUNDARY')).toBe(true)

    // Remove production term → P0 clears
    state.bible.rhythmAnchors.goldenOpening = '第1集送外卖识破假玉镯救下老人'
    const passed = runStage1Checks(state, profile)
    expect(passed.canLockBible).toBe(true)
    expect(passed.p0Count).toBe(0)

    const md = renderStoryBibleMarkdown(state, profile)
    expect(md).toContain('# 立项设定包（story_bible.md）')
    expect(md).toContain('林澈')
    expect(md).toContain('周老板')
    expect(md).toContain('voice_sheet')
  })
})

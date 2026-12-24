import { creativePlan } from '../workflow/creativeRules'
import type { Project, Section } from '@studio/ipc-client'
import { expect, it } from 'vitest'
import { readDirection, serialize, steps, storyContext } from './storyDraft'
import { cleanPrompt } from '../workflow/compiler.mjs'

it('keeps story text and progress on disk but only sends filled fields', () => {
  const draft = readDirection('夜班管理员')
  draft.approved = 1
  draft.fields[0][steps[0].fields[0].id] = '电梯停住了'
  const raw = serialize(draft)
  const text = storyContext(raw.replace(/\n/g, '\r\n'))
  expect(text).toContain('夜班管理员')
  expect(text).toContain('电梯停住了')
  expect(text).not.toMatch(/<!--|已确认步骤|计划集数/)
  expect(readDirection(raw).approved).toBe(1)
})

it('filters escaped and embedded studio comments only', () => {
  const plain = '# 剧情\n<!-- 作者备注 -->'
  expect(cleanPrompt('\\<!-- prompt-studio:story:2 --><!-- story-field -->' + plain + '<!-- story-end -->')).toBe(plain)
  expect(storyContext(plain)).toBe(plain)
})

it('keeps story content ahead of the inherited context length limit', () => {
  const book = { id: 'p', name: 'project', acts: [], assets: [], overview: serialize(readDirection('夜班管理员')) } as unknown as Project
  const page = { id: 's', scene: '电梯', prompt: '', references: [] } as unknown as Section
  const { criteria } = creativePlan(book, page, '', 'prompt')
  expect(criteria).toContain('夜班管理员')
  expect(criteria).not.toMatch(/prompt-studio:|story-field|story-end|已确认步骤/)
})

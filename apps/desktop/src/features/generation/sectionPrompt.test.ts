import { expect, test } from 'vitest'

import { section } from '../project/tree'

import { promptPatch, sectionOutput } from './sectionPrompt'

test('从旧版提示词开始编辑，智能体写入和撤销保留另一栏', () => {
  const page = { ...section(), prompt: 'forest' }

  const original = sectionOutput(page)

  expect(original.en).toBe('forest')

  const edited = { ...page, ...promptPatch(page, { ...original, zh: '森林' }, 'zh') }

  expect(sectionOutput(edited)).toEqual({ ...original, zh: '森林' })

  const reverted = { ...edited, ...promptPatch(edited, original, 'zh') }

  expect(reverted.prompt).toBe('forest')

  expect(sectionOutput(reverted)).toEqual(original)
})

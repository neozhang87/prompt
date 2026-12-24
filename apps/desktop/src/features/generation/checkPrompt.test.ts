import { expect, test } from 'vitest'

import { checkPrompt } from './checkPrompt'

function check(prompt: string, seconds = '8', profile: 'h3' | 'seedance' = 'h3') {
  return checkPrompt({ prompt, seconds, profile })
}

test('empty input and silent screen text do not create speech warnings', () => {
  expect(check('  ')).toEqual([])

  const rows = check('detailed_description: In silence, a sign reads "OPEN".')

  expect(rows.find(row => row.label === '对话')?.message).toBe('已明确静默')

  expect(rows.some(row => row.label === '语音')).toBe(false)
})

test('H3 recognizes language tags, joint speakers, lip closure and eight sound words', () => {
  const prompt =
    'integrated_multimodal_description: (S1,S2) <d>[English] Hello there</d> Their lips close.\noverall_soundscape: The wind passes through leaves above the road.\nnon_diegetic_music: N/A'

  const rows = check(prompt)

  expect(rows).toHaveLength(5)

  expect(rows.filter(row => row.warn)).toEqual([])

  expect(rows.find(row => row.label === '语音')?.values?.time).toBe('0.8')
})

test('Chinese speech responds to duration and closure must follow the line', () => {
  const prompt = 'detailed_description：他闭上嘴，又说：“今天下雨了”'

  expect(
    check(prompt, '1')
      .filter(row => row.warn)
      .map(row => row.label),
  ).toEqual(['格式', '对话', '嘴唇', '语音', '声音'])

  expect(check(prompt, '2').find(row => row.label === '语音')?.warn).toBe(false)

  expect(check(prompt, '').some(row => row.label === '语音')).toBe(false)

  expect(check(prompt, '1', 'seedance').map(row => row.label)).toEqual(['对话', '语音'])
})

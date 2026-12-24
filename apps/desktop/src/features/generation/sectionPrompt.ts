import type { Output, Section } from '@studio/ipc-client'

// 编辑器和智能体必须读取同一份提示词。旧小节只有单语原文，按是否含汉字选择显示栏。
export function sectionOutput(page: Section): Output {
  const output = page.partial ?? page.result?.output

  if (output) return output

  const chinese = /\p{Script=Han}/u.test(page.prompt)

  return { expanded: null, zh: chinese ? page.prompt : '', en: chinese ? '' : page.prompt }
}

// 修改一栏时保留另一种语言和扩写稿，同时更新旧版文档使用的单语字段。
export function promptPatch(page: Section, output: Output, lang: 'zh' | 'en'): Partial<Section> {
  const { profile, seconds } = page

  return { prompt: output[lang] || output[lang === 'zh' ? 'en' : 'zh'], result: { output, profile, seconds }, partial: null }
}

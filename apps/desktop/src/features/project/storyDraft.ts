import { cleanPrompt } from '../workflow/compiler.mjs'
import template from '../workflow/series-direction.json'

export const steps = template.steps

export const titles = steps.map(s => s.title.replace('连续短剧', ''))

export const labels = ['创作想法', '计划集数', '单集时长', '目标受众', '情绪基调', '已确定的人物、关系或结局方向', '创作方向草案', '最终选择']

type Values = Record<string, string>

export type Draft = { parts: string[]; fields: Values[]; approved: number; legacy: string }

const marker = '<!-- prompt-studio:story:2 -->'

// 只接收当前步骤的标题。重复项和未识别区块留在原文，不能覆盖编辑区。
export function parseReply(index: number, raw: string) {
  const plain = raw
    .replace(/\r\n/g, '\n')
    .trim()
    .replace(/^\x60{3}(?:markdown|md)?\n([\s\S]*?)\n\x60{3}$/i, '$1')

  const headings = [...plain.matchAll(/^##[ \t]+([^\n]+)$/gm)]

  const values: Values = {}

  const warnings: string[] = []

  if (plain && headings[0]?.index !== 0) warnings.push('标题前的文字未映射')

  const names = headings.map(h => {
    const label = h[1].replace(/\*\*/g, '').trim()
    return index === 0 && label === '创作方向比较' ? '核心创作方案' : label
  })

  headings.forEach((h, i) => {
    const name = names[i]

    const field = steps[index].fields.find(f => f.label === name)

    const content = plain.slice(h.index! + h[0].length, headings[i + 1]?.index).trim()

    if (!field || names.indexOf(name) !== names.lastIndexOf(name) || !content) {
      warnings.push('未映射（未知、重复或空白）：' + name)
    } else values[field.id] = content
  })

  return { values, warnings }
}

export function body(index: number, fields: Values) {
  return steps[index].fields
    .filter(f => fields[f.id]?.trim())
    .map(f => '## ' + f.label + '\n' + fields[f.id])
    .join('\n\n')
}

// 使用可读 Markdown，分隔符独占一行，避免把字段正文里的普通标题当成存储边界。
function storageKey(index: number, field: { id: string; label: string }) {
  // 沿用旧版磁盘字段名，使新旧编辑器能往返读取同一份项目。
  return titles[index] + ' / ' + (index === 0 && field.id === 'directions' ? '创作方向比较' : field.label)
}

export function serialize(d: Draft) {
  const blocks = [
    ...labels.map((name, i) => [name, d.parts[i]]),
    ['旧版草案原文', d.legacy],
    ...steps.flatMap((s, i) => s.fields.map(f => [storageKey(i, f), d.fields[i][f.id] || ''])),
  ]

  return (
    marker +
    '\n已确认步骤：' +
    d.approved +
    blocks.map(([name, v]) => '\n\n<!-- story-field -->\n# ' + name + '\n' + v.replace(/^(\\*)<!-- story-field -->$/gm, '\\$&')).join('') +
    '\n<!-- story-end -->'
  )
}

// 模型只接收有内容的字段。保存、载入仍使用完整版本化草稿。
export function storyContext(value?: string | null) {
  if (!value) return ''
  if (!value.startsWith(marker) && !value.startsWith('<!-- prompt-studio:direction:1 -->')) return cleanPrompt(value)
  const d = readDirection(value)
  return cleanPrompt([
    ...d.parts.map((v, i) => v.trim() ? '# ' + labels[i] + '\n' + v : ''),
    d.legacy,
    ...d.fields.map((fields, i) => {
      const content = body(i, fields)
      return content && '# ' + titles[i] + '\n' + content
    }),
  ].filter(Boolean).join('\n\n')).trim()
}

export function readDirection(value: string): Draft {
  const d: Draft = { parts: labels.map(() => ''), fields: steps.map(() => ({})), approved: 0, legacy: '' }

  const raw = value.replace(/\r\n/g, '\n').trimStart()

  if (raw.startsWith(marker) && raw.trimEnd().endsWith('\n<!-- story-end -->')) {
    const [head, ...blocks] = raw.trimEnd().slice(0, -'\n<!-- story-end -->'.length).split('\n\n<!-- story-field -->\n# ')

    const map = new Map(blocks.map(b => [b.slice(0, b.indexOf('\n')), b.slice(b.indexOf('\n') + 1).replace(/^\\(\\*<!-- story-field -->)$/gm, '$1')]))

    // 早期 story:2 尚无“最终选择”。按字段名读取，缺少的可选项留空。
    if (map.has(labels[0])) {
      d.parts = labels.map(l => map.get(l) ?? '')

      d.approved = Number(head.match(/已确认步骤：([0-4])$/)?.[1] || 0)

      d.legacy = map.get('旧版草案原文') || ''

      steps.forEach((s, i) =>
        s.fields.forEach(f => { d.fields[i][f.id] = map.get(storageKey(i, f)) || '' }),
      )

      return d
    }
  }

  if (raw.startsWith('<!-- prompt-studio:direction:1 -->')) {
    let tail = raw

    const parts = labels.map(() => '')

    for (let i = labels.length - 1; i >= 0; i--) {
      const heading = '\n\n# ' + labels[i] + '\n'

      const pos = tail.lastIndexOf(heading)

      if (pos < 0) {
        d.parts[0] = value

        return d
      }

      parts[i] = tail.slice(pos + heading.length)

      tail = tail.slice(0, pos)
    }

    d.parts = parts

    const { values, warnings } = parseReply(0, parts[6])

    d.fields[0] = values

    if (warnings.length) d.legacy = parts[6]

    parts[6] = ''

    if (tail.endsWith('\n已确认') && Object.keys(values).length === steps[0].fields.length && parts[7].trim()) d.approved = 1
  } else d.parts[0] = value

  return d
}

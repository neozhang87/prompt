// Adapted from ComfyUI-Banzhang-All/js/csglide_prompt_check.js.
import type { Section } from '@studio/ipc-client'

import { checkTimeline } from '../workflow/checkTimeline'

type Check = {
  label: string
  message: string
  warn: boolean
  values?: Record<string, string | number>
}

function readFields(prompt: string) {
  const fields = new Map<string, string>()

  const headers = [...prompt.matchAll(/^[ \t]*([a-z_]{4,})[ \t]*[:：]/gim)]

  headers.forEach((header, index) => {
    const start = header.index + header[0].length

    fields.set(header[1].toLowerCase(), prompt.slice(start, headers[index + 1]?.index).trim())
  })

  return fields
}

const screenText =
  /(?:\b(?:reads?|reading|sign|banner|label|subtitle|caption|placard|logo|title card|neon|lettering|letters|text|marked|stencilled|stenciled|written)\b|字幕|招牌|标牌|标题|写着|显示|文字|字样)[\s:：,，-]*$/i

const silence =
  /silen|wordless|mute|no (?:speech|dialogue|words|line)|not speak|doesn't speak|says? nothing|saying nothing|without speaking|(?:neither|nobody|no one|no-one) speaks?|(?:stays?|remains?) quiet|beat of quiet|静默|沉默|无(?:对白|台词|对话)|不说话|一言不发/i

const closed =
  /lips?\s+(?:close|remain|stay|are\s+close)|close[sd]?\s+(?:his|her|their|the)\s+(?:lips|mouth)|mouths?\s+(?:closed|stay|remain)|(?:does|do)\s+not\s+speak\s+again|never\s+speaks?|says?\s+nothing\s+(?:more|further)|no\s+further\s+dialogue|(?:闭上|合上|闭合|合拢|紧闭|抿紧)(?:了)?(?:嘴|双唇|唇)|(?:嘴|嘴巴|嘴唇|双唇)(?:自然|缓缓|轻轻|保持)?(?:闭合|合拢|紧闭)|不再(?:说话|开口)/i

function dialogue(body: string) {
  const tagged = [...body.matchAll(/<d>\s*(?:\[[^\]]*\]\s*)?([^<]+?)<\/d>/gi)]

  if (tagged.length) return tagged

  return [...body.matchAll(/["“「]([^"”」\n]+)["”」]/g)].filter(match => !screenText.test(body.slice(Math.max(0, match.index - 48), match.index)))
}

function units(text: string) {
  const han = text.match(/\p{Script=Han}/gu)?.length ?? 0

  const words = text
    .replace(/\p{Script=Han}/gu, ' ')
    .split(/\s+/)
    .filter(w => /[\p{L}\p{N}]/u.test(w)).length

  return { han, words }
}

export function checkPrompt({ prompt, seconds, profile }: Pick<Section, 'prompt' | 'seconds' | 'profile'>): Check[] {
  if (!prompt.trim()) return []

  const rows: Check[] = []

  const h3 = profile === 'h3'

  const fields = readFields(prompt)

  const description = fields.get('detailed_description') || fields.get('integrated_multimodal_description')

  const sound = fields.get('overall_soundscape')

  if (h3) {
    const missing = []

    if (!description) missing.push('integrated_multimodal_description')

    if (!sound) missing.push('overall_soundscape')

    if (!fields.get('non_diegetic_music')) missing.push('non_diegetic_music')

    rows.push({
      label: '格式',
      warn: !!missing.length,
      message: missing.length ? '缺少或未填写 {{fields}}' : '命名字段齐全',
      values: { fields: missing.join(', ') },
    })
  }

  const body = description || prompt

  const timeline = checkTimeline(body, seconds)

  if (timeline) {
    rows.push({
      label: '时间线',
      warn: timeline.invalid.length > 0,
      message: timeline.invalid.length ? '时间区间逆序或超出片段时长：{{ranges}}' : '显式时间区间均在片段时长内',
      values: { ranges: timeline.invalid.join('、') },
    })
  }

  const lines = dialogue(body)

  if (!lines.length) {
    rows.push({ label: '对话', warn: false, message: silence.test(body) ? '已明确静默' : '无台词' })
  } else {
    const speaker = /\(\s*S\d+(?:\s*,\s*S\d+)*\s*\)/i.test(body)

    const message = h3 && !speaker ? '{{lines}} 句台词，缺少说话人标注 (S1)' : h3 ? '{{lines}} 句台词，已标说话人' : '识别到 {{lines}} 句台词'

    rows.push({ label: '对话', warn: h3 && !speaker, message, values: { lines: lines.length } })

    if (h3) {
      const last = lines[lines.length - 1]

      const hasClosure = closed.test(body.slice(last.index + last[0].length))

      rows.push({ label: '嘴唇', warn: !hasClosure, message: hasClosure ? '台词结束后已提示闭嘴' : '建议在最后一句台词后描述角色合拢嘴唇' })
    }

    const duration = Number(seconds)

    if (Number.isFinite(duration) && duration > 0) {
      const { han, words } = units(lines.map(line => line[1]).join(' '))

      const spoken = words / 2.5 + han / 4

      rows.push({
        label: '语音',
        warn: spoken > duration,
        message: spoken > duration ? '台词约 {{time}} 秒，超过片段时长 {{duration}} 秒' : '台词约 {{time}} 秒，片段时长 {{duration}} 秒',
        values: { time: spoken.toFixed(1), duration },
      })
    }
  }

  if (h3) {
    const { han, words } = units(sound ?? '')

    const thin = words + han / 2 < 8

    rows.push({
      label: '声音',
      warn: thin,
      message: !sound ? '未填写整体音景 overall_soundscape' : thin ? '音景描述较短，建议补充环境声和动作声' : '音景描述长度充足',
    })
  }

  return rows
}

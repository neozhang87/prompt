// Use shared paragraph and punctuation boundaries as anchors. Offsets are UTF-16,
// matching the textarea selection API.
const separators = [/\n/g, /[。！？!?]+|\.(?!\d)/g, /[；;]/g, /[：:](?!\d)/g, /[，、]|,(?!\d{3}\b)/g]

function anchors(text: string, pattern: RegExp) {
  return Array.from(text.matchAll(pattern), m => {
    const start = m.index!

    const end = start + m[0].length

    let next = end

    while (text[next] === ' ' || text[next] === '\t') next++

    return { start, end, next }
  })
}

function boundary(a: string, b: string, pos: number, edge: 'start' | 'end' | 'break', depth = 0): number {
  if (pos <= 0 || !b) return 0

  if (pos >= a.length) return b.length

  for (let i = depth; i < separators.length; i++) {
    const x = anchors(a, separators[i]),
      y = anchors(b, separators[i])

    if (!x.length || !y.length) continue
    // Even if one language has extra clauses, keep the first and last
    // punctuation attached to their respective phrases.
    const j = x.findIndex(m => pos <= m.next)

    if (j >= 0 && pos >= x[j].start) {
      const k = x.length === y.length ? j : j === 0 ? 0 : j === x.length - 1 ? y.length - 1 : -1

      if (k >= 0) {
        if (pos === x[j].start) return edge === 'break' && i > 0 ? y[k].next : y[k].start

        return edge === 'end' ? y[k].end : y[k].next
      }
    }

    if (x.length !== y.length) continue

    const index = j < 0 ? x.length : j

    const left = x[index - 1]?.next ?? 0,
      right = y[index - 1]?.next ?? 0

    return right + boundary(a.slice(left, x[index]?.start), b.slice(right, y[index]?.start), pos - left, edge, i + 1)
  }

  const n = Math.round((pos * b.length) / a.length)

  const left = b.slice(0, n).match(/[a-zA-Z0-9'-]+$/)?.[0].length ?? 0

  const right = b.slice(n).match(/^[a-zA-Z0-9'-]+/)?.[0].length ?? 0

  if (left && right) return edge === 'start' || (edge === 'break' && left <= right) ? n - left : n + right

  return /[\uDC00-\uDFFF]/.test(b[n] ?? '') ? n + 1 : n
}

export function matchingRange(a: string, b: string, start: number, end: number): [number, number] | undefined {
  // A drag that starts on the previous sentence's stop selects the following
  // phrase. Keep a punctuation-only selection available for comparison.
  const prefix = a.slice(start, end).match(/^[\s。，、；：！？.,;:!?]+/)?.[0]

  if (prefix && prefix.length < end - start) start += prefix.length

  const selected = a.slice(start, end).trim()

  if (!selected || !b) return

  const exact = b.indexOf(selected)

  if (exact >= 0 && exact === b.lastIndexOf(selected)) return [exact, exact + selected.length]

  const lo = boundary(a, b, start, 'start')

  const hi = boundary(a, b, end, 'end')

  const text = b.slice(lo, hi)

  if (text.trim()) return [lo + text.length - text.trimStart().length, lo + text.trimEnd().length]
}

// Mirror only the changed line breaks. Never replace the other language's words.
export function linkedBreaks(before: string, after: string, other: string) {
  if (!other || !after.trim()) return other

  let start = 0

  while (start < before.length && before[start] === after[start]) start++

  let x = before.length,
    y = after.length

  while (x > start && y > start && before[x - 1] === after[y - 1]) {
    x--

    y--
  }

  const removed = before.slice(start, x).split('\n').length - 1

  const inserted = after.slice(start, y).split('\n').length - 1

  if (removed === inserted) return other

  const line = before.slice(0, start).split('\n').length - 1

  const rows = other.split('\n')

  if (line >= rows.length) return other

  const original = before.split('\n')[line]

  const offset = start - before.lastIndexOf('\n', start - 1) - 1

  let cut = boundary(original, rows[line], offset, 'break')

  if (inserted && /[。，、；：！？.,;:!?]\s*$/.test(original.slice(0, offset))) {
    cut += rows[line].slice(cut).match(/^[。，、；：！？.,;:!?]+[ \t]*/)?.[0].length ?? 0
  }

  const merged = rows.slice(line, line + removed + 1).reduce((a, b) => a + (/[a-zA-Z.,!?]$/.test(a) && /^[a-zA-Z]/.test(b) ? ' ' : '') + b)

  rows.splice(line, removed + 1, inserted === 0 ? merged : merged.slice(0, cut).trimEnd() + '\n'.repeat(inserted) + merged.slice(cut).trimStart())

  return rows.join('\n')
}

export function translatedLines(source: string, result: string) {
  if (source.split('\n').length === result.split('\n').length) return result

  const flat = source.replace(/\n/g, '')

  const text = result.replace(/\s*\n\s*/g, ' ')

  let pos = 0,
    last = 0

  return source
    .split('\n')
    .map((row, i, rows) => {
      pos += row.length

      const next = i === rows.length - 1 ? text.length : boundary(flat, text, pos, 'break')

      const value = text.slice(last, next).trim()

      last = next

      return value
    })
    .join('\n')
}

// Restrict writes to punctuation-aligned spans. Never use approximate selection
// offsets for a destructive edit in the other language.
const stops = [/\r?\n/g, /[。！？!?；;]+|\.(?!\d)/g, /[，、]|,(?!\d{3}\b)/g]

function pieces(text: string, pattern: RegExp) {
  const spans: { start: number; end: number }[] = []

  let start = 0

  for (const m of text.matchAll(pattern)) {
    spans.push({ start, end: m.index! })

    start = m.index! + m[0].length
  }

  if (start < text.length || !spans.length) spans.push({ start, end: text.length })

  return spans
}

export function translationEdit(old: string, next: string, other: string, to: 'zh' | 'en') {
  if (!other.trim()) return { part: next, combine: (s: string) => s }

  if (old === next) return

  if (!old.trim()) return { part: next, combine: (s: string) => other + '\n' + s }
  // An append has an exact target boundary even when punctuation differs.
  if (next.startsWith(old) && (to === 'en' || !/[a-z]$/i.test(old) || !/^[a-z]/i.test(next.slice(old.length)))) {
    const added = next.slice(old.length)

    return {
      part: added,
      combine: (s: string) => {
        const gap = to === 'en' && !/^[,.!?;:\s]/.test(s) && !/\s$/.test(other) ? ' ' : ''

        return other + gap + s
      },
    }
  }

  let a = old,
    b = next,
    c = other,
    offset = 0

  for (const stop of stops) {
    const x = pieces(a, stop),
      y = pieces(b, stop),
      z = pieces(c, stop)

    if (x.length < 2 || x.length !== y.length || x.length !== z.length) continue

    const changed = x.map((r, i) => (a.slice(r.start, r.end) !== b.slice(y[i].start, y[i].end) ? i : -1)).filter(i => i >= 0)

    if (!changed.length) continue

    const first = changed[0],
      last = changed[changed.length - 1]
    // Only narrow the span if everything outside it is unchanged.
    if (a.slice(0, x[first].start) !== b.slice(0, y[first].start) || a.slice(x[last].end) !== b.slice(y[last].end)) continue

    offset += z[first].start

    a = a.slice(x[first].start, x[last].end)

    b = b.slice(y[first].start, y[last].end)

    c = c.slice(z[first].start, z[last].end)
  }

  const left = other.slice(0, offset),
    right = other.slice(offset + c.length)

  const head = c.match(/^\s*/)?.[0] ?? ''

  const tail = c.trim() ? (c.match(/\s*$/)?.[0] ?? '') : ''

  if ((b.length > 240 && a.length > 120) || (pieces(a, stops[1]).length > 1 && a.length > 60) || (pieces(a, stops[2]).length > 1 && a.length > 90))
    throw Error('无法可靠定位对应短句，已保留原译文。可使用手动整段翻译。')

  return {
    part: b,
    combine: (s: string) => {
      const value = right.match(/^[。！？.!?，,；;\n]/) ? s.trim().replace(/[。！？.!?，,；;]+$/, '') : s.trim()

      return left + head + value + tail + right
    },
  }
}

// A literal suffix needs no regeneration of the existing Markdown.
export function appendLiteral(original: string, question: string) {
  const match =
    question.match(
      /(?:在)?(?:最后|末尾|结尾|文末)(?:面|处)?[，,\s]*(另起一行|换行)?(?:追加|增加|添加|加上|加)(?:几个字|这几个字|以下文字|文字|一句话|一句)?[，,:：\s]*([“「"])([\s\S]+?)[”」"][。！!]?$/,
    ) ??
    question.match(
      /(?:在)?(?:最后|末尾|结尾|文末)(?:面|处)?[，,\s]*(另起一行|换行)?(?:追加|增加|添加|加上|加)(?:几个字|这几个字|以下文字|文字|一句话|一句)?([，,:：])\s*([\s\S]+)$/,
    )

  if (!match) return

  const newline = original.includes('\r\n') ? '\r\n' : '\n'

  return original + (match[1] && original && !original.endsWith('\n') ? newline : '') + match[3]
}

export function restoreLayout(original: string, reply: string, question: string) {
  const newline = original.includes('\r\n') ? '\r\n' : '\n'

  let text = reply

  if (original.includes('\n') && !original.includes('\\n')) {
    text = text.replace(/\\r\\n|\\n(?![a-zA-Z])/g, '\n')
  }

  if (/重新排版|重排|改成表格|合并段落|去掉换行|重新格式化/.test(question)) return text

  const before = original.split(/\r?\n/)

  const after = text.split(/\r?\n/)

  const lines = after.filter(line => line.trim())

  if (!lines.length || lines.length !== before.filter(line => line.trim()).length) return text

  let index = 0

  const marker = /^([ \t]*(?:(?:[-+*]|\d+[.)]|#{1,6}|>)[ \t]+)?)(.*?)([ \t]*)$/

  return before
    .map(line => {
      if (!line.trim()) return line

      const [, prefix, , suffix] = line.match(marker)!

      const next = lines[index++]

      const content = prefix.trim() ? next.match(marker)![2] : next.trim()

      return prefix + content + suffix
    })
    .join(newline)
}

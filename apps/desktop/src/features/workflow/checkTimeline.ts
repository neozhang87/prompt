/** 仅检查明确标注秒数的时间区间；隐含时间和动作负荷交给语义检查。 */
export function checkTimeline(text: string, seconds: string) {
  const duration = Number(seconds)

  if (!Number.isFinite(duration) || duration <= 0) return undefined

  const intervals = [...text.matchAll(/(\d+(?:\.\d+)?)\s*(?:s|秒)?\s*[-–—~至]\s*(\d+(?:\.\d+)?)\s*(?:s\b|秒)/gi)]

  if (!intervals.length) return undefined

  return { invalid: intervals.filter(match => Number(match[1]) >= Number(match[2]) || Number(match[2]) > duration).map(match => match[0]) }
}

#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

function usage() {
  console.error('用法: node scripts/prompt-workflows/compile-prompt.mjs <template.json> <request.json> <output.txt>')

  process.exit(2)
}

const [, , templatePath, requestPath, outputPath] = process.argv

if (!templatePath || !requestPath || !outputPath) usage()

async function json(path) {
  return JSON.parse(await readFile(resolve(path), 'utf8'))
}

import { compilePrompt } from '../../apps/desktop/src/features/workflow/compiler.mjs'

try {
  const result = compilePrompt(await json(templatePath), await json(requestPath))

  await writeFile(resolve(outputPath), result, 'utf8')

  console.log(`已生成下游提示词：${resolve(outputPath)}`)
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))

  process.exit(1)
}

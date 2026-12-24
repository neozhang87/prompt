import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import * as prettier from 'prettier'
import ts from 'typescript'

const root = fileURLToPath(new URL('../', import.meta.url))

const ignorePath = join(root, '.prettierignore')

// 纳入统一格式化的源码目录与根级配置；构建产物、依赖、生成物由 .prettierignore 排除
const dirs = ['apps/desktop/src', 'bridges/ipc-client/src', 'scripts', 'docs']

const roots = [
  'apps/desktop/index.html',
  'apps/desktop/package.json',
  'apps/desktop/tsconfig.json',
  'apps/desktop/vite.config.ts',
  '.prettierrc',
  'package.json',
  'pnpm-workspace.yaml',
]

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)

    if (statSync(full).isDirectory()) walk(full, out)
    else out.push(full)
  }

  return out
}

function targets() {
  const list = [...roots]

  for (const dir of dirs) list.push(...walk(join(root, dir)))

  return list.map(file => relative(root, file).split(sep).join('/'))
}

const nodeBuiltins = new Set([
  'assert',
  'buffer',
  'child_process',
  'crypto',
  'fs',
  'http',
  'https',
  'module',
  'os',
  'path',
  'process',
  'querystring',
  'stream',
  'string_decoder',
  'timers',
  'url',
  'util',
  'zlib',
  'test',
])

// 分组顺序：Node 内置 → 外部依赖 → 项目包 → 上级相对路径 → 同级相对路径 → 副作用导入（样式等）
function importGroup(spec, sideEffect) {
  if (sideEffect) return 5

  if (spec.startsWith('node:') || nodeBuiltins.has(spec)) return 0

  if (spec.startsWith('@studio/')) return 2

  if (spec.startsWith('.')) return spec.startsWith('../') ? 3 : 4

  return 1
}

function singleLineImport(node, source) {
  if (node.attributes?.length) return null

  const spec = node.moduleSpecifier

  const quote = source[spec.getStart()] === '"' ? '"' : "'"

  const moduleName = spec.text

  if (!node.importClause) return { text: `import ${quote}${moduleName}${quote}`, group: 5, moduleName }

  const clause = node.importClause

  const parts = []

  if (clause.name) parts.push(clause.name.text)

  if (clause.namedBindings) {
    if (ts.isNamespaceImport(clause.namedBindings)) parts.push(`* as ${clause.namedBindings.name.text}`)
    else {
      const items = clause.namedBindings.elements.map(item => {
        const typePrefix = item.isTypeOnly ? 'type ' : ''

        return item.propertyName ? `${typePrefix}${item.propertyName.text} as ${item.name.text}` : `${typePrefix}${item.name.text}`
      })

      parts.push(`{ ${items.join(', ')} }`)
    }
  }

  const prefix = clause.isTypeOnly ? 'type ' : ''

  return { text: `import ${prefix}${parts.join(', ')} from ${quote}${moduleName}${quote}`, group: importGroup(moduleName, false), moduleName }
}

// Prettier 会把较长的 import 拆成每项一行；项目要求具名导入尽量单行，并按依赖来源分组排序
export function normalizeImports(source, file) {
  if (!/\.(ts|tsx|mjs|js)$/.test(file)) return source

  const kind = file.endsWith('.tsx') ? ts.ScriptKind.TSX : file.endsWith('.ts') ? ts.ScriptKind.TS : ts.ScriptKind.JS

  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, kind)

  const imports = []

  for (const statement of ast.statements) {
    if (!ts.isImportDeclaration(statement)) break

    imports.push(statement)
  }

  if (imports.length < 2 && !imports[0]?.importClause?.namedBindings) return source

  const start = imports[0].getStart(ast)

  const end = imports[imports.length - 1].getEnd()

  const block = source.slice(start, end)

  if (block.includes('//') || block.includes('/*')) return source

  const entries = imports.map(node => singleLineImport(node, source))

  if (entries.some(item => !item)) return source

  entries.sort((a, b) => a.group - b.group || (a.moduleName < b.moduleName ? -1 : a.moduleName > b.moduleName ? 1 : 0))

  const groups = new Map()

  for (const item of entries) {
    if (!groups.has(item.group)) groups.set(item.group, [])

    groups.get(item.group).push(item.text)
  }

  const rebuilt = [...groups.keys()]
    .sort((a, b) => a - b)
    .map(group => groups.get(group).join('\n'))
    .join('\n\n')

  return source.slice(0, start) + rebuilt + source.slice(end)
}

// Prettier 会把多语句箭头函数强制拆行；项目要求 1~2 条简单语句的短回调保持单行
export function collapseShortCallbacks(source, file) {
  if (!/\.(ts|tsx|mjs|js)$/.test(file)) return source

  const kind = file.endsWith('.tsx') ? ts.ScriptKind.TSX : file.endsWith('.ts') ? ts.ScriptKind.TS : ts.ScriptKind.JS

  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, kind)

  const edits = []

  function visit(node) {
    if (ts.isArrowFunction(node) && ts.isBlock(node.body)) {
      const statements = node.body.statements

      const body = source.slice(node.body.getStart(ast), node.body.getEnd())

      if (statements.length >= 1 && statements.length <= 2 && !body.includes('//') && !body.includes('/*')) {
        const parts = []

        let simple = true

        for (const statement of statements) {
          const text = source.slice(statement.getStart(ast), statement.getEnd())

          if (
            (!ts.isExpressionStatement(statement) && !ts.isReturnStatement(statement)) ||
            text.includes('\n') ||
            text.includes('=> {') ||
            /\b(function|class)\b/.test(text)
          ) {
            simple = false

            break
          }

          parts.push(text.replace(/;$/, ''))
        }

        const prefix = source.slice(node.getStart(ast), node.body.getStart(ast))

        const folded = `${prefix}{ ${parts.join('; ')} }`

        if (simple && folded.length <= 140) edits.push({ start: node.getStart(ast), end: node.getEnd(), text: folded })
      }
    }

    ts.forEachChild(node, visit)
  }

  visit(ast)

  let output = source

  for (const edit of edits.sort((a, b) => b.start - a.start)) {
    if (edits.some(other => other !== edit && other.start < edit.end && other.end > edit.start)) continue

    output = output.slice(0, edit.start) + edit.text + output.slice(edit.end)
  }

  return output
}

// Prettier 只保留已有空行、不会补充；项目要求所有相邻语句块（含函数体内部）与类方法之间恰好保留 1 个空行。
export function blankLinesBetweenMethods(source, file) {
  if (!/\.(ts|tsx|mjs|js)$/.test(file)) return source

  const kind = file.endsWith('.tsx') ? ts.ScriptKind.TSX : file.endsWith('.ts') ? ts.ScriptKind.TS : ts.ScriptKind.JS

  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, kind)

  const lines = source.split('\n')

  const inserts = []

  const ensureGap = (before, after) => {
    const end = ast.getLineAndCharacterOfPosition(before.getEnd()).line

    const start = ast.getLineAndCharacterOfPosition(after.getStart(ast)).line

    if (start - end === 1) inserts.push(end)
  }

  // 任意相邻语句块之间保留 1 个空行（连续 import 除外），顶层与函数体内部规则一致
  const checkStatements = statements => {
    for (let i = 0; i < statements.length - 1; i++) {
      const before = statements[i]

      const after = statements[i + 1]

      if (ts.isImportDeclaration(before) && ts.isImportDeclaration(after)) continue

      ensureGap(before, after)
    }
  }

  function visit(node) {
    if (ts.isClassDeclaration(node)) {
      const methods = node.members.filter(ts.isMethodDeclaration)

      for (let i = 0; i < methods.length - 1; i++) ensureGap(methods[i], methods[i + 1])
    }

    if (ts.isSourceFile(node) || ts.isBlock(node) || ts.isModuleBlock(node) || ts.isCaseClause(node) || ts.isDefaultClause(node)) {
      checkStatements(node.statements)
    }

    ts.forEachChild(node, visit)
  }

  visit(ast)

  for (const line of inserts.sort((a, b) => b - a)) lines.splice(line + 1, 0, '')

  return lines.join('\n')
}

export async function formatSource(source, file) {
  const info = await prettier.getFileInfo(join(root, file), { ignorePath })

  if (info.ignored || !info.inferredParser) return null

  const config = await prettier.resolveConfig(join(root, file))

  let output = await prettier.format(source, { ...config, filepath: file })

  output = normalizeImports(output, file)

  output = collapseShortCallbacks(output, file)

  output = blankLinesBetweenMethods(output, file)

  return output
}

export async function run(check) {
  const changed = []

  for (const file of targets()) {
    const original = readFileSync(join(root, file), 'utf8')

    const output = await formatSource(original, file)

    if (output === null || output === original) continue

    changed.push(file)

    if (!check) writeFileSync(join(root, file), output, 'utf8')
  }

  if (check) {
    if (changed.length) {
      console.error('以下文件不符合项目格式规范：\n' + changed.map(f => '  ' + f).join('\n'))

      process.exitCode = 1
    } else console.log('格式检查通过，共检查 ' + targets().length + ' 个路径')
  } else console.log(changed.length ? '已格式化 ' + changed.length + ' 个文件' : '所有文件已符合格式规范')

  return changed
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await run(process.argv.includes('--check'))
}

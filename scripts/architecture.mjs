import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, relative, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))

const desktop = join(root, 'apps/desktop')

const ts = createRequire(join(desktop, 'package.json'))('typescript')

const read = path => readFileSync(join(root, path), 'utf8')

const cargo = (...args) => JSON.parse(execFileSync('cargo', args, { cwd: root, encoding: 'utf8' }))

export function rustIssues(packages) {
  const issues = []

  const allowed = {
    'core-domain': [],
    'core-engine': ['core-domain'],
    'local-model': ['core-engine', 'core-domain'],
    'ipc-bindings': ['core-domain'],
    'prompt-studio': ['core-domain', 'core-engine', 'local-model'],
  }

  for (const pkg of packages) {
    if (!Object.hasOwn(allowed, pkg.name)) continue

    for (const dep of pkg.dependencies) {
      const forbiddenHost = pkg.name !== 'prompt-studio' && /^(tauri($|-)|rfd$)/.test(dep.name)

      if (forbiddenHost || (dep.path && !allowed[pkg.name].includes(dep.name))) {
        issues.push(pkg.name + ' 禁止依赖 ' + dep.name)
      }
    }
  }

  return issues
}

export function inspect(file, source, bridge = false) {
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true)

  const issues = []

  const calls = []

  const layer = file.split('/')[0]

  function issue(node, message) {
    const line = ast.getLineAndCharacterOfPosition(node.getStart(ast)).line + 1

    issues.push(file + ':' + line + ' ' + message)
  }

  function dependency(node) {
    if (!node || !ts.isStringLiteralLike(node)) return

    const name = node.text

    if (!bridge && name.startsWith('@tauri-apps/')) issue(node, '请通过 @studio/ipc-client 访问宿主')

    if (!name.startsWith('.') || /\.(svg|png|jpe?g|webp|woff2?)$/i.test(name)) return

    const dest = relative(root, resolve(root, file, '..', name)).split(sep)[0]

    // 六层单向依赖：app → pages → layouts → views → features → shared。
    // layouts 只允许引用 shared 与同层骨架零件，不读 features 或 views 的业务内容。
    const forbidden = {
      shared: ['features', 'views', 'layouts', 'pages', 'app'],
      features: ['views', 'layouts', 'pages', 'app'],
      views: ['layouts', 'pages', 'app'],
      layouts: ['features', 'views', 'pages', 'app'],
      pages: ['app'],
    }

    if (dest === '..' || forbidden[layer]?.includes(dest)) issue(node, '越层引用 ' + name)
  }

  function visit(node) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) dependency(node.moduleSpecifier)

    if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) dependency(node.argument.literal)

    if (ts.isCallExpression(node)) {
      const fn = node.expression

      if (fn.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(fn) && fn.text === 'require')) dependency(node.arguments[0])

      if (bridge && ts.isIdentifier(fn) && fn.text === 'invoke') {
        const [command, payload] = node.arguments

        if (!command || !ts.isStringLiteralLike(command) || (payload && !ts.isObjectLiteralExpression(payload))) {
          issue(node, 'invoke 需要静态命令名和显式参数对象')
        } else {
          const keys = []

          for (const prop of payload?.properties ?? []) {
            if (!prop.name || ts.isComputedPropertyName(prop.name)) issue(prop, '请显式列出 IPC 参数名')
            else keys.push(prop.name.text)
          }

          calls.push({ name: command.text, keys })
        }
      }
    }

    ts.forEachChild(node, visit)
  }

  visit(ast)

  return { issues, calls }
}

export function contractIssues({ commands, handlers, manifest }, permissions, calls) {
  const issues = []

  const names = Object.keys(commands)

  if (!names.length) issues.push('未找到宿主命令')

  function compare(label, expected, actual) {
    const left = new Set(expected)

    const right = new Set(actual)

    for (const name of left) if (!right.has(name)) issues.push(label + ' 缺少 ' + name)

    for (const name of right) if (!left.has(name)) issues.push(label + ' 多出 ' + name)

    if (right.size !== actual.length) issues.push(label + ' 有重复项')
  }

  compare('lib.rs', names, handlers)

  compare('build.rs', names, manifest)

  compare(
    'capabilities/main.json',
    names.map(n => 'allow-' + n.replaceAll('_', '-')),
    permissions.map(p => (typeof p === 'string' ? p : p.identifier)).filter(id => id.startsWith('allow-')),
  )

  compare('ipc-client', names, [...new Set(calls.map(c => c.name))])

  for (const { name, keys } of calls) {
    if (Object.hasOwn(commands, name)) compare(name + ' 参数', commands[name], keys)
  }

  return issues
}

function check() {
  const metadata = cargo('metadata', '--locked', '--no-deps', '--format-version', '1')

  const registry = cargo('run', '--locked', '--release', '-q', '-p', 'ipc-bindings', '--', '--commands')

  const { permissions } = JSON.parse(read('apps/desktop/src-tauri/capabilities/main.json'))

  const issues = rustIssues(metadata.packages)

  const calls = []

  for (const dir of ['apps/desktop/src', 'bridges/ipc-client/src']) {
    for (const file of readdirSync(join(root, dir), { recursive: true })) {
      if (!/\.tsx?$/.test(file)) continue

      const result = inspect(file.split(sep).join('/'), read(join(dir, file)), dir.startsWith('bridges/'))

      issues.push(...result.issues)

      calls.push(...result.calls)
    }
  }

  issues.push(...contractIssues(registry, permissions, calls))

  if (issues.length) {
    console.error(issues.join('\n'))

    process.exitCode = 1
  } else console.log('模块依赖和 IPC 命令检查通过，共 ' + registry.handlers.length + ' 条命令')
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) check()

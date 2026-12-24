import { strict as assert } from 'node:assert'
import { test } from 'node:test'

import { blankLinesBetweenMethods, collapseShortCallbacks, formatSource, normalizeImports } from './format.mjs'

test('相邻顶层函数之间补充 1 个空行', () => {
  const input = 'function a() {\n  return 1\n}\nfunction b() {\n  return 2\n}\n'

  const output = blankLinesBetweenMethods(input, 'a.ts')

  assert.equal(output, 'function a() {\n  return 1\n}\n\nfunction b() {\n  return 2\n}\n')

  assert.equal(blankLinesBetweenMethods(output, 'a.ts'), output)
})

test('已有空行与注释间隔不被破坏', () => {
  const input = 'function a() {}\n\n// 说明\nfunction b() {}\n'

  assert.equal(blankLinesBetweenMethods(input, 'a.ts'), input)
})

test('顶层 import 组与后续语句、相邻语句块之间补充 1 个空行', () => {
  const input = [
    "import { test } from 'vitest'",
    "import { App } from './App'",
    "vi.mock('@studio/ipc-client', () => ({ desktop: false }))",
    'afterEach(() => {',
    '  cleanup()',
    '})',
    '',
  ].join('\n')

  const output = blankLinesBetweenMethods(input, 'App.test.tsx')

  assert.equal(
    output,
    [
      "import { test } from 'vitest'",
      "import { App } from './App'",
      '',
      "vi.mock('@studio/ipc-client', () => ({ desktop: false }))",
      '',
      'afterEach(() => {',
      '  cleanup()',
      '})',
      '',
    ].join('\n'),
  )

  assert.equal(blankLinesBetweenMethods(output, 'App.test.tsx'), output)
})

test('函数体内部相邻语句块之间补充 1 个空行', () => {
  const input = 'function run() {\n  const a = 1\n  console.log(a)\n  return a\n}\n'

  const output = 'function run() {\n  const a = 1\n\n  console.log(a)\n\n  return a\n}\n'

  assert.equal(blankLinesBetweenMethods(input, 'a.ts'), output)

  assert.equal(blankLinesBetweenMethods(output, 'a.ts'), output)
})

test('useEffect 等回调块与后续语句之间补充 1 个空行', () => {
  const input = [
    'export function WindowControls() {',
    '  const [max, setMax] = useState(false)',
    '  useEffect(() => {',
    '    const resize = () => {',
    '      void win.isMaximized().then(setMax)',
    '    }',
    '    resize()',
    '  }, [])',
    '  if (!desktop) return null',
    '  const win = getCurrentWindow()',
    '  return <div />',
    '}',
    '',
  ].join('\n')

  const output = blankLinesBetweenMethods(input, 'WindowControls.tsx')

  assert.equal(
    output,
    [
      'export function WindowControls() {',
      '  const [max, setMax] = useState(false)',
      '',
      '  useEffect(() => {',
      '    const resize = () => {',
      '      void win.isMaximized().then(setMax)',
      '    }',
      '',
      '    resize()',
      '  }, [])',
      '',
      '  if (!desktop) return null',
      '',
      '  const win = getCurrentWindow()',
      '',
      '  return <div />',
      '}',
      '',
    ].join('\n'),
  )

  assert.equal(blankLinesBetweenMethods(output, 'WindowControls.tsx'), output)
})

test('组件/函数体内的局部函数之间补充 1 个空行', () => {
  const input =
    'function App() {\n  function openSettings() {\n    doA()\n  }\n  function openResources() {\n    doB()\n  }\n\n  /** 注释 */\n  function importResources() {\n    doC()\n  }\n}\n'

  const output = blankLinesBetweenMethods(input, 'App.tsx')

  assert.equal(
    output,
    'function App() {\n  function openSettings() {\n    doA()\n  }\n\n  function openResources() {\n    doB()\n  }\n\n  /** 注释 */\n  function importResources() {\n    doC()\n  }\n}\n',
  )

  assert.equal(blankLinesBetweenMethods(output, 'App.tsx'), output)
})

test('类方法之间补充 1 个空行', () => {
  const input = 'class C {\n  m1() {}\n  m2() {}\n}\n'

  const output = blankLinesBetweenMethods(input, 'a.ts')

  assert.equal(output, 'class C {\n  m1() {}\n\n  m2() {}\n}\n')
})

test('非 TS/JS 文件原样返回', () => { assert.equal(blankLinesBetweenMethods('a\nb\n', 'a.css'), 'a\nb\n') })

test('项目规则通过 formatSource 落地且幂等', async () => {
  const source = 'export function a() {\n  return 1\n}\nexport function b() {\n  return 2\n}\n'

  const once = await formatSource(source, 'scripts/demo.mjs')

  assert.equal(once, 'export function a() {\n  return 1\n}\n\nexport function b() {\n  return 2\n}\n')

  assert.equal(await formatSource(once, 'scripts/demo.mjs'), once)
})

test('生成的 IPC 类型文件被忽略', async () => { assert.equal(await formatSource('export type A = number\n', 'bridges/ipc-client/src/types.ts'), null) })

test('多行具名 import 合并为单行', () => {
  const input = ['import {', '  ROOT_ID,', '  section,', '  act,', '  type DragSource,', "} from '../project/tree'", '', 'export const x = 1', ''].join('\n')

  const output = normalizeImports(input, 'Outline.tsx')

  assert.equal(output, "import { ROOT_ID, section, act, type DragSource } from '../project/tree'\n\nexport const x = 1\n")

  assert.equal(normalizeImports(output, 'Outline.tsx'), output)
})

test('import 按依赖来源分组排序且组内按模块名排序', () => {
  const input = [
    "import './outline.css'",
    "import { z } from './local'",
    "import { b } from '../parent'",
    "import { a } from '@studio/ipc-client'",
    "import { y } from 'react'",
    "import { readFileSync } from 'node:fs'",
    "import { x } from 'react-router-dom'",
    '',
    'export const x = 1',
    '',
  ].join('\n')

  const expected = [
    "import { readFileSync } from 'node:fs'",
    '',
    "import { y } from 'react'",
    "import { x } from 'react-router-dom'",
    '',
    "import { a } from '@studio/ipc-client'",
    '',
    "import { b } from '../parent'",
    '',
    "import { z } from './local'",
    '',
    "import './outline.css'",
    '',
    'export const x = 1',
    '',
  ].join('\n')

  assert.equal(normalizeImports(input, 'Outline.tsx'), expected)

  assert.equal(normalizeImports(expected, 'Outline.tsx'), expected)
})

test('import 区间内存在注释时保持原样', () => {
  const input = "import { b } from 'react'\n// 说明\nimport { a } from './a'\n"

  assert.equal(normalizeImports(input, 'a.ts'), input)
})

test('formatSource 合并长 import 且幂等', async () => {
  const source = [
    'import {',
    '  ROOT_ID,',
    '  section,',
    '  act,',
    '  categories,',
    '  categoryIds,',
    '  allEntries,',
    '  findCategory,',
    '  mapCategory,',
    '  removeCategory,',
    '  cloneSection,',
    '  cloneCategory,',
    '  moveEntry,',
    '  orderedEntries,',
    '  type DragSource,',
    '  type EntryAnchor,',
    "} from '../project/tree'",
    "import './outline.css'",
    '',
    'export const x = 1',
    '',
  ].join('\n')

  const once = await formatSource(source, 'apps/desktop/src/features/explorer/Outline.tsx')

  const expected =
    "import { ROOT_ID, section, act, categories, categoryIds, allEntries, findCategory, mapCategory, removeCategory, cloneSection, cloneCategory, moveEntry, orderedEntries, type DragSource, type EntryAnchor } from '../project/tree'\n" +
    "\nimport './outline.css'\n" +
    '\nexport const x = 1\n'

  assert.equal(once, expected)

  assert.equal(await formatSource(once, 'apps/desktop/src/features/explorer/Outline.tsx'), once)
})

test('1~2 条简单语句的短箭头回调折叠为单行', () => {
  const input = ['<button onClick={() => {', '  setModelMenuOpen(false)', '', '  void load(true)', '}} />', ''].join('\n')

  const output = collapseShortCallbacks(input, 'TitleBar.tsx')

  assert.equal(output, '<button onClick={() => { setModelMenuOpen(false); void load(true) }} />\n')

  assert.equal(collapseShortCallbacks(output, 'TitleBar.tsx'), output)
})

test('含注释、嵌套块或三条语句的回调保持多行', () => {
  const commented = '() => {\n  // 说明\n  void load()\n}\n'

  const nested = '() => {\n  setOpen(false)\n  if (ready) void load()\n}\n'

  const many = '() => {\n  a()\n  b()\n  c()\n}\n'

  assert.equal(collapseShortCallbacks(commented, 'a.ts'), commented)

  assert.equal(collapseShortCallbacks(nested, 'a.ts'), nested)

  assert.equal(collapseShortCallbacks(many, 'a.ts'), many)
})

test('formatSource 对短回调折叠且幂等', async () => {
  const source = [
    'export function Menu() {',
    '  return (',
    '    <button',
    '      role="menuitem"',
    '      onClick={() => {',
    '        setModelMenuOpen(false)',
    '        void load(true)',
    '      }}',
    '    >',
    "      {tr('卸载模型')}",
    '    </button>',
    '  )',
    '}',
    '',
  ].join('\n')

  const once = await formatSource(source, 'apps/desktop/src/app/TitleBar.tsx')

  assert.ok(once.includes('onClick={() => { setModelMenuOpen(false); void load(true) }}'))

  assert.equal(await formatSource(once, 'apps/desktop/src/app/TitleBar.tsx'), once)
})

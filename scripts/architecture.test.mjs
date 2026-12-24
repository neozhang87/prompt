import assert from 'node:assert/strict'
import test from 'node:test'

import { contractIssues, inspect, rustIssues } from './architecture.mjs'

test('rejects reverse imports and direct Tauri access, ignoring comments', () => {
  const result = inspect(
    'features/project/sample.ts',
    [
      "import type { X } from '../../pages/dashboard/Dashboard'",
      "export * from '../../app/App'",
      "void import('@tauri-apps/api/core')",
      "import { Divider } from '../../shared/layouts/Divider'",
      "// import '@tauri-apps/api/event'",
    ].join('\n'),
  )

  assert.equal(result.issues.length, 3)

  assert.equal(inspect('shared/x.ts', "import '../features/project/tree'").issues.length, 1)
})

test('rejects Rust reverse dependencies and host dependencies in the engine', () => {
  const issues = rustIssues([
    { name: 'core-engine', dependencies: [{ name: 'core-domain', path: 'domain' }, { name: 'local-model', path: 'model' }, { name: 'tauri' }] },
  ])

  assert.equal(issues.length, 2)
})

const registry = { commands: { open_project: ['projectId'] }, handlers: ['open_project'], manifest: ['open_project'] }

const { calls } = inspect('index.ts', "invoke<void>('open_project',{projectId: id})", true)

test('compares command registration, permissions and actual IPC keys', () => {
  assert.deepEqual(contractIssues(registry, ['core:window:allow-close', 'allow-open-project'], calls), [])

  const broken = { ...registry, handlers: [], manifest: ['wrong'] }

  const issues = contractIssues(broken, [], [{ name: 'open_project', keys: ['id'] }])

  for (const expected of ['lib.rs 缺少 open_project', 'build.rs 多出 wrong', '缺少 allow-open-project', '参数 缺少 projectId']) {
    assert.ok(issues.some(message => message.includes(expected)))
  }
})

test('rejects opaque IPC payloads and dynamic command names', () => { assert.equal(inspect('index.ts', "invoke(name);invoke('stop',{...data})", true).issues.length, 2) })

test('static image outside src is allowed, external code must go through a package', () => {
  assert.equal(inspect('app/TitleBar.tsx', "import mark from '../../mark.svg'").issues.length, 0)

  assert.equal(inspect('app/TitleBar.tsx', "import '../../unowned.ts'").issues.length, 1)
})

test('rejects imports above the six-layer order, including layouts reading features or views', () => {
  assert.equal(inspect('shared/x.ts', "import '../views/explorer/OutlineView'").issues.length, 1)

  assert.equal(inspect('features/project/useBook.ts', "import type { StoryView } from '../../views/project/StoryView'").issues.length, 1)

  assert.equal(inspect('views/workbench/SectionTabs.tsx', "import { AppShell } from '../../layouts/AppShell'").issues.length, 1)

  assert.equal(inspect('layouts/WorkbenchLayout.tsx', "import { WorkbenchPage } from '../pages/workbench/WorkbenchPage'").issues.length, 1)

  assert.equal(inspect('pages/workbench/WorkbenchPage.tsx', "import { Studio } from '../../app/App'").issues.length, 1)

  const issues = inspect('layouts/AppShell.tsx', "import { useBook } from '../features/project/useBook'; export * from '../views/workbench/SectionTabs'").issues

  assert.equal(issues.length, 2)

  assert.ok(issues.every(message => message.includes('越层引用')))
})

test('allows imports downward and within a layer, layouts only from shared and layouts', () => {
  assert.equal(
    inspect('app/App.tsx', "import { WorkbenchPage } from '../pages/workbench/WorkbenchPage'; import { useText } from '../shared/i18n'").issues.length,
    0,
  )

  assert.equal(inspect('pages/workbench/WorkbenchPage.tsx', "import { WorkbenchLayout } from '../../layouts/WorkbenchLayout'").issues.length, 0)

  assert.equal(inspect('layouts/AppShell.tsx', "import { Divider } from './Divider'; import { useText } from '../shared/i18n'").issues.length, 0)

  assert.equal(
    inspect('views/explorer/OutlineView.tsx', "import { useBook } from '../../features/project/useBook'; import { useText } from '../../shared/i18n'").issues
      .length,
    0,
  )

  assert.equal(
    inspect('features/project/tree.ts', "import { section } from '../explorer/helper'; import type { Act } from '@studio/ipc-client'").issues.length,
    0,
  )
})

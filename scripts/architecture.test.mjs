import test from 'node:test'
import assert from 'node:assert/strict'
import { contractIssues, inspect, rustIssues } from './architecture.mjs'

test('rejects reverse imports and direct Tauri access, ignoring comments', () => {
  const result = inspect('features/project/sample.ts', [
    "import type { X } from '../../pages/dashboard/Dashboard'",
    "export * from '../../app/App'",
    "void import('@tauri-apps/api/core')",
    "import { Divider } from '../../shared/layouts/Divider'",
    "// import '@tauri-apps/api/event'"
  ].join('\n'))
  assert.equal(result.issues.length,3)
  assert.equal(inspect('shared/x.ts',"import '../features/project/tree'").issues.length,1)
})

test('rejects Rust reverse dependencies and host dependencies in the engine', () => {
  const issues = rustIssues([{name:'core-engine',dependencies:[
    {name:'core-domain',path:'domain'}, {name:'local-model',path:'model'}, {name:'tauri'}
  ]}])
  assert.equal(issues.length,2)
})

const registry = {commands:{open_project:['projectId']},handlers:['open_project'],manifest:['open_project']}
const {calls} = inspect('index.ts',"invoke<void>('open_project',{projectId: id})",true)
test('compares command registration, permissions and actual IPC keys', () => {
  assert.deepEqual(contractIssues(registry,['core:window:allow-close','allow-open-project'],calls),[])
  const broken = {...registry,handlers:[],manifest:['wrong']}
  const issues = contractIssues(broken,[],[{name:'open_project',keys:['id']}])
  for (const expected of ['main.rs 缺少 open_project','build.rs 多出 wrong','缺少 allow-open-project','参数 缺少 projectId']) {
    assert.ok(issues.some(message => message.includes(expected)))
  }
})

test('rejects opaque IPC payloads and dynamic command names', () => {
  assert.equal(inspect('index.ts',"invoke(name);invoke('stop',{...data})",true).issues.length,2)
})

test('static image outside src is allowed, external code must go through a package', () => {
  assert.equal(inspect('app/TitleBar.tsx',"import mark from '../../mark.svg'").issues.length,0)
  assert.equal(inspect('app/TitleBar.tsx',"import '../../unowned.ts'").issues.length,1)
})

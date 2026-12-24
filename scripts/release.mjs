import { spawnSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { copyFileSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))

const target = join(root, 'target')

const output = join(root, 'release')

const env = { ...process.env, CARGO_TARGET_DIR: target }

const names = ['prompt-studio.exe', 'prompt-studio-editor.exe']

function run(command, args) {
  const result = spawnSync(command, args, { cwd: root, env, stdio: 'inherit' })

  if (result.error) throw result.error

  if (result.status !== 0) throw new Error('构建中断，退出码 ' + result.status)
}

function verifyRelease() {
  const info = JSON.parse(readFileSync(join(output, 'version.json'), 'utf8'))

  const config = JSON.parse(readFileSync(join(root, 'apps/desktop/src-tauri/tauri.conf.json'), 'utf8'))

  const files = names.map(name => {
    const bytes = readFileSync(join(output, name))

    return { file: name, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') }
  })

  if (info.version !== config.version || JSON.stringify(info.files) !== JSON.stringify(files)) {
    throw new Error('发布程序与版本清单不一致，请重新执行 pnpm release')
  }

  console.log('发布文件校验通过', info.version, files.map(item => item.file + ': ' + item.sha256).join('；'))
}

function release() {
  if (process.platform !== 'win32' || !process.env.npm_execpath) {
    throw new Error('请在 Windows 项目根目录执行 pnpm release')
  }

  console.log('[1/3] 检查模块依赖、IPC 契约并构建桌面前端')

  run(process.execPath, [process.env.npm_execpath, 'run', 'build'])

  console.log('[2/3] 编译 Windows Release 启动器和编辑器')

  run('cargo', ['build', '--bins', '--locked', '--release', '--package', 'prompt-studio', '--features', 'custom-protocol', '--target-dir', target])

  console.log('[3/3] 发布程序与版本信息')

  const config = JSON.parse(readFileSync(join(root, 'apps/desktop/src-tauri/tauri.conf.json'), 'utf8'))

  mkdirSync(output, { recursive: true })

  const stages = names.map(name => ({ name, stage: join(output, '.' + randomUUID()) }))

  const manifestStage = join(output, '.' + randomUUID() + '.json')

  try {
    for (const item of stages) copyFileSync(join(target, 'release', item.name), item.stage)

    const info = {
      version: config.version,
      builtAt: new Date().toISOString(),
      files: stages.map(item => {
        const bytes = readFileSync(item.stage)

        return { file: item.name, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') }
      }),
    }

    writeFileSync(manifestStage, JSON.stringify(info, null, 2) + '\n')

    for (const item of stages) renameSync(item.stage, join(output, item.name))

    renameSync(manifestStage, join(output, 'version.json'))

    verifyRelease()

    console.log('发布完成', names.map(name => join(output, name)).join('\n'))
  } finally {
    for (const item of stages) rmSync(item.stage, { force: true })

    rmSync(manifestStage, { force: true })
  }
}

try {
  if (process.argv.includes('--check')) verifyRelease()
  else release()
} catch (error) {
  console.error(error.message)

  if (error.code === 'EBUSY' || error.code === 'EPERM') {
    console.error('请关闭正在使用目标文件的程序并检查写入权限，再执行 pnpm release。')
  }

  process.exitCode = 1
}

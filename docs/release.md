# Windows 构建与发布

## 准备

使用 Windows MSVC Rust 工具链、Node.js、pnpm 和 WebView2。pnpm 版本见根 package.json。首次安装执行 pnpm install --frozen-lockfile。

## 发布

在仓库根目录执行 `pnpm release`。原入口 `pnpm build:desktop` 转到相同脚本。scripts/release.mjs 使用 pnpm 提供的执行路径，按顺序执行以下操作。

1. pnpm build 先检查模块依赖、命令注册、参数和权限，再检查 Specta 生成类型，再执行 TypeScript 编译检查与 Vite 构建。
2. Cargo 以 --locked --release 和 custom-protocol 编译两个程序：prompt-studio 启动器和 prompt-studio-editor 编辑器。二者共享 Tauri 命令宿主、配置和前端资源。编辑器入口在启动前指定工作台窗口地址。
3. 将两个 target/release/*.exe 暂存到 release 内，生成包含两个文件大小和 SHA-256 的 version.json，再分别替换正式程序与清单。版本取自 tauri.conf.json。发布后重新读取两个正式文件并核对清单，校验失败时返回非零退出码。

直接运行 `release/prompt-studio.exe` 打开项目启动器。创建或打开项目会启动同目录的 `prompt-studio-editor.exe`，编辑器收到项目目录并直接打开。分发时两个 EXE 和 version.json 需要放在一起。整个过程不构建安装包。构建失败不会启动发布。若目标程序被占用，关闭对应程序后重新执行。程序和版本清单分开替换，若最后一步失败，请重新发布以配对。

## 目录与模型

- target/ 仅作为 Cargo 缓存。旧环境可能仍有历史程序和 target/models，清理前须确认模型在缓存目录外有可用文件。
- release/ 放正式程序和清单。脚本仅更新这两个文件，保留用户放入的 release/models。
- 程序先找 release/models，再找仓库根目录的 models。发布脚本不打包模型。分发时把需要的模型放到程序旁的 models 即可。
- 旧环境迁移时可在同卷为 GGUF 建立硬链接。两个路径共享文件内容，删除其中一个目录项保留另一份，原地修改会同时生效。硬链接不等于独立备份。
- tmp/logs/ 存放本机构建日志，legacy/ 存放旧日志。target、release、tmp、models 均忽略提交。

## 开发命令

| 命令 | 用途 |
| --- | --- |
| pnpm dev:web | 仅启动 Vite 预览 |
| pnpm dev | 以 Release 模式启动 Tauri 开发服务 |
| pnpm bindings | 从 Rust 更新 TypeScript 类型 |
| pnpm bindings:check | 检查生成类型漂移 |
| pnpm architecture:check | 检查模块依赖与 IPC 命令一致性 |
| pnpm verify | 构建前端并运行检查脚本测试、Rust Release 测试与前端测试，不替换正式程序 |
| pnpm release:check | 只读核对已发布程序与清单 |
| pnpm build | 检查契约并构建前端 |
| pnpm release | 构建并发布独立程序 |

构建通过说明源码可以编译打包。交互、旧项目兼容与推理质量需要独立验证。

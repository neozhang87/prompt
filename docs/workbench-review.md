# Prompt Studio 工作台检查记录

按本仓库 AGENTS.md 与架构说明检查。未找到独立的 React 工程规范。注释参考 Horus 的 AGENTS.md，重点说明触发条件、处理顺序和失败后的状态。以下前端路径相对 apps/desktop/src，宿主路径相对 apps/desktop/src-tauri/src。

## 已修复

- 小节内容一致性。原先 AgentPanel 只改 prompt，编辑器优先显示 partial 或 result.output，导致应用后仍看到旧值。现在 AgentPanel 和 PromptPanels 共用 features/generation/sectionPrompt.ts。回归测试覆盖旧版单语内容、写入和撤销，保留另一栏。模型能否理解任意自然语言指令仍需实测。
- 页面状态。app/App.tsx 的 Studio 和 pages/workbench/Workbench.tsx 的 Workbench 依据可见页面控制工具栏。原先切到角色后，后台保留的分类会隐藏智能体。app/Panels.test.tsx 验证故事页切到角色后能打开智能体，返回章节仍选中故事，同时检查导航顺序与全局设定入口。
- 标签定位。Workbench 的 activeTab 现在指向当前故事、分类或文件。原先只跟踪文件，标签溢出时可能滚到后台文件。长标签的实际滚动效果仍需在 Windows 窗口确认。
- 章节树测试。Outline.test.tsx 的模拟状态缺少 openCategory，点击时抛错。测试现将分类选择传回树组件，保留首次选中、再次折叠的断言。

## 目录与职责

| 检查 | 结论 | 证据与下一步 |
| --- | --- | --- |
| 分层与宿主调用 | 符合 | scripts/architecture.mjs 检查 Rust 依赖、前端导入边界和 15 条命令。app 装配、pages 布局、features 业务、shared 通用组件与 bridges/ipc-client 桥接可保留。 |
| 项目保存 | 符合已测范围 | useBook.patch → useSaveQueue.drain → saveSection 或 saveProject → project/service.rs → project/repository.rs。测试覆盖版本冲突、外部文档、保存重试和嵌套引用。断电恢复未验证。 |
| 任务与窗口 | 部分符合 | generation.rs 由 tasks.rs 登记和停止任务，实时翻译单独登记。Qwen3 停止后复用通过。useWindowLifecycle 等待保存的逻辑已查看，系统关闭、最大化及并发翻译仍需桌面验证。 |
| 素材权限 | 部分验证 | capabilities/main.json 限定本地主窗口，repository.rs 的 decode 校验素材，asset/mod.rs 的 allow_media 逐文件授权。未验证跨项目切换后旧授权的生命周期。 |
| 文件树职责 | 部分符合 | features/explorer/Outline.tsx 的 submitPending、rowDestination、rowDrop 与右键操作集中在视图内。建议先把落点判定提成纯函数，用同级混排、跨层和禁止移入自身的测试验收。 |
| 编辑状态 | 部分符合 | features/project/useBook.ts 同时协调素材提交、角色、标签和章节。建议先将 activate、moveTab、closeTab 提成独立状态转换，保留统一保存队列。验收时覆盖故事常驻、预览固定和后台关闭。 |
| 构建体积 | 需跟踪 | Vite 主包 546.86 kB，gzip 后 175.32 kB。建议先测首页冷启动，再决定是否按角色编辑器或智能体拆包。当前没有实测卡顿结论。 |

## 验证范围

pnpm test 通过架构测试 5 项、Rust 16 项、前端 98 项。默认跳过的 gguf_stop_and_reuse 使用本地 Qwen3-4B-Q5_K_M.gguf 单独运行通过。没有对真实用户项目执行写入测试。未做 Windows 桌面逐页点击、原生拖放、音视频播放或实时翻译质量验收。

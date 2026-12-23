# Prompt Studio 开发约定

先读 [架构说明](docs/architecture.md) 和 [构建与发布](docs/release.md)。本仓库采用 Cargo workspace 和 pnpm workspace。根目录运行 pnpm release 交付 Windows 程序。

## 代码归属

- apps/desktop/src/main.tsx 挂载应用。app/ 负责全局装配，pages/ 负责页面，features/ 按业务组织，shared/ 只提供跨功能基础组件。样式和组件测试就近放置。
- 新业务流程由功能控制器协调。组件上报用户意图，宿主调用集中在 bridges/ipc-client。共享组件不导入项目、文件树等业务模块。
- Rust 领域类型放 crates/core-domain，生成规则与流程放 crates/core-engine，模型加载及推理放 crates/local-model。它们保持独立于 Tauri。宿主在 apps/desktop/src-tauri 内适配窗口、权限与磁盘。
- 按已有模块边界逐步拆分。引入新包时写明用途和依赖方向。使用中文文档、英文代码标识符，保留已有协议字段。

## 修改与交付

- 修改 IPC 类型后运行 pnpm bindings，禁止手改 bridges/ipc-client/src/types.ts。命令变更同步检查 build.rs、命令注册、capabilities/main.json、权限及客户端封装。
- 项目、小节、分类使用各自的稳定 ID。保存保留 revision 检查、关闭前等待、外部文档保护。格式变更先定义旧项目迁移和回退方法。
- 构建使用 Release。前端入口为 pnpm build，桌面发布为 pnpm release。维护一个 target 缓存目录。临时日志放 tmp/logs，模型和用户项目放在构建缓存之外。
- 记录实际执行过的验证与边界。模块职责变化更新架构文档，交付流程变化更新发布文档，用户操作变化更新 README。按用户指定的阶段范围实施。

# ADR-0001 前端采用六层单向依赖，而非 MVC 三件套

- 状态：已接受（目标架构，尚未在源码中完全落地，进度见 `docs/migration-plan.md`）
- 日期：2026-12-23
- 影响范围：`apps/desktop/src/`、`scripts/architecture.mjs`

## 背景

前端原本按 `app / pages / features / shared` 四层组织，门禁也只检查这四层。随着功能增长，`pages/workbench/Workbench.tsx` 同时承担布局骨架、视图切换与业务胶水，`shared/layouts/` 里只有一个分隔器控件，内容视图散落在 `features/*` 且命名后缀不统一；`Outline.tsx` 922 行、`useBook.ts` 505 行把交互状态机与领域规则混在一起。讨论重构方向时曾提出"是否改成 MVC"，需要先确定范式，否则目录划分无依据。

## 决策

采用借鉴 Feature-Sliced Design 的**六层单向依赖**：

```text
app  ──▶  pages  ──▶  layouts  ──▶  views  ──▶  features  ──▶  shared
```

- `app`：路由、Provider、控制器注入、窗口生命周期；
- `pages`：路由入口，把 layout 与 views 装配在一起，不写 DOM 骨架；
- `layouts`：标题栏、导航轨、分栏线、槽位，仅依赖 `shared`；
- `views`：可独立替换的内容单元，通过 props 与回调交互，不绑定路由；
- `features`：Hooks（useCase）、状态编排、纯函数、领域模型；
- `shared`：基础 UI 控件、i18n、样式令牌、通用工具。

Controller 不单独建目录，以 hook / useCase 函数形态存在，由 `app` 注入。层序写入 `scripts/architecture.mjs` 作为静态门禁，配置正负向用例防止误伤与漏放。

## 理由

React 的基本公式是 `UI = f(state)`：状态变化触发重新渲染，视图不观察模型，控制器也不直接操作视图，数据只沿一个方向流动。MVC 来自桌面 GUI 时代，核心是 Model / View / Controller 三个互相引用的对象加 Model→View 的 Observer 双向循环；React 官方早年"React is the V in MVC"更准确的含义是 React 只负责渲染，而不是要搭一套 M/V/C 三件套。

硬套 MVC 会把事件处理全部抬到外部 Controller，制造大量 props 透传和贫血组件，恰是 Hooks 组合模型想消除的东西。服务端 MVC 的 Controller 是请求入口，与客户端交互状态也不是一回事。MVC 值得保留的只有"数据、渲染、意图处理分离"这一职责分离精神，本决策用分层与按业务域切片实现它。

项目其实已有类似分工，只是没被显式表达：`@studio/ipc-client` 类型与 Rust 领域模型是 Model，`.tsx` 组件是 View，`useBook` / `useGeneration` / `useProjects` 等 Hook 是 Controller。真正的问题是 Controller 未按域拆分、View 内部未分层、职责互相渗透，而不是缺少 MVC 结构。`pages / layouts / views` 属于 View 层内部再分层，与是否 MVC 无关。

## 后果

- 获得可静态检查的层序：`layouts` 不得读项目数据或引用 `features`，`views` 不得做路由判断或宿主调用，跨 feature 编排上提到 `app` / `pages`。
- 门断层序必须与文档一致，新增目录或调整层级需要同步修改 `scripts/architecture.mjs` 与 `scripts/architecture.test.mjs`。
- 迁移必须分阶段进行：先立骨架与门禁，再拆代表性组件，最后重组业务域与状态层；期间允许"目标规范先行、源码尚未达成"，差异统一记在 `docs/migration-plan.md`，不回填到架构规范。
- 现有巨型 Hook 与巨型组件仍是待偿债务，六层划分本身不会自动缩小它们，需要 P1、P2 阶段单独处理。

## 被否决的方案

- **MVC / MVVM 三件套**：与 React 单向数据流冲突，需引入 Observer 循环或贫血组件 + 大量 props 透传。
- **保持四层、只拆大文件**：`pages` 装 layout、`layouts` 名实不符、views 无归属层的问题无法通过拆文件解决，门禁也失去判定依据。
- **一次性全量重组**：改动面覆盖几乎所有前端文件，与既有交互与视觉表现不变的约束冲突，回归难以定位。

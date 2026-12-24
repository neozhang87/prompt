# 前端架构迁移计划

`docs/architecture.md` 定义目标架构与架构不变量，本文档只记录**现状差距、迁移阶段与实际进度**。重构前的实现说明保留在 `docs/implementation.md`，磁盘存储格式见 `docs/storage.md`，阶段性架构取舍按规范记录到 `docs/adr/`。

## 1. 当前状态

- 目标规范已写入 `docs/architecture.md`：三层隔离 + 双进程、前端六层依赖、架构不变量、治理与门禁基线。
- P0 已建立 `apps/desktop/src/layouts/` 与 `apps/desktop/src/views/` 空层（`.gitkeep` 占位），并把 `scripts/architecture.mjs` 的静态导入检查扩为六层；两个目录还没有实际组件，业务代码仍全部位于 `app / pages / features / shared`。
- 迁移阶段 P1 及以后**尚未开始**：没有搬运或拆分任何业务组件、Hook、样式，也没有改动格式化规则与 IPC 协议。
- 文档配套已就位：`docs/adr/0001-frontend-six-layers.md`（六层单向依赖而非 MVC）、`docs/adr/0002-two-process-isolation.md`（双进程隔离）、`docs/implementation.md`（被目标规范替换掉的关键数据流、推理互斥、按需读取、自动保存、规则中心、全局设定与门禁说明）。
- **重构前基线（2026-12-23 复跑）**：`pnpm format:check` 通过（117 路径）；`pnpm architecture:check` 通过（17 条命令）；`pnpm build` 通过（仅有既有的 chunk > 500 kB 警告）；`cargo test --locked --release --workspace` 通过；`pnpm --filter @studio/desktop test` 为 102 passed / 9 failed（3 failed / 14 passed 文件）；`node --test scripts/architecture.test.mjs scripts/format.test.mjs` 为 21 passed / 1 failed。前端 9 例失败与 `architecture.test.mjs` 1 例失败是既有基线（mock 缺 `listProjectSummaries`、`creativeRules.test.ts` 断言与当前实现不一致、门禁文案断言），判断新回归时应与这一基线比对，而不是要求全绿。

## 2. 架构不变量落地情况

| 不变量 | 当前状态 | 差距与处理阶段 |
| --- | --- | --- |
| 禁止反向依赖（六层） | 门禁已生效，源码未归位 | 六层层序与「`layouts` 只允许 `shared` 及同层零件」已能静态拦截，跨 feature 引用为 0；`layouts`、`views` 仍是空目录，业务组件尚未迁入 → P1、P3 |
| 重逻辑下沉至 Rust | 未落地 | 规则解析、创作依据组装、审查请求与输出解析、时间线校验仍分别在前端 `features/workflow/{rules,creativeRules,semanticReview,checkTimeline}.ts` 等处；`crates/core-engine` 已有扩写、优化、翻译、时间线校验与规则文本，但「外部 AI 协同」与「AI 扩写」尚未共用同一套后端编译结果 → P4 |
| 唯一 IPC 通道 | 已落地 | 门禁禁止组件直接引用 `@tauri-apps/`，`bridges/ipc-client/src/types.ts` 由 `pnpm bindings` 生成，`bindings:check` 已纳入构建 |
| 状态各归其位 | 部分 | 项目快照与 `revision` 在 Rust、`useSaveQueue` 在 features、`useLayout` 为会话级 Zustand UI store、MemoryRouter 管路由；但 `useBook` 505 行混合页签、角色、分类、素材引用与规则，且整对象透传给页面与面板 → P2 |
| 单一推理任务模型 | 已落地 | 宿主 `Tasks` 互斥登记与取消标记，生成、翻译、语义审查共用同一任务模型 |
| 国际化约定 | 已落地 | 中文原文为键，`shared/en.ts` 提供英文翻译，协议枚举只在渲染时翻译 |

## 3. 前端分层现状差距

| 当前位置 | 实际角色 | 差距 |
| --- | --- | --- |
| `app/App.tsx` 的 `Studio` | 窗口外壳、控制器装配、视图可见性判定 | 布局骨架写在装配根里 |
| `pages/workbench/Workbench.tsx` | 布局骨架（`activityRail`、`sidePanel`、`Divider`、`main`）加 6 套业务界面的条件切换 | 一个文件同时是 layout、视图路由与业务胶水 |
| `shared/layouts/Divider.tsx` | 可拖拽分隔控件 | `layouts/` 名实不符，没有真正的 layout |
| `pages/workbench/useLayout.ts` | UI 偏好 store（侧栏、菜单、语言、素材区显隐） | 命名与布局骨架混淆，目标名 `app/useWorkspaceUi.ts` |
| `StoryWorkspace` / `CategoryWorkspace` / `RuleWorkspace` / `Outline` / `PromptPanels` | 内容视图 | 散落在 `features/*`，Workspace、Sidebar、Panels 等多种后缀并存 |

按体量看，`Outline.tsx` 922 行、`useBook.ts` 505 行、`PromptPanels.tsx` 386 行、`Workbench.tsx` 335 行，属于「视图里塞控制器逻辑、控制器里塞领域规则」的典型表现，是 P1、P2 的拆分对象。

目标结构中，`layouts` 提供槽位，`pages` 决定装哪个 layout 与哪些 view，`views` 只作为内容填入槽位；Controller 以 hook/useCase 形态由 `app` 注入，不单独建 controller 目录。参照系是 Feature-Sliced Design 的单向分层，而非 MVC：React 是 `UI = f(state)` 单向数据流，强行套 MVC 会制造贫血组件与大量 props 透传。

## 4. 目标目录与现有文件映射

```text
apps/desktop/src/
  app/            组合根：路由、Provider、控制器装配
    App.tsx  Studio.tsx  useWindowLifecycle.ts
    useWorkspaceUi.ts          ← 原 pages/workbench/useLayout.ts
  pages/          路由入口，只装配、不写骨架
    DashboardPage.tsx  WorkbenchPage.tsx
  layouts/        骨架与槽位，不读项目数据、不导入 features
    AppShell.tsx               ← App.tsx 的 JSX 外壳
    WorkbenchLayout.tsx        ← Workbench.tsx 的 nav / aside / Divider / main
    TitleBar.tsx  WindowControls.tsx  Divider.tsx
  views/          内容单元，不绑定路由
    dashboard/DashboardView.tsx
    workbench/SectionTabs.tsx  WelcomeView.tsx  SaveFailure.tsx
    explorer/OutlineView.tsx
    project/CategoryView.tsx  StoryView.tsx  ResourceSidebarView.tsx  MaterialsView.tsx
    characters/CharacterSidebarView.tsx  CharacterView.tsx
    generation/PromptPanelsView.tsx  AgentPanelView.tsx
    workflow/RuleSidebarView.tsx  RuleView.tsx
  features/       业务逻辑：hooks、纯函数、领域模型，不再放整屏组件
  shared/         ui 基础组件、layouts 的基础控件、i18n、样式令牌
```

## 5. 迁移阶段与验收

| 阶段 | 内容 | 验收要点 |
| --- | --- | --- |
| P0 立骨架 | `docs/adr/` 与两份 ADR 已补录；建立 `layouts/`、`views/`；把 `scripts/architecture.mjs` 的 `forbidden` 层序扩为六层（`shared` 禁止上 5 层、`features` 禁止上 4 层、`views` 禁止上 3 层、`layouts` 禁止上 2 层、`pages` 禁止 `app`），并按规范加「`layouts` 只允许 `shared`」的约束；补正向、负向用例 | 门禁能拦截越层引用与 layouts 读取 features，且不误伤现有四层代码；文档与门禁层序一致 |
| P1 代表性拆分 | 把 `App.tsx` 与 `Workbench.tsx` 拆成 `AppShell`、`WorkbenchLayout`、`WorkbenchPage` 及对应 views，抽 `shared/ui` | 交互与视觉表现不变，前端测试基线不新增失败 |
| P2 状态层解耦 | 给 `useBook`、`useGeneration` 定义显式接口并按域拆分，消除整对象透传 | 组件只消费所需切片，保存队列与 `revision` 行为不变 |
| P3 业务域重组 | 拆分过粗的 `features/project` 与 `features/workflow`，域内分 `components`、`hooks`、`model`、域内样式 | 跨 feature 引用仍为 0，门禁与代码地图同步 |
| P4 规则与编译下沉 | 把规则解析、上下文组装、Prompt 编译、AI 输出解析统一迁到 `crates/core-engine`，前端只传参、展示与触发 | 「外部 AI 协同」与「AI 扩写」共用同一套后端编译结果，Rust 测试覆盖迁移逻辑 |
| P5 路由装配纯净化 | `pages` 只做装配，控制器由 `app` 的 Provider 注入 | 六层门禁全绿，架构文档无需再标注「目标而非现状」 |

每阶段执行统一的验证组合：`pnpm format:check`、`pnpm architecture:check`、`pnpm build`、`pnpm --filter @studio/desktop test`、`cargo test --locked --release --workspace`；按阶段在下方进度记录中写明实际执行结果与边界。

## 6. 排除范围

不改 Rust 侧与 IPC 协议语义、不改格式化规则、不改既有交互行为与视觉表现；`bridges/ipc-client/src/types.ts` 仍由 `pnpm bindings` 生成，禁止手改。`docs/architecture.md` 保持目标规范定位，不回填阶段性开发流水账；实现细节与阶段记录留在本文档或 `docs/adr/`。

## 7. 进度记录

| 日期 | 阶段 | 完成内容 | 验证与边界 |
| --- | --- | --- | --- |
| 2026-12-23 | 文档分离 | `docs/architecture.md` 改为目标架构规范；新增本文档承载现状差距与迁移计划 | 未改动源码与门禁；`format:check`、`architecture:check`、`pnpm build` 通过，前端测试维持 102 passed / 9 failed 基线 |
| 2026-12-23 | 重构前准备 | 新增 `docs/implementation.md` 归档被替换的实现说明；建立 `docs/adr/` 并补录 ADR-0001、ADR-0002；复跑完整验证组合固定基线；细化 P0 门禁层序与验收条件 | 仍未改动源码、门禁脚本与格式化规则；基线数值见第 1 节 |
| 2026-12-23 | P0 立骨架 | 建立 `layouts/`、`views/` 空层（`.gitkeep`）；`scripts/architecture.mjs` 的 `forbidden` 扩为六层并注明 `layouts` 只允许 `shared` 与同层零件；`architecture.test.mjs` 补 2 例（5 个越层负向 + 5 个向下/同层正向），并修正一处过时的 `main.rs` 文案断言 | `node --test scripts/architecture.test.mjs scripts/format.test.mjs` 24/24 通过（原 1 例既有失败已修）；`architecture:check` 17 条命令通过，临时在 `layouts/` 放越层引用文件可稳定报「越层引用」并在清理后恢复通过；`format:check` 122 路径、`pnpm build`、`cargo test` 通过。前端 101 passed / 10 failed：比基线多出的 `MarkdownEditor.test.tsx` 是 `MarkdownBody` 的 `React.lazy` 动态导入在整套并发下超过 `findByRole` 默认超时，单独运行 2/2 通过，与本轮改动无关（本轮只改两个门禁脚本，未触碰前端源码）；后续阶段应单跑该用例复核再判断回归 |

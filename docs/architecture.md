# Prompt Studio 架构规范

本文档定义 Prompt Studio 的**目标架构、模块边界与强制约束**（架构不变量）。  
具体磁盘存储格式见 `docs/storage.md`，现状差距与迁移进度请单独维护在 `docs/migration-plan.md`。

---

## 1. 系统鸟瞰图

Prompt Studio 采用**三层隔离 + 双进程**架构：

```text
┌──────────────────────────────────────────────────────────┐
│  1. 前端界面层（React） ── apps/desktop/src/              │
│     职责：交互呈现、单向数据流、临时 UI 状态             │
└────────────────────────────┬─────────────────────────────┘
                             │ 仅经由 @studio/ipc-client
┌────────────────────────────▼─────────────────────────────┐
│  2. 桌面宿主层（Tauri） ── apps/desktop/src-tauri/       │
│     职责：窗口与进程调度、本地 IO、任务互斥与取消         │
└────────────────────────────┬─────────────────────────────┘
                             │ 直接依赖 Rust 本地包
┌────────────────────────────▼─────────────────────────────┐
│  3. 核心引擎层（Rust）  ── crates/                       │
│     • core-domain : 唯一领域模型与协议类型定义           │
│     • core-engine : 规则解析、Prompt 编译、确定性校验    │
│     • local-model : 模型发现、加载与本地推理             │
└──────────────────────────────────────────────────────────┘
```

### 双进程模型
- **Launcher（项目启动器）**：轻量常驻，负责项目列表、搜索与启动编辑器；拉起编辑器后隐藏自身，待编辑器退出后恢复。
- **Editor（编辑器）**：独立进程与独立 WebView2 数据目录（`editor-webview`），独占本地模型加载与推理任务，避免前端资源缓存冲突和内存相互影响。

---

## 2. 前端六层依赖规范

前端（`apps/desktop/src/`）遵循严格的**单向分层依赖**（借鉴 Feature-Sliced Design）：

```text
app  ──▶  pages  ──▶  layouts  ──▶  views  ──▶  features  ──▶  shared
```

| 层级 | 回答的问题 | 职责范围 | 严禁出现 |
| --- | --- | --- | --- |
| **`app/`** | 应用怎么启动与装配？ | 路由、Provider、控制器注入、窗口生命周期 | 大段业务 JSX、布局骨架 |
| **`pages/`** | 这一屏由什么组成？ | 路由入口；把 `layout` 和 `views` 装配在一起 | DOM 骨架、业务状态、直接读项目数据 |
| **`layouts/`** | 框是什么、内容放哪？ | 标题栏、导航轨、分栏线、槽位；仅依赖 `shared` | 业务内容、`features` Hook、领域类型 |
| **`views/`** | 框里放什么画面？ | 可独立替换的内容单元；通过 props 与回调交互 | 路由判断、窗口控制、宿主调用 |
| **`features/`** | 业务怎么运转？ | Hooks（useCase）、状态编排、纯函数、领域模型 | 整屏视图组件、反向依赖上层 |
| **`shared/`** | 通用小零件有哪些？ | 基础 UI 控件、i18n、样式令牌、通用工具 | 任何具体业务逻辑 |

---

## 3. 代码地图

| 路径 | 职责边界 |
| --- | --- |
| `apps/desktop/src/` | React 前端界面（按上表六层组织） |
| `apps/desktop/src-tauri/` | Tauri 桌面宿主（窗口、文件选择器、任务登记与取消） |
| `bridges/ipc-client/` | 前后端唯一通信桥接层（命令封装与进度通道） |
| `crates/core-domain/` | 核心领域模型（`Project`、`Act`、`Section`、`Request`、`Progress`），不依赖其他本地包 |
| `crates/core-engine/` | 业务引擎（规则匹配、Prompt 编译、时间线校验），仅依赖 `core-domain` |
| `crates/local-model/` | 本地推理引擎（GGUF / Safetensors 加载与 CPU 推理） |
| `crates/ipc-bindings/` | 开发期代码生成与命令契约检查工具（桌面端运行时不依赖） |
| `scripts/architecture.mjs` | 静态架构门禁脚本（`pnpm architecture:check`） |

---

## 4. 架构不变量（绝对红线）

以下规则**不可妥协**，新增或重构代码必须遵守：

1. **禁止反向依赖**：前端严格保持 `app → pages → layouts → views → features → shared` 单向依赖；`features` 之间不得随意互引，跨模块编排一律提升至 `app` 或 `pages` 层。
2. **重逻辑下沉至 Rust**：规则校验、上下文组装、Prompt 编译、AI 输出解析**必须**在 `crates/core-engine` 完成。前端只负责传参、展示与一键触发（如「外部 AI 协同」与「AI 扩写」必须共用同一套后端编译结果）。
3. **唯一 IPC 通道**：前端只能通过 `@studio/ipc-client` 调用宿主；`types.ts` 由 `crates/ipc-bindings` 唯一生成，禁止手改协议类型。
4. **状态各归其位**：
   - 持久化项目数据 → Rust 快照 + 版本号（`revision`）校验；
   - 跨组件业务流程状态 → `features/` Hooks；
   - 纯界面显隐/偏好 → 局部 `useState` 或会话级 UI store；
   - 路由状态 → Router。
5. **单一推理任务模型**：同一编辑器进程内同时只允许运行一个推理任务（生成、翻译、语义审查共用任务互斥登记与取消标记）。
6. **国际化约定**：新增文案以中文原文为键，在 `shared/en.ts` 补齐英文翻译；协议枚举仅在渲染时翻译，用户输入与模型输出保留原值。

---

## 5. 架构治理与门禁

不依赖人工记忆守规矩，通过以下自动化检查锁定边界：

- **依赖与 IPC 契约检查**：`pnpm architecture:check`（校验前端层序、Rust Cargo 依赖方向、Tauri 命令与权限及桥接层参数名一致性）。
- **前端测试基线**：`pnpm --filter @studio/desktop test`
- **Rust 核心测试基线**：`cargo test --locked --release --workspace`
- **文档分离原则**：每次架构取舍（如多进程隔离、核心逻辑下沉）单独记录在 `docs/adr/`，不向本文档堆砌阶段性开发流水账。
连续短剧创作方向由 DirectionPanel 管理，界面和 CLI 复用 features/workflow/compiler.mjs。桌面端使用 series-direction.json，通过测试核对与 docs 下 film-series.json 一致。根节点 overview 保存 Markdown 草案和确认状态，不改变 IPC 结构。

### 连续短剧阶段 1 纯剧情工作台与外部 AI 协同

- 故事根节点（`StoryWorkspace`）在连续短剧模板（`film.series@1`）下由 `Stage1Workspace` 承载纯剧情阶段 1（`1A 方向提案` → `1B 立项设定包 story_bible.md`），并通过 `getStage1Profile` 保留面向英语启蒙短片等其他模板的统一配置接口；原 `DirectionPanel` 与 `storyDraft.ts` 保留用于旧版草案兼容迁移。
- **纯剧情与制作层隔离**：界面保留原有底部资产栏与右侧「全局设定（上）+ 阶段 1 质检门（下）」布局，同时明确标注制作层隔离状态；提示词组装器（`stage1Protocol.ts`）严格仅注入纯剧情上下文，不向阶段 1～6 注入画风、制作禁令与角色外观资产，仅在制作层汇合。
- **独立元数据持久化**：阶段 1 结构化状态（提案卡、立项设定包、手改保护、锁定状态、`rawReplies` 备份）保存在 `Project.story_stage`，与 `Project.overview` 剥离，避免内部注释进入输入框或模型上下文。
- **统一协议与三层容错**：内部本地扩写与右侧滑出抽屉 `ExternalCollabDrawer` 共用 `[PROMPT_STUDIO_TASK]` 任务信封、JSON Schema、三层容错解析（代码清洗 → 本地模型兜底抽取 → `step` 串台拦截 / `input_hash` 过期告警）、字段级差异预览与确定性硬检（`stage1Checks.ts`，含反派真实动机 P0 阻断门禁）。

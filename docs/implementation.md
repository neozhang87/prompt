# 实现说明

`docs/architecture.md` 定义目标架构与不可妥协的约束，本文档只解释**当前实现是如何运转的以及为什么这样设计**：模块职责、关键数据流与既有边界。它与目标规范的差异属于迁移事项，记录在 `docs/migration-plan.md`；磁盘格式见 `docs/storage.md`；架构取舍记录在 `docs/adr/`。

本文档描述的是重构前的实现，用于迁移期间保持行为不变。重构改动了某个流程后应同步修订对应章节。

## 1. 前端基础设施

- `app/App.tsx` 用 `react-router-dom` 的 `MemoryRouter` 管理首页 `/` 与工作台 `/workbench`，导航在窗口内完成。工作台保持挂载，页面切换沿用同一组项目、生成与保存控制器，这是为了避免切换页面时丢失未落盘的编辑状态。
- `pages/workbench/useLayout.ts` 为每个工作台会话创建 Zustand store。侧栏选择和菜单显隐属于窗口，提示词语言与素材面板显隐按项目 ID 和小节 ID 隔离；项目数据仍由 `useBook` 管理。
- `shared/LanguageMenu.tsx` 封装 radix-ui 的 `DropdownMenu` 单选菜单。`shared/i18n.ts` 初始化 i18next 与 react-i18next，并同步文档语言和本地偏好 `studio.uiLanguage`。页面与业务组件通过 `useText` 订阅语言变化。新增文案以中文原文为键，在 `shared/en.ts` 提供英文翻译；协议枚举只在渲染时翻译，用户输入、文档路径和模型结果保留原值。

## 2. 模块职责与入口

| 目录 | 职责与入口 |
| --- | --- |
| `apps/desktop/src/app` | `App.tsx` 组合首页、工作台、项目弹窗与控制器。`TitleBar`、`WindowControls` 和 `useWindowLifecycle` 负责标题栏、窗口操作与关闭前保存 |
| `apps/desktop/src/pages/dashboard` | `Dashboard.tsx` 负责最近项目、搜索和打开入口 |
| `apps/desktop/src/pages/workbench` | `Workbench` 组合导航、文件树、标签、提示词面板和素材区；`useLayout` 按项目与小节编号保存会话内的语言、素材区显隐 |
| `apps/desktop/src/features/project` | `useProjects` 管理列表、打开和对话框；`useProjectEditor` 处理设定、保存位置及素材引用；`tree` 提供项目树操作；`useBook` 协调编辑和标签；`useSaveQueue` 管理保存队列 |
| `apps/desktop/src/features/generation` | `useModel` 加载与卸载本地模型；`useGeneration` 连接工作台与 `GenerationTask`，后者管理单次生成、进度、草稿和停止；`PromptPanels` 展示输入、结果和操作栏 |
| `apps/desktop/src/features/explorer` | `Outline.tsx` 负责文件树展示、内联编辑与剪贴板，通过 `useBook` 提供的操作提交修改 |
| `apps/desktop/src/features/workflow` | `builtinRules` 定义版本兼容的内置规则 ID、阶段、字段、模板和执行类型；`rules` 解析启停覆盖与项目规则；`semanticReview` 生成逐项检查请求并校验结果；`creativeRules` 提供片段生成依据 |
| `apps/desktop/src/shared` | `layouts` 放分隔器，`styles` 放通用样式 |
| `bridges/ipc-client` | `index.ts` 封装命令和进度通道，`types.ts` 由 `crates/ipc-bindings` 生成 |
| `apps/desktop/src-tauri` | `lib.rs` 装配共享状态和命令；`main.rs` 是项目启动器入口，`src/bin/editor.rs` 是编辑器入口，二者使用各自窗口配置。启动器通过 `launch_editor` 运行同目录编辑器并传递项目目录，编辑器通过 `open_editor_startup_project` 消费启动路径。`model.rs` 负责模型生命周期，`tasks.rs` 负责互斥登记与取消，`generation.rs` 适配推理命令和项目上下文；`project/` 负责命令、定位、保存协调、索引和迁移，`document/` 管理小节版本与 Markdown，`asset/` 管理导入、清理和预览授权 |
| `crates/ipc-bindings` | 开发工具，生成前端类型，并用 syn 解析宿主命令、用 heck 转换参数名；桌面程序不依赖它 |
| `crates/core-domain` | 定义 `Project`、`Act`、`Section`、`Request` 和 `Progress` 等类型 |
| `crates/core-engine` | 组织扩写、优化、翻译、时间线校验与规则文本 |
| `crates/local-model` | 实现生成接口、模型发现、GGUF 与 Safetensors 加载和 CPU 推理 |

启动器调用 `launch_editor` 后由宿主隐藏窗口，在后台等待编辑器进程退出，再恢复普通窗口大小并聚焦。`useProjects` 在等待期间阻止重复启动，保持项目列表显示，编辑器退出后刷新项目列表。项目读取和保存服务不控制窗口大小，避免启动器切换时自动最大化；启动失败或异常退出同样恢复启动器并显示错误。编辑器使用独立 WebView2 数据目录 `editor-webview`，防止两个进程的前端资源缓存相互干扰，项目存储及模型路径仍由共享宿主处理。

## 3. 关键数据流

1. **打开项目**：`Dashboard` 将打开意图交给 `useProjects`，后者调用 `openProject`，宿主通过项目 ID 或用户选择的文件夹找到 `project.json`，校验后返回路径和项目快照；`useBook` 初始化当前小节、素材选中状态和标签。
2. **编辑保存**：`PromptPanels` 调用 `useBook.patch`，按小节 ID 找到所属分类，更新快照。`useSaveQueue` 在写入时合并后续编辑，沿用返回的 `revision` 串行调用 `saveSection` 或 `saveProject`；宿主校验 `revision`，暂存变更的小节并按差异更新 docs，提交 `project.json` 后再清理已失效的旧文档。关闭窗口会等待待写入快照。
3. **生成提示词**：`GenerationTask` 等待保存后取最新 `revision`，连同任务、项目和小节 ID 发给宿主。宿主核对版本，按小节引用选择素材，调用 `core-engine` 和 `local-model`；进度通过 Channel 返回，结果按发起任务的小节 ID 写回。
4. **素材导入**：资源管理侧栏直接调用 `useBook.importResources`，等待保存队列完成后打开系统文件选择器或通过 IPC 分块暂存拖入的文件，再提交项目并刷新资源列表。`useProjectEditor` 更新小节引用并调用 `saveLocatedProject`，宿主选择文件、复制并提交元数据。小节 `references` 表示引用，没有小节引用的旧项目沿用素材 `selected` 标记，空引用列表表示不引用任何素材。

## 4. 数据边界

内置规则按稳定 `builtin.` ID 识别。项目仅通过现有 `workflow_rules` 保存用户修改过的启停状态，未登记的内置规则默认启用，自定义规则沿用现有字段；切换模板按当前模板匹配专项规则，保留各规则的项目级开关，旧项目无需迁移。程序检查依据字段与素材元数据或明确时间区间，语义检查分批调用 `agent_reply` 的 `review-rules` 模式，解析失败或遗漏项标为待确认。修正生成完整正文预览，原稿发生变化时禁止应用旧结果；实际媒体质量仍需另外核验。

项目数据由 `project.json` 和它引用的 `.studio/sections` 文件共同组成，详见 `docs/storage.md`。`media` 存储项目素材副本，`docs` 存储生成的 Markdown，`.prompt-studio-docs-index.json` 是文档清单。外部编辑的 Markdown 不会自动导入项目。项目仓库内的 `docs` 是开发文档，与用户数据分开。项目 `revision` 处理旧快照冲突，各文件分别替换，整个目录尚无跨文件事务；保存和生成不能依赖显示名称或列表位置。

## 5. 推理任务

- 每个工作台进程同时只运行一个推理任务。生成和设定翻译共用 `Tasks`，重复请求直接返回忙。模型锁只用于模型操作；停止指令通过独立的任务登记表设置本次推理的取消标记。
- `generate` 沿用 `request`、`projectId` 和 `progress`，额外接收 `taskId`、`sectionId`、`revision` 和 `started` 通道。临时创作的 `projectId` 和 `revision` 为空；`translate_settings` 和 `stop` 同样接收 `taskId`。命令名称和权限不变，前后端需同步发布。
- 等待保存时取消会跳过推理。提交后，宿主登记成功即通过 `started` 通知前端，若用户已点击停止则立即补发 `stop`；任务完成后忽略晚到的进度和停止请求。计算中断仍以本地模型批次或解码步为界。
- 失败或取消时保留已收到的草稿，完整输出仅在成功时替换。活动任务离开作用域时释放登记，后续请求使用新的停止标记。当前没有并行推理或持久化任务队列。

## 6. 按需读取项目

| 入口 | 版本 2 读取范围 | 返回内容 |
| --- | --- | --- |
| 首页 `list_project_summaries` | 各项目 `project.json`，跳过正文、设定和素材详情的反序列化 | 根目录及路径与 `ProjectSummary` 配对列表 |
| 生成 `generation_context` | `project.json` 和按稳定 ID 定位的目标小节 | 项目设定与依据小节引用更新的素材，清空章节树 |
| 打开、刷新、完整保存与兼容接口 `list_projects` | 项目索引及索引引用的所有小节 | 维持完整项目语义 |

首页摘要包含 `id`、`name`、`categoryCount`、`sectionCount` 和 `assetCount`。无章节的旧项目按打开时的初始章、节计数；最近打开按 ID 映射恢复顺序，搜索只过滤摘要。旧项目所有内容内嵌在 `project.json`，生成时仍会读入旧快照，读取过程不迁移文件。

项目索引仍需完整扫描：摘要可见仅表示索引可解析，正文缺失时打开项目将显示错误。生成前校验项目编号、`revision`、目标小节唯一性及存储编号，获取上下文后释放共享锁。临时项目测试 `listing_and_generation_skip_unrelated_files` 用 1,000 条索引和一个实际小节验证读取范围，不作为耗时基准。

## 7. 编辑自动保存

普通输入按首笔修改起算 350 毫秒合并，生成结果与草稿立即入队。保存尚未结束时，新编辑进入下一批，沿用上一批成功返回的 `revision`。`flush` 取消等待计时并等待整个队列完成；失败时合并未提交的修改，保留最近的编辑内容供重试。保存中和等待计时期间均标记为保存中。

- 单节内容修改使用 `save_section`，传入 `projectId`、`revision` 和 `section`。宿主复用项目写锁，核对项目、版本、小节编号和名称，仅暂存该小节的新版本并同步对应 Markdown；原子替换项目索引后清理被替代的版本，返回新 `revision`。
- 旧格式收到 `null` 时，前端通过 `save_project` 完成既有备份和迁移。版本冲突与读写失败直接报错。切换活动小节、树结构变化、素材引用变化或同批涉及多个小节时使用完整保存。
- 单节保存仍扫描、序列化和替换 `project.json`，不读取其他小节正文，不重建 Markdown 路径清单；完整打开时继续验证全树。测试覆盖嵌套分类、外部 Markdown 备份、持久化失败重试、延迟合并和等待正在写入的任务。

章节概要使用 `Section.overview` 可选字段，旧项目读取为空，Markdown 镜像仅在概要非空时添加标题。角色和章节提示词共同使用 `BilingualPromptEditor`，章节手动编辑沿用小节保存队列，概要与场景合并为生成上下文。分类的 `Act.overview`、`Act.scene` 是可选字段，保存在分类树 Branch 索引中，旧项目默认空白；分类内容通过完整项目保存队列持久化，在对应 docs 目录生成 `_category.md`；分类编辑页使用独立的会话选择，保留已打开的小节标签。故事根节点复用 `CategoryWorkspace`，以 `ROOT_ID` 标识，`Project.overview`、`Project.scene` 保存故事级内容，Markdown 镜像位于 `docs/_story.md`。

项目根和分类使用可选 `entry_order` 保存同级文件与分类的稳定 ID 混合顺序。旧项目没有该字段时沿用分类在前的顺序；编辑结构时统一清理已删除 ID 并加入新节点，分类索引 Branch 保留此字段，拖动、复制及持久化仍沿用原有章节树和保存队列。

工作台导航按章节、角色、资源排列。章节管理标题栏调用 `App` 的全局设定编辑入口；故事和分类的选择在角色页后台保留，返回章节时恢复。小节编辑器与智能体共用 `features/generation/sectionPrompt.ts` 读取草稿、双语结果和旧版单语原文，按语言写入并保留另一栏。全局智能体由 `app/App.tsx` 装配，与首页及工作台同层布局；角色选择由 `App` 持有，聊天记录按项目与当前对象区分上下文，切换页面保留聊天记录，应用修改时核对项目、对象和原文。

## 8. 创作流程与规则中心

`features/workflow` 管理版本化模板、节点用途、输入提示和当前草稿的轻量检查。模板及分类用途分别保存到 `Project` 和 `Act`，分类索引同步保存 `node_kind`，上级设定来源按稳定小节 ID 遍历。片段语义审读和 Agent 共用 `creativeRules`，独立导演稿编译尚待接入。

`features/workflow/RuleCenter` 管理项目自定义规则，规则按 `scope`、`field`、`enabled`、`inherit` 匹配当前节点和实际祖先；`useBook` 统一保存规则，沿用项目 `revision` 与保存队列。规则正文、输入模板作为用户创作数据保存，输入模板仅在主动点击后追加。`creativeRules` 按任务筛选内置视听要求、适用项目规则和上级背景。片段通过 `shot_preset` 保存镜头用途及专项选项，`previous_shot` 保存可选前镜 ID，旧项目缺省自动识别、无前镜；只取前镜剧本末段，缺失时取提示词或概要，不递归加载。角色按本段名称命中，最多三位，文本节选不能视为完整项目审查。

`Request` 可选 `expand_guidance` 和 `prompt_guidance` 由 `core-engine` 分阶段使用，翻译不注入创作要求。审读经 `agent_reply` 的 `review-h3` / `review-seedance` 分支在后台执行，复用目标规范，返回只读建议。文本规则属于模型指导，不保证强制执行。

## 9. 全局制作设定

- `features/workflow/templates/common.json` 定义通用字段分组，其他 JSON 定义模板 ID、显示名称、默认值及业务字段。`globalSettings.ts` 合并配置，项目模板目录和 `GlobalSettings.tsx` 按这些定义渲染；当前 JSON 随前端构建打包，修改源文件后重新构建生效。
- `Project.global_settings` 保存字段路径与参数快照（名称、值、约束、是否有用户修改、是否生效）。旧项目缺少该字段时使用模板默认值，原 `zh` 仍保存在补充设定中；切换模板时，显式修改的公共字段优先继承，未修改字段使用新默认值。
- 全局设定通过已有项目保存命令与 `revision` 流程提交，禁用特效时保留其子字段配置并标记为不生效。扩写、检测、智能体及后端生成读取全局参数文本；当前的强制锁定等标记用于提示模型及显示约束级别，后续仍需独立的确定性规则校验和目标视频工具参数适配。

## 10. 门禁与验证

`pnpm architecture:check` 使用 `scripts/architecture.mjs` 和 `ipc-bindings` 的 `--commands` 模式，直接读取源码和 Cargo 元数据，无需启动窗口或加载模型。

- 前端按 `app`、`pages`、`features`、`shared` 的顺序组织，检查相对路径的静态导入、再导出、类型导入和使用字符串字面量的动态导入，禁止向上层引用；桌面源码通过 `@studio/ipc-client` 调用宿主，图像和字体可以从源码目录外引用。
- Rust 按 Cargo 直接依赖检查：`core-domain` 不依赖其他本地包，`core-engine` 只依赖 `core-domain`，`local-model` 可依赖两者；`ipc-bindings` 仅引用领域包，Tauri 和 rfd 留在桌面宿主。增加本地包时同步维护 `scripts/architecture.mjs` 中的依赖规则。
- 命令检查对比宿主源文件顶层的 command 函数、`lib.rs` 的共享 `generate_handler!`、`build.rs` 的 commands 数组、`main.json` 的 `allow-*` 权限，以及桥接层 invoke 的命令名和参数键。`AppHandle`、`State`、`Window`、`WebviewWindow` 由宿主注入，其余参数按默认 camelCase 比对；可选参数也显式传入，可用 `null` 表示缺省。
- 检查依据当前仓库的静态写法。路径别名、宏生成的命令、重命名的 invoke、运行时生成的参数和自定义权限组需扩展检查器；命令参数键与 DTO 类型生成分别检查，运行时返回值和原生权限行为仍需集成验证。

前端测试在根目录执行 `pnpm --filter @studio/desktop test`，覆盖项目创建与返回首页、面板开关、分隔器、双输入生成、模型切换失败、停止生成、保存合并与失败重试；测试使用 jsdom 和模拟 IPC，实际窗口和本地模型需要在 Windows 程序中验证。Rust 执行 `cargo test --locked --release --workspace` 检查任务互斥、取消、项目引用和模型逻辑；真实模型测试默认跳过，可在 PowerShell 设置 `$env:PROMPT_STUDIO_TEST_MODEL` 为本地 GGUF 文件的绝对路径，再执行 `cargo test --locked --release -p local-model --test inference gguf_stop_and_reuse -- --ignored`，检查处理中停止、重新绑定取消标记和复用模型。

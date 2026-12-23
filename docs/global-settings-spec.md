# AI 视频创作全局设定参数体系

版本：1.0（设计草案）

适用范围：Prompt Studio 的项目全局设定、业务模板和制作预设。本文定义通用字段及可选值，供后续设计模板 JSON 与动态配置界面使用。

## 1. 设计原则

- 全局设定描述整个项目的制作目标、默认创作风格与持续生效的约束。
- 业务模板决定需要展示的字段、初始值、必填项和关联规则。参数库应允许扩展。
- 项目实际值单独保存，模板默认值仅用于初始配置。
- 角色、场景、道具的具体信息由对应资产模块维护，单个镜头的动作、机位终点、对白与时间轴由小节维护。
- 视频工具的实际能力、输出格式及技术限制由对应工具适配器校验。画面比例、帧率、分辨率等全局字段表示目标交付规格。
- 每个参数均可选择不同约束级别，允许按条件生效。避免给所有作品强制套用同一套摄影、光影或特效要求。
- 未填写、自动决定、明确禁用是不同状态，应分别保存。

## 2. 全局参数目录

以下候选值为初始参数字典，允许不同模板扩展。字段 ID 采用稳定英文标识，中文名称用于界面展示。表中“初始值”是通用模板的建议默认值，具体业务模板可覆盖；“未设置”表示不主动增加该项要求。

### 2.1 视频规格（video）

| 字段 ID | 参数 | 控件 | 候选值或范围 | 初始值 |
| --- | --- | --- | --- | --- |
| aspectRatio | 画面比例 | select | 16:9、9:16、1:1、4:3、3:2、2.35:1、自定义 | 16:9 |
| resolution | 目标分辨率 | select | 720P、1080P、2K、4K、自定义 | 未设置 |
| frameRate | 目标帧率 | number | 正数，例如 12、24、25、30、60 FPS | 未设置 |
| clipDuration | 单片段默认时长 | number | 大于 0，单位秒 | 未设置 |
| episodeDuration | 单集目标时长 | number | 大于 0，单位秒 | 未设置 |
| shotCount | 默认镜头数量 | number | 正整数或自动 | 自动 |
| shotStructure | 镜头结构 | select | 单镜头、多镜头、长镜头、自动 | 自动 |
| outputLanguage | 提示词输出语言 | select | 中文、英文、双语 | 双语 |

### 2.2 美术风格（art）

| 字段 ID | 参数 | 控件 | 候选值或输入方式 | 初始值 |
| --- | --- | --- | --- | --- |
| medium | 表现形式 | select | 真人实拍、3D 动画、2D 动画、定格动画、动态漫画、混合媒介 | 未设置 |
| artStyle | 美术风格 | tags | 写实、卡通、国风、赛璐璐、绘本、像素、水墨、手作微缩 | 未设置 |
| era | 视觉时代 | select | 古代、现代、近未来、未来、架空、自定义 | 未设置 |
| detailLevel | 细节程度 | select | 简约、中等、精细、超精细 | 自动 |
| realism | 写实程度 | select | 高度风格化、半写实、写实 | 自动 |
| styleAnchor | 风格锚点 | textarea | 贯穿项目的视觉特征、工艺与表现说明 | 未设置 |
| styleReferences | 风格参考图 | asset | 关联一个或多个项目图片资源 | 空 |

### 2.3 材质与色彩（materialColor）

| 字段 ID | 参数 | 控件 | 候选值或输入方式 | 初始值 |
| --- | --- | --- | --- | --- |
| subjectMaterials | 主体材质 | tags | 皮肤、毛绒、羊毛毡、织物、黏土、塑料、金属、木材、玻璃等 | 未设置 |
| environmentMaterials | 场景材质 | tags | 木材、石材、布料、纸张、金属、陶瓷等 | 未设置 |
| surfaceTexture | 表面质感 | tags | 哑光、光滑、粗糙、半透明、金属反射 | 未设置 |
| colorTone | 主色调 | select | 暖色、冷色、中性、自定义 | 未设置 |
| colorScheme | 色彩方案 | select | 单色、互补色、邻近色、电影配色、自定义 | 未设置 |
| saturation | 饱和度 | select | 低、中、高、自动 | 自动 |
| contrast | 色彩对比度 | select | 低、中、高、自动 | 自动 |
| palette | 色彩参考 | fieldGroup | 色值、用途、色彩参考图片 | 空 |
| materialConsistency | 材质一致性 | select | 严格、允许指定变化、自动 | 默认继承 |

### 2.4 摄影与构图（camera）

| 字段 ID | 参数 | 控件 | 候选值或输入方式 | 初始值 |
| --- | --- | --- | --- | --- |
| shotScale | 默认景别 | select | 大远景、远景、全景、中景、近景、特写、大特写、自动 | 自动 |
| cameraAngle | 默认拍摄角度 | select | 平视、俯视、仰视、鸟瞰、低机位、自动 | 自动 |
| cameraSupport | 默认机位 | select | 固定三脚架、手持、稳定器、航拍、轨道、自动 | 自动 |
| cameraHeight | 机位高度规范 | text | 平视主体、贴近地面、指定高度或自定义 | 自动 |
| lens | 镜头焦距倾向 | select | 广角、标准、长焦、微距、自定义、自动 | 自动 |
| depthOfField | 景深 | select | 深景深、浅景深、自动 | 自动 |
| composition | 构图方式 | select | 居中、三分法、对称、引导线、留白、自动 | 自动 |
| subjectPosition | 主体位置 | select | 居中、偏左、偏右、自动 | 自动 |
| focusMode | 对焦方式 | select | 固定对焦、跟随对焦、焦点转移、自动 | 自动 |
| spatialScale | 场景规模 | select | 微缩、室内、街道、城市、宏观、史诗级、自动 | 自动 |
| cameraStability | 摄影稳定性 | select | 完全稳定、轻微浮动、自然手持、剧烈晃动、自动 | 自动 |

### 2.5 运镜与剪辑（editing）

| 字段 ID | 参数 | 控件 | 候选值或输入方式 | 初始值 |
| --- | --- | --- | --- | --- |
| movementStrategy | 运镜策略 | select | 固定为主、适度运镜、动态运镜、自动 | 自动 |
| allowedMoves | 允许的运镜 | multiSelect | 推、拉、摇、移、跟随、环绕、升降、航拍、固定 | 未限制 |
| movementSpeed | 运镜速度 | select | 极慢、慢、中、快、根据剧情 | 根据剧情 |
| editingRhythm | 剪辑节奏 | select | 舒缓、适中、紧凑、快速、自动 | 自动 |
| transitions | 转场方式 | multiSelect | 硬切、淡入淡出、叠化、遮挡转场、匹配剪辑 | 未限制 |
| shotContinuity | 镜头连续性 | select | 严格、普通、允许跳切 | 普通 |
| screenAxis | 轴线规则 | select | 保持方向、允许有动机的跨轴、自动 | 自动 |
| shotEnding | 镜头结束要求 | select | 保持稳定、动作结束、预留转场、自动 | 自动 |

### 2.6 光影与氛围（lighting）

| 字段 ID | 参数 | 控件 | 候选值或输入方式 | 初始值 |
| --- | --- | --- | --- | --- |
| lightSource | 光源类型 | select | 自然光、室内灯光、摄影棚光、月光、混合光、自动 | 自动 |
| keyDirection | 主光方向 | select | 正面、侧面、背面、顶光、自动 | 自动 |
| lightSoftness | 光线软硬 | select | 柔光、中等、硬光、自动 | 自动 |
| colorTemperature | 色温倾向 | select | 冷色、暖色、中性、自动 | 自动 |
| lightIntensity | 光照强度 | select | 低、中、高、自动 | 自动 |
| shadows | 阴影表现 | select | 柔和、清晰、强烈、多层次、自动 | 自动 |
| lightingContrast | 明暗对比 | select | 低反差、中反差、高反差、自动 | 自动 |
| atmosphere | 环境氛围 | tags | 温馨、神秘、压抑、梦幻、史诗、自然 | 未设置 |
| volumetricLight | 体积光 | select | 禁用、适度、明显、自动 | 自动 |
| highlightControl | 高光控制 | select | 柔和、自然、强烈、禁止过曝、自动 | 自动 |

### 2.7 动作与表演（performance）

| 字段 ID | 参数 | 控件 | 候选值或输入方式 | 初始值 |
| --- | --- | --- | --- | --- |
| motionStyle | 动作风格 | select | 写实、卡通夸张、定格、武术、机械、自动 | 自动 |
| motionAmplitude | 动作幅度 | select | 微动作、小幅、中幅、大幅、自动 | 自动 |
| actingIntensity | 表演强度 | select | 克制、自然、鲜明、夸张、自动 | 自然 |
| motionSpeed | 动作速度 | select | 慢速、正常、快速、自动 | 自动 |
| motionComplexity | 动作复杂度 | select | 简单、中等、复杂、自动 | 自动 |
| physics | 物理规律 | select | 真实物理、风格化物理、自定义世界规则 | 自动 |
| expression | 表情控制 | select | 细腻、自然、夸张、自动 | 自动 |
| backgroundMotion | 背景动态 | select | 静止、轻微动态、丰富动态、自动 | 自动 |
| interaction | 多角色互动 | select | 独立表演、交替互动、同步动作、自动 | 自动 |
| motionTransition | 动作过渡 | select | 连续平滑、定格跳动、爆发式、自动 | 自动 |
| actionRequirements | 动作补充规范 | textarea | 动作因果、接触、受力、惯性和稳定性要求 | 未设置 |

### 2.8 特效与视觉效果（effects）

| 字段 ID | 参数 | 控件 | 候选值或输入方式 | 初始值 |
| --- | --- | --- | --- | --- |
| effectPolicy | 特效策略 | select | 禁用、按需、丰富 | 按需 |
| effectTypes | 特效类型 | multiSelect | 魔法、粒子、能量、烟雾、火焰、水流、天气等 | 未设置 |
| effectStyle | 特效风格 | select | 写实、卡通、漫画、抽象、手作风格、自动 | 自动 |
| effectIntensity | 特效强度 | select | 轻微、中等、强烈、自动 | 自动 |
| particleDensity | 粒子密度 | select | 稀疏、中等、密集、自动 | 自动 |
| emission | 发光强度 | select | 柔和、中等、强烈、自动 | 自动 |
| bloom | 光晕表现 | select | 禁用、轻微、明显、自动 | 自动 |
| objectInteraction | 物体交互 | multiSelect | 物理碰撞、光照交互、贴合主体、无 | 自动 |
| dissipation | 消散方式 | select | 自然消失、渐隐、粒子分解、自定义、自动 | 自动 |
| effectRequirements | 特效补充规范 | textarea | 触发条件、光照联动、边界与禁止效果 | 未设置 |

当 effectPolicy 为禁用时，其余特效字段可隐藏并停止参与创作约束；已保存的配置保留，以便重新启用。

### 2.9 声音与对白（audio）

| 字段 ID | 参数 | 控件 | 候选值或输入方式 | 初始值 |
| --- | --- | --- | --- | --- |
| audioMode | 声音制作方式 | select | 原生音频、后期配音、无声、自动 | 自动 |
| dialogueLanguage | 对白语言 | select | 中文、英文、其他语言、混合 | 未设置 |
| pronunciation | 发音规范 | text | 美式英语、英式英语、普通话、自定义 | 未设置 |
| speakingRate | 对白语速 | select | 慢速、正常、快速、自动 | 自动 |
| dialogueFidelity | 台词保真 | select | 原文锁定、允许润色、允许改写 | 原文锁定 |
| lipSync | 口型同步 | select | 严格、普通、无需同步 | 自动 |
| dialogueTurns | 多人对白 | select | 严格交替、自然交谈、允许重叠 | 自动 |
| ambience | 环境声 | select | 禁用、轻微、自然、丰富、自动 | 自动 |
| soundEffects | 动作音效 | select | 禁用、按需、突出 | 按需 |
| music | 背景音乐 | select | 无、轻音乐、电影配乐、电子音乐、自定义、自动 | 未设置 |
| audioPriority | 音轨优先关系 | select | 对白优先、均衡、音乐优先 | 自动 |
| silencePolicy | 静默策略 | select | 保留停顿、自动补充环境声、连续声音、自动 | 自动 |
| voiceConsistency | 声音连贯性要求 | textarea | 角色音色、音量、发音和配音方式的共同要求 | 未设置 |

### 2.10 文字与屏幕内容（screenText）

| 字段 ID | 参数 | 控件 | 候选值或输入方式 | 初始值 |
| --- | --- | --- | --- | --- |
| subtitles | 字幕策略 | select | 禁止、允许、后期添加 | 未设置 |
| visibleText | 画面文字 | select | 禁止、仅允许指定文字、允许 | 未设置 |
| textLanguage | 文字语言 | select | 中文、英文、混合、自定义 | 未设置 |
| uiElements | UI 元素 | select | 禁止、按需、允许 | 未设置 |
| branding | 品牌标识 | select | 禁止、仅指定标识、允许 | 未设置 |
| textFidelity | 指定文字保真 | select | 严格、普通 | 严格 |
| textPlacement | 文字出现方式 | multiSelect | 道具文字、场景文字、后期叠加 | 未设置 |

例如词汇微课需区分浮动字幕、对白框与黑板或学习卡片中的指定目标词，可以禁止前者并允许后者。

### 2.11 连续性与一致性（continuity）

| 字段 ID | 参数 | 控件 | 候选值或输入方式 | 初始值 |
| --- | --- | --- | --- | --- |
| identity | 角色身份一致性 | select | 严格、普通 | 严格 |
| appearance | 角色外观一致性 | select | 严格、允许指定变化 | 严格 |
| voice | 角色声音一致性 | select | 严格、普通 | 严格 |
| wardrobe | 服装连续性 | select | 锁定、按剧情变化 | 按剧情变化 |
| environmentLayout | 场景布局一致性 | select | 严格、允许变化 | 严格 |
| propState | 道具状态连续性 | select | 严格、普通 | 严格 |
| relativeScale | 角色相对大小 | select | 固定比例、允许变化 | 固定比例 |
| spatialRelation | 角色空间关系 | select | 固定、按照分镜变化 | 按照分镜变化 |
| timeContinuity | 时间连续性 | select | 严格、允许跳跃 | 按剧情决定 |
| lightContinuity | 光影连续性 | select | 严格、按剧情变化 | 按剧情变化 |
| clipConnection | 前后镜头衔接 | select | 严格、普通、独立片段 | 普通 |

角色外观、声线、场景布局和道具属性的事实依据来自对应资产，单镜头的实际起止状态、位置变化和允许变化由小节记录。

### 2.12 自定义业务规范（business）

业务字段由模板定义，可使用所有公共控件类型，允许按需增减。

| 业务模板 | 特有字段示例 |
| --- | --- |
| 儿童词汇微课 | 学习目标、词汇难度、核心义项锁定、英文发音、教学模式、答题等待时长、唯一答案、禁止提前揭晓 |
| 连续短剧 | 目标观众、单集节奏、情绪基调、冲突推进策略、单集收束方式、连续剧情要求 |
| 动态漫剧 | 漫画图层、关键姿态、有限动画、速度线使用、分格或转场规范 |
| 商品广告 | 品牌主色、产品外观锁定、核心卖点、包装文字、展示角度、投放渠道 |
| 纪录片 | 事实准确性、证据依据、旁白视角、纪实摄影、情景再现标记 |
| 科普教育 | 科学事实、知识难度、演示准确性、可视化比例、术语规范 |
| 音乐 MV | 音乐风格、节拍、节奏同步、表演形式、音乐段落与画面结构 |
| 通用项目 | 自定义规范标签、全局制作要求、全局禁忌 |

全局禁忌可以使用标签或文本规则，记录不允许出现的画面、声音和行为。生成时优先转为具体的正向可观察目标，检测时保留原始禁止项。

## 3. 约束级别及继承

| 级别 | 机器值 | 含义 |
| --- | --- | --- |
| 强制锁定 | locked | 下级继承，变更需从全局配置或规则明确授权例外 |
| 默认继承 | default | 当前值作为默认，下级可以覆盖 |
| 条件规则 | conditional | 达到配置的场景、业务或节点条件时生效 |
| 参考 | reference | 按相关性供 AI 使用，允许提出优化建议 |

自动决定与未设置属于参数值状态，与约束级别分开。明确禁用属于实际值，可与强制锁定组合，例如特效策略为禁用且锁定。

字段级继承顺序为模板默认值、项目实际值、分类或章节局部覆盖、当前小节局部覆盖。锁定项保留来源，冲突由规则检查报告。视频工具不支持的交付目标应明确提示，不能静默改变项目设定。

## 4. 不同模板默认值示例

| 维度 | 词汇微课 | 都市短剧 | 史诗奇幻 | 动态漫剧 | 商品广告 | 纪录片 | 音乐 MV |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 画面比例 | 9:16 | 9:16 | 2.35:1 | 9:16 | 按投放渠道 | 16:9 | 16:9 |
| 表现形式 | 手作定格 | 真人写实 | 电影写实 | 2D 漫画 | 产品摄影 | 纪实影像 | 可配置 |
| 空间尺度 | 微缩 | 日常室内外 | 史诗大场景 | 分层背景 | 微距或棚拍 | 实地环境 | 自定义 |
| 默认景别 | 中景 | 中近景 | 大远景 | 中景或特写 | 特写 | 全景或中景 | 自动 |
| 运镜 | 固定为主 | 适度跟随 | 航拍、升降 | 平移、推拉 | 缓慢轨道移动 | 稳定跟拍 | 跟随节拍 |
| 光影 | 柔和暖光 | 自然环境光 | 体积光、轮廓光 | 风格化光影 | 棚拍柔光 | 现场自然光 | 风格化光影 |
| 动作 | 简单清晰 | 自然表演 | 大幅动作 | 关键姿态 | 精确受控 | 真实观察 | 表演与节奏 |
| 特效 | 轻微魔法 | 按需 | 能量、天气 | 冲击、速度线 | 精致粒子 | 通常禁用 | 按需 |
| 剪辑 | 舒缓 | 紧凑 | 层次变化 | 快节奏 | 精准清晰 | 自然纪实 | 节拍同步 |
| 声音 | 教学对白优先 | 人物对白优先 | 环境声与配乐 | 配音与音效 | 产品音效与旁白 | 旁白与同期声 | 音乐优先 |

这些属于可编辑的制作预设。不同镜头可以在规则允许的范围内覆盖默认值。

## 5. 模板 JSON 的定义

每份模板使用独立 JSON 文件。版本、字段 ID、分组与选项值应保持稳定，以便项目保存和升级。

### 5.1 字段控件

| type | 用途 |
| --- | --- |
| select | 单选 |
| multiSelect | 多选 |
| text | 单行文本 |
| textarea | 多行 Markdown |
| number | 数字与单位 |
| slider | 有范围的连续值 |
| boolean | 开关 |
| tags | 可增删标签 |
| color | 色彩选择 |
| asset | 关联项目已有资源 |
| fieldGroup | 可重复字段组 |
| range | 数值范围 |

### 5.2 字段属性

| 属性 | 用途 |
| --- | --- |
| id | 分组内稳定英文标识，完整路径由 group.id 和 field.id 组成 |
| label | 中文展示名称 |
| type | 控件类型 |
| default | 默认值，null 表示未设置 |
| options | 可选值及显示文本 |
| description | 填写说明 |
| required | 是否必填 |
| unit | 数值单位 |
| min、max、step | 数值范围与步长 |
| constraint | 默认约束级别 |
| allowOverride | 是否允许下级覆盖 |
| visibleWhen | 基于其他参数的显示条件 |
| activeWhen | 实际规则生效条件 |
| rules | 关联已登记的规则 ID |
| actions | 可用操作，例如 expand、check、correct |
| multiple | 资产引用等控件是否允许多选 |

显示条件和生效条件分别定义。字段隐藏时不必删除用户保存的数据。所有条件使用声明式表达式，规则引用已登记的处理器。

### 5.3 示例 education-vocabulary.json

```json
{
  "schemaVersion": 1,
  "id": "education.vocabulary",
  "version": 1,
  "name": "儿童词汇微课",
  "description": "采用情景式教学动画帮助儿童理解英语词义",
  "globalSettings": {
    "groups": [
      {
        "id": "video",
        "name": "视频规格",
        "fields": [
          {
            "id": "aspectRatio",
            "label": "画面比例",
            "type": "select",
            "default": "9:16",
            "options": ["16:9", "9:16", "1:1", "4:3"],
            "required": true,
            "constraint": "locked",
            "allowOverride": false
          },
          {
            "id": "episodeDuration",
            "label": "单课目标时长",
            "type": "number",
            "unit": "秒",
            "min": 0.1,
            "default": 34.5,
            "constraint": "default"
          }
        ]
      },
      {
        "id": "camera",
        "name": "摄影与运镜",
        "fields": [
          {
            "id": "cameraSupport",
            "label": "机位规范",
            "type": "select",
            "default": "tripod",
            "options": [
              {"value": "tripod", "label": "固定三脚架"},
              {"value": "stabilizer", "label": "稳定器"},
              {"value": "auto", "label": "自动决定"}
            ],
            "constraint": "default",
            "allowOverride": true
          }
        ]
      },
      {
        "id": "business",
        "name": "教学规范",
        "fields": [
          {
            "id": "answerUniqueness",
            "label": "答案唯一性",
            "type": "boolean",
            "default": true,
            "constraint": "locked"
          },
          {
            "id": "teachingRequirements",
            "label": "教学要求",
            "type": "textarea",
            "default": "以理解为目标，保留清晰的视觉依据。",
            "actions": ["expand", "check", "correct"]
          }
        ]
      }
    ]
  }
}
```

### 5.4 模板与项目数据的存储

建议内置模板目录包含 general.json、education-vocabulary.json、education-science.json、short-drama.json、epic-fantasy.json、comic-drama.json、animation.json、product-commercial.json、documentary.json、music-video.json。

项目保存选定模板 ID、模板版本、实际字段值、约束级别、必要的字段定义快照或可重建该版本的引用。模板更改时，保留已有项目的有效配置，并通过可预览的迁移处理新增字段、选项变更及废弃字段。

## 6. 程序加载职责

1. 读取并校验模板 JSON。
2. 按分组、控件类型、候选值与显示条件生成动态设置界面。
3. 初始化默认值并保存项目实际值。
4. 解析模板规则和字段继承，处理锁定、条件、覆盖和冲突。
5. 向检测、扩写、修正、智能体和提示词生成提供一致的有效配置。
6. 由目标视频工具适配器核对实际能力和输出格式，记录适配结果。

## 7. 参考依据

本参数设计依据此前讨论及已阅读的本机 Skill，包括 Seedance 2.0 的 camera、lighting、style、audio、motion、characters、sequence、vfx 等子 Skill，以及 minimax-h3-video-prompts、h3-prompt-check。重点吸纳分层美术风格、镜头规格、光照来源与交互、动作物理、角色身份连续性、音轨及对白保真、特效触发和消散等维度。

本文为全局设置设计草案。配套的节点规则、创作流程、规则引擎和生成适配机制见 [production-workflow.md](production-workflow.md) 与 [prompt-review-dimensions.md](prompt-review-dimensions.md)。

小小托福词汇微课的具体模板位于 apps/desktop/src/features/workflow/templates/education-toefl-primary.json。包含115项初始值和约束级别，并继承词汇微课的规则。图片引用由实际业务项目绑定。
界面基本设定由 common.json 的 basicFields 字段路径数组定义，单个业务模板可以配置自己的 basicFields。其余字段归入高级设定，默认折叠。界面分组不改变全局字段存储路径、约束及生成上下文。

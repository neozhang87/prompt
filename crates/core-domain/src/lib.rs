//! 核心领域模型定义模块（前后端共享数据结构）。
//!
//! 本模块通过 `serde` 支持 JSON 序列化/反序列化，并通过 `specta::Type` 生成前端 TypeScript 类型绑定。
//! 主要包含：
//! - 推理工作流配置与输入输出（`Profile`、`Source`、`Request`、`Output`）；
//! - 模型元信息与流式进度状态（`ModelInfo`、`Stage`、`Inference`、`Progress`）；
//! - 项目工程与资源层级结构（`Asset`、`CharacterAppearance`、`Character`、`Project`、`Act`、`Section`、`SectionResult`、`ProjectSummary`）。
use serde::{Deserialize, Serialize};
use specta::Type;

/// 目标视频生成模型的提示词规范配置。
#[derive(Debug, Clone, Copy, Serialize, Deserialize, Type, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Profile {
    H3,
    Seedance,
}

/// 提示词生成的输入内容来源类型。
#[derive(Debug, Clone, Copy, Serialize, Deserialize, Type, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Source {
    /// 输入为剧本或场景描述。
    Scene,
    /// 输入为用户已有的提示词草稿。
    Prompt,
}

/// 单次提示词生成工作流的请求参数。
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct Request {
    /// 按任务筛选的创作要求，不参与纯翻译。
    #[serde(default)]
    pub expand_guidance: String,
    #[serde(default)]
    pub prompt_guidance: String,
    /// 输入来源类型（剧本/场景 或 已有提示词）。
    pub source: Source,
    /// 目标视频模型规范。
    pub profile: Profile,
    /// 主输入文本（剧本/场景正文，或待优化的已有提示词）。
    pub text: String,
    /// 可选的补充剧本/场景文本；在 `Source::Prompt` 模式下用于校准和补足已有提示词。
    #[serde(default)]
    pub scene: String,
    /// 是否先执行场景扩写阶段（仅在 `Source::Scene` 模式下有效）。
    pub expand: bool,
    /// 目标视频时长（单位：秒）。
    pub seconds: u16,
}

/// 单次提示词生成工作流的最终输出结果。
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct Output {
    /// 扩写阶段生成的中文动作描述（未启用扩写时为 `None`）。
    pub expanded: Option<String>,
    /// 优化后的中文视频提示词。
    pub zh: String,
    /// 翻译后的英文视频提示词。
    pub en: String,
}

/// 已加载本地推理模型的元信息。
#[derive(Debug, Clone, Serialize, Type)]
pub struct ModelInfo {
    /// 模型文件名或目录名。
    pub name: String,
    /// 模型架构标识（如 `qwen2`、`qwen3`、`qwen2 GGUF` 等）。
    pub architecture: String,
    /// 实际生效的最大上下文长度（单位：tokens）。
    pub context: u32,
}

/// 提示词生成工作流的当前执行阶段。
#[derive(Debug, Clone, Copy, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum Stage {
    /// 阶段一：场景扩写。
    Expand,
    /// 阶段二：提示词优化。
    Optimize,
    /// 阶段三：中文转英文翻译。
    Translate,
}

/// 推理引擎在单次流式生成过程中上报的实时进度快照。
#[derive(Debug, Clone, Serialize, Type, Default)]
pub struct Inference {
    /// Prefill 阶段已处理的提示词 token 数。
    pub processed: u32,
    /// Prefill 阶段输入提示词的总 token 数。
    pub total: u32,
    /// Decode 阶段已生成的输出 token 数。
    pub tokens: u32,
    /// 截至当前已解码的增量文本内容。
    pub text: String,
}

/// 推送给前端的完整工作流进度事件。
#[derive(Debug, Clone, Serialize, Type)]
pub struct Progress {
    /// 当前所属的工作流阶段。
    pub stage: Stage,
    /// 该阶段当前的推理进度与增量文本。
    pub inference: Inference,
}

/// 项目内的参考素材资产定义。
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct Asset {
    /// 故事概览中可选的资产用途，独立于媒体格式。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub story_kind: Option<String>,
    /// 资源文件名。
    pub file: String,
    /// 资产显示名称。
    pub name: String,
    /// 资产类别（如角色、场景、道具等）。
    pub kind: String,
    /// 注入提示词工作流的资产参考描述。
    pub description: String,
    /// 是否在当前生成任务中启用该资产参考。
    pub selected: bool,
}

/// 角色的多造型/外观变体条目。
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct CharacterAppearance {
    /// 外观条目唯一标识。
    pub id: String,
    /// 外观名称（如常服、战损、冬季造型等）。
    pub name: String,
    /// 对应的参考图片文件名。
    pub image: String,
}

/// 项目内的角色档案定义。
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct Character {
    /// 角色唯一标识。
    pub id: String,
    /// 角色名称。
    pub name: String,
    /// 项目资源库内的图片文件名。
    pub image: String,
    /// 角色基础设定描述。
    pub description: String,
    /// 可选的中文角色提示词。
    #[serde(default)]
    pub prompt_zh: Option<String>,
    /// 可选的英文角色提示词。
    #[serde(default)]
    pub prompt_en: Option<String>,
    /// 角色的其他外观变体列表。
    #[serde(default)]
    pub appearances: Vec<CharacterAppearance>,
}

/// 项目保存的制作参数快照，字段路径由模板定义。
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct GlobalSetting {
    pub label: String,
    pub value: String,
    pub constraint: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub active: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub custom: Option<bool>,
}

/// 顶层创作项目工程文档结构。
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct Project {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub global_settings: Option<std::collections::BTreeMap<String, GlobalSetting>>,
    /// 用户定义的项目创作规则，旧项目读取为空列表。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub workflow_rules: Option<Vec<WorkflowRule>>,
    /// 创作流程模板的版本化标识，旧项目默认使用通用短片。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub workflow_template: Option<String>,
    /// 项目唯一标识。
    pub id: String,
    /// 项目数据版本号，用于并发保存/变更追踪。
    pub revision: u32,
    /// 项目名称。
    pub name: String,
    /// 项目全局中文设定。
    pub zh: String,
    /// 项目全局英文设定。
    pub en: String,
    /// 可选的项目概览说明。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub overview: Option<String>,
    /// 故事工作台纯剧情阶段（阶段 1A/1B 等）的独立结构化元数据 JSON；与 overview 隔离，旧项目缺省为空。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub story_stage: Option<String>,
    /// 可选的项目级默认场景说明。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scene: Option<String>,
    /// 项目关联的参考素材列表。
    pub assets: Vec<Asset>,
    /// 项目角色列表。
    #[serde(default)]
    pub characters: Vec<Character>,
    /// 项目下的顶级分类（幕/章节）列表。
    #[serde(default)]
    pub acts: Vec<Act>,
    /// 可选的根目录子项排序表（记录 `acts` 与 `sections` 的混合顺序 ID）。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub entry_order: Option<Vec<String>>,
    /// 直接归属于项目根目录的小节，与分类平级。
    #[serde(default)]
    pub sections: Vec<Section>,
    /// 当前激活/选中的节点 ID。
    #[serde(default)]
    pub active: String,
}

/// 项目创作规则。作用范围与字段使用稳定标识，正文为创作指导文本。
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct WorkflowRule {
    pub id: String,
    pub name: String,
    pub scope: String,
    pub field: String,
    pub enabled: bool,
    pub inherit: bool,
    pub instructions: String,
    /// 可选的 Markdown 输入模板，仅在用户主动插入时写入正文。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub input_template: Option<String>,
}

/// 项目内的树状分类节点（幕/章/分组），可递归包含子分类和小节。
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct Act {
    /// 分类的创作语义；未填写时为普通分组。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub node_kind: Option<String>,
    /// 分类唯一标识。
    pub id: String,
    /// 分类名称。
    pub name: String,
    /// 可选的分类概览说明。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    /// 可选的分类级公共场景描述。
    pub overview: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scene: Option<String>,
    /// 当前分类下直接包含的小节列表。
    pub sections: Vec<Section>,
    /// 嵌套的子分类列表。
    #[serde(default)]
    pub children: Vec<Act>,
    /// 可选的当前分类下子项排序表（记录 `children` 与 `sections` 的混合顺序 ID）。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub entry_order: Option<Vec<String>>,
}

/// 最小创作单元（单个镜头/分镜/小节），保存输入草稿、生成参数及结果快照。
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct Section {
    /// 镜头用途预设。旧项目缺省时沿用通用检查。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub shot_preset: Option<String>,
    /// 显式指定的前镜小节 ID，仅读取一层，移动文件不改变引用。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub previous_shot: Option<String>,
    /// 小节唯一标识。
    pub id: String,
    /// 小节标题。
    pub name: String,
    /// 可选的小节概览说明。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub overview: Option<String>,
    /// 小节对应的剧本或场景描述。
    pub scene: String,
    /// 小节当前的已有提示词文本。
    pub prompt: String,
    /// 可选的关联参考项 ID 列表。
    #[serde(default)]
    pub references: Option<Vec<String>>,
    /// 本小节采用的输入来源模式。
    pub source: Source,
    /// 是否启用场景扩写。
    pub expand: bool,
    /// 目标视频时长（字符串形式保存，便于前端表单绑定）。
    pub seconds: String,
    /// 目标视频模型规范。
    pub profile: Profile,
    /// 最近一次完整生成的正式结果（含生成时的配置快照）。
    pub result: Option<SectionResult>,
    /// 未完成的中间输出或草稿快照。
    pub partial: Option<Output>,
}

/// 小节的生成结果及其对应的参数快照。
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct SectionResult {
    /// 生成的扩写、中文及英文提示词输出。
    pub output: Output,
    /// 生成该结果时使用的模型规范。
    pub profile: Profile,
    /// 生成该结果时使用的目标时长。
    pub seconds: String,
}


/// 项目首页的只读摘要，不携带创作正文和素材详情。
#[derive(Debug, Serialize, Type, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ProjectSummary {
    /// 项目唯一标识。
    pub id: String,
    /// 项目名称。
    pub name: String,
    /// 分类（`Act`）总数。
    pub category_count: u32,
    /// 小节（`Section`）总数。
    pub section_count: u32,
    /// 素材（`Asset`）总数。
    pub asset_count: u32,
}




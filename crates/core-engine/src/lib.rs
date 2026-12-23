//! 桌面端与测试共用的提示词生成工作流编排模块。
//!
//! 本模块不依赖 Tauri 或任何张量推理库，仅负责：
//! - 定义统一的模型生成接口 `Generator` trait；
//! - 编排「场景扩写（Expand）→ 提示词优化（Optimize）→ 英文翻译（Translate）」流水线；
//! - 注入项目全局设定与选中的资产参考信息；
//! - 对模型输出进行空值、推理标签、目标语言以及 H3 专属格式与镜头/台词对齐校验。
//! 
use anyhow::{ensure, Result};
use core_domain::{Inference, Output, Profile, Progress, Request, Source, Stage};

/// 文本生成器的统一抽象接口，解耦工作流编排与具体推理后端（如本地模型、测试桩等）。
pub trait Generator {
    /// 执行一次非流式补全，直接返回完整生成文本。
    fn complete(&mut self, system: &str, input: &str) -> Result<String>;
    fn stream(
        &mut self,
        system: &str,
        input: &str,
        _emit: &mut dyn FnMut(Inference),
    ) -> Result<String> {
        self.complete(system, input)
    }
}

/// 阶段一（可选）：场景扩写系统提示词。
const EXPAND: &str = "你是分镜编剧。把输入的剧本或场景扩写成一小段可拍摄的中文动作描述。按时间顺序补足环境、表演、动作起因和落点。保留原有人物、对白和结局。不添加原稿未要求的新事件、启停、开关、定格或转场。只补明确需要的细节，限120字以内，只返回扩写正文。";
/// H3 提示词规范规则（编译期嵌入）。
pub const H3: &str = include_str!("../rules/h3.txt");
/// Seedance 提示词规范规则（编译期嵌入）。
pub const SEEDANCE: &str = include_str!("../rules/seedance.txt");
/// 阶段三：中文视频提示词转英文的系统提示词（保留镜头标记、时间戳与 `<d>` 台词原文）。
const TRANSLATE: &str = "Translate the supplied Chinese video prompt into natural English. Preserve every visual detail, camera move, timing, speaker ID and reference tag. Keep all quoted speech and text inside <d> tags verbatim in the original language. Keep the same lines, field names and [Shot 1] marker. Return only the translated prompt.";

/// Qwen 可能重复返回结束标记；未闭合时不展示也不写入草稿。
fn visible_body(raw: &str) -> &str {
    let body = raw.rsplit_once("</think>").map_or(raw, |(_, tail)| tail).trim_start();
    if body.contains("<think>") || (!body.is_empty() && ("<think>".starts_with(body) || "</think>".starts_with(body))) {
        return "";
    }
    body
}

/// 对模型输出执行基础合法性校验。
///
/// 校验项包括：
/// 1. 去除首尾空白后不能为空；
/// 2. 不能残留 `<think>` / `</think>` 推理标记；
/// 3. 目标语言匹配：中文需包含至少一个 CJK 统一表意文字，英文需包含至少 3 个含 ASCII 字母的词。
fn checked(s: String, chinese: bool) -> Result<String> {
    let s = visible_body(&s).trim();
    ensure!(!s.is_empty(), "模型返回了空内容，请检查模型是否为对话版");
    ensure!(
        !s.contains("<think>") && !s.contains("</think>"),
        "模型输出了推理标记，请使用支持非思考模式的对话模型"
    );
    let valid = if chinese {
        s.chars().any(|c| ('一'..='鿿').contains(&c))
    } else {
        s.split_whitespace()
            .filter(|w| w.chars().any(|c| c.is_ascii_alphabetic()))
            .count()
            >= 3
    };
    ensure!(valid, "生成内容的语言与目标不符，请检查模型或调整输入");
    Ok(s.to_owned())
}

/// 规范化并校验 H3 输出的三段式字段结构。
///
/// 将可能出现的中文冒号统一替换为英文冒号，提取并确保以下三个字段均非空：
/// - `integrated_multimodal_description: [Shot 1] ...`
/// - `overall_soundscape: ...`
/// - `non_diegetic_music: ...`
fn h3_format(text: &str) -> Result<String> {
    let text = text
        .replace("description：", "description:")
        .replace("overall_soundscape：", "overall_soundscape:")
        .replace("non_diegetic_music：", "non_diegetic_music:");
    let (visual, rest) = text
        .split_once("overall_soundscape:")
        .ok_or_else(|| anyhow::anyhow!("H3 输出缺少 overall_soundscape 声场字段"))?;
    let (sound, music) = rest
        .split_once("non_diegetic_music:")
        .ok_or_else(|| anyhow::anyhow!("H3 输出缺少 non_diegetic_music 配乐字段"))?;
    let visual = visual
        .trim()
        .trim_start_matches("integrated_multimodal_description:")
        .trim()
        .trim_start_matches("[Shot 1]")
        .trim();
    ensure!(
        !visual.is_empty() && !sound.trim().is_empty() && !music.trim().is_empty(),
        "H3 的画面或声音字段为空"
    );
    Ok(format!("integrated_multimodal_description: [Shot 1] {visual}\n\noverall_soundscape: {}\n\nnon_diegetic_music: {}",sound.trim(),music.trim()))
}

/// 解析并校验 H3 文本中的镜头标记与原声台词标记，返回按出现顺序排列的标记切片列表。
///
/// 用于在翻译前后对比，确保翻译未改动镜头切镜时间或 `<d>...</d>` 台词原文。
///
/// 校验规则：
/// 1. 镜头编号从 1 开始严格连续；
/// 2. 首镜不得标注切镜时间，后续镜头必须按 `At MM:SS.mmm` 标注切镜时间；
/// 3. 切镜时间需严格递增且小于目标时长 `seconds`；
/// 4. `<d>` 与 `</d>` 标签必须成对完整匹配。
fn h3_alignment(text: &str, seconds: u16) -> Result<Vec<&str>> {
    let shot =
        regex::Regex::new(r"\[Shot ([0-9]+)\](?:\s*At ([0-9]{2}):([0-5][0-9])\.([0-9]{3}))?")?;
    let mut previous = 0;
    let mut markers = Vec::new();
    for (i, m) in shot.captures_iter(text).enumerate() {
        ensure!(m[1].parse::<usize>()? == i + 1, "H3 镜头编号不连续");
        if i == 0 {
            ensure!(m.get(2).is_none(), "H3 首镜应从开场开始，不标切镜时间");
        } else {
            ensure!(
                m.get(2).is_some(),
                "H3 缺少切镜时间，请按 At 00:03.500 的格式标记"
            );
            let time =
                (m[2].parse::<u32>()? * 60 + m[3].parse::<u32>()?) * 1000 + m[4].parse::<u32>()?;
            ensure!(
                time > previous && time < u32::from(seconds) * 1000,
                "H3 切镜时间应递增且在目标时长内"
            );
            previous = time;
        }
        markers.push(m.get(0).ok_or_else(|| anyhow::anyhow!("镜头格式错误"))?);
    }
    ensure!(
        markers.len() == text.matches("[Shot ").count(),
        "H3 镜头格式无效"
    );
    let speech = regex::Regex::new(r"(?s)<d>.*?</d>")?;
    let lines: Vec<_> = speech.find_iter(text).collect();
    ensure!(
        lines.len() == text.matches("<d>").count() && lines.len() == text.matches("</d>").count(),
        "H3 台词标签不完整"
    );
    markers.extend(lines);
    markers.sort_by_key(|m| m.start());
    Ok(markers.into_iter().map(|m| m.as_str()).collect())
}

/// 不带项目上下文的快捷入口，内部委派给 `run_with_project`。
pub fn run(
    model: &mut impl Generator,
    req: &Request,
    progress: impl FnMut(Progress),
) -> Result<Output> {
    run_with_project(model, req, None, progress)
}

/// 执行完整的提示词生成工作流（支持可选的项目全局设定与资产参考上下文）。
///
/// 执行阶段：
/// 1. 组装项目设定与已选中资产参考，构建带进度上报的流式调用闭包；
/// 2. 校验输入非空、时长有效及模式组合合法性（已有提示词模式禁止扩写）；
/// 3. （可选）`Stage::Expand`：将剧本/场景扩写为更细的中文动作描述；
/// 4. `Stage::Optimize`：结合目标 Profile（H3 / Seedance）规则生成中文视频提示词，H3 额外校验格式与对齐标记；
/// 5. `Stage::Translate`：将中文提示词译为英文，H3 额外校验翻译前后的镜头时间与台词标记完全一致。
pub fn run_with_project(
    model: &mut impl Generator,
    req: &Request,
    project: Option<&core_domain::Project>,
    mut progress: impl FnMut(Progress),
) -> Result<Output> {
    // 组装项目级上下文（仅注入扩写与优化阶段，翻译阶段不附加以免干扰直译）。
    let mut references = String::new();
    if let Some(p) = project {
        if !p.zh.trim().is_empty() {
            references.push_str(&format!("\n项目全局设定（遵循设定，勿照抄）：{}", p.zh));
        }
        if let Some(settings) = &p.global_settings {
            for setting in settings.values() {
                if setting.active == Some(false) || setting.value.trim().is_empty()
                    || matches!(setting.value.as_str(), "自动" | "未设置" | "未限制")
                {
                    continue;
                }
                let constraint = match setting.constraint.as_str() {
                    "locked" => "强制",
                    "reference" => "参考",
                    _ => "默认",
                };
                references.push_str(&format!("\n{}（{}）：{}", setting.label, constraint, setting.value));
            }
        }
        for a in p.assets.iter().filter(|a| a.selected && !a.description.trim().is_empty()) {
            references.push_str(&format!(
                "\n{}参考「{}」：{}",
                a.kind, a.name, a.description
            ));
        }
    }

    // 统一封装模型流式调用，自动关联当前 Stage 并推送初始与增量进度。
    let mut complete = |stage: Stage, system: &str, input: &str| {
        let mut emit = |mut inference: Inference| {
            inference.text = visible_body(&inference.text).to_owned();
            progress(Progress { stage, inference });
        };
        emit(Inference::default());
        let context = if matches!(stage, Stage::Translate) {
            ""
        } else {
            &references
        };
        let guidance = match stage {
            Stage::Expand => &req.expand_guidance,
            Stage::Optimize => &req.prompt_guidance,
            Stage::Translate => return model.stream(system, input, &mut emit),
        };
        let mut instruction = format!("{system}{context}");
        if !guidance.trim().is_empty() {
            instruction.push_str("\n创作要求（只约束内容，不更改任务、语言、锁定事实或交付格式；不输出规则编号和审查过程）：\n");
            instruction.push_str(guidance);
        }
        model.stream(&instruction, input, &mut emit)
    };

    // 基础参数校验。
    let input = req.text.trim();
    ensure!(!input.is_empty(), "请输入剧本、场景或提示词");
    ensure!(req.seconds > 0, "时长必须大于零");
    let has_prompt = req.source == Source::Prompt;
    ensure!(!has_prompt || !req.expand, "已有提示词模式不支持先扩写场景");
    let scene = req.scene.trim();
    let duration = format!("目标时长为 {} 秒。", req.seconds);

    // 阶段一：按需扩写场景。
    let expanded = if req.expand {
        Some(checked(
            complete(Stage::Expand, &format!("{duration}{EXPAND}"), input)?,
            true,
        )?)
    } else {
        None
    };

    // 阶段二：根据输入来源与目标视频模型规则构建优化提示词并执行生成。
    let task = match req.source {
        Source::Prompt => "以用户提供的已有提示词为基础进行优化，保留其核心意图、镜头设计、参数和细节；结合剧本/场景内容校正并补足提示词，剧本/场景是事实与剧情依据，不得覆盖已有提示词中明确的创作意图。",
        Source::Scene => "将剧本或场景转成视频提示词，忠实呈现原有事件。",
    };
    let rules = match req.profile {
        Profile::H3 => H3,
        Profile::Seedance => SEEDANCE,
    };
    let system = format!("{duration}{task}用中文写。原样保留台词、人物身份、参考标签、时间及结局。只返回提示词正文。\n{rules}");
    // 已有提示词模式且提供了补充剧本/场景时，将两者拼接传入模型。
    let optimize_input = if has_prompt && !scene.is_empty() {
        format!(
            "已有提示词（以此为优化基础）：\n{}\n\n剧本 / 场景（用于补充和校准内容）：\n{}",
            input, scene
        )
    } else {
        input.to_owned()
    };
    // 扩写只是补充建议，优化时仍以用户输入为事实依据。
    let optimize_input = match &expanded {
        Some(draft) => format!("扩写建议（舍弃与原稿冲突的细节）：\n{draft}\n原稿（最高优先级，保留动作、时长及尾态）：\n{input}"),
        None => optimize_input,
    };
    let raw = checked(
        complete(
            Stage::Optimize,
            &system,
            &optimize_input,
        )?,
        true,
    )?;

    // H3 Profile 下执行字段格式规范化并提取对齐指纹。
    let format = |s: String| {
        if req.profile == Profile::H3 {
            h3_format(&s)
        } else {
            Ok(s)
        }
    };
    let zh = format(raw)?;
    let markers = (req.profile == Profile::H3)
        .then(|| h3_alignment(&zh, req.seconds))
        .transpose()?;

    // 阶段三：翻译为英文并校验结果。
    let en = format(checked(complete(Stage::Translate, TRANSLATE, &zh)?, false)?)?;
    if let Some(markers) = markers {
        ensure!(
            markers == h3_alignment(&en, req.seconds)?,
            "H3 翻译改变了镜头时间或原声台词，请调整输入后重试"
        );
    }
    ensure!(en != zh, "翻译结果与中文完全相同，请检查模型");
    Ok(Output { expanded, zh, en })
}

#[cfg(test)]
mod tests;


//! 本地 ChatML 推理引擎库。
//!
//! 仅将本地模型目录或 GGUF 文件作为纯数据读取，不执行任何远程代码或网络下载。
//! 支持在 CPU 上加载与运行：
//! - Hugging Face 未量化浮点 Safetensors 模型（`qwen2`、`qwen3`）；
//! - 量化 GGUF 模型（`qwen2`、`qwen3`，具体实现见 `gguf` 子模块）。
//!
//! 对外提供 `LocalModel`，并实现 `core_engine::Generator` trait，支持流式输出与取消控制。

use anyhow::{bail, ensure, Context, Result};
use candle_core::{quantized::gguf_file, DType, Device, Tensor};
use candle_nn::VarBuilder;
use candle_transformers::models::{qwen2, qwen3};
use core_domain::{Inference, ModelInfo};
use serde_json::Value;
use std::{
    collections::{BTreeSet, HashMap},
    fs,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
};
use tokenizers::Tokenizer;

mod gguf;

/// 统一封装不同架构与精度格式的底层模型实例。
enum Network {
    /// 未量化浮点 Qwen2 模型。
    Two(qwen2::ModelForCausalLM),
    /// 未量化浮点 Qwen3 模型。
    Three(qwen3::ModelForCausalLM),
    /// 未量化浮点 Qwen3 模型。
    QuantTwo(candle_transformers::models::quantized_qwen2::ModelWeights),
    /// 量化 GGUF Qwen3 模型。
    QuantThree(candle_transformers::models::quantized_qwen3::ModelWeights),
}

/// 本地推理模型句柄，持有模型元信息、网络权重、分词器、停止标记及取消信号。
pub struct LocalModel {
    /// 模型基本元信息（名称、架构描述、有效上下文长度）。
    pub info: ModelInfo,
    /// 底层推理网络。
    net: Network,
    /// 与模型对应的分词器。
    tokenizer: Tokenizer,
    /// 触发停止生成的 token ID 列表。
    stop: Vec<u32>,
    /// 外部控制的取消标志位；为 `true` 时中断当前推理循环。
    cancelled: Arc<AtomicBool>,
}

/// 读取并解析指定路径的 JSON 文件为 `serde_json::Value`。
fn json(path: &Path) -> Result<Value> {
    let bytes = fs::read(path).with_context(|| format!("无法读取 {}", path.display()))?;
    serde_json::from_slice(&bytes).with_context(|| format!("无法解析 {}", path.display()))
}

/// 解析模型目录中的 `.safetensors` 权重文件列表。
///
/// 查找优先级：
/// 1. 若存在 `model.safetensors.index.json`，按 `weight_map` 解析并校验所有分片路径（防止路径穿越）；
/// 2. 否则若存在 `model.safetensors`，直接返回单文件；
/// 3. 否则扫描目录根下所有 `.safetensors` 文件，要求有且仅有一个。
fn weights(dir: &Path) -> Result<Vec<PathBuf>> {
    let index = dir.join("model.safetensors.index.json");
    if index.is_file() {
        let data = json(&index)?;
        let map = data["weight_map"]
            .as_object()
            .context("分片索引缺少 weight_map")?;
        ensure!(!map.is_empty(), "分片索引为空");
        // 使用 BTreeSet 自动去重并保持分片顺序稳定。
        let mut files = BTreeSet::new();
        for v in map.values() {
            let name = v.as_str().context("分片名称无效")?;
            // 仅允许当前目录下的纯 .safetensors 文件名，拒绝路径分隔符与盘符。
            ensure!(
                name.ends_with(".safetensors") && !name.contains(['/', '\\', ':']),
                "非法分片名 {name}"
            );
            let path = dir.join(name);
            ensure!(path.is_file(), "缺少模型分片 {name}");
            files.insert(path);
        }
        return Ok(files.into_iter().collect());
    }
    let single = dir.join("model.safetensors");
    if single.is_file() {
        return Ok(vec![single]);
    }
    let mut paths = vec![];
    for entry in fs::read_dir(dir)? {
        let path = entry?.path();
        if path.is_file() && path.extension().is_some_and(|ext| ext == "safetensors") {
            paths.push(path);
        }
    }
    ensure!(
        paths.len() == 1,
        "请选择包含单个 .safetensors 权重或 model.safetensors.index.json 的模型目录"
    );
    Ok(paths)
}

impl LocalModel {
    /// 调用者持有模型独占访问权时，为本次推理绑定独立的停止标记。
    pub fn bind_cancellation(&mut self, flag: Arc<AtomicBool>) {
        self.cancelled = flag;
    }

    /// 从指定路径加载本地模型。
    ///
    /// - 若 `dir` 是 `.gguf` 文件，则委派给 `Self::load_gguf`；
    /// - 否则将其视为 Hugging Face Safetensors 模型目录，校验架构、非量化配置、ChatML 标记后
    ///   逐分片加载并统一转换为 `F32` 精度（在 CPU 上构建模型）。
    pub fn load(dir: &Path, cancelled: Arc<AtomicBool>) -> Result<Self> {
        if dir.is_file() && gguf::is_gguf(dir) {
            return Self::load_gguf(dir, cancelled);
        }

        // 读取并校验模型配置。
        let mut cfg = json(&dir.join("config.json"))?;
        let arch = cfg["model_type"].as_str().unwrap_or("未知").to_string();
        ensure!(
            matches!(arch.as_str(), "qwen2" | "qwen3"),
            "不支持 {arch}，请选择 Qwen2.5 Instruct 或 Qwen3 稠密文本模型"
        );
        ensure!(
            cfg["quantization_config"].is_null(),
            "请选择未量化的浮点模型"
        );

        // 限制上下文长度上限为 4096 tokens。
        let context = cfg["max_position_embeddings"]
            .as_u64()
            .context("缺少上下文长度")?
            .min(4096) as u32;
        ensure!(context > 0, "上下文长度无效");
        cfg["max_position_embeddings"] = context.into();

        // Qwen2 若未显式指定滑动窗口大小，则回退为有效上下文长度。
        if arch == "qwen2" && cfg["sliding_window"].is_null() {
            cfg["sliding_window"] = context.into();
        }
        let files = weights(dir)?;
        let tokenizer = Tokenizer::from_file(dir.join("tokenizer.json"))
            .map_err(|e| anyhow::anyhow!("无法加载 tokenizer.json，{e}"))?;
        ensure!(
            tokenizer.token_to_id("<|im_start|>").is_some(),
            "分词器不支持 ChatML"
        );

        // 收集停止标记：`<|im_end|>`、可选的 `<|endoftext|>` 以及配置中的 `eos_token_id`（支持单值或数组）。
        let mut stop = vec![tokenizer
            .token_to_id("<|im_end|>")
            .context("分词器缺少 <|im_end|>")?];
        stop.extend(tokenizer.token_to_id("<|endoftext|>"));
        for id in std::iter::once(&cfg["eos_token_id"])
            .chain(cfg["eos_token_id"].as_array().into_iter().flatten())
        {
            if let Some(id) = id.as_u64() {
                stop.push(id as u32);
            }
        }

        // 逐分片读取权重并转为 F32，转换后立即释放原始存储以降低峰值内存占用。
        let mut tensors = HashMap::new();
        for path in files {
            for (name, t) in candle_core::safetensors::load(&path, &Device::Cpu)
                .with_context(|| format!("无法加载 {}", path.display()))?
            {
                ensure!(
                    matches!(t.dtype(), DType::F32 | DType::BF16 | DType::F16),
                    "不支持权重类型 {:?}",
                    t.dtype()
                );
                ensure!(
                    tensors.insert(name, t.to_dtype(DType::F32)?).is_none(),
                    "分片间存在重名张量"
                );
            }
        }

        // 校验输出头权重：若未开启词嵌入权重共享，则必须包含独立的 `lm_head.weight`。
        ensure!(
            cfg["tie_word_embeddings"] == true || tensors.contains_key("lm_head.weight"),
            "模型缺少 lm_head.weight，请检查是否为完整生成模型"
        );
        let vb = VarBuilder::from_tensors(tensors, DType::F32, &Device::Cpu);
        let net = if arch == "qwen2" {
            Network::Two(qwen2::ModelForCausalLM::new(
                &serde_json::from_value(cfg)?,
                vb,
            )?)
        } else {
            Network::Three(qwen3::ModelForCausalLM::new(
                &serde_json::from_value(cfg)?,
                vb,
            )?)
        };
        let info = ModelInfo {
            name: dir
                .file_name()
                .unwrap_or_default()
                .to_string_lossy()
                .into_owned(),
            architecture: arch,
            context,
        };
        Ok(Self {
            info,
            net,
            tokenizer,
            stop,
            cancelled,
        })
    }

    /// 执行一次 ChatML 格式的文本生成。
    ///
    /// - 拒绝包含保留对话标记的用户输入；
    /// - 对 Qwen3 系列自动预填空的 `<think>\n\n</think>\n\n` 块以跳过显式思考输出；
    /// - 按最多 64 tokens 分块执行 Prefill，随后逐 token 自回归 Decode；
    /// - 使用 1.08 的重复惩罚（窗口 64 tokens）与贪婪采样（argmax）；
    /// - 每生成首 token、间隔达到 100ms 或到达预算上限时通过 `emit` 回调推送增量状态。
    fn generate(
        &mut self,
        system: &str,
        input: &str,
        emit: &mut dyn FnMut(Inference),
    ) -> Result<String> {
        ensure!(
            !input.contains("<|im_") && !input.contains("<|endoftext|>"),
            "输入中包含保留的对话标记"
        );
        let prefix = if matches!(self.net, Network::Three(_) | Network::QuantThree(_)) {
            "<think>\n\n</think>\n\n"
        } else {
            ""
        };
        let chat = format!("<|im_start|>system\n{system}<|im_end|>\n<|im_start|>user\n{input}<|im_end|>\n<|im_start|>assistant\n{prefix}");
        let enc = self
            .tokenizer
            .encode(chat, false)
            .map_err(|e| anyhow::anyhow!("{e}"))?;

        // 计算可生成 token 预算，上限为 768，并要求至少保留 128 tokens 的输出空间。
        let budget = (self.info.context as usize)
            .saturating_sub(enc.len())
            .min(768);
        ensure!(budget >= 128, "文本过长，请按场景拆分后重试");
        let mut generated = Vec::new();
        let mut offset = 0;
        let total = enc.len();
        let mut status = Inference {
            total: total as u32,
            ..Default::default()
        };

        // 推送初始进度（包含总输入 token 数）。
        emit(status.clone());
        let mut last = std::time::Instant::now();
        while generated.len() < budget {
            // Prefill 阶段每次最多送入 64 个 prompt token；Decode 阶段每次送入上一个生成的 token。
            let ids = if offset < total {
                &enc.get_ids()[offset..(offset + 64).min(total)]
            } else {
                &generated[generated.len() - 1..]
            };
            if self.cancelled.load(Ordering::Relaxed) {
                bail!("已停止生成");
            }
            let x = Tensor::new(ids, &Device::Cpu)?.unsqueeze(0)?;
            let logits = match &mut self.net {
                Network::Two(m) => m.forward(&x, offset)?,
                Network::Three(m) => m.forward(&x, offset)?,
                Network::QuantTwo(m) => m.forward(&x, offset)?,
                Network::QuantThree(m) => m.forward(&x, offset)?,
            }
            .flatten_all()?;
            offset += ids.len();
            if self.cancelled.load(Ordering::Relaxed) {
                bail!("已停止生成");
            }

            // 仍在 Prefill 阶段时仅上报处理进度，尚未完成全量 prompt 处理前不采样新 token。
            if offset <= total {
                status.processed = offset as u32;
                emit(status.clone());
                if offset < total {
                    continue;
                }
            }

            // 对最近 64 个已生成 token 施加重复惩罚并取最大概率 token。
            let logits = candle_transformers::utils::apply_repeat_penalty(
                &logits,
                1.08,
                &generated[generated.len().saturating_sub(64)..],
            )?;
            let id = logits.argmax(0)?.to_scalar::<u32>()?;

            // 命中停止标记则解码全部结果、上报最终状态并返回。
            if self.stop.contains(&id) {
                status.text = self
                    .tokenizer
                    .decode(&generated, true)
                    .map_err(|e| anyhow::anyhow!("{e}"))?;
                status.tokens = generated.len() as u32;
                emit(status.clone());
                return Ok(status.text);
            }
            generated.push(id);

            // 按节流策略回调流式文本，并去除末尾因多字节 UTF-8 截断产生的替换字符。
            if generated.len() == 1
                || last.elapsed().as_millis() >= 100
                || generated.len() == budget
            {
                let decoded = self
                    .tokenizer
                    .decode(&generated, true)
                    .map_err(|e| anyhow::anyhow!("{e}"))?;
                status.text = decoded.trim_end_matches('�').to_owned();
                status.tokens = generated.len() as u32;
                emit(status.clone());
                last = std::time::Instant::now();
            }
        }
        bail!("生成超过当前长度预算（{budget} tokens），请缩短内容或拆分场景")
    }
}

impl core_engine::Generator for LocalModel {
    /// 非流式补全：内部复用 `stream` 并忽略中间回调。
    fn complete(&mut self, system: &str, input: &str) -> Result<String> {
        self.stream(system, input, &mut |_| {})
    }

    /// 流式生成：无论成功、出错或取消，结束后都会清空 KV Cache 以保证下次推理状态干净。
    fn stream(
        &mut self,
        system: &str,
        input: &str,
        emit: &mut dyn FnMut(Inference),
    ) -> Result<String> {
        let result = self.generate(system, input, emit);
        match &mut self.net {
            Network::Two(m) => m.clear_kv_cache(),
            Network::Three(m) => m.clear_kv_cache(),
            Network::QuantTwo(m) => m.clear_kv_cache(),
            Network::QuantThree(m) => m.clear_kv_cache(),
        }
        result
    }
}

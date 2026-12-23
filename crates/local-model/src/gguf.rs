//! GGUF 量化模型发现、元数据解析、分词器重建与加载模块。
//!
//! 本模块负责：
//! - 识别 `.gguf` 格式模型文件；
//! - 从 GGUF 元数据中重建字节级 BPE 分词器（兼容 Qwen2 / Qwen3 系列）；
//! - 扫描指定目录以发现可用的 GGUF 文件或 Hugging Face 模型目录；
//! - 在 CPU 设备上加载量化后的 Qwen2 / Qwen3 模型权重并组装 `LocalModel` 实例。
//! 
use super::*;
use candle_transformers::models::{quantized_qwen2, quantized_qwen3};
use tokenizers::{
    models::bpe::{Vocab, BPE},
    pre_tokenizers::{
        byte_level::ByteLevel,
        sequence::Sequence,
        split::{Split, SplitPattern},
    },
    AddedToken, SplitDelimiterBehavior,
};

/// 判断给定路径是否具有 `.gguf` 扩展名（不区分大小写）。
pub(super) fn is_gguf(path: &Path) -> bool {
    path.extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("gguf"))
}

/// 从 GGUF 文件元数据中重建 `tokenizers::Tokenizer`。
///
/// GGUF 按 token ID 顺序存储字节级 BPE 词表与合并规则，此处会：
/// 1. 读取词表并提取 `<|...|>` 形式的特殊标记；
/// 2. 读取 BPE merge 规则；
/// 3. 配置与 Qwen 系列一致的正则预分词器及 `ByteLevel` 编解码器。
fn tokenizer(content: &gguf_file::Content) -> Result<Tokenizer> {
    // 辅助闭包：从元数据中读取指定键并转换为数组切片。
    let array = |key: &str| -> Result<_> {
        Ok(content
            .metadata
            .get(key)
            .with_context(|| format!("GGUF 缺少 {key}"))?
            .to_vec()?)
    };

    // 构建词表（token 文本 -> ID），并收集 ChatML/特殊控制标记。
    let mut vocab = Vocab::default();
    let mut special = Vec::new();
    for (i, value) in array("tokenizer.ggml.tokens")?.iter().enumerate() {
        let token = value.to_string()?;
        if token.starts_with("<|") && token.ends_with("|>") {
            special.push(AddedToken::from(token.clone(), true));
        }
        vocab.insert(token.clone(), i as u32);
    }

    // 解析 BPE 合并规则，每条规则格式为 "token_a token_b"。
    let mut merges = Vec::new();
    for value in array("tokenizer.ggml.merges")? {
        let (a, b) = value
            .to_string()?
            .split_once(' ')
            .context("GGUF 分词合并规则无效")?;
        merges.push((a.to_owned(), b.to_owned()));
    }
    let err = |e: tokenizers::Error| anyhow::anyhow!("GGUF 分词器初始化失败，{e}");
    let mut tok = Tokenizer::new(
        BPE::builder()
            .vocab_and_merges(vocab, merges)
            .build()
            .map_err(err)?,
    );

    // 匹配 Qwen/tiktoken 风格的预分词正则：英文缩写、字母词、单数字、标点与空白符。
    let pattern = r"(?i:'s|'t|'re|'ve|'m|'ll|'d)|[^\r\n\p{L}\p{N}]?\p{L}+|\p{N}| ?[^\s\p{L}\p{N}]+[\r\n]*|\s*[\r\n]+|\s+(?!\S)|\s+";
    let split = Split::new(
        SplitPattern::Regex(pattern.into()),
        SplitDelimiterBehavior::Isolated,
        false,
    )
    .map_err(err)?;

    // 启用字节级编码/解码（不自动添加前缀空格、不裁剪偏移、不启用正则偏移）。
    let bytes = ByteLevel::new(false, false, false);
    tok.with_pre_tokenizer(Some(Sequence::new(vec![split.into(), bytes.into()])));
    tok.with_decoder(Some(bytes));
    tok.add_special_tokens(special).map_err(err)?;
    Ok(tok)
}

impl LocalModel {
    /// 扫描 `root` 目录，发现所有可用的本地模型路径。
    ///
    /// 支持两类条目：
    /// - `.gguf` 单文件；
    /// - 同时包含 `config.json` 与 `tokenizer.json` 的 Hugging Face 模型目录。
    ///
    /// 返回结果会排序：`.gguf` 文件优先，其次按路径字典序排列。
    pub fn discover(root: &Path) -> Result<Vec<PathBuf>> {
        if !root.try_exists()? {
            return Ok(Vec::new());
        }
        let mut paths = vec![];
        // 判断目录是否满足最小 Hugging Face 模型目录结构。
        let hf = |p: &Path| p.join("config.json").is_file() && p.join("tokenizer.json").is_file();
        if hf(root) {
            paths.push(root.to_owned());
        }
        for entry in fs::read_dir(root)? {
            let path = entry?.path();
            if (is_gguf(&path) && path.is_file()) || (path.is_dir() && hf(&path)) {
                paths.push(path);
            }
        }
        // 排序规则：GGUF 文件排在目录之前，同类按路径升序。
        paths.sort_by_key(|p| (!is_gguf(p), p.to_owned()));
        Ok(paths)
    }

    /// 从指定的 `.gguf` 文件加载量化模型（目前支持 `qwen2` 与 `qwen3` 架构）。
    ///
    /// 加载流程：
    /// 1. 读取 GGUF 头部与元数据；
    /// 2. 校验架构并限制最大上下文长度不超过 4096；
    /// 3. 重建分词器并校验 ChatML 必需标记（`<|im_start|>`、`<|im_end|>`）；
    /// 4. 收集所有停止标记 ID（`<|im_end|>`、`<|endoftext|>`、`eos_token_id`）；
    /// 5. 在 CPU 上反序列化量化权重并返回 `LocalModel`。
    pub(super) fn load_gguf(path: &Path, cancelled: Arc<AtomicBool>) -> Result<Self> {
        let mut file = fs::File::open(path)?;
        let content = gguf_file::Content::read(&mut file)?;

        // 读取并校验模型架构。
        let arch = content
            .metadata
            .get("general.architecture")
            .context("缺少 GGUF 架构")?
            .to_string()?
            .clone();
        ensure!(
            matches!(arch.as_str(), "qwen2" | "qwen3"),
            "不支持 GGUF 架构 {arch}"
        );
        
        let context = content
            .metadata
            .get(&format!("{arch}.context_length"))
            .context("缺少上下文长度")?
            .to_u32()?
            .min(4096);
        let tokenizer = tokenizer(&content)?;
        ensure!(
            tokenizer.token_to_id("<|im_start|>").is_some(),
            "不支持 ChatML"
        );

        // 收集停止生成时匹配的 token ID 集合。
        let mut stop = vec![tokenizer
            .token_to_id("<|im_end|>")
            .context("缺少对话结束标记")?];
        stop.extend(tokenizer.token_to_id("<|endoftext|>"));
        if let Some(eos) = content.metadata.get("tokenizer.ggml.eos_token_id") {
            stop.push(eos.to_u32()?);
        }

        // 根据架构在 CPU 设备上加载对应的量化权重。
        let net = if arch == "qwen2" {
            Network::QuantTwo(quantized_qwen2::ModelWeights::from_gguf(
                content,
                &mut file,
                &Device::Cpu,
            )?)
        } else {
            Network::QuantThree(quantized_qwen3::ModelWeights::from_gguf(
                content,
                &mut file,
                &Device::Cpu,
            )?)
        };

        // 根据架构在 CPU 设备上加载对应的量化权重。
        let info = ModelInfo {
            name: path
                .file_name()
                .unwrap_or_default()
                .to_string_lossy()
                .into_owned(),
            architecture: format!("{arch} GGUF"),
            context,
        };
        Ok(Self {
            info,
            tokenizer,
            net,
            stop,
            cancelled,
        })
    }
}

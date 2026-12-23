//! Construct a single-layer causal network on disk. Its deterministic transition
//! assistant -> test -> EOS exercises both prefill and cached token decoding.
use anyhow::Result;
use candle_core::{safetensors, DType, Device, Tensor};
use core_engine::Generator;
use local_model::LocalModel;
use serde_json::json;
use std::{
    collections::HashMap,
    fs,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
};
use tokenizers::{
    models::wordlevel::WordLevel, pre_tokenizers::whitespace::WhitespaceSplit, AddedToken,
    Tokenizer,
};

#[test]
fn cpu_prefill_decode_cancel_and_reload() -> Result<()> {
    for arch in ["qwen2", "qwen3"] {
        let dir = tempfile::tempdir()?;
        let root = dir.path();
        let cfg = json!({"model_type":arch,"vocab_size":8,"hidden_size":64,"head_dim":64,
            "num_attention_heads":1,"num_key_value_heads":1,"num_hidden_layers":1,"intermediate_size":64,
            "max_position_embeddings":512,"max_window_layers":1,"sliding_window":null,"use_sliding_window":false,
            "tie_word_embeddings":false,"attention_bias":false,"hidden_act":"silu","rms_norm_eps":0.000001,"rope_theta":10000.0});
        fs::write(root.join("config.json"), cfg.to_string())?;
        let vocab = [
            "unk",
            "<|im_start|>",
            "<|im_end|>",
            "assistant",
            "</think>",
            "test",
            "user",
            "system",
        ];
        let wordlevel = WordLevel::builder()
            .vocab(
                vocab
                    .iter()
                    .enumerate()
                    .map(|(i, w)| (w.to_string(), i as u32))
                    .collect(),
            )
            .unk_token("unk".into())
            .build()
            .unwrap();
        let mut tokenizer = Tokenizer::new(wordlevel);
        tokenizer.with_pre_tokenizer(Some(WhitespaceSplit));
        tokenizer
            .add_special_tokens([
                AddedToken::from(vocab[1], true),
                AddedToken::from(vocab[2], true),
            ])
            .unwrap();
        tokenizer.save(root.join("tokenizer.json"), false).unwrap();

        let mut weights: HashMap<String, Tensor> = HashMap::new();
        let dev = &Device::Cpu;
        let ones = Tensor::ones(64, DType::F32, dev)?;
        let mut embeddings = vec![0f32; 8 * 64];
        for i in 0..8 {
            embeddings[i * 64 + i] = 1.;
        }
        let mut head = vec![0f32; 8 * 64];
        head[5 * 64 + 3] = 1.;
        head[5 * 64 + 4] = 1.;
        head[2 * 64 + 5] = 1.;
        weights.insert(
            "model.embed_tokens.weight".into(),
            Tensor::from_vec(embeddings, (8, 64), dev)?,
        );
        weights.insert(
            "lm_head.weight".into(),
            Tensor::from_vec(head, (8, 64), dev)?,
        );
        weights.insert("model.norm.weight".into(), ones.clone());
        for layer in [
            "input_layernorm",
            "post_attention_layernorm",
            "self_attn.q_norm",
            "self_attn.k_norm",
        ] {
            weights.insert(format!("model.layers.0.{layer}.weight"), ones.clone());
        }
        for layer in [
            "self_attn.q_proj",
            "self_attn.k_proj",
            "self_attn.v_proj",
            "self_attn.o_proj",
            "mlp.gate_proj",
            "mlp.up_proj",
            "mlp.down_proj",
        ] {
            weights.insert(
                format!("model.layers.0.{layer}.weight"),
                Tensor::zeros((64, 64), DType::F32, dev)?,
            );
            if arch == "qwen2" && layer.starts_with("self_attn") && layer != "self_attn.o_proj" {
                weights.insert(
                    format!("model.layers.0.{layer}.bias"),
                    Tensor::zeros(64, DType::F32, dev)?,
                );
            }
        }
        if arch == "qwen2" {
            safetensors::save(&weights, root.join("model.safetensors"))?;
        } else {
            let head = weights.remove("lm_head.weight").unwrap();
            let mut index = serde_json::Map::new();
            for name in weights.keys() {
                index.insert(name.clone(), json!("a.safetensors"));
            }
            index.insert("lm_head.weight".into(), json!("b.safetensors"));
            fs::write(
                root.join("model.safetensors.index.json"),
                json!({"weight_map":index}).to_string(),
            )?;
            safetensors::save(&weights, root.join("a.safetensors"))?;
            head.save_safetensors("lm_head.weight", root.join("b.safetensors"))?;
        }
        let stop = Arc::new(AtomicBool::new(false));
        let mut model = LocalModel::load(root, stop.clone())?;
        for _ in 0..2 {
            assert_eq!(model.complete("task", "scene")?, "test");
        }
        stop.store(true, Ordering::Relaxed);
        assert!(model.complete("task", "scene").is_err());
        stop.store(false, Ordering::Relaxed);
        assert_eq!(model.complete("task", "scene")?, "test");
    }
    Ok(())
}

#[test]
#[ignore = "requires PROMPT_STUDIO_TEST_MODEL pointing to a local GGUF"]
fn gguf_stop_and_reuse() -> Result<()> {
    let path = std::path::PathBuf::from(std::env::var("PROMPT_STUDIO_TEST_MODEL")?);
    let mut model = LocalModel::load(&path, Default::default())?;
    let cancelled = Arc::new(AtomicBool::new(false));
    model.bind_cancellation(cancelled.clone());
    let outcome = model.stream("Answer in English.", "Describe a garden.", &mut |p| {
        if p.processed > 0 {
            cancelled.store(true, Ordering::Relaxed);
        }
    });
    assert!(outcome.unwrap_err().to_string().contains("已停止生成"));
    model.bind_cancellation(Default::default());
    let result = model.complete("Return only the word OK.", "Reply OK.")?;
    assert!(!result.trim().is_empty());
    Ok(())
}

/// 使用工作台产生的合成测试请求，检查本地权重是否能完成三个阶段。
#[test]
#[ignore = "requires PROMPT_STUDIO_TEST_MODEL and PROMPT_STUDIO_TEST_REQUEST"]
fn gguf_creative_pipeline() -> Result<()> {
    let path = std::path::PathBuf::from(std::env::var("PROMPT_STUDIO_TEST_MODEL")?);
    let request = serde_json::from_str(&std::env::var("PROMPT_STUDIO_TEST_REQUEST")?)?;
    let mut model = LocalModel::load(&path, Default::default())?;
    let result = core_engine::run(&mut model, &request, |_| {})?;
    println!("{result:?}");
    assert!(result.expanded.is_some() && !result.zh.is_empty() && !result.en.is_empty());
    Ok(())
}

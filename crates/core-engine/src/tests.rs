use super::*;

#[derive(Default)]
struct Recorder {
    calls: Vec<(String, String)>,
    replies: Vec<&'static str>,
}
impl Generator for Recorder {
    fn complete(&mut self, system: &str, input: &str) -> Result<String> {
        self.calls.push((system.into(), input.into()));
        Ok(self.replies.remove(0).into())
    }
}

fn scene() -> Request {
    Request {
        source: Source::Scene,
        profile: Profile::Seedance,
        text: "雨停了".into(),
        scene: String::new(),
        expand: true,
        expand_guidance: "扩写规则".into(),
        prompt_guidance: "成稿规则".into(),
        seconds: 8,
    }
}

#[test]
fn expand_then_optimize_then_translate() -> Result<()> {
    let mut m = Recorder {
        replies: vec![
            "雨停，窗外放晴",
            "窗外放晴，一滴雨滑过玻璃。",
            "The sky clears. A drop slides down the glass.",
        ],
        ..Default::default()
    };
    let result = run(&mut m, &scene(), |_| {})?;
    assert!(m.calls[0].0.contains("扩写规则") && !m.calls[0].0.contains("成稿规则"));
    assert!(m.calls[1].0.contains("成稿规则") && !m.calls[1].0.contains("扩写规则"));
    assert!(!m.calls[2].0.contains("扩写规则") && !m.calls[2].0.contains("成稿规则"));
    assert!(m.calls[1].1.contains(&result.expanded.unwrap()));
    assert!(m.calls[1].1.ends_with("雨停了"));
    assert!(m.calls[1].0.contains("Seedance"));
    assert!(m.calls[1].0.contains("8 秒"));
    assert_eq!(m.calls[2].1, result.zh);
    Ok(())
}

#[test]
fn direct_prompt_uses_h3_format() -> Result<()> {
    let mut m = Recorder {
        replies: vec![
            "雨停了\noverall_soundscape: 滴水\nnon_diegetic_music: N/A",
            "[Shot 1] The rain stops.\noverall_soundscape: Drips\nnon_diegetic_music: N/A",
        ],
        ..Default::default()
    };
    let result = run(
        &mut m,
        &Request {
            source: Source::Prompt,
            profile: Profile::H3,
            expand: false,
            ..scene()
        },
        |_| {},
    )?;
    assert!(result.expanded.is_none());
    assert_eq!(m.calls.len(), 2);
    assert!(m.calls[0].0.contains("MiniMax H3"));
    assert!(result
        .en
        .starts_with("integrated_multimodal_description: [Shot 1] The rain"));
    assert!(h3_format("缺少字段").is_err());
    Ok(())
}

#[test]
fn existing_prompt_is_optimized_with_scene_context() -> Result<()> {
    let mut m = Recorder {
        replies: vec![
            "雨夜，女孩在门口等候。\noverall_soundscape: 雨声\nnon_diegetic_music: N/A",
            "Rainy night, a girl waits at the door.\noverall_soundscape: Rain\nnon_diegetic_music: N/A",
        ],
        ..Default::default()
    };
    let req = Request {
        source: Source::Prompt,
        text: "女孩站在门边，镜头缓慢推进".into(),
        scene: "暴雨中，她等待晚归的哥哥".into(),
        expand: false,
        profile: Profile::H3,
        expand_guidance: "扩写规则".into(),
        prompt_guidance: "成稿规则".into(),
        seconds: 8,
    };
    run(&mut m, &req, |_| {})?;
    assert!(m.calls[0].1.contains("已有提示词"));
    assert!(m.calls[0].1.contains("剧本 / 场景"));
    assert!(m.calls[0].1.contains("等待晚归的哥哥"));
    Ok(())
}

#[test]
fn invalid_requests_never_reach_model() {
    for req in [
        Request {
            source: Source::Prompt,
            ..scene()
        },
        Request {
            text: " ".into(),
            ..scene()
        },
        Request {
            seconds: 0,
            ..scene()
        },
    ] {
        assert!(run(&mut Recorder::default(), &req, |_| {}).is_err());
    }
}

#[test]
fn h3_verifies_timeline_and_spoken_lines() -> Result<()> {
    let zh = "[Shot 1] 雨停了。[Shot 2] At 00:02.500, (S1) <d>[Chinese] 走吧。</d>";
    let en = "[Shot 1] The rain stops. [Shot 2] At 00:02.500, (S1) <d>[Chinese] 走吧。</d>";
    assert_eq!(h3_alignment(zh, 8)?, h3_alignment(en, 8)?);
    assert_ne!(
        h3_alignment(zh, 8)?,
        h3_alignment(&en.replace("走吧", "Go"), 8)?
    );
    assert!(h3_alignment(zh, 2).is_err());
    assert!(h3_alignment(&zh.replace("Shot 2", "Shot 3"), 8).is_err());
    assert!(h3_alignment(&zh.replace("</d>", ""), 8).is_err());
    Ok(())
}

#[test]
fn qwen_markers_stay_out_of_drafts() {
    assert_eq!(visible_body("<thi"), "");
    assert_eq!(visible_body("<think>hidden"), "");
    assert_eq!(visible_body("<think>hidden</think>\n正文"), "正文");
    assert_eq!(visible_body("</think>\n正文"), "正文");
    assert!(checked("<think>unfinished".into(), true).is_err());
}

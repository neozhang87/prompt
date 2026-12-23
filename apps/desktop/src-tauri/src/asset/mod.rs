//! 素材类型、预览权限、导入暂存与提交后清理。
pub(crate) mod staging;
use anyhow::{ensure, Result};
use core_domain::{Asset, Project};
use std::{
    fs,
    path::{Path, PathBuf},
};
use tauri::Manager;
use uuid::Uuid;
pub(crate) const EXTENSIONS: &[&str] = &[
    "jpg", "jpeg", "png", "webp", "gif", "bmp", "avif", "mp3", "wav", "m4a", "ogg", "flac", "aac",
    "mp4", "mov", "webm", "mkv", "avi", "m4v",
];

fn kind(file: &Path) -> Result<&'static str> {
    let ext = file.extension().and_then(|v| v.to_str()).unwrap_or("");
    ensure!(EXTENSIONS.contains(&ext), "不支持的媒体类型 {ext}");
    Ok(match ext {
        "jpg" | "jpeg" | "png" | "webp" | "gif" | "bmp" | "avif" => "图片",
        "mp3" | "wav" | "m4a" | "ogg" | "flac" | "aac" => "音频",
        _ => "视频",
    })
}

pub(crate) fn allow_media(app: &tauri::AppHandle, folder: &Path, p: &Project) -> Result<()> {
    let scope = app.asset_protocol_scope();
    for asset in &p.assets {
        scope.allow_file(folder.join("media").join(&asset.file))?;
    }
    Ok(())
}
pub(crate) fn validate(p: &Project) -> Result<()> {
    for asset in &p.assets {
        let path = Path::new(&asset.file);
        ensure!(path.file_name() == Some(path.as_os_str()), "素材路径无效");
        kind(path)?;
        if let Some(ref story_kind) = asset.story_kind {
            ensure!(matches!(story_kind.as_str(), "场景" | "道具") && kind(path)? == "图片", "故事资产用途或图片类型无效");
        }
    }
    let mut ids = std::collections::HashSet::new();
    for character in &p.characters {
        ensure!(!character.id.is_empty() && ids.insert(&character.id), "角色编号无效或重复");
        ensure!(!character.name.trim().is_empty(), "请填写角色名称");
        ensure!(
            p.assets.iter().any(|a| a.file == character.image && kind(Path::new(&a.file)).ok() == Some("图片")),
            "角色 {} 的图片不存在或已被移除", character.name
        );
        let mut appearance_ids = std::collections::HashSet::new();
        for appearance in &character.appearances {
            ensure!(!appearance.id.is_empty() && appearance_ids.insert(&appearance.id) && !appearance.name.trim().is_empty(), "角色形象名称或编号无效");
            ensure!(p.assets.iter().any(|a| a.file == appearance.image && kind(Path::new(&a.file)).ok() == Some("图片")), "角色形象 {} 的图片不存在或已被移除", appearance.name);
        }
    }
    Ok(())
}
#[cfg(test)]
mod character_tests {
    use super::*;
    #[test]
    fn old_projects_and_valid_character_images() -> Result<()> {
        let mut p: Project = serde_json::from_value(serde_json::json!({
            "id":"p","revision":1,"name":"P","zh":"","en":"",
            "assets":[{"file":"image.png","name":"image","kind":"图片","description":"","selected":false}]
        }))?;
        assert!(p.characters.is_empty());
        p.characters.push(core_domain::Character{id:"r".into(),name:"波仔".into(),description:"毛绒角色".into(),image:"image.png".into(),prompt_zh:None,prompt_en:None,appearances:vec![]});
        validate(&p)?;
        p.assets.clear();
        assert!(validate(&p).is_err());
        Ok(())
    }
}
pub(crate) fn prepare(
    media: &Path,
    p: &mut Project,
    previous: &[Asset],
    imports: Vec<PathBuf>,
) -> Result<Vec<tempfile::TempPath>> {
    fs::create_dir_all(&media)?;
    for asset in &mut p.assets {
        ensure!(
            previous.iter().any(|a| a.file == asset.file),
            "资源不属于当前项目"
        );
        ensure!(!asset.name.trim().is_empty(), "资源名称不能为空");
        asset.kind = kind(Path::new(&asset.file))?.into();
    }
    // TempPath owns new copies until the metadata commit succeeds.

    let mut copies = vec![];
    for src in imports {
        let ext = src
            .extension()
            .unwrap_or_default()
            .to_string_lossy()
            .to_lowercase();
        let file = format!("{}.{ext}", Uuid::new_v4());
        let category = kind(Path::new(&file))?;
        let mut tmp = tempfile::NamedTempFile::new_in(&media)?;
        std::io::copy(&mut fs::File::open(&src)?, &mut tmp)?;
        let path = media.join(&file);
        tmp.as_file().sync_all()?;
        tmp.persist_noclobber(&path)?;
        copies.push(tempfile::TempPath::try_from_path(&path)?);
        p.assets.push(Asset {
            story_kind: None,
            file,
            name: src
                .file_name()
                .unwrap_or_default()
                .to_string_lossy()
                .into_owned(),
            kind: category.into(),
            description: String::new(),
            selected: false,
        });
    }
    Ok(copies)
}
pub(crate) fn cleanup(media: &Path, previous: Vec<Asset>, p: &Project) {
    for a in previous {
        let path = Path::new(&a.file);
        if !p.assets.iter().any(|item| item.file == a.file)
            && path.file_name() == Some(path.as_os_str())
            && kind(path).is_ok()
            && Uuid::parse_str(path.file_stem().and_then(|v| v.to_str()).unwrap_or("")).is_ok()
        {
            let _ = fs::remove_file(media.join(path));
        }
    }
}



//! 串联打开、保存与素材生命周期。
use super::{
    catalog::{dir, remember, root},
    repository, Located,
};
use crate::asset::{self, allow_media};
use anyhow::{ensure, Context, Result};
use core_domain::Project;
use std::{fs, path::PathBuf, sync::Mutex};
use uuid::Uuid;
/// 同一进程内串行打开与写入，避免打开项目时读到尚未提交的素材或索引。
static WRITE: Mutex<()> = Mutex::new(());
pub fn generation_context(
    app: &tauri::AppHandle,
    id: &str,
    section_id: &str,
    revision: Option<u32>,
) -> Result<Project> {
    repository::generation_context(&dir(app, id)?, id, section_id, revision)
}
pub(super) fn open_at(
    app: &tauri::AppHandle,
    id: Option<String>,
    picked: Option<PathBuf>,
) -> Result<Located> {
    let _guard = WRITE.lock().map_err(|_| anyhow::anyhow!("项目存储忙"))?;
    let folder = match &id {
        Some(id) => dir(app, id)?,
        None => picked.context("未选择项目目录")?,
    };
    let p = repository::load(&folder)?;
    if let Some(id) = id {
        ensure!(p.id == id, "项目编号不一致");
    } else {
        let old = dir(app, &p.id)?;
        if old.join("project.json").try_exists()? {
            ensure!(
                old.canonicalize()? == folder.canonicalize()?,
                "相同编号的项目已存在于 {}",
                old.display()
            );
        }
        remember(app, &p.id, &folder)?;
    }
    allow_media(app, &folder, &p)?;
    Ok((folder, p))
}

pub(super) fn save(
    app: &tauri::AppHandle,
    mut p: Project,
    imports: Vec<PathBuf>,
    parent: Option<PathBuf>,
    character_image: Option<String>,
    appearance_id: Option<String>,
) -> Result<Located> {
    let _guard = WRITE.lock().map_err(|_| anyhow::anyhow!("项目存储忙"))?;
    p.name = p.name.trim().to_owned();
    ensure!(!p.name.is_empty(), "请输入项目名称");
    let creating = p.id.is_empty();
    if creating {
        p.id = Uuid::new_v4().to_string();
        ensure!(p.assets.is_empty() && p.revision == 0, "新项目数据无效");
    }
    let folder = if creating {
        let base = parent.unwrap_or(root(app)?);
        ensure!(base.is_absolute() && base.is_dir(), "请选择有效的保存位置");
        ensure!(
            !p.name.ends_with('.')
                && !p
                    .name
                    .chars()
                    .any(|c| c.is_control() || r#"<>:"/\|?*"#.contains(c)),
            "项目名不能以点结尾或包含文件夹禁用字符"
        );
        let folder = base.join(&p.name);
        fs::create_dir(&folder)
            .with_context(|| format!("无法创建 {}，请确认目录未被占用且可写", folder.display()))?;
        folder
    } else {
        dir(app, &p.id)?
    };
    let _lock = write_lock(&folder)?;
    let old = if creating {
        None
    } else {
        Some(repository::snapshot(&folder)?)
    };
    let previous = if let Some(ref snapshot) = old {
        let before = &snapshot.project;
        ensure!(
            before.id == p.id && before.revision == p.revision,
            "项目已被修改，请重新打开工作台"
        );
        before.assets.clone()
    } else {
        vec![]
    };
    let media = folder.join("media");
    let importing = !imports.is_empty();
    for character in &p.characters {
        if !old.as_ref().is_some_and(|s| s.project.characters.iter().any(|c| c.id == character.id)) {
            ensure!(!character.description.trim().is_empty(), "请填写角色描述");
        }
    }
    let first_import = p.assets.len();
    let copies = asset::prepare(&media, &mut p, &previous, imports)?;
    if let Some(id) = character_image {
        ensure!(p.assets.len() == first_import + 1, "请选择一张角色图片");
        let image = &p.assets[first_import];
        ensure!(image.kind == "图片", "角色图必须是图片");
        let character = p.characters.iter_mut().find(|c| c.id == id).context("角色不存在")?;
        if let Some(appearance_id) = appearance_id {
            let appearance = character.appearances.iter_mut().find(|a| a.id == appearance_id).context("角色形象不存在")?;
            appearance.image = image.file.clone();
            character.image = character.appearances[0].image.clone();
        } else {
            character.image = image.file.clone();
            if let Some(first) = character.appearances.first_mut() { first.image = image.file.clone(); }
        }
    }
    asset::validate(&p)?;
    p.revision = p.revision.checked_add(1).context("项目版本已达上限")?;
    // 项目提交成功后才保留导入文件并清理旧素材，提交失败时旧项目仍需引用它们。
    repository::commit(&folder, old.as_ref(), &p)?;
    for mut path in copies {
        path.disable_cleanup(true);
    }
    asset::cleanup(&media, previous, &p);
    if creating {
        remember(app, &p.id, &folder).with_context(|| {
            format!("项目已保存到 {}，请通过打开项目重新载入", folder.display())
        })?;
    }
    if importing {
        allow_media(app, &folder, &p)?;
    }
    Ok((folder, p))
}

fn write_lock(folder: &std::path::Path) -> Result<fs::File> {
    // 跨进程串行检查 revision 和提交。进程退出时系统释放锁。
    let lock = fs::OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(folder.join(".prompt-studio.lock"))?;
    lock.try_lock()
        .context("另一个窗口正在保存此项目，请稍后重试")?;
    Ok(lock)
}

pub(super) fn save_section(
    app: &tauri::AppHandle,
    id: &str,
    revision: u32,
    section: &core_domain::Section,
) -> Result<Option<u32>> {
    let _guard = WRITE.lock().map_err(|_| anyhow::anyhow!("项目存储忙"))?;
    let folder = dir(app, id)?;
    let _lock = write_lock(&folder)?;
    repository::save_section(&folder, id, revision, section)
}

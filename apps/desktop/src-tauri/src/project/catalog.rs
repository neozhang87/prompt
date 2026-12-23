//! 维护项目编号与本机路径的映射。首页使用摘要投影，保留完整列表接口。
use super::{repository, summary, Listing};
use anyhow::{ensure, Context, Result};
use core_domain::ProjectSummary;
use std::{
    fs,
    path::{Path, PathBuf},
};
use tauri::Manager;
use uuid::Uuid;
pub(super) fn root(app: &tauri::AppHandle) -> Result<PathBuf> {
    Ok(app.path().app_local_data_dir()?.join("projects"))
}
fn location(app: &tauri::AppHandle, id: &str) -> Result<PathBuf> {
    ensure!(Uuid::parse_str(id)?.to_string() == id, "项目编号无效");
    Ok(app
        .path()
        .app_local_data_dir()?
        .join("locations")
        .join(format!("{id}.json")))
}
pub(super) fn dir(app: &tauri::AppHandle, id: &str) -> Result<PathBuf> {
    let pointer = location(app, id)?;
    if pointer.try_exists()? {
        return Ok(serde_json::from_slice(&fs::read(pointer)?)?);
    }
    Ok(root(app)?.join(id))
}
pub(super) fn remember(app: &tauri::AppHandle, id: &str, folder: &Path) -> Result<()> {
    let pointer = location(app, id)?;
    let parent = pointer.parent().context("项目索引目录无效")?;
    fs::create_dir_all(parent)?;
    let mut tmp = tempfile::NamedTempFile::new_in(parent)?;
    serde_json::to_writer(&mut tmp, folder)?;
    tmp.persist(pointer)?;
    Ok(())
}
pub(super) fn list(app: &tauri::AppHandle) -> Result<Listing> {
    collect(app, repository::load, |p| (&p.id, &p.name))
}

pub(super) fn summaries(app: &tauri::AppHandle) -> Result<Listing<ProjectSummary>> {
    collect(app, summary::load, |p| (&p.id, &p.name))
}

fn collect<T>(
    app: &tauri::AppHandle,
    load: fn(&Path) -> Result<T>,
    identity: fn(&T) -> (&str, &str),
) -> Result<Listing<T>> {
    let base = root(app)?;
    fs::create_dir_all(&base)?;
    let mut ids = std::collections::BTreeSet::new();
    for entry in fs::read_dir(&base)? {
        let entry = entry?;
        if entry.path().is_dir() {
            ids.insert(entry.file_name().to_string_lossy().into_owned());
        }
    }
    let index = app.path().app_local_data_dir()?.join("locations");
    fs::create_dir_all(&index)?;
    for entry in fs::read_dir(index)? {
        let path = entry?.path();
        if path.extension().is_some_and(|ext| ext == "json") {
            if let Some(id) = path.file_stem() {
                ids.insert(id.to_string_lossy().into_owned());
            }
        }
    }
    let mut items = Vec::new();
    for id in ids {
        if let Ok(path) = dir(app, &id) {
            if let Ok(p) = load(&path) {
                if identity(&p).0 == id {
                    items.push((path, p));
                }
            }
        }
    }
    items.sort_by(|a, b| identity(&a.1).1.cmp(identity(&b.1).1));
    Ok((base, items))
}

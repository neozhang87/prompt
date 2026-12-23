//! 仅读取 project.json。旧版内嵌的正文与新版链接使用同一个计数器。
use super::repository::{is_legacy, read_index, read_lock};
use anyhow::{ensure, Result};
use core_domain::ProjectSummary;
use serde::{de::IgnoredAny, Deserialize};
use std::path::Path;
use uuid::Uuid;

#[derive(Deserialize)]
struct Header {
    id: String,
    name: String,
    assets: Vec<IgnoredAny>,
    #[serde(default)]
    acts: Vec<Group>,
    #[serde(default)]
    sections: Vec<IgnoredAny>,
}
#[derive(Deserialize)]
struct Group {
    sections: Vec<IgnoredAny>,
    #[serde(default)]
    children: Vec<Group>,
}
#[derive(Deserialize)]
struct ManifestHeader {
    project: Header,
    tree: Vec<Group>,
    #[serde(default)]
    root_sections: Vec<IgnoredAny>,
}

fn count(groups: &[Group]) -> (usize, usize) {
    let mut categories = groups.len();
    let mut sections = 0;
    for group in groups {
        let (nested, files) = count(&group.children);
        categories += nested;
        sections += files + group.sections.len();
    }
    (categories, sections)
}

pub(super) fn load(folder: &Path) -> Result<ProjectSummary> {
    let _lock = read_lock(folder)?;
    let raw = read_index(folder)?;
    let (header, root_sections) = if is_legacy(&raw)? {
        let header: Header = serde_json::from_slice(&raw)?;
        let roots = header.sections.len();
        (header, roots)
    } else {
        let ManifestHeader { mut project, tree, root_sections } = serde_json::from_slice(&raw)?;
        ensure!(project.acts.is_empty(), "索引含有冲突的内嵌章节");
        let roots = root_sections.len();
        project.acts = tree;
        (project, roots)
    };
    ensure!(
        Uuid::parse_str(&header.id)?.to_string() == header.id,
        "项目编号无效"
    );
    let (categories, sections) = count(&header.acts);
    // 与前端 initialize 为无章节的旧项目补齐首章、首节保持一致。
    Ok(ProjectSummary {
        id: header.id,
        name: header.name,
        asset_count: header.assets.len().try_into()?,
        category_count: categories.max(1).try_into()?,
        section_count: (sections + root_sections).max(1).try_into()?,
    })
}

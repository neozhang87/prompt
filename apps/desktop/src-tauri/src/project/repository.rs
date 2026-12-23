//! project.json 是提交点。旧索引引用的内容在替换成功后才可清理。
use crate::{
    asset,
    document::{markdown::Documents, Branch, Files, Pending},
};
use anyhow::{ensure, Context, Result};
use core_domain::Project;
use serde::{Deserialize, Serialize};
use std::{fs, path::Path};
use uuid::Uuid;

#[derive(Serialize, Deserialize)]
struct Manifest {
    #[serde(rename = "formatVersion")]
    version: u32,
    project: Project,
    tree: Vec<Branch>,
    // 兼容旧 v2 项目：缺少该字段时按空根小节处理。
    #[serde(default)]
    root_sections: Vec<crate::document::Link>,
}
pub(super) struct Snapshot {
    pub project: Project,
    pub legacy: bool,
    pub raw: Vec<u8>,
    files: Files,
}
pub(super) fn read_index(folder: &Path) -> Result<Vec<u8>> {
    let file = folder.join("project.json");
    fs::read(&file).with_context(|| format!("无法打开 {}", file.display()))
}

// 只识别缺少版本字段的旧项目和显式标记的 v2。跳过其余字段，不构造整棵 JSON 值树。
pub(super) fn is_legacy(raw: &[u8]) -> Result<bool> {
    fn present<'de, D: serde::Deserializer<'de>>(
        de: D,
    ) -> std::result::Result<Option<u32>, D::Error> {
        u32::deserialize(de).map(Some)
    }
    #[derive(Deserialize)]
    struct Probe {
        #[serde(default, rename = "formatVersion", deserialize_with = "present")]
        version: Option<u32>,
    }
    match serde_json::from_slice::<Probe>(raw)?.version {
        None => Ok(true),
        Some(2) => Ok(false),
        _ => anyhow::bail!("不支持此项目格式，请升级工作台"),
    }
}

fn decode(raw: &[u8]) -> Result<(Project, Option<Vec<Branch>>, Option<Vec<crate::document::Link>>)> {
    let (mut project, tree, root) = if is_legacy(raw)? {
        (serde_json::from_slice::<Project>(raw)?, None, None)
    } else {
        let Manifest { project, tree, root_sections, .. } = serde_json::from_slice(raw)?;
        ensure!(project.acts.is_empty(), "索引含有冲突的内嵌章节");
        ensure!(project.sections.is_empty(), "索引含有冲突的内嵌小节");
        (project, Some(tree), Some(root_sections))
    };
    ensure!(
        Uuid::parse_str(&project.id)?.to_string() == project.id,
        "项目编号无效"
    );
    // v2 格式的正文都放在外部存储，索引里不应残留内嵌小节。
    if tree.is_some() {
        project.sections.clear();
    }
    asset::validate(&project)?;
    Ok((project, tree, root))
}

pub(super) fn snapshot(folder: &Path) -> Result<Snapshot> {
    let raw = read_index(folder)?;
    let (mut project, tree, root) = decode(&raw)?;
    let legacy = tree.is_none();
    let mut files = Files::default();
    if let Some(tree) = tree {
        project.acts = files.read(folder, tree)?;
        project.sections = files.read_root(folder, root.unwrap_or_default())?;
    }
    Ok(Snapshot {
        project,
        legacy,
        raw,
        files,
    })
}

pub(super) fn read_lock(folder: &Path) -> Result<Option<fs::File>> {
    let lock = folder.join(".prompt-studio.lock");
    if !lock.try_exists()? {
        return Ok(None);
    }
    let file = fs::File::open(lock)?;
    file.lock_shared()?;
    Ok(Some(file))
}

pub(super) fn load(folder: &Path) -> Result<Project> {
    let _guard = read_lock(folder)?;
    Ok(snapshot(folder)?.project)
}

pub(super) fn generation_context(
    folder: &Path,
    id: &str,
    section_id: &str,
    revision: Option<u32>,
) -> Result<Project> {
    let _guard = read_lock(folder)?;
    let (mut project, tree, root) = decode(&read_index(folder)?)?;
    ensure!(project.id == id, "项目编号不一致");
    ensure!(
        Some(project.revision) == revision,
        "项目已被修改，请刷新后再生成"
    );
    if let Some(tree) = tree {
        let root = root.unwrap_or_default();
        let section = crate::document::read_section(folder, &tree, &root, section_id)?;
        apply_references(&mut project, section.references.as_deref());
    } else {
        select_legacy_context(&mut project, section_id)?;
    }
    project.acts.clear();
    project.sections.clear();
    Ok(project)
}

fn apply_references(project: &mut Project, files: Option<&[String]>) {
    if let Some(files) = files {
        for asset in &mut project.assets {
            asset.selected = files.contains(&asset.file);
        }
    }
}

fn select_legacy_context(project: &mut Project, id: &str) -> Result<()> {
    fn find(acts: &[core_domain::Act], id: &str) -> Option<Option<Vec<String>>> {
        acts.iter().find_map(|a| {
            a.sections
                .iter()
                .find(|s| s.id == id)
                .map(|s| s.references.clone())
                .or_else(|| find(&a.children, id))
        })
    }
    if project.acts.is_empty() {
        return Ok(());
    }
    let files = find(&project.acts, id).context("找不到发起生成的小节，请刷新项目")?;
    apply_references(project, files.as_deref());
    Ok(())
}

pub(super) fn commit(folder: &Path, old: Option<&Snapshot>, p: &Project) -> Result<()> {
    let mut previous = Documents::default();
    if let Some(old) = old {
        super::migration::backup(folder, old)?;
        previous.collect_story(&old.project)?;
        previous.collect(Path::new(""), &old.project.acts)?;
        previous.collect_root(Path::new(""), &old.project.sections)?;
    }
    let mut docs = Documents::default();
    docs.collect_story(p)?;
    docs.collect(Path::new(""), &p.acts)?;
    docs.collect_root(Path::new(""), &p.sections)?;
    fs::create_dir_all(folder.join("docs"))?;
    fs::create_dir_all(folder.join(".studio/sections"))?;
    let empty = Files::default();
    let files = old.map_or(&empty, |s| &s.files);
    let mut pending = Pending::default();
    let tree = pending.stage(folder, &p.acts, files)?;
    let root_sections = pending.stage_root(folder, &p.sections, files)?;
    let mut project = p.clone();
    project.acts.clear();
    project.sections.clear();
    let manifest = Manifest {
        version: 2,
        project,
        tree,
        root_sections,
    };
    docs.write_changes(folder, &previous)
        .context("无法同步 docs 目录中的分类和小节文件")?;
    publish(folder, old.map(|s| s.raw.as_slice()), &manifest)?;
    pending.finish(folder, files);
    docs.cleanup(&folder.join("docs"), &previous);
    Ok(())
}

fn publish(folder: &Path, old: Option<&[u8]>, manifest: &Manifest) -> Result<()> {
    let mut tmp = tempfile::NamedTempFile::new_in(folder)?;
    serde_json::to_writer_pretty(&mut tmp, &manifest)?;
    tmp.as_file().sync_all()?;
    let index = folder.join("project.json");
    if let Some(old) = old {
        ensure!(fs::read(&index)? == old, "项目索引已被外部修改，请重新打开");
        tmp.persist(index)?;
    } else {
        tmp.persist_noclobber(index)?;
    }
    Ok(())
}

// None 仅表示旧格式尚未迁移。冲突和读写错误都必须返回调用方。
pub(super) fn save_section(
    folder: &Path,
    id: &str,
    revision: u32,
    section: &core_domain::Section,
) -> Result<Option<u32>> {
    let raw = read_index(folder)?;
    let (mut project, tree, root) = decode(&raw)?;
    ensure!(
        project.id == id && project.revision == revision,
        "项目已被修改，请重新打开工作台"
    );
    let Some(mut tree) = tree else {
        return Ok(None);
    };
    let mut root = root.unwrap_or_default();
    project.revision = revision.checked_add(1).context("项目版本已达上限")?;
    let next = project.revision;
    let mut pending = Pending::default();
    let old = pending.replace(folder, &mut tree, &mut root, section)?;
    publish(
        folder,
        Some(&raw),
        &Manifest {
            version: 2,
            project,
            tree,
            root_sections: root,
        },
    )?;
    pending.finish(folder, &old);
    Ok(Some(next))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn migrate_and_edit() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let root = dir.path();
        let item = |id: &str| json!({"id":id,"name":id,"scene":"原文","prompt":"","source":"scene","expand":false,"seconds":"8","profile":"h3"});
        let v1 = json!({"id":Uuid::new_v4().to_string(),"name":"旧项目","zh":"描述","en":"","revision":7,"active":"a",
 "assets":[{"file":"pic.png","name":"图片","description":"","selected":false,"kind":"图片"}],
 "acts":[{"id":"chapter","name":"章","sections":[item("a"),item("b")]}]});
        let index = root.join("project.json");
        fs::write(&index, serde_json::to_vec(&v1)?)?;
        let before = snapshot(root)?;
        assert_eq!(
            save_section(
                root,
                &before.project.id,
                7,
                &before.project.acts[0].sections[0]
            )?,
            None
        );
        assert!(!root.join(".studio").exists());
        let mut p = before.project.clone();
        p.revision += 1;
        assert!(commit(root, Some(&before), &p).is_err());
        assert_eq!(fs::read(&index)?, before.raw);
        fs::create_dir(root.join("media"))?;
        fs::write(root.join("media/pic.png"), b"sample")?;
        commit(root, Some(&before), &p)?;
        let backup = fs::read_dir(root.join(".studio/backups"))?
            .next()
            .unwrap()?
            .path();
        assert_eq!(fs::read(backup.join("project.json"))?, before.raw);
        assert_eq!(fs::read(backup.join("media/pic.png"))?, b"sample");
        assert_eq!(load(&backup)?.revision, 7);
        let current = snapshot(root)?;
        assert_eq!(
            serde_json::to_value(&current.project)?,
            serde_json::to_value(&p)?
        );
        p.acts[0].sections[0].scene = "新场景".into();
        p.revision += 1;
        commit(root, Some(&current), &p)?;
        let latest = snapshot(root)?;
        let links = |s: &Snapshot| {
            serde_json::from_slice::<serde_json::Value>(&s.raw).unwrap()["tree"][0]["sections"]
                .clone()
        };
        assert_eq!(links(&current)[1], links(&latest)[1]);
        assert_ne!(links(&current)[0], links(&latest)[0]);
        assert!(commit(root, Some(&current), &current.project).is_err());
        assert_eq!(load(root)?.acts[0].sections[0].scene, "新场景");
        assert_eq!(fs::read_dir(root.join(".studio/sections"))?.count(), 2);
        Ok(())
    }
    #[test]
    fn nested_section_references_override_global_selection() -> Result<()> {
        let mut p:Project=serde_json::from_value(json!({
      "id":Uuid::new_v4().to_string(),"name":"project","revision":3,"zh":"","en":"",
      "assets":[{"file":"x.png","selected":true,"kind":"图片","description":"x","name":"x"}],
      "acts":[{"id":"root","name":"root","sections":[],"children":[{"id":"child","name":"child",
      "sections":[{"id":"s","name":"section","scene":"text","prompt":"","source":"scene","profile":"h3",
      "expand":false,"seconds":"8","references":[]}]}]}]
    })).unwrap();
        let dir = tempfile::tempdir()?;
        let root = dir.path();
        fs::write(root.join("project.json"), serde_json::to_vec(&p)?)?;
        let old = snapshot(root)?;
        let before = super::super::summary::load(root)?;
        assert_eq!(
            (
                before.category_count,
                before.section_count,
                before.asset_count
            ),
            (2, 1, 1)
        );
        assert!(!generation_context(root, &p.id, "s", Some(3))?.assets[0].selected);
        fs::create_dir(root.join("media"))?;
        fs::write(root.join("media/x.png"), b"media")?;
        p.revision += 1;
        commit(root, Some(&old), &p)?;
        assert_eq!(super::super::summary::load(root)?, before);
        assert!(generation_context(root, &p.id, "s", Some(3)).is_err());
        assert!(generation_context(root, &p.id, "gone", Some(4)).is_err());
        let context = generation_context(root, &p.id, "s", Some(4))?;
        assert!(!context.assets[0].selected);
        assert!(context.acts.is_empty());
        Ok(())
    }

    #[test]
    fn listing_and_generation_skip_unrelated_files() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let root = dir.path();
        let id = Uuid::new_v4().to_string();
        let blob = Uuid::new_v4().to_string();
        let mut links = vec![json!({"id":"active","blob":blob})];
        for n in 1..1000 {
            links.push(json!({"id":n.to_string(),"blob":Uuid::new_v4().to_string()}));
        }
        let manifest = json!({"formatVersion":2,
            "project":{"id":id,"name":"demo","revision":1,"zh":"private","en":"","assets":[]},
            "tree":[{"id":"a","name":"group","sections":links,"children":[]}]});
        fs::write(root.join("project.json"), serde_json::to_vec(&manifest)?)?;
        let summary = super::super::summary::load(root)?;
        assert_eq!(summary.section_count, 1000);
        assert!(!serde_json::to_string(&summary)?.contains("private"));
        assert!(generation_context(root, &id, "active", Some(1)).is_err());
        let files = root.join(".studio/sections");
        fs::create_dir_all(&files)?;
        let section = json!({"id":"active","name":"test","scene":"text","prompt":"","source":"scene","profile":"h3","expand":false,"seconds":"8"});
        fs::write(
            files.join(format!("{blob}.json")),
            serde_json::to_vec(&section)?,
        )?;
        assert_eq!(
            generation_context(root, &id, "active", Some(1))?.zh,
            "private"
        );
        let mut item: core_domain::Section = serde_json::from_value(section)?;
        item.scene = "changed".into();
        assert_eq!(save_section(root, &id, 1, &item)?, Some(2));
        let (_, tree, root_links) = decode(&read_index(root)?)?;
        assert_eq!(
            crate::document::read_section(root, &tree.unwrap(), root_links.as_deref().unwrap_or(&[]), "active")?.scene,
            "changed"
        );
        assert_eq!(super::super::summary::load(root)?.section_count, 1000);
        assert!(load(root).is_err());
        Ok(())
    }

    #[test]
    fn incremental_save_preserves_external_text_and_rejects_stale_revision() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let root = dir.path();
        let p: Project = serde_json::from_value(json!({
          "id":Uuid::new_v4().to_string(),"name":"p","revision":3,"zh":"","en":"","assets":[],
          "acts":[{"id":"a","name":"A","sections":[],"children":[{"id":"b","name":"B","sections":[
          {"id":"s","name":"S","scene":"old","prompt":"","source":"scene","expand":false,"seconds":"8","profile":"h3"}
          ]}]}]
        }))?;
        commit(root, None, &p)?;
        let md = root.join("docs/A--a/B--b/S--s.md");
        let index = root.join(".prompt-studio-docs-index.json");
        let paths = fs::read(&index)?;
        fs::write(&md, "external")?;
        let mut item = p.acts[0].children[0].sections[0].clone();
        item.scene = "new".into();
        assert_eq!(save_section(root, &p.id, 3, &item)?, Some(4));
        assert!(fs::read_to_string(&md)?.contains("new"));
        assert!(fs::read_dir(md.parent().unwrap())?
            .flatten()
            .any(|e| fs::read_to_string(e.path()).is_ok_and(|s| s == "external")));
        assert_eq!(fs::read(index)?, paths);
        assert!(save_section(root, &p.id, 3, &item).is_err());
        item.name = "renamed".into();
        assert!(save_section(root, &p.id, 4, &item).is_err());
        assert_eq!(load(root)?.revision, 4);
        assert_eq!(fs::read_dir(root.join(".studio/sections"))?.count(), 1);
        Ok(())
    }

    #[test]
    fn root_sections_roundtrip_and_incremental_save() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let root = dir.path();
        let p: Project = serde_json::from_value(json!({
          "id":Uuid::new_v4().to_string(),"name":"p","revision":1,"zh":"","en":"","assets":[],
          "acts":[{"id":"a","name":"A","sections":[
            {"id":"act-s","name":"章内文件","scene":"原文","prompt":"","source":"scene","expand":false,"seconds":"8","profile":"h3"}
          ],"children":[]}],
          "sections":[
            {"id":"root-s","name":"根文件","scene":"原文","prompt":"","source":"scene","expand":false,"seconds":"8","profile":"h3"}
          ]
        }))?;
        commit(root, None, &p)?;
        // 根小节写入外部存储，索引里不内嵌正文。
        let raw = read_index(root)?;
        let (indexed, _, root_links) = decode(&raw)?;
        assert!(indexed.sections.is_empty());
        assert_eq!(root_links.as_ref().unwrap().len(), 1);
        let loaded = load(root)?;
        assert_eq!(loaded.sections.len(), 1);
        assert_eq!(loaded.sections[0].name, "根文件");
        // Markdown 副本落在 docs 根目录（文件名后缀取 id 的字母数字前 8 位）。
        assert!(root.join("docs/根文件--roots.md").is_file());
        // 摘要计入根小节。
        assert_eq!(super::super::summary::load(root)?.section_count, 2);
        // 增量保存能定位根小节并推进版本。
        let mut item = loaded.sections[0].clone();
        item.scene = "改后".into();
        assert_eq!(save_section(root, &p.id, 1, &item)?, Some(2));
        assert_eq!(load(root)?.sections[0].scene, "改后");
        // 生成上下文清除根小节正文。
        let context = generation_context(root, &p.id, "root-s", Some(2))?;
        assert!(context.sections.is_empty());
        assert!(context.acts.is_empty());
        Ok(())
    }
}

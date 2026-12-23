//! 维护可读的 Markdown 副本及清单，保留外部改动。
use anyhow::{ensure, Context, Result};
use std::{
    collections::BTreeMap,
    fs,
    path::{Path, PathBuf},
};
use uuid::Uuid;
pub(crate) fn doc_component(name: &str, id: &str) -> String {
    let mut clean: String = name
        .trim()
        .chars()
        .map(|c| {
            if c.is_control() || r#"<>:\"/\\|?*"#.contains(c) {
                '_'
            } else {
                c
            }
        })
        .collect();
    clean = clean
        .trim_matches(|c: char| c == '.' || c.is_whitespace())
        .to_owned();
    if clean.is_empty()
        || matches!(
            clean.to_ascii_uppercase().as_str(),
            "CON" | "PRN" | "AUX" | "NUL" | "COM1" | "LPT1"
        )
    {
        clean = "未命名".into();
    }
    let suffix: String = id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .take(8)
        .collect();
    format!("{clean}--{suffix}")
}

// 根据两次项目快照计算差异。清理范围只取自上一次成功保存的项目。
#[derive(Default)]
pub(crate) struct Documents {
    files: BTreeMap<PathBuf, String>,
    folders: Vec<PathBuf>,
}

impl Documents {
    pub(crate) fn collect_story(&mut self, project: &core_domain::Project) -> Result<()> {
        let overview = project.overview.as_deref().unwrap_or_default();
        let scene = project.scene.as_deref().unwrap_or_default();
        if !overview.is_empty() || !scene.is_empty() {
            let text = format!("# {}\n\n## 章节概要\n\n{}\n\n## 剧本 / 场景\n\n{}\n", project.name, overview, scene);
            ensure!(self.files.insert(PathBuf::from("_story.md"), text).is_none(), "文档路径重复");
        }
        Ok(())
    }

    pub(crate) fn collect(&mut self, parent: &Path, acts: &[core_domain::Act]) -> Result<()> {
        for category in acts {
            let folder = parent.join(doc_component(&category.name, &category.id));
            self.folders.push(folder.clone());
            let overview = category.overview.as_deref().unwrap_or_default();
            let scene = category.scene.as_deref().unwrap_or_default();
            if !overview.is_empty() || !scene.is_empty() {
                let text = format!("# {}\n\n## 章节概要\n\n{}\n\n## 剧本 / 场景\n\n{}\n", category.name, overview, scene);
                ensure!(self.files.insert(folder.join("_category.md"), text).is_none(), "文档路径重复");
            }
            for section in &category.sections {
                self.add_section(&folder, section)?;
            }
            self.collect(&folder, &category.children)?;
        }
        Ok(())
    }

    // 根级小节的 Markdown 副本直接放在 docs 根目录。
    pub(crate) fn collect_root(&mut self, parent: &Path, sections: &[core_domain::Section]) -> Result<()> {
        for section in sections {
            self.add_section(parent, section)?;
        }
        Ok(())
    }

    pub(super) fn add_section(
        &mut self,
        folder: &Path,
        section: &core_domain::Section,
    ) -> Result<()> {
        let file = format!("{}.md", doc_component(&section.name, &section.id));
        let overview = section.overview.as_deref().filter(|text| !text.is_empty())
            .map(|text| format!("## 章节概要\n\n{text}\n\n")).unwrap_or_default();
        let text = format!(
            "# {}\n\n{}## 剧本 / 场景\n\n{}\n\n## 已有提示词\n\n{}\n",
            section.name, overview, section.scene, section.prompt
        );
        ensure!(
            self.files.insert(folder.join(file), text).is_none(),
            "文档路径重复"
        );
        Ok(())
    }

    fn index(&self) -> Vec<String> {
        let mut paths: Vec<_> = self
            .folders
            .iter()
            .map(|dir| format!("@dir:{}", dir.to_string_lossy().replace('\\', "/")))
            .chain(
                self.files
                    .keys()
                    .map(|file| file.to_string_lossy().replace('\\', "/")),
            )
            .collect();
        paths.sort();
        paths
    }

    pub(crate) fn write_changes(&self, folder: &Path, old: &Self) -> Result<()> {
        self.write_files(folder, old)?;
        let index = folder.join(".prompt-studio-docs-index.json");
        let paths = self.index();
        if !index.is_file() || paths != old.index() {
            atomic_write(&index, &serde_json::to_vec_pretty(&paths)?)?;
        }
        Ok(())
    }

    pub(crate) fn write_files(&self, folder: &Path, old: &Self) -> Result<()> {
        let docs = folder.join("docs");
        for dir in &self.folders {
            fs::create_dir_all(docs.join(dir))?;
        }
        for (relative, text) in &self.files {
            let previous = old.files.get(relative);
            let path = docs.join(relative);
            if previous == Some(text) && path.is_file() {
                continue;
            }
            if path.try_exists()? {
                let disk = fs::read(&path)?;
                if disk == text.as_bytes() {
                    continue;
                }
                // 同一文档在外部被改过时，先完整保留该版本，再更新工作台副本。
                if previous.map(String::as_bytes) != Some(disk.as_slice()) {
                    let backup = path.with_extension(format!("external-{}.md", Uuid::new_v4()));
                    let mut copy = fs::File::create_new(backup)?;
                    std::io::Write::write_all(&mut copy, &disk)?;
                    copy.sync_all()?;
                }
            }
            atomic_write(&path, text.as_bytes())?;
        }
        Ok(())
    }

    pub(crate) fn cleanup(&self, docs: &Path, old: &Self) {
        // Windows 上仅大小写变化可能仍指向同一文件。保留外部修改及非空目录。
        let retained: std::collections::HashSet<_> = self
            .files
            .keys()
            .chain(&self.folders)
            .map(|p| p.to_string_lossy().to_lowercase())
            .collect();
        for (relative, text) in &old.files {
            if retained.contains(&relative.to_string_lossy().to_lowercase()) {
                continue;
            }
            let path = docs.join(relative);
            if fs::read(&path).is_ok_and(|bytes| bytes == text.as_bytes()) {
                let _ = fs::remove_file(path);
            }
        }
        for relative in old.folders.iter().rev() {
            if !retained.contains(&relative.to_string_lossy().to_lowercase()) {
                let _ = fs::remove_dir(docs.join(relative));
            }
        }
    }
}

pub(crate) fn atomic_write(path: &Path, data: &[u8]) -> Result<()> {
    let mut tmp = tempfile::NamedTempFile::new_in(path.parent().context("文档路径无效")?)?;
    std::io::Write::write_all(&mut tmp, data)?;
    tmp.as_file().sync_all()?;
    tmp.persist(path)?;
    Ok(())
}

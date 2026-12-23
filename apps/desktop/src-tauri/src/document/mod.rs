//! 小节内容按版本单独保存。文件名由宿主生成，与显示名称和分类路径无关。
pub(crate) mod markdown;
use anyhow::{ensure, Context, Result};
use core_domain::{Act, Section};
use serde::{Deserialize, Serialize};
use std::{
    collections::{HashMap, HashSet},
    fs,
    io::Write,
    path::{Path, PathBuf},
};
use uuid::Uuid;

#[derive(Serialize, Deserialize)]
pub(crate) struct Branch {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    node_kind: Option<String>,
    id: String,
    name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    overview: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    scene: Option<String>,
    sections: Vec<Link>,
    children: Vec<Branch>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    entry_order: Option<Vec<String>>,
}
#[derive(Serialize, Deserialize)]
pub(crate) struct Link {
    id: String,
    blob: String,
}

#[derive(Default)]
pub(crate) struct Files {
    categories: HashSet<String>,
    sections: HashMap<String, (String, Vec<u8>)>,
}

fn path(folder: &Path, blob: &str) -> Result<PathBuf> {
    ensure!(
        Uuid::parse_str(blob)?.to_string() == blob,
        "小节存储编号无效"
    );
    Ok(folder.join(".studio/sections").join(format!("{blob}.json")))
}

impl Link {
    fn read(&self, folder: &Path) -> Result<Section> {
        let file = path(folder, &self.blob)?;
        let section: Section = serde_json::from_slice(
            &fs::read(&file).with_context(|| format!("无法读取小节 {}", file.display()))?,
        )
        .with_context(|| format!("小节数据损坏 {}", file.display()))?;
        ensure!(section.id == self.id, "小节编号与索引不符");
        Ok(section)
    }
}

fn locate_link<'a>(links: &'a [Link], id: &str, found: &mut Option<&'a Link>) -> Result<()> {
    for link in links {
        if link.id == id {
            ensure!(found.replace(link).is_none(), "小节编号重复");
        }
    }
    Ok(())
}

fn locate_branch<'a>(tree: &'a [Branch], id: &str, found: &mut Option<&'a Link>) -> Result<()> {
    for branch in tree {
        locate_link(&branch.sections, id, found)?;
        locate_branch(&branch.children, id, found)?;
    }
    Ok(())
}

pub(crate) fn read_section(
    folder: &Path,
    tree: &[Branch],
    root: &[Link],
    id: &str,
) -> Result<Section> {
    let mut found = None;
    locate_link(root, id, &mut found)?;
    locate_branch(tree, id, &mut found)?;
    found
        .context("找不到发起生成的小节，请刷新项目")?
        .read(folder)
}

impl Files {
    fn category(&mut self, id: &str) -> Result<()> {
        ensure!(
            !id.is_empty() && self.categories.insert(id.into()),
            "分类编号为空或重复"
        );
        Ok(())
    }
    fn insert(&mut self, id: &str, blob: String, data: Vec<u8>) -> Result<()> {
        ensure!(
            !id.is_empty() && self.sections.insert(id.into(), (blob, data)).is_none(),
            "小节编号为空或重复"
        );
        Ok(())
    }
    pub(crate) fn read(&mut self, folder: &Path, tree: Vec<Branch>) -> Result<Vec<Act>> {
        tree.into_iter()
            .map(|branch| {
                self.category(&branch.id)?;
                let mut sections = Vec::new();
                for link in branch.sections {
                    let section = link.read(folder)?;
                    self.insert(&link.id, link.blob, serde_json::to_vec_pretty(&section)?)?;
                    sections.push(section);
                }
                Ok(Act {
                    id: branch.id,
                    node_kind: branch.node_kind,
                    name: branch.name,
                    overview: branch.overview,
                    scene: branch.scene,
                    sections,
                    children: self.read(folder, branch.children)?,
                    entry_order: branch.entry_order,
                })
            })
            .collect()
    }

    // 读取项目根级小节，与分类树共用去重集合。
    pub(crate) fn read_root(&mut self, folder: &Path, links: Vec<Link>) -> Result<Vec<Section>> {
        links
            .into_iter()
            .map(|link| {
                let section = link.read(folder)?;
                self.insert(&link.id, link.blob, serde_json::to_vec_pretty(&section)?)?;
                Ok(section)
            })
            .collect()
    }

    pub(crate) fn cleanup(&self, folder: &Path, previous: &Self) {
        for (id, (blob, data)) in &previous.sections {
            if self.sections.get(id).is_some_and(|(new, _)| new == blob) {
                continue;
            }
            if let Ok(file) = path(folder, blob) {
                if fs::read(&file).is_ok_and(|bytes| bytes == *data) {
                    let _ = fs::remove_file(file);
                }
            }
        }
    }
}

#[derive(Default)]
pub(crate) struct Pending {
    files: Files,
    staged: Vec<tempfile::TempPath>,
}
impl Pending {
    fn stage_item(&mut self, folder: &Path, item: &Section, old: &Files) -> Result<String> {
        let data = serde_json::to_vec_pretty(item)?;
        let blob = match old.sections.get(&item.id) {
            Some((blob, bytes)) if bytes == &data => blob.clone(),
            _ => {
                let blob = Uuid::new_v4().to_string();
                let file = path(folder, &blob)?;
                let mut out = fs::File::create_new(&file)?;
                self.staged.push(tempfile::TempPath::try_from_path(&file)?);
                out.write_all(&data)?;
                out.sync_all()?;
                blob
            }
        };
        self.files.insert(&item.id, blob.clone(), data)?;
        Ok(blob)
    }

    // 仅内容更新。目录与文件名来自磁盘索引，不能用这个入口重命名或移动文件。
    pub(crate) fn replace(
        &mut self,
        folder: &Path,
        tree: &mut [Branch],
        root: &mut [Link],
        item: &Section,
    ) -> Result<Files> {
        fn locate<'a>(
            tree: &'a mut [Branch],
            parent: &Path,
            id: &str,
            found: &mut Option<(&'a mut Link, PathBuf)>,
        ) -> Result<()> {
            for branch in tree {
                let dir = parent.join(markdown::doc_component(&branch.name, &branch.id));
                for link in &mut branch.sections {
                    if link.id == id {
                        ensure!(found.replace((link, dir.clone())).is_none(), "小节编号重复");
                    }
                }
                locate(&mut branch.children, &dir, id, found)?;
            }
            Ok(())
        }
        let mut found = None;
        for link in root.iter_mut() {
            if link.id == item.id {
                ensure!(found.replace((link, PathBuf::new())).is_none(), "小节编号重复");
            }
        }
        locate(tree, Path::new(""), &item.id, &mut found)?;
        let (link, dir) = found.context("找不到待保存的小节，请刷新项目")?;
        let previous = link.read(folder)?;
        ensure!(previous.name == item.name, "文件名称已变化，请刷新项目");
        let mut old = Files::default();
        old.insert(
            &item.id,
            link.blob.clone(),
            serde_json::to_vec_pretty(&previous)?,
        )?;
        link.blob = self.stage_item(folder, item, &old)?;
        let mut before = markdown::Documents::default();
        let mut after = markdown::Documents::default();
        before.add_section(&dir, &previous)?;
        after.add_section(&dir, item)?;
        fs::create_dir_all(folder.join("docs").join(&dir))?;
        after.write_files(folder, &before)?;
        Ok(old)
    }

    pub(crate) fn stage(
        &mut self,
        folder: &Path,
        acts: &[Act],
        old: &Files,
    ) -> Result<Vec<Branch>> {
        acts.iter()
            .map(|act| {
                self.files.category(&act.id)?;
                let mut sections = Vec::new();
                for item in &act.sections {
                    let blob = self.stage_item(folder, item, old)?;
                    sections.push(Link {
                        id: item.id.clone(),
                        blob,
                    });
                }
                Ok(Branch {
                    id: act.id.clone(),
                    node_kind: act.node_kind.clone(),
                    name: act.name.clone(),
                    overview: act.overview.clone(),
                    scene: act.scene.clone(),
                    sections,
                    children: self.stage(folder, &act.children, old)?,
                    entry_order: act.entry_order.clone(),
                })
            })
            .collect()
    }
    // 暂存项目根级小节，生成与分类树同格式的链接列表。
    pub(crate) fn stage_root(
        &mut self,
        folder: &Path,
        sections: &[Section],
        old: &Files,
    ) -> Result<Vec<Link>> {
        sections
            .iter()
            .map(|item| {
                let blob = self.stage_item(folder, item, old)?;
                Ok(Link {
                    id: item.id.clone(),
                    blob,
                })
            })
            .collect()
    }

    pub(crate) fn finish(mut self, folder: &Path, old: &Files) {
        for file in &mut self.staged {
            file.disable_cleanup(true);
        }
        self.files.cleanup(folder, old);
    }
}

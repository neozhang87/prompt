//! 旧项目在首次保存前备份，备份目录内的 project.json 最后生成。
use super::repository::Snapshot;
use anyhow::{Context, Result};
use std::{fs, io::Write, path::Path};

pub(super) fn backup(folder: &Path, old: &Snapshot) -> Result<()> {
    if !old.legacy {
        return Ok(());
    }
    let root = folder.join(".studio/backups");
    fs::create_dir_all(&root)?;
    let temp = tempfile::Builder::new().prefix("v1-").tempdir_in(root)?;
    let media = temp.path().join("media");
    fs::create_dir(&media)?;
    for asset in &old.project.assets {
        let source = folder.join("media").join(&asset.file);
        let mut input = fs::File::open(&source)
            .with_context(|| format!("迁移中止，无法备份 {}", source.display()))?;
        let mut copy = fs::File::create_new(media.join(&asset.file))?;
        std::io::copy(&mut input, &mut copy)?;
        copy.sync_all()?;
    }
    let mut index = fs::File::create_new(temp.path().join("project.json"))?;
    index.write_all(&old.raw)?;
    index.sync_all()?;
    let _ = temp.keep();
    Ok(())
}

//! 暂存浏览器拖入的媒体文件，避免将整段视频一次性载入内存。
use anyhow::{ensure, Context, Result};
use std::{collections::{BTreeMap, HashMap}, fs, io::Write, path::{Path, PathBuf}, sync::Mutex};
use tempfile::TempDir;
use uuid::Uuid;

pub(crate) const CHUNK_SIZE: usize = 512 * 1024;
#[derive(Default)]
pub(crate) struct MediaImports(Mutex<HashMap<Uuid, StagedImport>>);

pub(crate) struct StagedImport {
    directory: TempDir,
    files: BTreeMap<u32, PathBuf>,
}

impl StagedImport {
    pub(crate) fn paths(&self) -> Vec<PathBuf> {
        self.files.values().cloned().collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn chunks_are_ordered_and_duplicate_names_are_independent() -> Result<()> {
        let imports = MediaImports::default();
        let batch = Uuid::new_v4();
        imports.append(batch, 0, "clip.mp4", 0, b"abc")?;
        assert!(imports.append(batch, 0, "clip.mp4", 2, b"bad").is_err());
        imports.append(batch, 0, "clip.mp4", 3, b"def")?;
        imports.append(batch, 1, "clip.mp4", 0, b"other")?;
        assert!(imports.append(batch, 2, "../bad.png", 0, b"x").is_err());
        assert!(imports.append(batch, 2, "bad.exe", 0, b"x").is_err());
        let staged = imports.take(batch)?;
        let paths = staged.paths();
        assert_eq!(fs::read(&paths[0])?, b"abcdef");
        assert_eq!(fs::read(&paths[1])?, b"other");
        drop(staged);
        assert!(!paths[0].exists());
        Ok(())
    }
}

impl MediaImports {
    pub(crate) fn append(&self, batch: Uuid, index: u32, name: &str, offset: u64, chunk: &[u8]) -> Result<()> {
        ensure!(chunk.len() <= CHUNK_SIZE, "媒体分块过大");
        ensure!(!name.is_empty() && Path::new(name).file_name().and_then(|p| p.to_str()) == Some(name)
            && !name.chars().any(|c| c.is_control() || r#"<>:"/\|?*"#.contains(c)), "媒体文件名无效");
        let ext = Path::new(name).extension().and_then(|e|e.to_str()).unwrap_or("").to_lowercase();
        ensure!(super::EXTENSIONS.contains(&ext.as_str()), "不支持的媒体类型 {ext}");
        let mut batches = self.0.lock().map_err(|_| anyhow::anyhow!("媒体导入忙"))?;
        if !batches.contains_key(&batch) {
            ensure!(offset == 0, "媒体导入批次已失效");
            batches.insert(batch, StagedImport { directory: tempfile::tempdir()?, files: BTreeMap::new() });
        }
        let staged = batches.get_mut(&batch).context("媒体导入批次已失效")?;
        if !staged.files.contains_key(&index) {
            ensure!(offset == 0, "媒体分块顺序无效");
            let folder = staged.directory.path().join(index.to_string());
            fs::create_dir(&folder)?;
            let path = folder.join(name);
            fs::File::create_new(&path)?;
            staged.files.insert(index,path);
        }
        let path = &staged.files[&index];
        ensure!(path.file_name().and_then(|p|p.to_str()) == Some(name), "媒体文件名发生变化");
        let mut file = fs::OpenOptions::new().append(true).open(path)?;
        ensure!(file.metadata()?.len() == offset, "媒体分块顺序无效");
        file.write_all(chunk)?;
        Ok(())
    }

    pub(crate) fn take(&self,batch: Uuid) -> Result<StagedImport> {
        self.0.lock().map_err(|_| anyhow::anyhow!("媒体导入忙"))?.remove(&batch).context("媒体导入批次已失效")
    }

    pub(crate) fn discard(&self,batch: Uuid) -> Result<()> {
        self.0.lock().map_err(|_| anyhow::anyhow!("媒体导入忙"))?.remove(&batch);
        Ok(())
    }
}

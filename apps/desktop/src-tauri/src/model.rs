//! 主模型与实时翻译模型分别持有锁。首次实时翻译按程序目录、上级目录的顺序查找并加载 Babel。
use core_domain::ModelInfo;
use local_model::LocalModel;
use std::sync::{Arc, Mutex, MutexGuard};
use tauri::State;

#[derive(Default, Clone)]
pub(crate) struct Studio {
    pub(crate) translation: Arc<Mutex<Option<LocalModel>>>,
    pub(crate) translation_tasks: crate::tasks::Tasks,
    model: Arc<Mutex<Option<LocalModel>>>,
}

fn is_babel(path: &std::path::Path) -> bool {
    path.file_name().is_some_and(|name| name.to_string_lossy().eq_ignore_ascii_case("WiNGPT-Babel-Q5_K_M.gguf"))
}

fn model_roots() -> Result<Vec<std::path::PathBuf>, String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let dir = exe.parent().ok_or("无法定位程序目录")?;
    let mut roots = vec![dir.join("models")];
    if let Some(parent) = dir.parent() {
        roots.push(parent.join("models"));
    }
    Ok(roots)
}

impl Studio {
    pub(crate) fn babel(&self) -> Result<MutexGuard<'_, Option<LocalModel>>, String> {
        let mut slot = self.translation.lock().map_err(|_| "翻译模型运行异常")?;
        if slot.is_none() {
            let path = model_roots()?.into_iter()
                .map(|dir| dir.join("WiNGPT-Babel-Q5_K_M.gguf"))
                .find(|path| path.is_file())
                .ok_or("未找到实时翻译模型 WiNGPT-Babel-Q5_K_M.gguf")?;
            *slot = Some(LocalModel::load(&path, Default::default())
                .map_err(|e| format!("WiNGPT-Babel 加载失败：{e:#}"))?);
        }
        Ok(slot)
    }

    pub(crate) fn lock(&self) -> Result<MutexGuard<'_, Option<LocalModel>>, String> {
        self.model
            .try_lock()
            .map_err(|_| "模型忙或运行异常，请稍后重试".to_owned())
    }
}

#[tauri::command]
pub(crate) async fn choose_model(state: State<'_, Studio>) -> Result<Option<ModelInfo>, String> {
    let Some(folder) = rfd::AsyncFileDialog::new()
        .set_title("选择包含 GGUF 或 Safetensors 的目录")
        .pick_folder()
        .await
    else {
        return Ok(None);
    };
    let studio = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let mut slot = studio.lock()?;
        let candidates = LocalModel::discover(folder.path()).map_err(|e| e.to_string())?;
        let path = candidates
            .iter().find(|path| !is_babel(path))
            .ok_or("目录中未找到 GGUF 或 Safetensors 模型")?;
        let model = LocalModel::load(path, Default::default()).map_err(|e| format!("{e:#}"))?;
        let info = model.info.clone();
        *slot = Some(model);
        Ok(Some(info))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub(crate) fn unload_model(state: State<'_, Studio>) -> Result<(), String> {
    *state.lock()? = None;
    Ok(())
}

#[tauri::command]
pub(crate) async fn startup_model(state: State<'_, Studio>) -> Result<Option<ModelInfo>, String> {
    let studio = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let roots = model_roots()?;
        let mut slot = studio.lock()?;
        if let Some(model) = slot.as_ref() {
            return Ok(Some(model.info.clone()));
        }
        let mut errors = Vec::new();
        let mut candidates = Vec::new();
        for root in roots {
            candidates.extend(LocalModel::discover(&root).map_err(|e| e.to_string())?);
        }
        for path in candidates.into_iter().filter(|path| !is_babel(path)) {
            match LocalModel::load(&path, Default::default()) {
                Ok(model) => {
                    let info = model.info.clone();
                    *slot = Some(model);
                    return Ok(Some(info));
                }
                Err(e) => errors.push(format!("{}，{e:#}", path.display())),
            }
        }
        if errors.is_empty() {
            Ok(None)
        } else {
            Err(errors.join(" / "))
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

//! 文件选择对话框和 Tauri 命令适配。
use super::{
    catalog::list,
    service::{open_at, save},
    Listing, Located,
};
use crate::asset::EXTENSIONS;
use core_domain::Project;
use std::path::PathBuf;
use std::process::Command;
use tauri::Manager;
#[tauri::command]
pub fn stage_media_chunk(
    imports: tauri::State<'_, crate::asset::staging::MediaImports>,
    batch: String,
    index: u32,
    name: String,
    offset: u64,
    chunk: Vec<u8>,
) -> Result<(), String> {
    (|| imports.append(uuid::Uuid::parse_str(&batch)?, index, &name, offset, &chunk))()
        .map_err(|e| format!("{e:#}"))
}

#[tauri::command]
pub fn discard_media_import(
    imports: tauri::State<'_, crate::asset::staging::MediaImports>,
    batch: String,
) -> Result<(), String> {
    (|| imports.discard(uuid::Uuid::parse_str(&batch)?))()
        .map_err(|e| format!("{e:#}"))
}


#[tauri::command]
pub async fn list_project_summaries(
    app: tauri::AppHandle,
) -> Result<Listing<core_domain::ProjectSummary>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        super::catalog::summaries(&app).map_err(|e| format!("{e:#}"))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn list_projects(app: tauri::AppHandle) -> Result<Listing, String> {
    tauri::async_runtime::spawn_blocking(move || list(&app).map_err(|e| format!("{e:#}")))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn choose_location() -> Option<PathBuf> {
    rfd::AsyncFileDialog::new()
        .set_title("选择项目保存位置")
        .pick_folder()
        .await
        .map(|f| f.path().to_owned())
}

#[tauri::command]
pub async fn open_project(
    app: tauri::AppHandle,
    id: Option<String>,
) -> Result<Option<Located>, String> {
    let picked = if id.is_none() {
        let Some(file) = rfd::AsyncFileDialog::new()
            .set_title("打开包含 project.json 的项目文件夹")
            .pick_folder()
            .await
        else {
            return Ok(None);
        };
        Some(file.path().to_owned())
    } else {
        None
    };
    tauri::async_runtime::spawn_blocking(move || {
        open_at(&app, id, picked)
            .map(Some)
            .map_err(|e| format!("{e:#}"))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// 启动独立编辑器，隐藏启动器并在编辑器退出后恢复原窗口。
#[tauri::command]
pub async fn launch_editor(window: tauri::WebviewWindow, folder: Option<PathBuf>) -> Result<(), String> {
    let launcher = std::env::current_exe().map_err(|e| format!("无法定位启动器：{e}"))?;
    let editor = launcher.with_file_name("prompt-studio-editor.exe");
    if !editor.is_file() {
        return Err(format!("找不到编辑器程序：{}", editor.display()));
    }
    let mut command = Command::new(&editor);
    if let Some(folder) = folder {
        command.arg(folder);
    }
    window.hide().map_err(|e| format!("无法隐藏启动器：{e}"))?;
    let result = tauri::async_runtime::spawn_blocking(move || {
        let mut child = command.spawn().map_err(|e| format!("无法启动编辑器：{e}"))?;
        let status = child.wait().map_err(|e| format!("无法等待编辑器退出：{e}"))?;
        if status.success() {
            Ok(())
        } else {
            Err(format!("编辑器异常退出：{status}"))
        }
    }).await;
    // 无论启动失败、正常关闭还是异常退出，都恢复启动器。
    if window.is_maximized().unwrap_or(false) {
        let _ = window.unmaximize();
    }
    window.show().map_err(|e| format!("无法恢复启动器：{e}"))?;
    let _ = window.set_focus();
    result.map_err(|e| e.to_string())?
}

/// 编辑器首次启动时读取由启动器传入的项目目录。
#[tauri::command]
pub async fn open_editor_startup_project(
    app: tauri::AppHandle,
    startup: tauri::State<'_, crate::StartupProjectPath>,
) -> Result<Option<Located>, String> {
    let folder = startup.0.lock().map_err(|_| "启动项目状态不可用".to_string())?.take();
    let Some(folder) = folder else { return Ok(None) };
    tauri::async_runtime::spawn_blocking(move || {
        super::service::open_at(&app, None, Some(folder))
            .map(Some)
            .map_err(|e| format!("{e:#}"))
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn save_project(
    app: tauri::AppHandle,
    project: Project,
    import: bool,
    parent: Option<PathBuf>,
    staged_import: Option<String>,
    character_image: Option<String>,
    appearance_id: Option<String>,
) -> Result<Option<Located>, String> {
    let staged = if let Some(batch) = staged_import {
        if import { return Err("导入方式冲突".into()); }
        let id = uuid::Uuid::parse_str(&batch).map_err(|e| e.to_string())?;
        Some(app.state::<crate::asset::staging::MediaImports>().take(id).map_err(|e| format!("{e:#}"))?)
    } else { None };
    let imports = if let Some(ref staged) = staged {
        staged.paths()
    } else if import {
        let Some(files) = rfd::AsyncFileDialog::new()
            .add_filter("图片、音频和视频", EXTENSIONS)
            .pick_files()
            .await
        else {
            return Ok(None);
        };
        files.into_iter().map(|f| f.path().to_owned()).collect()
    } else {
        vec![]
    };
    tauri::async_runtime::spawn_blocking(move || {
        let _staged = staged;
        save(&app, project, imports, parent, character_image, appearance_id)
            .map(Some)
            .map_err(|e| format!("{e:#}"))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn save_section(
    app: tauri::AppHandle,
    project_id: String,
    revision: u32,
    section: core_domain::Section,
) -> Result<Option<u32>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        super::service::save_section(&app, &project_id, revision, &section)
            .map_err(|e| format!("{e:#}"))
    })
    .await
    .map_err(|e| e.to_string())?
}

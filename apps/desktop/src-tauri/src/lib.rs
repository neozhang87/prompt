mod asset;
mod document;
mod generation;
mod model;
mod project;
mod tasks;

use std::{path::PathBuf, sync::Mutex};

pub struct StartupProjectPath(pub Mutex<Option<PathBuf>>);

/// 两个可执行程序使用同一份编译后的前端资源和权限配置。
pub fn context() -> tauri::Context<tauri::Wry> {
    tauri::generate_context!()
}

pub fn builder(startup_path: Option<PathBuf>) -> tauri::Builder<tauri::Wry> {
    tauri::Builder::default()
        .manage(model::Studio::default())
        .manage(tasks::Tasks::default())
        .manage(asset::staging::MediaImports::default())
        .manage(StartupProjectPath(Mutex::new(startup_path)))
        .invoke_handler(tauri::generate_handler![
            project::commands::list_project_summaries,
            project::commands::list_projects,
            project::commands::choose_location,
            project::commands::open_project,
            project::commands::save_section,
            project::commands::save_project,
            project::commands::stage_media_chunk,
            project::commands::discard_media_import,
            project::commands::launch_editor,
            project::commands::open_editor_startup_project,
            generation::agent_reply,
            generation::translate_settings,
            model::startup_model,
            model::choose_model,
            model::unload_model,
            generation::stop,
            generation::generate
        ])
}

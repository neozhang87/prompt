#![cfg_attr(feature = "custom-protocol", windows_subsystem = "windows")]

use std::path::PathBuf;

fn main() {
    let project_path = std::env::args_os().nth(1).map(PathBuf::from);
    // 与启动器共用资源及权限配置，只修改编辑器的窗口入口。
    let mut context = prompt_studio::context();
    let window = &mut context.config_mut().app.windows[0];
    window.title = "Prompt Studio · 编辑器".into();
    window.url = tauri::WebviewUrl::App("index.html?mode=editor".into());
    // 两个进程必须使用独立的 WebView2 数据目录，避免共享浏览器进程的资源缓存互相干扰。
    if let Some(local_data) = std::env::var_os("LOCALAPPDATA") {
        window.data_directory = Some(PathBuf::from(local_data).join("studio.prompt.local").join("editor-webview"));
    }
    prompt_studio::builder(project_path)
        .run(context)
        .expect("无法启动 Prompt Studio 编辑器");
}

fn main() {
    println!("cargo:rerun-if-changed=../dist");
    let manifest = tauri_build::AppManifest::new().commands(&[
        "choose_model",
        "startup_model",
        "list_project_summaries",
        "list_projects",
        "choose_location",
        "open_project",
        "save_section",
        "save_project",
        "stage_media_chunk",
        "discard_media_import",
        "launch_editor",
        "open_editor_startup_project",
        "agent_reply",
        "translate_settings",
        "unload_model",
        "stop",
        "generate",
    ]);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(manifest))
        .expect("Tauri build");
}

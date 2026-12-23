#![cfg_attr(feature = "custom-protocol", windows_subsystem = "windows")]

fn main() {
    prompt_studio::builder(None)
        .run(prompt_studio::context())
        .expect("无法启动 Prompt Studio 启动器");
}

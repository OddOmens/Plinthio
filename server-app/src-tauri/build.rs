fn main() {
    // Declaring the app's commands puts them under Tauri's permission system: only the
    // bundled status window may call them (capabilities/default.json).
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "status",
            "open_plinthio",
            "open_data_folder",
            "open_logs",
            "set_autostart",
            "set_port",
            "restart_server",
        ]),
    ))
    .expect("failed to run tauri-build");
}

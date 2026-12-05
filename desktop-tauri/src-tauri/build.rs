fn main() {
    // Declaring the app's commands gives each one an `allow-<command>` permission. The app page
    // is served by the local backend (a "remote" origin to Tauri), so it can only call the
    // commands the runtime capability in lib.rs grants to http://127.0.0.1:<port>.
    tauri_build::try_build(
        tauri_build::Attributes::new().app_manifest(
            tauri_build::AppManifest::new().commands(&["get_api_token", "open_external", "classroom_open"]),
        ),
    )
    .expect("failed to run tauri-build");
}

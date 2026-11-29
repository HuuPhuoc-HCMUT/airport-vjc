// The desktop app is only a window around the web UI; all data goes through the TurnSync server (see tauri.conf.json).
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

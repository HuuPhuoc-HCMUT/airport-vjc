mod db;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(db::Db::default())
        .invoke_handler(tauri::generate_handler![db::db_select, db::db_execute, db::db_config_get, db::db_config_set])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

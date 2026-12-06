//! PrintR desktop shell: the app/web build in a WebView2 window plus native BLE (btleplug → WinRT, the stack
//! bleak uses, which is the path proven to print). JS side: app/web/src/platform/ble-tauri.ts.
mod ble;
mod registry;

pub fn run() {
    tauri::Builder::default()
        // Self-update from GitHub Releases (latest.json + .sig, pubkey in tauri.conf.json); process for restart.
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .manage(ble::Ble::default())
        .invoke_handler(tauri::generate_handler![
            ble::ble_availability,
            ble::ble_scan_start,
            ble::ble_scan_stop,
            ble::ble_connect,
            ble::ble_write,
            ble::ble_write_job,
            ble::ble_disconnect,
            ble::ble_trace,
            registry::cache_get,
            registry::cache_set,
            registry::cache_delete,
            registry::cache_keys,
            registry::publish_status,
            registry::publish_template,
        ])
        .run(tauri::generate_context!())
        .expect("error while running PrintR");
}

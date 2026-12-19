// No console window in release builds on Windows.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // Linux + NVIDIA's driver: WebKitGTK's DMA-BUF renderer makes WebKitWebProcess segfault in libnvidia-eglcore
    // when it exits (every close, 100% on driver 620.73; Ubuntu then shows a crash report). The shared-memory
    // path keeps GPU rendering and doesn't crash. Set before any thread starts; a user's own value wins.
    #[cfg(target_os = "linux")]
    if std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none() {
        std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
    }
    printr_lib::run()
}

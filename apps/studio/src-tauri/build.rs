fn main() {
    // WKWebView can first load AVKit on the main thread as its playback
    // target picker is updated. Link it before presenting the editor so that
    // the first interactive seeks do not pay the framework loading cost.
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        println!("cargo:rustc-link-arg-bin=video-studio=-Wl,-needed_framework,AVKit");
    }
    tauri_build::build()
}

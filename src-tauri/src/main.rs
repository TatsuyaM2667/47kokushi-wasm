// 四十七国志のデスクトップ版：dist/ の Web 版をそのまま WebKitGTK で動かす。
fn main() {
    // 日本語入力：GTK_IM_MODULE が空だと WebKitGTK が fcitx/ibus につながらない環境がある（Wayland の fcitx5 など）。
    // XMODIFIERS（@im=fcitx など）から入力メソッドを選ぶ。GTK の初期化より前に設定する必要がある
    #[cfg(target_os = "linux")]
    if std::env::var_os("GTK_IM_MODULE").map_or(true, |v| v.is_empty()) {
        let xmod = std::env::var("XMODIFIERS").unwrap_or_default();
        let im = if xmod.contains("fcitx") {
            Some("fcitx")
        } else if xmod.contains("ibus") {
            Some("ibus")
        } else {
            None
        };
        if let Some(im) = im {
            std::env::set_var("GTK_IM_MODULE", im);
        }
    }
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("四十七国志を起動できませんでした");
}

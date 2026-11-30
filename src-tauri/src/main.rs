// 四十七国志のデスクトップ版：dist/ の Web 版をそのまま WebKitGTK で動かす。
fn main() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("四十七国志を起動できませんでした");
}

//! 為目前的使用者安裝 Nerd Font。版本與雜湊取自 outpost.cmd，兩邊安裝的內容相同。
use sha2::{Digest, Sha256};
use std::io;
use std::os::windows::ffi::OsStrExt;
use std::path::{Path, PathBuf};
use winreg::RegKey;
use winreg::enums::HKEY_CURRENT_USER;

const SCRIPT: &str = include_str!("../../../windows/outpost.cmd");
const STYLES: [&str; 4] = ["Regular", "Bold", "Italic", "BoldItalic"];
const REGISTRY: &str = r"Software\Microsoft\Windows NT\CurrentVersion\Fonts";

fn file(style: &str) -> String {
    format!("CaskaydiaCoveNerdFont-{style}.ttf")
}

fn setting(name: &str) -> &'static str {
    SCRIPT.split_once(&format!("${name} = '")).and_then(|(_, rest)| rest.split_once('\'')).map_or("", |(value, _)| value)
}

pub fn url() -> &'static str {
    setting("FontUrl")
}

pub fn folder() -> PathBuf {
    PathBuf::from(std::env::var_os("LOCALAPPDATA").unwrap_or_default()).join(r"Microsoft\Windows\Fonts")
}

pub fn installed(folder: &Path) -> bool {
    STYLES.iter().all(|style| folder.join(file(style)).exists())
}

pub fn verify(archive: &Path) -> io::Result<bool> {
    let hash = Sha256::digest(std::fs::read(archive)?);
    Ok(hash.iter().map(|b| format!("{b:02X}")).collect::<String>() == setting("FontSha256"))
}

/// 複製解開的字型並登記，已有的檔案不動
pub fn register(source: &Path, folder: &Path) -> io::Result<()> {
    install(source, folder, REGISTRY)
}

fn install(source: &Path, folder: &Path, registry: &str) -> io::Result<()> {
    #[link(name = "gdi32")]
    unsafe extern "system" {
        fn AddFontResourceW(path: *const u16) -> i32;
    }
    #[link(name = "user32")]
    unsafe extern "system" {
        fn SendMessageTimeoutW(window: isize, message: u32, w: usize, l: isize, flags: u32, timeout: u32, result: *mut usize) -> isize;
    }
    const HWND_BROADCAST: isize = 0xffff;
    const WM_FONTCHANGE: u32 = 0x1d;
    const SMTO_ABORTIFHUNG: u32 = 2;
    std::fs::create_dir_all(folder)?;
    let (key, _) = RegKey::predef(HKEY_CURRENT_USER).create_subkey(registry)?;
    for style in STYLES {
        let target = folder.join(file(style));
        if target.exists() {
            continue;
        }
        std::fs::copy(source.join(file(style)), &target)?;
        key.set_value(format!("CaskaydiaCove NF {style} (TrueType)"), &target.as_os_str())?;
        let path: Vec<u16> = target.as_os_str().encode_wide().chain([0]).collect();
        // SAFETY: path 是以 0 結尾的 UTF-16 字串，呼叫期間有效
        unsafe { AddFontResourceW(path.as_ptr()) };
    }
    let mut result = 0;
    // SAFETY: 只傳送沒有指標參數的廣播訊息，result 在呼叫期間有效
    unsafe { SendMessageTimeoutW(HWND_BROADCAST, WM_FONTCHANGE, 0, 0, SMTO_ABORTIFHUNG, 1000, &mut result) };
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_version_and_hash_from_script() {
        assert!(url().starts_with("https://github.com/ryanoasis/nerd-fonts/releases/download/v") && url().ends_with(".zip"));
        assert_eq!(setting("FontSha256").len(), 64);
        assert!(STYLES.iter().all(|s| SCRIPT.contains(&format!("'{s}'"))));
    }

    #[test]
    fn copies_and_registers_missing_fonts_only() {
        let root = std::env::temp_dir().join(format!("outpost-fonts-{}", std::process::id()));
        let (source, folder) = (root.join("source"), root.join("fonts"));
        let registry = format!(r"Software\outpost-test-{}", std::process::id());
        std::fs::create_dir_all(&source).unwrap();
        std::fs::create_dir_all(&folder).unwrap();
        for style in STYLES {
            std::fs::write(source.join(file(style)), "new").unwrap();
        }
        std::fs::write(folder.join(file("Bold")), "mine").unwrap();
        assert!(!installed(&folder));
        install(&source, &folder, &registry).unwrap();
        assert!(installed(&folder));
        assert_eq!(std::fs::read_to_string(folder.join(file("Bold"))).unwrap(), "mine");
        let user = RegKey::predef(HKEY_CURRENT_USER);
        assert_eq!(user.open_subkey(&registry).unwrap().enum_values().count(), 3);
        user.delete_subkey_all(&registry).unwrap();
        std::fs::remove_dir_all(root).unwrap();
    }
}

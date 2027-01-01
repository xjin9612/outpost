//! 呼叫 wsl.exe，以及讀取 WSL 在登錄機碼的設定。
use serde_json::{Value, json};
use std::collections::HashSet;
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::SystemTime;
use winreg::RegKey;
use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};

const LXSS: &str = r"Software\Microsoft\Windows\CurrentVersion\Lxss";
/// `wsl --install` 的 --name 與 --location 從這一版開始支援
const MINIMUM: [u32; 3] = [2, 4, 4];
/// Flags 的這個位元表示 WSL 2
const FLAG_WSL2: u32 = 8;
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

pub struct Distro {
    pub guid: String,
    pub name: String,
    pub disk: PathBuf,
    pub wsl2: bool,
}

pub fn hidden(program: impl AsRef<std::ffi::OsStr>) -> Command {
    let mut command = Command::new(program);
    command.creation_flags(CREATE_NO_WINDOW).stdin(Stdio::null());
    command
}

/// Windows 內建的程式，指定完整路徑才不會執行到同名的其他程式
pub fn system(program: &str, options: &[&str], paths: &[&Path]) -> Command {
    let root = std::env::var_os("SystemRoot").unwrap_or_else(|| r"C:\Windows".into());
    let mut command = hidden(PathBuf::from(root).join("System32").join(program));
    command.args(options).args(paths);
    command
}

fn program() -> PathBuf {
    let folder = std::env::var_os("ProgramFiles").unwrap_or_else(|| r"C:\Program Files".into());
    PathBuf::from(folder).join(r"WSL\wsl.exe")
}

pub fn wsl(args: &[&str]) -> Command {
    let mut command = hidden(program());
    command.args(args).env("WSL_UTF8", "1");
    command
}

/// 在 Linux 執行 Python 程式碼。程式碼與參數（可能含密碼）都從標準輸入的第一行傳入，不出現在指令列。
pub fn python(distro: &str, root: bool) -> Command {
    const BOOT: &str = "import json,sys;j=json.loads(sys.stdin.buffer.readline());exec(j.pop('code'),{'j':j})";
    let mut args = vec!["-d", distro];
    if root {
        args.extend(["-u", "root"]);
    }
    args.extend(["--cd", "~", "--exec", "python3", "-c", BOOT]);
    let mut command = wsl(&args);
    command.stdin(Stdio::piped());
    command
}

pub fn python_input(code: &str, mut data: Value) -> Vec<u8> {
    data["code"] = json!(code);
    let mut line = data.to_string().into_bytes();
    line.push(b'\n');
    line
}

pub fn parse_version(text: &str) -> Option<[u32; 3]> {
    // 訊息文字隨 Windows 顯示語言改變，只取第一行的數字
    let line = text.lines().next()?;
    let start = line.find(|c: char| c.is_ascii_digit())?;
    let mut parts = line[start..].split('.').map(|p| p.trim().parse().ok());
    Some([parts.next()??, parts.next()??, parts.next()??])
}

pub fn output(args: &[&str]) -> String {
    wsl(args).output().map(|o| String::from_utf8_lossy(&o.stdout).into_owned()).unwrap_or_default()
}

/// 沒有安裝或讀不到版本時是 None
pub fn version() -> Option<[u32; 3]> {
    // 沒有安裝 WSL 時，Windows 內建的 wsl.exe 會等待按鍵並開始安裝，所以先確認程式存在才呼叫
    if program().exists() { parse_version(&output(&["--version"])) } else { None }
}

/// ok、old 或 missing
pub fn state() -> &'static str {
    if program().exists() {
        return if version() >= Some(MINIMUM) { "ok" } else { "old" };
    }
    if installed() { "old" } else { "missing" }
}

/// 包括 Windows 內建的舊版。查詢失敗時當作已經安裝
pub fn installed() -> bool {
    let missing = |service: &str| {
        let key = RegKey::predef(HKEY_LOCAL_MACHINE).open_subkey(format!(r"SYSTEM\CurrentControlSet\Services\{service}"));
        key.is_err_and(|e| e.kind() == std::io::ErrorKind::NotFound)
    };
    program().exists() || !["LxssManager", "WSLService"].into_iter().all(missing)
}

pub fn distros() -> Vec<Distro> {
    let Ok(root) = RegKey::predef(HKEY_CURRENT_USER).open_subkey(LXSS) else { return Vec::new() };
    root.enum_keys()
        .flatten()
        .filter_map(|guid| {
            let key = root.open_subkey(&guid).ok()?;
            let base: String = key.get_value("BasePath").ok()?;
            let file: String = key.get_value("VhdFileName").unwrap_or_else(|_| "ext4.vhdx".into());
            Some(Distro {
                name: key.get_value("DistributionName").ok()?,
                disk: PathBuf::from(base.strip_prefix(r"\\?\").unwrap_or(&base)).join(file),
                wsl2: key.get_value("Flags").unwrap_or(FLAG_WSL2) & FLAG_WSL2 != 0,
                guid,
            })
        })
        .collect()
}

pub fn find(name: &str) -> Option<Distro> {
    distros().into_iter().find(|d| d.name.eq_ignore_ascii_case(name))
}

/// since 之後開始下載的映像檔已寫入的大小；沒有在下載時是 None。
/// WSL 下載到暫存目錄的「<distro>.wsl」，同名檔案已經存在時加上編號
pub fn downloaded(folder: &Path, distro: &str, since: SystemTime) -> Option<u64> {
    let images = std::fs::read_dir(folder).ok()?.flatten().filter(|entry| {
        let name = entry.file_name();
        let name = name.to_string_lossy();
        name.starts_with(distro) && name.ends_with(".wsl")
    });
    // 寫入中的檔案，目錄記錄的大小不會即時更新，所以不用 DirEntry::metadata
    let mut files = images.filter_map(|entry| std::fs::metadata(entry.path()).ok());
    files.find(|m| m.modified().is_ok_and(|at| at >= since)).map(|m| m.len())
}

pub fn running() -> HashSet<String> {
    output(&["--list", "--running", "--quiet"]).lines().map(|l| l.trim().to_owned()).filter(|l| !l.is_empty()).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs::File;
    use std::io::Write;
    use std::time::Duration;

    #[test]
    fn version_ignores_display_language() {
        assert_eq!(parse_version("WSL version: 2.4.13.0\nKernel version: 5.1.2"), Some([2, 4, 13]));
        assert_eq!(parse_version("WSL 版本： 3.0.5.0\r\n"), Some([3, 0, 5]));
        assert_eq!(parse_version("Invalid command line option: --version"), None);
        assert!(parse_version("x 2.4.3.0") < Some(MINIMUM) && None < Some(MINIMUM));
    }

    #[test]
    fn downloaded_reads_the_file_being_written() {
        let folder = std::env::temp_dir().join(format!("outpost-download-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        let since = SystemTime::now() - Duration::from_secs(60);
        let old = File::create(folder.join("Ubuntu-26.04.wsl")).unwrap();
        old.set_modified(since - Duration::from_secs(60)).unwrap();
        File::create(folder.join("Debian.wsl")).unwrap();
        assert_eq!(downloaded(&folder, "Ubuntu-26.04", since), None);
        let mut image = File::create(folder.join("Ubuntu-26.04 (1).wsl")).unwrap();
        image.write_all(&[0; 5000]).unwrap();
        assert_eq!(downloaded(&folder, "Ubuntu-26.04", since), Some(5000));
        drop((old, image));
        std::fs::remove_dir_all(&folder).unwrap();
        assert_eq!(downloaded(&folder, "Ubuntu-26.04", since), None);
    }

    #[test]
    fn python_input_is_one_line() {
        let line = python_input("a\nb", json!({ "password": "p\"\n" }));
        assert_eq!(line.iter().filter(|b| **b == b'\n').count(), 1);
        assert_eq!(serde_json::from_slice::<Value>(&line).unwrap()["code"], "a\nb");
    }
}

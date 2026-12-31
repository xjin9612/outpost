//! 產生 .wslconfig 建議需要的資料。只讀取現有的檔案，另存時不覆蓋任何檔案。
use crate::engine::Fault;
use crate::wsl;
use serde::Serialize;
use std::fs::{self, File};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use winreg::RegKey;
use winreg::enums::HKEY_LOCAL_MACHINE;

const NAME: &str = ".wslconfig";
const GB: u64 = 1 << 30;

#[derive(Serialize)]
pub struct Setup {
    /// Windows 可以使用的實體記憶體，以 GB 為單位。WSL 以同一個數字計算預設值與上限
    memory: u64,
    processors: u32,
    /// Windows 的組建編號
    windows: u32,
    installed: bool,
    wsl: Option<[u32; 3]>,
    existing: Option<String>,
    /// 建議的存檔位置，不會是現有的檔案
    target: PathBuf,
}

/// profile 是使用者資料夾，已經有設定檔時建議存到 other
pub fn read(profile: &Path, other: &Path) -> Result<Setup, Fault> {
    let file = profile.join(NAME);
    let existing = match fs::read(&file) {
        Ok(bytes) => Some(decode(&bytes).ok_or_else(|| Fault::new("encoding", ""))?),
        Err(error) if error.kind() == io::ErrorKind::NotFound => None,
        Err(error) => return Err(error.into()),
    };
    let target = if existing.is_some() { unused(other) } else { file };
    let (installed, wsl) = (wsl::installed(), wsl::version());
    Ok(Setup { memory: memory()?, processors: processors()?, windows: windows_build(), installed, wsl, existing, target })
}

fn unused(folder: &Path) -> PathBuf {
    let names = std::iter::once(NAME.to_owned()).chain((2..100).map(|i| format!("{NAME}-{i}")));
    names.map(|name| folder.join(name)).find(|path| path.try_exists().is_ok_and(|exists| !exists)).unwrap_or_else(|| folder.join(NAME))
}

/// WSL 以 UTF-8 讀取，但有 BOM 時依 BOM 決定編碼。編碼不正確，或以單獨的 CR 換行時是 None，不能產生會取代原檔的內容
fn decode(bytes: &[u8]) -> Option<String> {
    let text = match bytes {
        [0xff, 0xfe, rest @ ..] => {
            let (pairs, []) = rest.as_chunks() else { return None };
            String::from_utf16(&pairs.iter().map(|pair| u16::from_le_bytes(*pair)).collect::<Vec<_>>()).ok()
        }
        [0xef, 0xbb, 0xbf, rest @ ..] => String::from_utf8(rest.to_vec()).ok(),
        _ => String::from_utf8(bytes.to_vec()).ok(),
    };
    text.filter(|t| !t.replace("\r\n", "").contains('\r'))
}

/// 以 UTF-8 與 Windows 的換行存成新檔案
pub fn save(path: &Path, text: &str) -> Result<(), Fault> {
    let mut file = File::create_new(path).map_err(|error| match error.kind() {
        io::ErrorKind::AlreadyExists => Fault::new("exists", ""),
        io::ErrorKind::NotFound => Fault::new("folder", ""),
        _ => error.into(),
    })?;
    let ending = if text.ends_with('\n') { "" } else { "\n" };
    let written = file.write_all(format!("{text}{ending}").replace('\n', "\r\n").as_bytes());
    if written.is_err() {
        drop(file);
        let _ = fs::remove_file(path);
    }
    Ok(written?)
}

fn memory() -> io::Result<u64> {
    #[repr(C)]
    #[derive(Default)]
    struct MemoryStatus {
        length: u32,
        load: u32,
        total: u64,
        others: [u64; 6],
    }
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GlobalMemoryStatusEx(status: *mut MemoryStatus) -> i32;
    }
    let mut status = MemoryStatus { length: size_of::<MemoryStatus>() as u32, ..Default::default() };
    // SAFETY: 結構的配置與 MEMORYSTATUSEX 相同，length 已經填好
    if unsafe { GlobalMemoryStatusEx(&mut status) } == 0 {
        return Err(io::Error::last_os_error());
    }
    Ok((status.total + GB / 2) / GB)
}

fn processors() -> io::Result<u32> {
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetActiveProcessorCount(group: u16) -> u32;
    }
    const ALL_PROCESSOR_GROUPS: u16 = 0xffff;
    // SAFETY: 沒有指標參數
    match unsafe { GetActiveProcessorCount(ALL_PROCESSOR_GROUPS) } {
        0 => Err(io::Error::last_os_error()),
        count => Ok(count),
    }
}

/// 讀不到時是 0
fn windows_build() -> u32 {
    let key = RegKey::predef(HKEY_LOCAL_MACHINE).open_subkey(r"SOFTWARE\Microsoft\Windows NT\CurrentVersion");
    let build: Option<String> = key.and_then(|k| k.get_value("CurrentBuildNumber")).ok();
    build.and_then(|b| b.parse().ok()).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn folder(name: &str) -> PathBuf {
        let folder = std::env::temp_dir().join(format!("outpost-wslconfig-{name}-{}", std::process::id()));
        fs::create_dir_all(&folder).unwrap();
        folder
    }

    #[test]
    fn existing_file_is_read_and_never_suggested_as_target() {
        let (profile, other) = (folder("profile"), folder("other"));
        let setup = read(&profile, &other).unwrap();
        assert_eq!((setup.existing, setup.target), (None, profile.join(NAME)));
        assert!(setup.memory > 0 && setup.processors > 0 && setup.windows >= 10240);
        fs::write(profile.join(NAME), "[wsl2]\n").unwrap();
        let setup = read(&profile, &other).unwrap();
        assert_eq!((setup.existing.as_deref(), setup.target), (Some("[wsl2]\n"), other.join(NAME)));
        for next in [".wslconfig-2", ".wslconfig-3"] {
            fs::write(read(&profile, &other).unwrap().target, "").unwrap();
            assert_eq!(read(&profile, &other).unwrap().target, other.join(next));
        }
        fs::write(profile.join(NAME), b"# \xa4\xa4").unwrap();
        assert_eq!(read(&profile, &other).err().unwrap().code, "encoding");
        fs::remove_dir_all(profile).unwrap();
        fs::remove_dir_all(other).unwrap();
    }

    #[test]
    fn decodes_like_wsl() {
        assert_eq!(decode("# 註釋".as_bytes()).as_deref(), Some("# 註釋"));
        assert_eq!(decode("\u{feff}[wsl2]".as_bytes()).as_deref(), Some("[wsl2]"));
        let mut wide: Vec<u8> = "\u{feff}# 註釋".encode_utf16().flat_map(u16::to_le_bytes).collect();
        assert_eq!(decode(&wide).as_deref(), Some("# 註釋"));
        assert_eq!(decode(b"[wsl2]\r\nswap=0\r\n").as_deref(), Some("[wsl2]\r\nswap=0\r\n"));
        assert_eq!(decode(b"[wsl2]\rswap=0"), None);
        wide.pop();
        assert_eq!(decode(&wide), None);
    }

    #[test]
    fn saves_a_new_file_only() {
        let folder = folder("save");
        let path = folder.join(NAME);
        save(&path, "[wsl2]\n# 註釋\nmemory=8GB").unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "[wsl2]\r\n# 註釋\r\nmemory=8GB\r\n");
        save(&folder.join("spaces"), "a=b\\ \n").unwrap();
        assert_eq!(fs::read_to_string(folder.join("spaces")).unwrap(), "a=b\\ \r\n");
        assert_eq!(save(&path, "x").unwrap_err().code, "exists");
        assert_eq!(save(&folder.join("missing").join(NAME), "x").unwrap_err().code, "folder");
        assert!(fs::read_to_string(&path).unwrap().contains("memory"));
        fs::remove_dir_all(folder).unwrap();
    }
}

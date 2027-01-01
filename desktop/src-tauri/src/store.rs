//! 記錄由 outpost 建立的環境。每個 WSL 一個檔案，檔名是 WSL 的識別碼；outpost.cmd 也會建立。
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::{fs, io};

#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Record {
    pub version: Option<String>,
    pub last_backup: Option<u64>,
    pub partial: Option<Partial>,
}

/// 沒有完成的工作。不含密碼，繼續時要重新輸入。
#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Partial {
    pub kind: String,
    pub step: String,
    pub plan: Plan,
    pub log: String,
    /// 沒有完成的選填項目，繼續後仍要列出
    pub warnings: Vec<String>,
    /// 匯出檔已經還原，繼續時不再還原
    pub restored: bool,
}

/// 建立或更新環境時選的內容
#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Plan {
    pub account: String,
    pub location: String,
    pub tools: Vec<String>,
    pub archive: String,
    pub ssh: bool,
    pub git_name: String,
    pub git_email: String,
    pub font: bool,
    /// 更新時使用者確認過的版本
    pub version: String,
}

/// 正在建立、還沒有識別碼的 WSL
#[derive(Deserialize, Serialize)]
pub struct Pending {
    /// 同名的紀錄以它分辨
    pub at: u64,
    /// 超過這個時間才出現的同名 WSL，不當作是桌面版建立的
    pub until: u64,
    pub name: String,
    pub existing: Vec<String>,
    pub partial: Partial,
}

pub fn root() -> PathBuf {
    PathBuf::from(std::env::var_os("LOCALAPPDATA").expect("Windows 一定有 LOCALAPPDATA")).join("outpost")
}

pub struct Store {
    folder: PathBuf,
}

impl Store {
    pub fn new(root: &Path) -> io::Result<Self> {
        let folder = root.join("environments");
        fs::create_dir_all(&folder)?;
        Ok(Self { folder })
    }

    fn file(&self, guid: &str) -> PathBuf {
        self.folder.join(format!("{guid}.json"))
    }

    fn write(&self, name: &str, value: &impl Serialize) -> io::Result<()> {
        let temporary = self.folder.join(format!("{name}.new"));
        fs::write(&temporary, serde_json::to_vec_pretty(value)?)?;
        fs::rename(temporary, self.file(name))
    }

    pub fn get(&self, guid: &str) -> Option<Record> {
        serde_json::from_slice(&fs::read(self.file(guid)).ok()?).ok()
    }

    pub fn update(&self, guid: &str, change: impl FnOnce(&mut Record)) -> io::Result<()> {
        let mut record = self.get(guid).unwrap_or_default();
        change(&mut record);
        self.write(guid, &record)
    }

    pub fn remove(&self, guid: &str) {
        let _ = fs::remove_file(self.file(guid));
    }

    pub fn guids(&self) -> Vec<String> {
        let Ok(entries) = fs::read_dir(&self.folder) else { return Vec::new() };
        let names = entries.flatten().filter_map(|e| e.file_name().into_string().ok());
        names.filter_map(|n| n.strip_suffix(".json").map(str::to_owned)).filter(|n| n.starts_with('{')).collect()
    }

    /// 正在建立的 WSL，可能不只一個：程式被強制關閉後，Windows 仍在背景建立前一個
    pub fn pending(&self) -> Vec<Pending> {
        fs::read(self.file("pending")).ok().and_then(|text| serde_json::from_slice(&text).ok()).unwrap_or_default()
    }

    pub fn set_pending(&self, pending: &[Pending]) -> io::Result<()> {
        if pending.is_empty() {
            self.remove("pending");
            return Ok(());
        }
        self.write("pending", &pending)
    }

    pub fn add_pending(&self, pending: Pending) -> io::Result<()> {
        let mut all = self.pending();
        all.push(pending);
        self.set_pending(&all)
    }

    pub fn drop_pending(&self, done: impl Fn(&Pending) -> bool) -> io::Result<()> {
        let mut all = self.pending();
        all.retain(|p| !done(p));
        self.set_pending(&all)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_records_and_ignores_other_files() {
        let folder = std::env::temp_dir().join(format!("outpost-store-{}", std::process::id()));
        let store = Store::new(&folder).unwrap();
        // outpost.cmd 只寫入空的物件
        fs::write(store.file("{a}"), "{}").unwrap();
        store.update("{a}", |r| r.last_backup = Some(5)).unwrap();
        for (at, name) in [(1, "x"), (2, "y")] {
            store.add_pending(Pending { at, until: 0, name: name.into(), existing: vec![], partial: Partial::default() }).unwrap();
        }
        assert_eq!(store.guids(), ["{a}"]);
        assert_eq!(store.get("{a}").unwrap().last_backup, Some(5));
        let partial = Partial { warnings: vec!["partial".into()], restored: true, ..Partial::default() };
        store.update("{a}", |r| r.partial = Some(partial)).unwrap();
        let partial = store.get("{a}").unwrap().partial.unwrap();
        assert_eq!((partial.warnings, partial.restored), (vec!["partial".into()], true));
        // 第二個建立完成時，第一個的紀錄還在
        store.drop_pending(|p| p.name == "y").unwrap();
        assert_eq!(store.pending().iter().map(|p| p.name.as_str()).collect::<Vec<_>>(), ["x"]);
        store.drop_pending(|p| p.name == "x").unwrap();
        assert!(store.pending().is_empty() && !store.file("pending").exists());
        fs::remove_dir_all(folder).unwrap();
    }
}

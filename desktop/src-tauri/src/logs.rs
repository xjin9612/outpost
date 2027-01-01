//! 日誌：每次操作一個檔案，第一行是操作的內容，最後一行是結果；app.log 是程式本身的紀錄。
use serde::{Deserialize, Serialize};
use std::fs::{self, File, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

const KEEP: usize = 30;
const APP_LIMIT: u64 = 1024 * 1024;

#[derive(Clone, Deserialize, Serialize)]
pub struct Entry {
    #[serde(default)]
    pub id: String,
    pub kind: String,
    pub name: String,
    pub at: u64,
    #[serde(default)]
    pub state: String,
}

#[derive(Deserialize, Serialize)]
struct End {
    state: String,
}

pub fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64)
}

fn clock() -> String {
    #[repr(C)]
    #[derive(Default)]
    struct SystemTime([u16; 8]);
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetLocalTime(time: *mut SystemTime);
    }
    let mut time = SystemTime::default();
    // SAFETY: 結構大小與 Windows 的 SYSTEMTIME 相同，函式只會寫入它
    unsafe { GetLocalTime(&mut time) };
    let [.., hour, minute, second, _] = time.0;
    format!("{hour:02}:{minute:02}:{second:02}")
}

/// 去掉終端機的控制碼、退格與進度條；沒有內容時回傳 None
pub fn clean(line: &str) -> Option<String> {
    let mut result = String::new();
    let mut chars = line.chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '\x1b' => match chars.next() {
                Some('[') => while chars.next().is_some_and(|c| !('@'..='~').contains(&c)) {},
                Some(']') => while chars.next().is_some_and(|c| c != '\x07' && c != '\\') {},
                _ => {}
            },
            '\t' => result.push(' '),
            c if c.is_control() => {}
            c => result.push(c),
        }
    }
    let text = result.trim_end();
    let progress = text.starts_with('[') && text.ends_with(']') && text.contains('%');
    (!text.trim().is_empty() && !progress).then(|| text.to_owned())
}

pub struct Log {
    pub id: String,
    file: Mutex<File>,
}

impl Log {
    /// 加上時間寫入一行，回傳寫入的內容
    pub fn line(&self, text: &str) -> String {
        let line = format!("{}  {text}", clock());
        let _ = writeln!(self.file.lock().unwrap(), "{line}");
        line
    }

    pub fn end(&self, state: &str) {
        let end = serde_json::to_string(&End { state: state.into() }).unwrap_or_default();
        let _ = writeln!(self.file.lock().unwrap(), "{end}");
    }
}

pub struct Logs {
    pub folder: PathBuf,
}

impl Logs {
    pub fn new(root: &Path) -> io::Result<Self> {
        let folder = root.join("logs");
        fs::create_dir_all(&folder)?;
        let app = folder.join("app.log");
        if fs::metadata(&app).is_ok_and(|m| m.len() > APP_LIMIT) {
            fs::rename(&app, folder.join("app.old.log"))?;
        }
        Ok(Self { folder })
    }

    pub fn app(&self, text: &str) {
        if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(self.folder.join("app.log")) {
            let _ = writeln!(file, "{}  {text}", clock());
        }
    }

    fn files(&self) -> Vec<String> {
        let Ok(entries) = fs::read_dir(&self.folder) else { return Vec::new() };
        let names = entries.flatten().filter_map(|e| e.file_name().into_string().ok());
        let mut names: Vec<_> = names.filter(|n| n.starts_with(|c: char| c.is_ascii_digit()) && n.ends_with(".log")).collect();
        names.sort_unstable_by(|a, b| b.cmp(a));
        names
    }

    pub fn create(&self, kind: &str, name: &str) -> io::Result<Log> {
        for old in self.files().into_iter().skip(KEEP - 1) {
            fs::remove_file(self.folder.join(old))?;
        }
        let at = now();
        let id = format!("{at}-{kind}-{name}.log");
        let mut file = File::create_new(self.folder.join(&id))?;
        let entry = Entry { id: String::new(), kind: kind.into(), name: name.into(), at, state: String::new() };
        writeln!(file, "{}", serde_json::to_string(&entry)?)?;
        Ok(Log { id, file: Mutex::new(file) })
    }

    /// 接續寫入同一個檔案，例如從失敗的步驟重試
    pub fn reopen(&self, id: &str) -> io::Result<Log> {
        let file = OpenOptions::new().append(true).open(self.folder.join(id))?;
        Ok(Log { id: id.into(), file: Mutex::new(file) })
    }

    /// active 是正在寫入的紀錄
    pub fn list(&self, active: Option<&str>) -> Vec<Entry> {
        let files = self.files().into_iter();
        files
            .filter_map(|id| {
                let text = String::from_utf8_lossy(&fs::read(self.folder.join(&id)).ok()?).into_owned();
                let mut lines = text.lines();
                let mut entry: Entry = serde_json::from_str(lines.next()?).ok()?;
                // 第一行不是結果。沒有結果表示程式被強制關閉
                let end = lines.last().and_then(|l| serde_json::from_str::<End>(l).ok());
                entry.state = end.map_or_else(|| "stopped".into(), |e| e.state);
                if active == Some(id.as_str()) {
                    entry.state = "working".into();
                }
                entry.id = id;
                Some(entry)
            })
            .collect()
    }

    /// 日誌的內容，不含第一行與結果
    pub fn read(&self, id: &str) -> io::Result<Vec<String>> {
        if id != "app.log" && !self.files().iter().any(|f| f == id) {
            return Err(io::ErrorKind::NotFound.into());
        }
        let text = String::from_utf8_lossy(&fs::read(self.folder.join(id))?).into_owned();
        Ok(text.lines().filter(|l| !l.starts_with('{')).map(str::to_owned).collect())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clean_removes_terminal_codes_and_progress() {
        assert_eq!(clean("\x1b[1m== base\x1b[0m\r").as_deref(), Some("== base"));
        assert_eq!(clean("\x1b]3008;start=1\x1b\\text").as_deref(), Some("text"));
        assert_eq!(clean("   安裝 套件"), Some("   安裝 套件".into()));
        assert_eq!(clean("[=====      8.9%        ]"), None);
        assert_eq!(clean("\x1b[F\x1b[K  "), None);
    }

    #[test]
    fn lists_newest_first_and_keeps_limited_number() {
        let root = std::env::temp_dir().join(format!("outpost-logs-{}", std::process::id()));
        let logs = Logs::new(&root).unwrap();
        logs.app("INFO  start");
        for i in 0..KEEP + 2 {
            fs::write(logs.folder.join(format!("{:013}-create-x.log", i + 1)), "{\"kind\":\"create\",\"name\":\"x\",\"at\":1}\n").unwrap();
        }
        let log = logs.create("update", "dev").unwrap();
        // 還沒有任何內容時被強制關閉，以及正在進行
        assert_eq!(logs.list(None)[0].state, "stopped");
        assert_eq!(logs.list(Some(&log.id)).iter().filter(|e| e.state == "working").count(), 1);
        log.line("== base");
        assert_eq!(logs.list(None)[0].state, "stopped");
        log.end("failed");
        let list = logs.list(None);
        assert_eq!((list.len(), list[0].kind.as_str(), list[0].state.as_str()), (KEEP, "update", "failed"));
        assert!(logs.read(&log.id).unwrap()[0].ends_with("  == base"));
        assert_eq!(logs.read(&log.id).unwrap().len(), 1);
        assert_eq!(logs.read("app.log").unwrap().len(), 1);
        assert!(logs.read(r"..\environments\x.json").is_err());
        fs::remove_dir_all(root).unwrap();
    }
}

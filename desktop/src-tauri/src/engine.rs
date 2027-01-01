//! 執行工作：建立、更新、補裝、備份、還原與壓縮。同一時間只做一件。
use crate::fonts;
use crate::image;
use crate::logs::{Log, Logs, clean, now};
use crate::store::{Partial, Pending, Plan, Record, Store};
use crate::wsl::{self, Distro};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::fs::{File, OpenOptions};
use std::io::{self, Read, Write};
use std::os::windows::ffi::OsStrExt;
use std::os::windows::fs::{MetadataExt, OpenOptionsExt};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, mpsc};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

const DISTRO: &str = "Ubuntu-26.04";
/// 程式被強制關閉後，等待 WSL 在背景建立完成的時間（毫秒）。由 WSL 自己下載時需要比較久
const IMPORT_LIMIT: u64 = 600_000;
const DOWNLOAD_LIMIT: u64 = 3_600_000;
const FILE_ATTRIBUTE_SPARSE_FILE: u32 = 0x200;
const ERROR_SHARING_VIOLATION: i32 = 32;
const CURL_NO_RESUME: i32 = 33;
/// outpost import --plan 與 update --to 的結束碼：和確認時不同，沒有修改任何東西
const CHANGED: i32 = 3;
const OUTPOST: &str = "~/.local/share/outpost/lib/outpost";
const DOCKER: &str = "~/.local/share/outpost/lib/outpost-docker";
const INSTALL: &str = "~/.local/share/outpost/scripts/install.sh";
/// 換成要執行的程式；args 的第一項是程式路徑
const EXEC: &str = "import os;os.environ.update(j['env']);p=os.path.expanduser(j['args'][0]);os.execv(p,[p,*j['args'][1:]])";
const RUN: &str = include_str!("linux/run.py");
const USER: &str = include_str!("linux/user.py");
const CLONE: &str = include_str!("linux/clone.py");
const FILE: &str = include_str!("linux/file.py");
const LINKS: &str = include_str!("linux/links.py");

/// install.sh 的步驟，依執行順序
const TOOLS: [&str; 12] = ["base", "cli", "git", "python", "node", "java", "db", "sync", "fonts", "shell", "monitor", "docker"];
const REQUIRED: [&str; 5] = ["base", "cli", "git", "sync", "shell"];

/// 失敗的原因。code 由介面翻譯，detail 是原始訊息
#[derive(Debug, Serialize)]
pub struct Fault {
    pub code: &'static str,
    pub detail: String,
}

impl Fault {
    pub fn new(code: &'static str, detail: impl Into<String>) -> Self {
        Self { code, detail: detail.into() }
    }
}

impl From<io::Error> for Fault {
    fn from(error: io::Error) -> Self {
        Self::new("system", error.to_string())
    }
}

type Outcome<T> = Result<T, Fault>;

#[derive(Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Request {
    pub kind: String,
    pub name: String,
    pub plan: Plan,
    pub password: String,
    pub archive_password: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Job {
    pub kind: String,
    pub name: String,
    pub steps: Vec<String>,
    pub index: usize,
    /// working、done、failed 或 stopped
    pub state: &'static str,
    pub started: u64,
    pub finished: Option<u64>,
    pub error: Option<String>,
    /// 沒有完成的選填項目
    pub warnings: Vec<String>,
    /// 執行過但沒有安裝的步驟，例如另一個 WSL 已有 Docker 服務；完成檢查之後才有內容
    pub skipped: Vec<String>,
    /// 匯出檔已經還原，包括只還原一部分；繼續時不再還原
    pub restored: bool,
    /// WSL 已經建立，停止後會保留
    pub created: bool,
    pub log: String,
}

struct Active {
    job: Job,
    request: Request,
}

pub struct Engine {
    pub app: AppHandle,
    pub store: Store,
    pub logs: Logs,
    pub repo: String,
    /// 存放 Ubuntu 映像檔的資料夾
    pub images: PathBuf,
    busy: Mutex<Option<&'static str>>,
    /// 正在寫入的紀錄
    recording: Mutex<Option<String>>,
    active: Mutex<Option<Active>>,
    input: Mutex<Option<ChildStdin>>,
    child: Mutex<Option<Child>>,
    stopping: AtomicBool,
}

pub struct Busy<'a>(&'a Engine);

impl Drop for Busy<'_> {
    fn drop(&mut self) {
        *self.0.recording.lock().unwrap() = None;
        *self.0.busy.lock().unwrap() = None;
        let _ = self.0.app.emit("idle", ());
    }
}

fn plan_steps(kind: &str, plan: &Plan) -> Vec<String> {
    let mut steps = match kind {
        "create" => vec!["setup", "user", "download"],
        "move" => return vec!["setup".into(), "check".into()],
        "update" => vec!["download"],
        _ => vec![],
    };
    let tools = TOOLS.iter().filter(|t| plan.tools.iter().any(|p| p == *t) || kind == "create" && REQUIRED.contains(t));
    steps.extend(tools);
    if kind == "create" {
        let extras = !plan.archive.is_empty() || plan.ssh || plan.font || !plan.git_name.is_empty() || !plan.git_email.is_empty();
        if extras {
            steps.push("extras");
        }
        steps.push("restart");
    } else {
        steps.push("check");
    }
    steps.into_iter().map(str::to_owned).collect()
}

/// 從 index 開始還要執行的 install.sh 步驟，以逗號分隔
fn remaining_tools(steps: &[String], index: usize) -> String {
    let rest = steps[index..].iter().map(String::as_str).filter(|s| TOOLS.contains(s));
    rest.collect::<Vec<_>>().join(",")
}

/// 同名的 WSL 是上次建立的，只是還沒有完成轉換成 WSL 2
fn unconverted(record: Option<Record>) -> bool {
    record.and_then(|r| r.partial).is_some_and(|p| matches!(p.kind.as_str(), "create" | "move") && p.step == "setup")
}

/// 建立 WSL 並轉換成 WSL 2。只有建立途中停止時才執行 abandon
fn establish(
    found: Option<Distro>,
    create: impl FnOnce() -> Outcome<Distro>,
    convert: impl FnOnce(&Distro) -> Outcome<()>,
    abandon: impl FnOnce(),
) -> Outcome<()> {
    let created = found.map_or_else(create, Ok);
    if matches!(&created, Err(f) if f.code == "stopped") {
        abandon();
    }
    let distro = created?;
    if distro.wsl2 { Ok(()) } else { convert(&distro) }
}

/// 停止後找出同名的 WSL。看到它正在匯入，才能確定是這次建立的
fn left_behind(look: impl Fn() -> Option<Distro>, wait: impl Fn()) -> Option<Distro> {
    let mut found = None;
    for _ in 0..20 {
        found = look();
        if found.as_ref().is_some_and(|d| d.installing) {
            break;
        }
        wait();
    }
    found
}

fn length(path: &Path) -> u64 {
    std::fs::metadata(path).map_or(0, |m| m.len())
}

/// 中斷時接著下載。有進展就繼續，連續三次都沒有進展才放棄；重試沒有用的錯誤立刻回傳
fn persist(mut attempt: impl FnMut() -> Outcome<(i32, String)>, length: impl Fn() -> u64, wait: impl Fn()) -> Outcome<(i32, String)> {
    // HTTP 錯誤、寫入失敗、不支援續傳
    const FINAL: [i32; 3] = [22, 23, CURL_NO_RESUME];
    let (mut idle, mut reached) = (0, length());
    loop {
        let (code, last) = attempt()?;
        idle = if length() > reached { 0 } else { idle + 1 };
        reached = length();
        if code == 0 || FINAL.contains(&code) || idle == 3 {
            return Ok((code, last));
        }
        wait();
    }
}

/// 把已經出現的 WSL 配對到建立它的紀錄。回傳要記成未完成的環境，以及還沒出現、要繼續等的紀錄
fn match_pending(pending: Vec<Pending>, distros: &[Distro], now: u64) -> (Vec<(String, Partial)>, Vec<Pending>) {
    let (mut found, mut waiting) = (Vec::new(), Vec::new());
    for entry in pending.into_iter().filter(|p| now <= p.until) {
        let distro = distros.iter().find(|d| d.name.eq_ignore_ascii_case(&entry.name) && !entry.existing.contains(&d.guid));
        match distro {
            Some(distro) => found.push((distro.guid.clone(), entry.partial)),
            None => waiting.push(entry),
        }
    }
    (found, waiting)
}

fn same(found: Option<Distro>, guid: &str) -> Option<Distro> {
    found.filter(|d| d.guid == guid)
}

/// 取消註冊並移除環境的紀錄，失敗時保留紀錄。
/// 檔案被其他程式占用時，WSL 仍回報成功，所以回傳還留著的虛擬硬碟或 WSL 1 的檔案
fn unregistered(
    store: &Store,
    distro: &Distro,
    unregister: impl FnOnce() -> Outcome<()>,
    listed: impl FnOnce() -> bool,
) -> Outcome<Option<PathBuf>> {
    unregister()?;
    if listed() {
        return Err(Fault::new("failed", ""));
    }
    store.remove(&distro.guid);
    let files = if distro.wsl2 { distro.disk.clone() } else { distro.disk.with_file_name("rootfs") };
    // 查不到時當作還在，由使用者確認
    Ok(Some(files).filter(|path| path.try_exists().unwrap_or(true)))
}

/// outpost status 的結果中，狀態是 state 的步驟
fn in_state(status: &Value, steps: &[String], state: &str) -> Vec<String> {
    steps.iter().filter(|s| status["steps"][s.as_str()]["state"] == state).cloned().collect()
}

/// adopt 的判斷結果；WSL 自己的訊息是 None
fn belongs(line: &str) -> Option<bool> {
    match line {
        "outpost" => Some(true),
        "other" => Some(false),
        _ => None,
    }
}

/// 缺少的步驟補裝一次，仍然缺少才算失敗
fn settle(missing: impl Fn() -> Outcome<Vec<String>>, repair: impl FnOnce(&str) -> Outcome<()>) -> Outcome<()> {
    let found = missing()?;
    if found.is_empty() {
        return Ok(());
    }
    repair(&found.join(","))?;
    let left = missing()?;
    if left.is_empty() { Ok(()) } else { Err(Fault::new("incomplete", left.join(", "))) }
}

/// 重新執行選填項目時仍然成立的警告。匯出檔還原過就不再還原，其他項目都會重新執行
fn standing(warnings: &[String], restored: bool) -> Vec<String> {
    warnings.iter().filter(|w| restored && *w == "partial").cloned().collect()
}

/// outpost export 略過的項目；其他輸出是 None
fn skipped(line: &str) -> Option<String> {
    let (path, _reason) = line.strip_prefix("  略過 ")?.rsplit_once('：')?;
    Some(path.to_owned())
}

pub fn is_sparse(disk: &Path) -> io::Result<bool> {
    Ok(std::fs::metadata(disk)?.file_attributes() & FILE_ATTRIBUTE_SPARSE_FILE != 0)
}

fn parse(line: &str) -> Outcome<Value> {
    serde_json::from_str(line).map_err(|e| Fault::new("failed", e.to_string()))
}

/// 更名；新的檔名已經存在時失敗，不取代它。std::fs::rename 會直接取代
fn rename_new(from: &Path, to: &Path) -> io::Result<()> {
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn MoveFileExW(from: *const u16, to: *const u16, flags: u32) -> i32;
    }
    let wide = |path: &Path| path.as_os_str().encode_wide().chain([0]).collect::<Vec<_>>();
    let (from, to) = (wide(from), wide(to));
    // SAFETY: 兩個路徑都是以 0 結尾的 UTF-16 字串，呼叫期間有效
    if unsafe { MoveFileExW(from.as_ptr(), to.as_ptr(), 0) } == 0 { Err(io::Error::last_os_error()) } else { Ok(()) }
}

/// 寫完整後才換成正式檔名。只動自己建立的檔案，同名的其他檔案保持原樣。write 回傳 false 表示沒有寫完整
fn save(target: &Path, write: impl FnOnce(&mut File) -> io::Result<bool>) -> Outcome<()> {
    let folder = target.parent().ok_or_else(|| Fault::new("folder", ""))?;
    let taken = |e: &io::Error| e.kind() == io::ErrorKind::AlreadyExists;
    let start = now();
    let (temporary, mut file) = (start..)
        .map(|n| folder.join(format!(".outpost-{n}.tmp")))
        .map(|path| (File::create_new(&path), path))
        .find(|(file, _)| !matches!(file, Err(e) if taken(e)))
        .map(|(file, path)| file.map(|f| (path, f)))
        .ok_or_else(|| Fault::new("system", ""))??;
    let written = write(&mut file);
    drop(file);
    let written = written.and_then(|complete| if complete { Ok(()) } else { Err(io::Error::other("incomplete")) });
    publish(&temporary, target, written.map_err(Fault::from))
}

/// 把寫好的暫存檔換成正式檔名，不取代同名的檔案。沒有寫好或換不了時刪掉暫存檔
fn publish(temporary: &Path, target: &Path, written: Outcome<()>) -> Outcome<()> {
    let rename = || {
        rename_new(temporary, target).map_err(|error| match error.kind() {
            io::ErrorKind::AlreadyExists => Fault::new("exists", target.display().to_string()),
            _ => Fault::from(error),
        })
    };
    written.and_then(|()| rename()).inspect_err(|_| {
        let _ = std::fs::remove_file(temporary);
    })
}

fn looks_like_error(line: &str) -> bool {
    let line = line.trim_start().to_lowercase();
    ["✗", "e:", "error", "fatal", "錯誤", "curl: ("].iter().any(|p| line.starts_with(p))
}

/// WSL 以系統訊息說明要重新開機，結束碼仍是 0。訊息的語言由 Windows 決定，所以和系統的文字比對
fn asks_to_restart(line: &str) -> bool {
    const ERROR_SUCCESS_REBOOT_REQUIRED: i32 = 3010;
    let words = |text: &str| text.split_whitespace().collect::<String>();
    let message = io::Error::from_raw_os_error(ERROR_SUCCESS_REBOOT_REQUIRED).to_string();
    let message = words(message.split(" (os error").next().unwrap_or_default());
    !message.is_empty() && words(line).contains(&message)
}

/// 把輸出依換行與歸位字元切成行，去掉控制碼後交給 send
fn split_lines(mut source: impl Read, send: impl Fn(String)) {
    let mut pending = Vec::new();
    let mut buffer = [0; 8192];
    while let Ok(count @ 1..) = source.read(&mut buffer) {
        for &byte in &buffer[..count] {
            if byte == b'\n' || byte == b'\r' {
                if let Some(line) = clean(&String::from_utf8_lossy(&pending)) {
                    send(line);
                }
                pending.clear();
            } else {
                pending.push(byte);
            }
        }
    }
    if let Some(line) = clean(&String::from_utf8_lossy(&pending)) {
        send(line);
    }
}

impl Engine {
    pub fn new(app: AppHandle, store: Store, logs: Logs, repo: String, images: PathBuf) -> Self {
        Self {
            app,
            store,
            logs,
            repo,
            images,
            busy: Mutex::default(),
            recording: Mutex::default(),
            active: Mutex::default(),
            input: Mutex::default(),
            child: Mutex::default(),
            stopping: AtomicBool::new(false),
        }
    }

    /// 建立 WSL 時程式被強制結束，Windows 仍會在背景裝完。出現之後，把它記成未完成的環境
    pub fn recover(&self) {
        if self.busy().is_some() {
            return;
        }
        let pending = self.store.pending();
        if pending.is_empty() {
            return;
        }
        let (found, waiting) = match_pending(pending, &wsl::distros(), now());
        for (guid, partial) in found {
            let _ = self.store.update(&guid, |r| r.partial = Some(partial));
        }
        let _ = self.store.set_pending(&waiting);
    }

    pub fn begin(&self, what: &'static str) -> Outcome<Busy<'_>> {
        let mut busy = self.busy.lock().unwrap();
        if busy.is_some() {
            return Err(Fault::new("busy", ""));
        }
        *busy = Some(what);
        self.stopping.store(false, Ordering::SeqCst);
        Ok(Busy(self))
    }

    pub fn busy(&self) -> Option<&'static str> {
        *self.busy.lock().unwrap()
    }

    pub fn recording(&self) -> Option<String> {
        self.recording.lock().unwrap().clone()
    }

    pub fn job(&self) -> Option<Job> {
        self.active.lock().unwrap().as_ref().map(|a| a.job.clone())
    }

    fn change(&self, change: impl FnOnce(&mut Job)) {
        let mut active = self.active.lock().unwrap();
        if let Some(active) = active.as_mut() {
            change(&mut active.job);
            let _ = self.app.emit("job", &active.job);
        }
    }

    fn write(&self, log: &Log, text: &str) {
        let line = log.line(text);
        let _ = self.app.emit("line", json!({ "log": log.id, "line": line }));
    }

    /// 執行指令並逐行記錄，回傳結束碼。input 寫入標準輸入；keep 時保持開啟，關閉它就是要求停止
    fn run(&self, log: &Log, mut command: Command, input: &[u8], keep: bool, mut each: impl FnMut(&str)) -> Outcome<i32> {
        let mut child = command.stdout(Stdio::piped()).stderr(Stdio::piped()).spawn()?;
        let (stdout, stderr) = (child.stdout.take(), child.stderr.take());
        if let Some(mut stdin) = child.stdin.take() {
            stdin.write_all(input)?;
            if keep {
                *self.input.lock().unwrap() = Some(stdin);
            }
        }
        *self.child.lock().unwrap() = Some(child);
        let (sender, lines) = mpsc::channel();
        std::thread::scope(|scope| {
            let other = sender.clone();
            scope.spawn(move || stdout.map(|s| split_lines(s, |l| drop(sender.send(l)))));
            scope.spawn(move || stderr.map(|s| split_lines(s, |l| drop(other.send(l)))));
            for line in lines {
                self.write(log, &line);
                each(&line);
            }
        });
        self.input.lock().unwrap().take();
        let child = self.child.lock().unwrap().take();
        let code = child.map_or(Ok(None), |mut c| c.wait().map(|s| s.code()))?;
        if self.stopping.load(Ordering::SeqCst) {
            return Err(Fault::new("stopped", ""));
        }
        Ok(code.unwrap_or(-1))
    }

    /// 在虛擬終端機執行指令，需要密碼時代為回答
    fn unattended(&self, log: &Log, name: &str, args: &[&str], password: &str, each: impl FnMut(&str)) -> Outcome<i32> {
        let data = json!({ "args": args, "password": password, "env": { "OUTPOST_REPO": self.repo } });
        self.run(log, wsl::python(name, false), &wsl::python_input(RUN, data), true, each)
    }

    fn check(&self, log: &Log, command: Command, input: &[u8]) -> Outcome<()> {
        let mut last = String::new();
        match self.run(log, command, input, false, |l| last = l.to_owned())? {
            0 => Ok(()),
            _ => Err(Fault::new("failed", last)),
        }
    }

    pub fn start(self: &Arc<Self>, request: Request) -> Outcome<()> {
        let steps = plan_steps(&request.kind, &request.plan);
        self.launch(request, steps, 0, Partial::default())
    }

    /// account 是空的時沿用原本的帳號；帳號設定完成之後不能更換
    pub fn resume(self: &Arc<Self>, name: &str, password: String, archive_password: String, account: String) -> Outcome<()> {
        let distro = wsl::find(name).ok_or_else(|| Fault::new("gone", name))?;
        let mut partial = self.store.get(&distro.guid).and_then(|r| r.partial).ok_or_else(|| Fault::new("gone", name))?;
        if !account.is_empty() && matches!(partial.step.as_str(), "setup" | "user") {
            partial.plan.account = account;
        }
        let steps = plan_steps(&partial.kind, &partial.plan);
        let index = steps.iter().position(|s| *s == partial.step).unwrap_or(0);
        let request = Request { kind: partial.kind.clone(), name: distro.name, plan: partial.plan.clone(), password, archive_password };
        self.launch(request, steps, index, partial)
    }

    /// 從失敗的步驟重試，沿用這次輸入的密碼
    pub fn retry(self: &Arc<Self>) -> Outcome<()> {
        let active = self.active.lock().unwrap().take().filter(|a| a.job.state == "failed");
        let Active { job, request } = active.ok_or_else(|| Fault::new("gone", ""))?;
        let previous = Partial { log: job.log, warnings: job.warnings, restored: job.restored, ..Partial::default() };
        self.launch(request, job.steps, job.index, previous)
    }

    /// previous 是先前執行的紀錄；第一次執行時是空的
    fn launch(self: &Arc<Self>, request: Request, steps: Vec<String>, index: usize, previous: Partial) -> Outcome<()> {
        let busy = self.begin("job")?;
        if wsl::find(&request.name).is_some_and(|d| d.installing) {
            return Err(Fault::new("importing", ""));
        }
        // 帳號已經存在時才驗證；建立帳號之前，這是要設定的新密碼。搬移沿用原本的帳號，用不到密碼
        if request.kind != "move" && !matches!(steps[index].as_str(), "setup" | "user") {
            let data = json!({ "args": ["sudo", "-k", "true"], "password": request.password, "env": {} });
            let mut child = wsl::python(&request.name, false).stdout(Stdio::null()).stderr(Stdio::null()).spawn()?;
            let mut stdin = child.stdin.take().ok_or_else(|| Fault::new("system", ""))?;
            stdin.write_all(&wsl::python_input(RUN, data))?;
            if !child.wait()?.success() {
                return Err(Fault::new("password", ""));
            }
        }
        let log = match Some(previous.log).filter(|id| !id.is_empty()).and_then(|id| self.logs.reopen(&id).ok()) {
            Some(log) => log,
            None => self.logs.create(&request.kind, &request.name)?,
        };
        *self.recording.lock().unwrap() = Some(log.id.clone());
        let job = Job {
            kind: request.kind.clone(),
            name: request.name.clone(),
            steps,
            index,
            state: "working",
            started: now(),
            finished: None,
            error: None,
            warnings: previous.warnings,
            skipped: Vec::new(),
            restored: previous.restored,
            created: false,
            log: log.id.clone(),
        };
        *self.active.lock().unwrap() = Some(Active { job, request: request.clone() });
        self.change(|_| {});
        std::mem::forget(busy);
        let engine = Arc::clone(self);
        std::thread::spawn(move || {
            let result = engine.work(&request, &log);
            engine.conclude(result, &log);
            drop(Busy(&engine));
            engine.change(|_| {});
        });
        Ok(())
    }

    fn step(&self) -> (String, usize) {
        let job = self.job().expect("執行中一定有工作");
        (job.steps[job.index].clone(), job.index)
    }

    /// 換到指定的步驟，並記下來供中斷後繼續
    fn reach(&self, request: &Request, index: usize) {
        self.change(|job| job.index = index);
        self.remember(request);
    }

    fn remember(&self, request: &Request) {
        let Some(job) = self.job() else { return };
        let step = job.steps[job.index].clone();
        let (kind, plan) = (request.kind.clone(), request.plan.clone());
        let partial = Partial { kind, step, plan, log: job.log, warnings: job.warnings, restored: job.restored };
        if let Some(distro) = wsl::find(&request.name) {
            let _ = self.store.update(&distro.guid, |r| r.partial = Some(partial));
        }
    }

    fn work(&self, request: &Request, log: &Log) -> Outcome<()> {
        loop {
            let (step, index) = self.step();
            if step != "setup" {
                self.remember(request);
            }
            if !TOOLS.contains(&step.as_str()) {
                self.write(log, &format!("INFO   {step}"));
            }
            match step.as_str() {
                "setup" => self.setup(request, log)?,
                "user" => self.create_user(request, log)?,
                "download" if request.kind == "create" => {
                    let data = json!({ "repo": self.repo });
                    self.check(log, wsl::python(&request.name, false), &wsl::python_input(CLONE, data))?;
                }
                "extras" => self.extras(request, log)?,
                "check" if request.kind == "move" => self.adopt(request, log)?,
                "restart" | "check" => self.verify(request, log)?,
                _ => {
                    self.install(request, log, index)?;
                    continue;
                }
            }
            if index + 1 == self.job().map_or(0, |j| j.steps.len()) {
                return Ok(());
            }
            self.reach(request, index + 1);
        }
    }

    fn setup(&self, request: &Request, log: &Log) -> Outcome<()> {
        let found = wsl::find(&request.name);
        if found.as_ref().is_some_and(|d| !unconverted(self.store.get(&d.guid))) {
            return Err(Fault::new("duplicate", &request.name));
        }
        let image = match request.kind.as_str() {
            _ if found.is_some() => None,
            "move" => {
                File::open(&request.plan.archive).map_err(|e| Fault::new("archive", e.to_string()))?;
                Some(PathBuf::from(&request.plan.archive))
            }
            _ => self.image(log)?,
        };
        if found.is_none() && wsl::find(&request.name).is_some() {
            return Err(Fault::new("duplicate", &request.name));
        }
        let guids = wsl::distros().into_iter().map(|d| d.guid);
        let others: Vec<_> = guids.filter(|guid| found.as_ref().is_none_or(|d| d.guid != *guid)).collect();
        let partial = Partial {
            kind: request.kind.clone(),
            step: "setup".into(),
            plan: request.plan.clone(),
            log: log.id.clone(),
            ..Partial::default()
        };
        self.change(|job| job.created = found.is_some());
        let create = || {
            let distro = self.create(request, log, image.as_deref(), &others, &partial)?;
            self.change(|job| job.created = true);
            Ok(distro)
        };
        let convert = |distro: &Distro| self.check(log, wsl::wsl(&["--set-version", &distro.name, "2"]), &[]);
        establish(found, create, convert, || self.abandon(request, log, &others, &partial))
    }

    /// 結束 wsl.exe 之後，WSL 仍會在背景匯入完，期間不能移除。記成未完成的環境，由使用者繼續或刪除。
    /// 沒有看到匯入的同名 WSL，可能是使用者在這段期間自己建立的，不動它
    fn abandon(&self, request: &Request, log: &Log, others: &[String], partial: &Partial) {
        let look = || wsl::find(&request.name).filter(|d| !others.contains(&d.guid));
        let Some(distro) = left_behind(look, || std::thread::sleep(Duration::from_millis(100))) else { return };
        if distro.installing {
            let _ = self.store.update(&distro.guid, |r| r.partial = Some(partial.clone()));
            self.change(|job| job.created = true);
            self.write(log, "WARN   Windows is still importing the WSL in the background");
        } else {
            self.change(|job| job.warnings.push("left".into()));
            self.write(log, "WARN   Left a WSL with the same name alone");
        }
    }

    /// 建立 WSL 並記成未完成的環境。others 是開始之前已有的 WSL；沒有 image 時由 WSL 自己下載
    fn create(&self, request: &Request, log: &Log, image: Option<&Path>, others: &[String], partial: &Partial) -> Outcome<Distro> {
        let at = now();
        // 搬移檔可能有數十 GB
        let quick = image.is_some() && request.kind != "move";
        let until = at + if quick { IMPORT_LIMIT } else { DOWNLOAD_LIMIT };
        self.store.add_pending(Pending { at, until, name: request.name.clone(), existing: others.to_vec(), partial: partial.clone() })?;
        let image = image.map(|path| path.display().to_string());
        let source = image.as_deref().map_or(vec![DISTRO], |path| vec!["--from-file", path]);
        let mut args = [&["--install"], &source[..], &["--name", &request.name, "--no-launch"]].concat();
        if !request.plan.location.is_empty() {
            args.extend(["--location", &request.plan.location]);
        }
        let result = self.check(log, wsl::wsl(&args), &[]).or_else(|fault| {
            let restart = image.is_some() && fault.code == "failed" && self.needs_restart(log)?;
            Err(if restart { Fault::new("reboot", "") } else { fault })
        });
        let created = result.and_then(|()| {
            // 需要重新開機時，wsl --install 回傳成功，但沒有建立
            let distro = wsl::find(&request.name).ok_or_else(|| Fault::new("reboot", ""))?;
            self.store.update(&distro.guid, |r| r.partial = Some(partial.clone()))?;
            Ok(distro)
        });
        // 建立成功時，先前同名的紀錄也不再需要；失敗時它可能還在背景建立
        self.store.drop_pending(|p| p.name == request.name && (p.at == at || created.is_ok()))?;
        created
    }

    /// --from-file 不檢查 Windows 的功能是否啟用，所以失敗後才檢查。缺少時這個指令會啟用，都有時不做任何事
    fn needs_restart(&self, log: &Log) -> Outcome<bool> {
        let mut restart = false;
        self.run(log, wsl::wsl(&["--install", "--no-distribution"]), &[], false, |line| restart |= asks_to_restart(line))?;
        Ok(restart)
    }

    /// 取得 Ubuntu 的映像檔，已經存好的直接使用。由自己下載，因為 wsl --install 用完就刪，也不回報進度。
    /// 查不到清單也沒有存好的檔案時回傳 None，改由 WSL 下載：它會使用 Windows 的代理設定，curl 不會
    fn image(&self, log: &Log) -> Outcome<Option<PathBuf>> {
        let ask = |args: &[&str]| {
            let output = wsl::system("curl.exe", args, &[]).output().ok().filter(|o| o.status.success())?;
            Some(String::from_utf8_lossy(&output.stdout).into_owned())
        };
        let manifest = ask(&["-fsSL", "--max-time", "20", image::MANIFEST]);
        let found = manifest.and_then(|text| image::parse(&text, DISTRO));
        if found.is_none() {
            self.write(log, "WARN   Could not read the list of distributions");
        }
        let size = |url: &str| image::content_length(&ask(&["-fsSIL", "--max-time", "20", url])?);
        let path = image::prepare(&self.images, found.as_ref(), size, |url, part, total| self.fetch_image(log, url, part, total))?;
        let source = path.as_ref().map_or_else(|| "downloaded by WSL".to_owned(), |path| path.display().to_string());
        self.write(log, &format!("INFO   Ubuntu image: {source}"));
        Ok(path)
    }

    fn fetch_image(&self, log: &Log, url: &str, part: &Path, total: Option<u64>) -> Outcome<()> {
        // 程式被強制結束時，先前的 curl 可能還在寫入同一個檔案
        let alone = OpenOptions::new().create(true).append(true).share_mode(0).open(part);
        match alone {
            Err(error) if error.raw_os_error() == Some(ERROR_SHARING_VIOLATION) => return Err(Fault::new("downloading", "")),
            other => drop(other?),
        }
        self.write(log, &format!("INFO   Downloading {url}"));
        // 連續一分鐘沒有收到資料才算中斷，慢速的網路可以下載很久。
        // 不用 --retry：curl 重試時會刪掉這次已經下載的部分
        let options = ["-fsSL", "--connect-timeout", "30", "--speed-limit", "1", "--speed-time", "60", "-C", "-", "-o"];
        let attempt = || {
            let mut last = String::new();
            let command = wsl::system("curl.exe", &options, &[part, Path::new(url)]);
            let code = self.run(log, command, &[], false, |l| last = l.to_owned())?;
            Ok((code, last))
        };
        let result =
            self.watched("downloaded", part, total, || persist(attempt, || length(part), || std::thread::sleep(Duration::from_secs(5))));
        let (code, last) = result?;
        // 伺服器不支援續傳，下次從頭下載
        if code == CURL_NO_RESUME {
            std::fs::remove_file(part)?;
        }
        if code == 0 { Ok(()) } else { Err(Fault::new("failed", last)) }
    }

    /// 執行 work 期間，每秒以 event 回報 path 目前的大小；結束時回報 null
    fn watched<T>(&self, event: &str, path: &Path, total: Option<u64>, work: impl FnOnce() -> T) -> T {
        let (finished, wait) = mpsc::channel::<()>();
        std::thread::scope(|scope| {
            scope.spawn(move || {
                while wait.recv_timeout(Duration::from_secs(1)) == Err(mpsc::RecvTimeoutError::Timeout) {
                    let _ = self.app.emit(event, json!({ "bytes": length(path), "total": total }));
                }
                let _ = self.app.emit(event, Value::Null);
            });
            let result = work();
            drop(finished);
            result
        })
    }

    fn create_user(&self, request: &Request, log: &Log) -> Outcome<()> {
        let data = json!({ "account": request.plan.account, "password": request.password });
        match self.run(log, wsl::python(&request.name, true), &wsl::python_input(USER, data), false, |_| {})? {
            0 => {}
            3 => return Err(Fault::new("account", &request.plan.account)),
            _ => return Err(Fault::new("failed", "")),
        }
        // 重新啟動後，預設帳號才會生效
        self.check(log, wsl::wsl(&["--terminate", &request.name]), &[])
    }

    /// 執行剩下的 install.sh 步驟，結束後停在下一個步驟
    fn install(&self, request: &Request, log: &Log, index: usize) -> Outcome<()> {
        let steps = self.job().map(|j| j.steps).unwrap_or_default();
        let tools = remaining_tools(&steps, index);
        let args = install_args(&request.kind, &request.plan.version, &tools)?;
        self.run_tools(request, log, &args, |line| {
            if let Some(next) = line.strip_prefix("== ").and_then(|name| steps.iter().position(|s| s == name)) {
                self.reach(request, next);
            }
        })?;
        let next = steps.iter().rposition(|s| TOOLS.contains(&s.as_str())).unwrap_or(index) + 1;
        self.reach(request, next);
        Ok(())
    }

    /// 執行安裝腳本，失敗時附上最後的錯誤訊息
    fn run_tools(&self, request: &Request, log: &Log, args: &[&str], mut each: impl FnMut(&str)) -> Outcome<()> {
        let (mut error, mut last) = (None, String::new());
        let code = self.unattended(log, &request.name, args, &request.password, |line| {
            each(line);
            if looks_like_error(line) {
                error = Some(line.trim().to_owned());
            }
            last = line.trim().to_owned();
        })?;
        match code {
            0 => Ok(()),
            CHANGED if request.kind == "update" => Err(Fault::new("changed", request.plan.version.clone())),
            _ => Err(Fault::new("failed", error.unwrap_or(last))),
        }
    }

    /// 選填項目失敗時不影響環境，列出後繼續
    fn extras(&self, request: &Request, log: &Log) -> Outcome<()> {
        let plan = &request.plan;
        let restored = self.job().is_some_and(|j| j.restored);
        self.change(|job| job.warnings = standing(&job.warnings, restored));
        let warn = |code: &str, result: Outcome<()>| match result {
            Err(fault) if fault.code == "stopped" => Err(fault),
            Err(fault) => {
                self.write(log, &format!("ERROR  {code}: {}", fault.detail));
                self.change(|job| job.warnings.push(code.to_owned()));
                Ok(())
            }
            Ok(()) => Ok(()),
        };
        if !plan.archive.is_empty() && !restored {
            match self.import(log, &request.name, &plan.archive, &request.archive_password, &["--yes"]) {
                Ok((code, last)) => {
                    if code != 0 {
                        warn("partial", Err(Fault::new("skipped", last)))?;
                    }
                    self.change(|job| job.restored = true);
                    self.remember(request);
                }
                Err(fault) => warn("archive", Err(fault))?,
            }
        }
        if plan.ssh {
            let result = self.unattended(log, &request.name, &[OUTPOST, "import-ssh", "--yes"], "", |_| {});
            warn("ssh", result.and_then(|code| if code == 0 { Ok(()) } else { Err(Fault::new("failed", "")) }))?;
        }
        for (key, value) in [("user.name", &plan.git_name), ("user.email", &plan.git_email)] {
            if !value.is_empty() {
                let args = ["-d", &request.name, "--exec", "git", "config", "--global", key, value];
                warn("identity", self.check(log, wsl::wsl(&args), &[]))?;
            }
        }
        if plan.font {
            warn("nerd", self.install_font(log))?;
        }
        Ok(())
    }

    fn install_font(&self, log: &Log) -> Outcome<()> {
        let folder = fonts::folder();
        if fonts::installed(&folder) {
            self.write(log, "✓ Nerd Font");
            return Ok(());
        }
        let work = std::env::temp_dir().join(format!("outpost-font-{}", now()));
        std::fs::create_dir(&work)?;
        let result = self.fetch_font(log, &work).and_then(|()| Ok(fonts::register(&work, &folder)?));
        let _ = std::fs::remove_dir_all(&work);
        result
    }

    fn fetch_font(&self, log: &Log, work: &Path) -> Outcome<()> {
        let archive = work.join("font.zip");
        self.check(log, wsl::system("curl.exe", &["-fsSL", "--retry", "3", "-o"], &[&archive, Path::new(fonts::url())]), &[])?;
        if !fonts::verify(&archive)? {
            return Err(Fault::new("failed", "SHA256"));
        }
        self.check(log, wsl::system("tar.exe", &["-xf"], &[&archive, Path::new("-C"), work]), &[])
    }

    /// 確認搬移來的是 outpost 的環境並記下版本。沒有密碼可以補裝，不完整的工具只列出
    fn adopt(&self, request: &Request, log: &Log) -> Outcome<()> {
        // 以輸出分辨，才不會把 WSL 啟動失敗當成沒有 outpost
        const LOOK: &str = "if [ -d /usr/local/lib/outpost ]; then echo outpost; else echo other; fi";
        let (mut ours, mut last) = (None, String::new());
        self.run(log, wsl::wsl(&["-d", &request.name, "--exec", "sh", "-c", LOOK]), &[], false, |l| {
            ours = belongs(l).or(ours);
            last = l.to_owned();
        })?;
        match ours {
            Some(true) => {}
            Some(false) => return Err(Fault::new("foreign", "")),
            None => return Err(Fault::new("failed", last)),
        }
        let status = self.query(&request.name, &["status"])?;
        let incomplete = TOOLS.iter().any(|tool| status["steps"][tool]["selected"] == true && status["steps"][tool]["state"] != "complete");
        let mut broken = false;
        let links = wsl::python_input(LINKS, json!({}));
        self.run(log, wsl::python(&request.name, false), &links, false, |l| broken |= l.starts_with("broken: "))?;
        let found = [(incomplete, "moved"), (broken, "links")];
        let warnings = found.into_iter().filter(|(on, _)| *on).map(|(_, name)| name.to_owned()).collect();
        self.change(|job| job.warnings = warnings);
        let distro = wsl::find(&request.name).ok_or_else(|| Fault::new("gone", ""))?;
        let version = status["version"].as_str().map(str::to_owned);
        self.write(log, &format!("✓ outpost {}", version.as_deref().unwrap_or("?")));
        Ok(self.store.update(&distro.guid, |r| r.version = version)?)
    }

    /// 選的工具都完整才算完成。還原的設定可能要求新的目錄，所以缺少的步驟先補裝
    fn verify(&self, request: &Request, log: &Log) -> Outcome<()> {
        let steps = self.job().map(|j| j.steps).unwrap_or_default();
        let missing = || {
            if request.kind == "create" {
                self.check(log, wsl::wsl(&["--terminate", &request.name]), &[])?;
            }
            let status = self.query(&request.name, &["status"])?;
            let missing = in_state(&status, &steps, "missing");
            let left_out = in_state(&status, &steps, "skipped");
            self.change(|job| job.skipped.clone_from(&left_out));
            if missing.is_empty() {
                if left_out.is_empty() {
                    self.write(log, "✓ All selected tools are complete");
                } else {
                    self.write(log, &format!("WARN   Not installed: {}", left_out.join(", ")));
                }
                let distro = wsl::find(&request.name).ok_or_else(|| Fault::new("gone", ""))?;
                let version = status["version"].as_str().map(str::to_owned);
                self.store.update(&distro.guid, |r| r.version = version)?;
            } else {
                self.write(log, &format!("WARN   Incomplete: {}", missing.join(", ")));
            }
            Ok(missing)
        };
        settle(missing, |tools| self.run_tools(request, log, &[INSTALL, "--only", tools], |_| {}))
    }

    fn conclude(&self, result: Outcome<()>, log: &Log) {
        // 版本要重新確認時，沒有可以繼續的工作
        let finished = result.as_ref().map_or_else(|fault| fault.code == "changed", |()| true);
        let (state, error) = match result {
            Ok(()) => ("done", None),
            Err(fault) if fault.code == "stopped" => ("stopped", None),
            Err(Fault { code: "failed" | "system", detail }) => ("failed", Some(detail)),
            Err(fault) => ("failed", Some(format!("{}:{}", fault.code, fault.detail))),
        };
        if state == "stopped" {
            self.write(log, "WARN   Stopped by user");
        }
        log.end(state);
        if finished && let Some(distro) = self.job().and_then(|j| wsl::find(&j.name)) {
            let _ = self.store.update(&distro.guid, |r| r.partial = None);
        }
        self.logs.app(&format!("INFO   Job {state}: {}", log.id));
        // 只有失敗時可以直接重試，其他情況用不到密碼
        if state != "failed"
            && let Some(active) = self.active.lock().unwrap().as_mut()
        {
            active.request.password.clear();
            active.request.archive_password.clear();
        }
        self.change(|job| {
            job.state = state;
            job.error = error;
            job.finished = Some(now());
        });
    }

    /// 停止目前的工作並清掉它；已完成的步驟留在紀錄裡。回傳時工作已經結束
    pub fn stop(&self) {
        if self.busy() == Some("job") {
            self.stopping.store(true, Ordering::SeqCst);
            // 建立 WSL 時沒有可以通知的對象，直接結束 wsl.exe
            let graceful = self.input.lock().unwrap().take().is_some();
            let limit = Instant::now() + Duration::from_secs(if graceful { 30 } else { 0 });
            while self.busy().is_some() {
                if Instant::now() > limit
                    && let Some(child) = self.child.lock().unwrap().as_mut()
                {
                    let _ = child.kill();
                }
                std::thread::sleep(Duration::from_millis(100));
            }
        }
        self.active.lock().unwrap().take();
    }

    /// 執行 outpost 並解析最後一行的 JSON
    pub fn query(&self, name: &str, args: &[&str]) -> Outcome<Value> {
        self.ask(name, &[&[OUTPOST], args].concat())
    }

    fn ask(&self, name: &str, args: &[&str]) -> Outcome<Value> {
        let input = wsl::python_input(EXEC, json!({ "args": args, "env": { "OUTPOST_REPO": self.repo } }));
        let mut child = wsl::python(name, false).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn()?;
        child.stdin.take().map_or(Ok(()), |mut s| s.write_all(&input))?;
        let output = child.wait_with_output()?;
        let text = String::from_utf8_lossy(&output.stdout);
        let value = text.lines().last().and_then(|l| serde_json::from_str(l).ok());
        value.filter(|_| output.status.success()).ok_or_else(|| {
            let detail = String::from_utf8_lossy(&output.stderr).trim().to_owned();
            self.logs.app(&format!("ERROR  {name}: {args:?}: {detail}"));
            Fault::new("query", detail)
        })
    }

    fn recorded<T>(&self, kind: &'static str, name: &str, work: impl FnOnce(&Log) -> Outcome<T>) -> Outcome<T> {
        let _busy = self.begin(kind)?;
        let log = self.logs.create(kind, name)?;
        *self.recording.lock().unwrap() = Some(log.id.clone());
        let result = work(&log);
        if let Err(fault) = &result {
            self.write(&log, &format!("ERROR  {}: {}", fault.code, fault.detail));
        }
        log.end(if result.is_ok() { "done" } else { "failed" });
        result
    }

    fn linux_file(&self, name: &str, action: &str, path: &str) -> Outcome<(Child, ChildStdin)> {
        let mut child = wsl::python(name, false).stdout(Stdio::piped()).stderr(Stdio::null()).spawn()?;
        let mut stdin = child.stdin.take().ok_or_else(|| Fault::new("system", ""))?;
        stdin.write_all(&wsl::python_input(FILE, json!({ "action": action, "path": path })))?;
        Ok((child, stdin))
    }

    fn drop_file(&self, name: &str, path: &str) {
        if let Ok((mut child, stdin)) = self.linux_file(name, "drop", path) {
            drop(stdin);
            let _ = child.wait();
        }
    }

    /// 回傳略過的項目
    pub fn export(&self, name: &str, target: &Path, options: &[String], password: &str) -> Outcome<Vec<String>> {
        if target.exists() {
            return Err(Fault::new("exists", target.display().to_string()));
        }
        if !target.parent().is_some_and(Path::is_dir) {
            return Err(Fault::new("folder", target.display().to_string()));
        }
        self.recorded("backup", name, |log| {
            let (mut child, stdin) = self.linux_file(name, "put", "")?;
            drop(stdin);
            let mut path = String::new();
            child.stdout.take().map_or(Ok(0), |mut s| s.read_to_string(&mut path))?;
            child.wait()?;
            let path = path.trim();
            // 先刪掉剛才建立的空檔案，outpost export 才不會詢問要不要取代
            self.drop_file(name, path);
            let mut args = vec![OUTPOST, "export", path];
            args.extend(options.iter().map(String::as_str));
            let (mut last, mut left) = (String::new(), Vec::new());
            let code = self.unattended(log, name, &args, password, |l| {
                left.extend(skipped(l));
                last = l.to_owned();
            });
            let result = code.and_then(|code| if code == 0 { Ok(()) } else { Err(Fault::new("failed", last)) });
            let result = result.and_then(|()| self.download(name, path, target));
            self.drop_file(name, path);
            result?;
            self.write(log, &format!("✓ {}", target.display()));
            let distro = wsl::find(name).ok_or_else(|| Fault::new("gone", name))?;
            self.store.update(&distro.guid, |r| r.last_backup = Some(now()))?;
            Ok(left)
        })
    }

    /// 把整個 WSL 匯出成一個沒有加密的檔案，可以在另一台電腦建立相同的環境。寫完整後才換成正式檔名。
    /// guid 是使用者看到的環境，同名但已經換成另一個時不匯出
    pub fn export_all(&self, name: &str, guid: &str, target: &Path) -> Outcome<()> {
        if target.exists() {
            return Err(Fault::new("exists", target.display().to_string()));
        }
        let folder = target.parent().filter(|p| p.is_dir()).ok_or_else(|| Fault::new("folder", target.display().to_string()))?;
        self.recorded("export", name, |log| {
            if !wsl::output(&["--help"]).contains("--format") {
                return Err(Fault::new("old", ""));
            }
            let distro = same(wsl::find(name), guid).ok_or_else(|| Fault::new("gone", name))?;
            // 先停止，檔案才不會在匯出途中變動
            self.check(log, wsl::wsl(&["--terminate", &distro.name]), &[])?;
            let part = folder.join(format!(".outpost-{}.tmp", now()));
            let path = part.display().to_string();
            let export = || self.check(log, wsl::wsl(&["--export", &distro.name, &path, "--format", "tar.gz"]), &[]);
            publish(&part, target, self.watched("exported", &part, None, export))?;
            self.write(log, &format!("✓ {}", target.display()));
            Ok(self.store.update(&distro.guid, |r| r.last_backup = Some(now()))?)
        })
    }

    fn download(&self, name: &str, path: &str, target: &Path) -> Outcome<()> {
        let (mut child, stdin) = self.linux_file(name, "get", path)?;
        drop(stdin);
        save(target, |file| {
            let size = child.stdout.take().map_or(Ok(0), |mut s| io::copy(&mut s, file))?;
            Ok(child.wait()?.success() && size > 0)
        })
    }

    /// 把 Windows 的匯出檔送進 WSL 再還原，隨身碟與網路磁碟上的檔案也能用。
    /// 回傳結束碼與最後一行輸出；有項目略過時結束碼是 1，其他檔案已經還原
    fn import(&self, log: &Log, name: &str, source: &str, password: &str, options: &[&str]) -> Outcome<(i32, String)> {
        let mut file = File::open(source).map_err(|e| Fault::new("file", e.to_string()))?;
        let (mut child, mut stdin) = self.linux_file(name, "put", "")?;
        io::copy(&mut file, &mut stdin)?;
        drop(stdin);
        let mut path = String::new();
        child.stdout.take().map_or(Ok(0), |mut s| s.read_to_string(&mut path))?;
        child.wait()?;
        let path = path.trim();
        let mut last = String::new();
        let mut wrong = false;
        let args = [&[OUTPOST, "import", path], options].concat();
        let code = self.unattended(log, name, &args, password, |line| {
            wrong |= line.contains("incorrect passphrase");
            last = line.to_owned();
        });
        self.drop_file(name, path);
        match code? {
            0 => Ok((0, last)),
            _ if wrong => Err(Fault::new("password", "")),
            1 if last.starts_with("還原完成") || last.starts_with('{') => Ok((1, last)),
            CHANGED => Err(Fault::new("changed", "")),
            _ => Err(Fault::new("failed", last)),
        }
    }

    pub fn preview(&self, name: &str, source: &str, password: &str) -> Outcome<Value> {
        self.recorded("preview", name, |log| parse(&self.import(log, name, source, password, &["--list"])?.1))
    }

    /// 變更和預覽時不同就不還原。回傳實際新增、取代與略過的數量，以及原檔保留的位置
    pub fn restore(&self, name: &str, source: &str, password: &str, plan: &str) -> Outcome<Value> {
        self.recorded("restore", name, |log| parse(&self.import(log, name, source, password, &["--plan", plan])?.1))
    }

    /// 可以清理的項目；無法使用 Docker 時有 reason 與 detail
    pub fn docker_list(&self, name: &str) -> Outcome<Value> {
        self.ask(name, &[DOCKER, "list"])
    }

    /// 刪除選取的項目。部分失敗時仍回傳結果，原因在日誌裡
    pub fn docker_clean(&self, name: &str, keys: &[String]) -> Outcome<Value> {
        self.recorded("docker", name, |log| {
            let args: Vec<_> = [DOCKER, "remove"].into_iter().chain(keys.iter().map(String::as_str)).collect();
            let input = wsl::python_input(EXEC, json!({ "args": args, "env": {} }));
            let mut last = String::new();
            self.run(log, wsl::python(name, false), &input, false, |l| last = l.to_owned())?;
            if last.starts_with('{') { parse(&last) } else { Err(Fault::new("failed", last)) }
        })
    }

    /// 刪除存好的 Ubuntu 映像檔，下次建立環境時重新下載
    pub fn clear_image(&self) -> Outcome<()> {
        let _busy = self.begin("image")?;
        Ok(image::clear(&self.images, None)?)
    }

    /// 刪除整個 WSL，包括裡面所有的檔案。guid 是使用者確認時看到的環境，同名但已經換成另一個時不刪除。
    /// 回傳沒有刪掉的檔案
    pub fn delete(&self, name: &str, guid: &str) -> Outcome<Option<String>> {
        self.recorded("delete", name, |log| {
            let distro = same(wsl::find(name), guid).ok_or_else(|| Fault::new("gone", name))?;
            let unregister = || {
                let result = self.check(log, wsl::wsl(&["--unregister", &distro.name]), &[]);
                result.map_err(|fault| if distro.installing { Fault::new("importing", "") } else { fault })
            };
            let left = unregistered(&self.store, &distro, unregister, || same(wsl::find(name), guid).is_some())?;
            let left = left.map(|path| path.display().to_string());
            if let Some(path) = &left {
                self.write(log, &format!("WARN   Could not delete {path}"));
            }
            Ok(left)
        })
    }

    /// sparse 是使用者確認時的模式；兩種模式的影響不同，已經改變時不執行
    pub fn compact(&self, name: &str, sparse: bool) -> Outcome<()> {
        self.recorded("compact", name, |log| {
            let distro = wsl::find(name).ok_or_else(|| Fault::new("gone", name))?;
            if is_sparse(&distro.disk)? != sparse {
                return Err(Fault::new("mode", ""));
            }
            // 稀疏的虛擬硬碟不能壓縮，改為釋放沒有使用的空間
            if sparse {
                return self.check(log, wsl::wsl(&["-d", name, "-u", "root", "--exec", "/usr/sbin/fstrim", "-v", "/"]), &[]);
            }
            if !wsl::output(&["--help"]).contains("--compact") {
                return Err(Fault::new("old", ""));
            }
            self.check(log, wsl::wsl(&["--manage", name, "--compact"]), &[])?;
            let writable = self.check(log, wsl::wsl(&["-d", name, "-u", "root", "--exec", "test", "-w", "/"]), &[]);
            writable.map_err(|fault| Fault::new("readonly", fault.detail))
        })
    }
}

/// version 是更新時確認過的版本；沒有 --to 時，outpost update 採用最新版
fn install_args<'a>(kind: &str, version: &'a str, tools: &'a str) -> Outcome<Vec<&'a str>> {
    match kind {
        "tool" => Ok(vec![INSTALL, "--only", tools]),
        "update" if version.is_empty() => Err(Fault::new("changed", "")),
        "update" => Ok(vec![OUTPOST, "update", "--to", version, "--only", tools]),
        _ => Ok(vec![OUTPOST, "update", "--only", tools]),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn plan(tools: &[&str]) -> Plan {
        Plan { tools: tools.iter().map(|t| (*t).to_owned()).collect(), ..Plan::default() }
    }

    #[test]
    fn steps_follow_install_order_and_include_required() {
        assert_eq!(
            plan_steps("create", &plan(&["docker", "java"])).join(","),
            "setup,user,download,base,cli,git,java,sync,shell,docker,restart"
        );
        assert_eq!(plan_steps("update", &plan(&["python"])).join(","), "download,python,check");
        assert_eq!(plan_steps("tool", &plan(&["docker"])).join(","), "docker,check");
        let extras = Plan { ssh: true, ..plan(&[]) };
        assert!(plan_steps("create", &extras).ends_with(&["extras".into(), "restart".into()]));
    }

    #[test]
    fn repairs_missing_tools_once_before_failing() {
        let run = |rounds: &[&[&str]]| {
            let rounds: Vec<Vec<String>> = rounds.iter().map(|r| r.iter().map(|t| (*t).to_owned()).collect()).collect();
            let (rounds, repaired) = (Mutex::new(rounds.into_iter()), Mutex::new(Vec::new()));
            let result = settle(
                || Ok(rounds.lock().unwrap().next().expect("多檢查了一次")),
                |tools| {
                    repaired.lock().unwrap().push(tools.to_owned());
                    Ok(())
                },
            );
            (result.map_err(|f| format!("{}:{}", f.code, f.detail)), repaired.into_inner().unwrap())
        };
        assert_eq!(run(&[&[]]), (Ok(()), vec![]));
        assert_eq!(run(&[&["shell", "docker"], &[]]), (Ok(()), vec!["shell,docker".into()]));
        assert_eq!(run(&[&["shell"], &["shell"]]), (Err("incomplete:shell".into()), vec!["shell".into()]));
        let failed = settle(|| Ok(vec!["shell".into()]), |_| Err(Fault::new("failed", "E: x")));
        assert_eq!(failed.unwrap_err().detail, "E: x");
    }

    #[test]
    fn stopping_looks_for_what_is_left_only_while_creating() {
        let distro = |wsl2| Distro { guid: "{a}".into(), name: "dev".into(), disk: "ext4.vhdx".into(), wsl2, installing: false };
        fn stopped<T>() -> Outcome<T> {
            Err(Fault::new("stopped", ""))
        }
        let run = |found, created: Outcome<Distro>, converted: Outcome<()>| {
            let calls = Mutex::new(Vec::new());
            let call = |name| calls.lock().unwrap().push(name);
            let create = || {
                call("create");
                created
            };
            let convert = |_: &Distro| {
                call("convert");
                converted
            };
            let result = establish(found, create, convert, || call("abandon")).map_err(|f| f.code);
            (result, calls.into_inner().unwrap().join(","))
        };
        assert_eq!(run(None, Ok(distro(true)), Ok(())), (Ok(()), "create".into()));
        assert_eq!(run(None, stopped(), Ok(())), (Err("stopped"), "create,abandon".into()));
        assert_eq!(run(None, Err(Fault::new("failed", "")), Ok(())), (Err("failed"), "create".into()));
        // 首次轉換，以及重試或從首頁繼續
        for (found, created, before) in [(None, Ok(distro(false)), "create,"), (Some(distro(false)), stopped(), "")] {
            assert_eq!(run(found, created, stopped()), (Err("stopped"), format!("{before}convert")));
        }
        assert_eq!(run(Some(distro(true)), stopped(), stopped()), (Ok(()), String::new()));
    }

    #[test]
    fn only_a_wsl_seen_importing_belongs_to_the_stopped_job() {
        // 依序是每次查詢時的狀態：None 是沒有同名的 WSL，true 是正在匯入
        let run = |states: &[Option<bool>]| {
            let at = std::cell::Cell::new(0);
            let look = || {
                let state = *states.get(at.get()).unwrap_or(states.last().unwrap());
                state.map(|installing| Distro { guid: "{a}".into(), name: "dev".into(), disk: "x".into(), wsl2: true, installing })
            };
            left_behind(look, || at.set(at.get() + 1)).map(|d| d.installing)
        };
        assert_eq!(run(&[None]), None);
        assert_eq!(run(&[Some(false)]), Some(false));
        assert_eq!(run(&[None, Some(true), Some(false)]), Some(true));
    }

    #[test]
    fn other_messages_do_not_decide_whose_environment_it_is() {
        assert_eq!(["outpost", "other", "wsl: outpost"].map(belongs), [Some(true), Some(false), None]);
    }

    #[test]
    fn continues_only_its_own_unconverted_environment() {
        let record = |kind: &str, step: &str| {
            Some(Record { partial: Some(Partial { kind: kind.into(), step: step.into(), ..Partial::default() }), ..Record::default() })
        };
        assert!(unconverted(record("create", "setup")) && unconverted(record("move", "setup")));
        assert_eq!(plan_steps("move", &Plan::default()), ["setup", "check"]);
        assert!(!unconverted(record("create", "user")) && !unconverted(record("update", "setup")));
        assert!(!unconverted(Some(Record::default())) && !unconverted(None));
    }

    #[test]
    fn recognizes_the_restart_message() {
        let message = |code| io::Error::from_raw_os_error(code).to_string().split(" (os error").next().unwrap().to_owned();
        assert!(asks_to_restart(&format!("{} ", message(3010))));
        assert!(!asks_to_restart(&message(0)) && !asks_to_restart(""));
    }

    #[test]
    fn interrupted_downloads_continue_while_they_make_progress() {
        let run = |results: &[(i32, u64)]| {
            let (calls, size) = (std::cell::Cell::new(0), std::cell::Cell::new(0));
            let attempt = || {
                let (code, bytes) = results[calls.get()];
                calls.set(calls.get() + 1);
                size.set(bytes);
                Ok((code, String::new()))
            };
            let (code, _) = persist(attempt, || size.get(), || {}).unwrap();
            (code, calls.get())
        };
        assert_eq!(run(&[(28, 1), (28, 2), (56, 3), (18, 4), (0, 5)]), (0, 5));
        assert_eq!(run(&[(28, 1), (28, 1), (28, 1), (6, 1), (0, 5)]), (6, 4));
        for code in [22, 23, CURL_NO_RESUME] {
            assert_eq!(run(&[(code, 1), (0, 5)]), (code, 1));
        }
        assert!(persist(|| Err(Fault::new("stopped", "")), || 0, || {}).is_err());
    }

    #[test]
    fn interrupted_environments_are_found_separately() {
        let entry = |at, name: &str| Pending {
            at,
            until: 100,
            name: name.into(),
            existing: vec!["{old}".into()],
            partial: Partial { log: format!("{name}.log"), ..Partial::default() },
        };
        let distro =
            |guid: &str, name: &str| Distro { guid: guid.into(), name: name.into(), disk: "x".into(), wsl2: true, installing: false };
        let pending = || vec![entry(1, "first"), entry(2, "second"), entry(3, "old")];
        let listed = [distro("{old}", "old"), distro("{b}", "Second")];
        let (found, waiting) = match_pending(pending(), &listed, 10);
        assert_eq!(found.iter().map(|(guid, p)| (guid.as_str(), p.log.as_str())).collect::<Vec<_>>(), [("{b}", "second.log")]);
        // 建立之前就有的同名 WSL 不算，繼續等
        assert_eq!(waiting.iter().map(|p| p.name.as_str()).collect::<Vec<_>>(), ["first", "old"]);
        let (found, waiting) = match_pending(pending(), &listed, 101);
        assert!(found.is_empty() && waiting.is_empty());
    }

    #[test]
    fn deletes_only_the_confirmed_environment() {
        let found = || Some(Distro { guid: "{a}".into(), name: "dev".into(), disk: "x".into(), wsl2: true, installing: false });
        assert!(same(found(), "{a}").is_some());
        assert!(same(found(), "{b}").is_none() && same(None, "{a}").is_none());
    }

    #[test]
    fn deleting_reports_what_is_left() {
        let folder = std::env::temp_dir().join(format!("outpost-delete-{}", std::process::id()));
        let store = Store::new(&folder).unwrap();
        let disk = folder.join("ext4.vhdx");
        let distro = |wsl2| Distro { guid: "{a}".into(), name: "dev".into(), disk: disk.clone(), wsl2, installing: false };
        store.update("{a}", |_| {}).unwrap();
        // 取消註冊失敗，或回報成功但仍在清單裡時，環境還在，要保留紀錄
        assert!(unregistered(&store, &distro(true), || Err(Fault::new("failed", "")), || false).is_err());
        assert!(unregistered(&store, &distro(true), || Ok(()), || true).is_err());
        assert!(store.get("{a}").is_some());
        assert_eq!(unregistered(&store, &distro(true), || Ok(()), || false).unwrap(), None);
        assert!(store.get("{a}").is_none());
        std::fs::write(&disk, "").unwrap();
        std::fs::create_dir(folder.join("rootfs")).unwrap();
        assert_eq!(unregistered(&store, &distro(true), || Ok(()), || false).unwrap(), Some(disk.clone()));
        assert_eq!(unregistered(&store, &distro(false), || Ok(()), || false).unwrap(), Some(folder.join("rootfs")));
        std::fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn steps_are_grouped_by_reported_state() {
        let status =
            json!({ "steps": { "git": { "state": "complete" }, "node": { "state": "missing" }, "docker": { "state": "skipped" } } });
        // setup 不是 install.sh 的步驟，status 沒有它
        let steps = ["setup", "git", "node", "docker"].map(str::to_owned);
        assert_eq!(in_state(&status, &steps, "missing"), ["node"]);
        assert_eq!(in_state(&status, &steps, "skipped"), ["docker"]);
        assert!(in_state(&status, &steps[..3], "skipped").is_empty());
    }

    #[test]
    fn partial_restore_is_still_reported_after_continuing() {
        let warnings = ["partial", "ssh"].map(str::to_owned);
        assert_eq!(standing(&warnings, true), ["partial"]);
        assert!(standing(&["archive".to_owned()], false).is_empty());
    }

    #[test]
    fn finds_items_left_out_of_the_backup() {
        assert_eq!(skipped("  略過 ~/a：b：不存在").as_deref(), Some("~/a：b"));
        assert_eq!(skipped("  略過 ~/.ssh/config：在 ~/.ssh 裡，需要時加上 --with-ssh").as_deref(), Some("~/.ssh/config"));
        assert_eq!(skipped("  ~/scripts"), None);
        let script = include_str!("../../../lib/outpost");
        assert_eq!(script.matches("  略過 {display(path)}：").count(), 2);
    }

    #[test]
    fn resumes_with_remaining_tools_only() {
        let steps = plan_steps("create", &plan(&["java", "docker"]));
        let java = steps.iter().position(|s| s == "java").unwrap();
        assert_eq!(remaining_tools(&steps, java), "java,sync,shell,docker");
        assert_eq!(remaining_tools(&steps, 2), "base,cli,git,java,sync,shell,docker");
    }

    #[test]
    fn updates_only_to_a_confirmed_version() {
        // 紀錄沒有 version 時是空字串
        let old: Plan = serde_json::from_str(r#"{ "tools": ["node"] }"#).unwrap();
        assert_eq!(install_args("update", &old.version, "node").unwrap_err().code, "changed");
        assert_eq!(install_args("update", "v1.1.0", "node").unwrap(), [OUTPOST, "update", "--to", "v1.1.0", "--only", "node"]);
        assert_eq!(install_args("create", "", "node").unwrap(), [OUTPOST, "update", "--only", "node"]);
    }

    #[test]
    fn splits_lines_on_carriage_return() {
        let lines = Mutex::new(Vec::new());
        split_lines("a\rb\r\n\r\n[=  5.0% ]\r中文".as_bytes(), |l| lines.lock().unwrap().push(l));
        assert_eq!(*lines.lock().unwrap(), ["a", "b", "中文"]);
    }

    #[test]
    fn step_names_match_install_script() {
        let script = include_str!("../../../scripts/install.sh");
        assert!(script.contains(&format!("STEPS=({})", TOOLS.join(" "))));
    }

    #[test]
    fn save_leaves_other_files_alone() {
        let folder = std::env::temp_dir().join(format!("outpost-save-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        let target = folder.join("backup.age");
        let other = folder.join("backup.age.new");
        std::fs::write(&other, "mine").unwrap();
        let files = || std::fs::read_dir(&folder).unwrap().count();
        let write = |text: &'static str, complete| move |f: &mut File| f.write_all(text.as_bytes()).map(|()| complete);

        assert!(save(&target, write("half", false)).is_err());
        assert!(save(&target, |_| Err(io::Error::other("x"))).is_err());
        assert_eq!((files(), target.exists()), (1, false));
        // 傳輸期間出現同名檔案
        let appeared = save(&target, |_| std::fs::write(&target, "theirs").map(|()| true));
        assert_eq!((appeared.unwrap_err().code, std::fs::read_to_string(&target).unwrap().as_str()), ("exists", "theirs"));
        std::fs::remove_file(&target).unwrap();
        save(&target, write("backup", true)).unwrap();
        assert_eq!(std::fs::read_to_string(&target).unwrap(), "backup");
        assert_eq!((files(), std::fs::read_to_string(&other).unwrap().as_str()), (2, "mine"));
        std::fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn finds_error_lines() {
        assert!(looks_like_error("   ✗ 失敗：apt-get") && looks_like_error("E: Unable") && looks_like_error("curl: (28) x"));
        assert!(!looks_like_error("   安裝 error-page"));
    }
}

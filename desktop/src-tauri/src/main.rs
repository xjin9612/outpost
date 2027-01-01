#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
//! outpost 桌面版：把介面的操作轉成 WSL 與 outpost 指令。

mod engine;
mod fonts;
mod image;
mod logs;
mod store;
mod wsl;
mod wslconfig;

use engine::{Engine, Fault, Job, Request};
use logs::{Entry, Logs};
use serde::Serialize;
use serde_json::{Value, json};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use store::{Partial, Store};
use tauri::{AppHandle, Emitter, Manager, State, WindowEvent};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_notification::NotificationExt;

const REPO: &str = "https://github.com/xjin9612/outpost.git";
const CHECK_EVERY: Duration = Duration::from_secs(3600);
const LOAD_LIMIT: Duration = Duration::from_secs(5);
/// 不用 refname:short：有同名的分支時，它會多出 tags/
const TAGS: [&str; 4] = ["tag", "--points-at", "HEAD", "--format=%(refname)"];

type App<'a> = State<'a, Arc<Engine>>;

/// 介面程式已經開始執行
#[derive(Default)]
struct Loaded(AtomicBool);

#[derive(Default)]
struct Cached(Mutex<Option<(Instant, Option<String>)>>);

impl Cached {
    /// 查到的版本保留一小時；查不到時下次再查
    fn get(&self, find: impl FnOnce() -> Option<String>) -> Option<String> {
        let mut cache = self.0.lock().unwrap();
        if let Some((_, version)) = cache.as_ref().filter(|(at, v)| v.is_some() && at.elapsed() < CHECK_EVERY) {
            return version.clone();
        }
        let version = find();
        *cache = Some((Instant::now(), version.clone()));
        version
    }
}

/// 環境可以更新到的正式版
#[derive(Default)]
struct Latest(Cached);

/// 已經附上安裝程式的桌面版
#[derive(Default)]
struct Installer(Cached);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Environment {
    name: String,
    guid: String,
    /// 虛擬硬碟所在的資料夾
    folder: String,
    running: bool,
    /// WSL 1 沒有虛擬硬碟，查不到大小
    size: Option<u64>,
    version: Option<String>,
    last_backup: Option<u64>,
    partial: Option<Partial>,
    importing: bool,
}

/// 從 git 的 refs 清單取最新的正式版；v1.0.0-rc1 這類預覽版不算
fn latest_release(refs: &str) -> Option<String> {
    let version = |text: &str| -> Option<[u32; 3]> {
        let end = text.find(|c: char| !c.is_ascii_digit() && c != '.').unwrap_or(text.len());
        if text[end..].starts_with(|c: char| !c.is_whitespace() && c != '^' && c != '\0') {
            return None;
        }
        let parts: Vec<u32> = text[..end].split('.').map(|p| p.parse().ok()).collect::<Option<_>>()?;
        parts.try_into().ok()
    };
    let found = refs.split("refs/tags/v").skip(1).filter_map(version).max()?;
    Some(format!("v{}.{}.{}", found[0], found[1], found[2]))
}

/// 目前的標籤；同一個 commit 有多個標籤時，以正式版優先
fn current_tag(refs: &str) -> Option<String> {
    latest_release(refs).or_else(|| refs.lines().next()?.strip_prefix("refs/tags/").map(|t| t.trim().to_owned()))
}

fn known(engine: &Engine, distro: &wsl::Distro, running: bool) -> bool {
    if engine.store.get(&distro.guid).is_some() {
        return true;
    }
    // 不是由桌面版建立的，只在執行中時檢查，不為了檢查而啟動它
    let found = running
        && !distro.name.starts_with("docker-desktop")
        && wsl::wsl(&["-d", &distro.name, "--exec", "test", "-d", "/usr/local/lib/outpost"]).status().is_ok_and(|s| s.success());
    found && engine.store.update(&distro.guid, |_| {}).is_ok()
}

#[tauri::command(async)]
fn overview(engine: App) -> Value {
    engine.recover();
    let state = wsl::state();
    let distros = wsl::distros();
    let running = if state == "ok" { wsl::running() } else { Default::default() };
    for guid in engine.store.guids() {
        if !distros.iter().any(|d| d.guid == guid) {
            engine.store.remove(&guid);
        }
    }
    let creating = engine.job().filter(|j| matches!(j.kind.as_str(), "create" | "move") && j.state == "working").map(|j| j.name);
    let environments: Vec<_> = distros
        .iter()
        .filter(|d| Some(&d.name) != creating.as_ref())
        // 還沒有轉換成 WSL 2 的，只列出建立到一半的
        .filter(|d| d.wsl2 || engine.store.get(&d.guid).is_some_and(|r| r.partial.is_some()))
        .filter(|d| known(&engine, d, running.contains(&d.name)))
        .map(|d| {
            let running = running.contains(&d.name);
            if running {
                let args = [&["-d", d.name.as_str(), "--cd", "~", "--exec", "git", "-C", ".local/share/outpost"][..], &TAGS].concat();
                let output = wsl::wsl(&args).output().ok().filter(|o| o.status.success());
                if let Some(version) = output.and_then(|o| current_tag(&String::from_utf8_lossy(&o.stdout))) {
                    let _ = engine.store.update(&d.guid, |r| r.version = Some(version));
                }
            }
            let record = engine.store.get(&d.guid).unwrap_or_default();
            Environment {
                name: d.name.clone(),
                guid: d.guid.clone(),
                folder: d.disk.parent().unwrap_or(&d.disk).display().to_string(),
                running,
                size: std::fs::metadata(&d.disk).ok().map(|m| m.len()),
                version: record.version,
                last_backup: record.last_backup,
                partial: record.partial,
                importing: d.installing,
            }
        })
        .collect();
    json!({ "wsl": state, "names": distros.iter().map(|d| &d.name).collect::<Vec<_>>(), "environments": environments })
}

#[tauri::command(async)]
fn latest(engine: App, cache: State<Latest>) -> Option<String> {
    cache.0.get(|| {
        let url = format!("{}/info/refs?service=git-upload-pack", engine.repo);
        let output = wsl::system("curl.exe", &["-fsSL", "--max-time", "10", &url], &[]).output();
        let version = output.ok().and_then(|o| latest_release(&String::from_utf8_lossy(&o.stdout)));
        if version.is_none() {
            engine.logs.app("WARN   Could not check for a new release");
        }
        version
    })
}

/// 從下載安裝程式的回應標頭取版本。推送 tag 後要等建置完成才有安裝程式，沒有時最後的狀態不是 200
fn installer_version(headers: &str) -> Option<String> {
    let status = headers.lines().rfind(|l| l.starts_with("HTTP/"))?;
    let (_, rest) = headers.split_once("/releases/download/")?;
    let tag = rest.split('/').next()?;
    (status.split_whitespace().nth(1) == Some("200")).then(|| latest_release(&format!("refs/tags/{tag}")))?
}

#[tauri::command(async)]
fn installer(engine: App, cache: State<Installer>) -> Option<String> {
    let page = web_page(&engine.repo, None)?;
    cache.0.get(|| {
        let url = format!("{page}/releases/latest/download/outpost-setup.exe");
        let output = wsl::system("curl.exe", &["-sSIL", "--max-time", "10", &url], &[]).output().ok()?;
        installer_version(&String::from_utf8_lossy(&output.stdout))
    })
}

/// 空的或新的資料夾，而且在本機磁碟
#[tauri::command(async)]
fn check_location(path: String) -> bool {
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetDriveTypeW(root: *const u16) -> u32;
    }
    const DRIVE_FIXED: u32 = 3;
    let bytes = path.as_bytes();
    let valid = bytes.len() > 3
        && bytes[0].is_ascii_alphabetic()
        && &bytes[1..3] == b":\\"
        && !path[3..].contains(['<', '>', ':', '"', '/', '|', '?', '*']);
    if !valid {
        return false;
    }
    let root: Vec<u16> = path[..3].encode_utf16().chain([0]).collect();
    // SAFETY: root 是以 0 結尾的 UTF-16 字串，呼叫期間有效
    let fixed = unsafe { GetDriveTypeW(root.as_ptr()) } == DRIVE_FIXED;
    fixed && std::fs::read_dir(&path).map_or(!Path::new(&path).exists(), |mut entries| entries.next().is_none())
}

#[tauri::command(async)]
fn start(engine: App, mut request: Request) -> Result<(), Fault> {
    if request.kind == "update" {
        // 只更新這個環境選過的工具，包括目前不完整的；沒選過的不會因為更新而裝上
        let status = engine.query(&request.name, &["status"])?;
        let steps = status["steps"].as_object().into_iter().flatten();
        request.plan.tools = steps.filter(|(_, v)| v["selected"] == true).map(|(k, _)| k.clone()).collect();
        if request.plan.tools.is_empty() {
            return Err(Fault::new("unselected", ""));
        }
    }
    engine.start(request)
}

#[tauri::command(async)]
fn resume(engine: App, name: String, password: String, archive_password: String, account: String) -> Result<(), Fault> {
    engine.resume(&name, password, archive_password, account)
}

#[tauri::command(async)]
fn retry(engine: App) -> Result<(), Fault> {
    engine.retry()
}

#[tauri::command(async)]
fn stop(engine: App) {
    engine.stop();
}

#[tauri::command]
fn job(engine: App, loaded: State<Loaded>) -> Option<Job> {
    loaded.0.store(true, Ordering::SeqCst);
    engine.job()
}

#[tauri::command(async)]
fn details(engine: App, name: String) -> Result<Value, Fault> {
    engine.query(&name, &["status"])
}

#[tauri::command(async)]
fn check_update(engine: App, name: String) -> Result<Value, Fault> {
    engine.query(&name, &["update", "--check"])
}

#[tauri::command(async)]
fn backup(engine: App, name: String, target: String, options: Vec<String>, password: String) -> Result<Vec<String>, Fault> {
    engine.export(&name, Path::new(&target), &options, &password)
}

#[tauri::command(async)]
fn preview(engine: App, name: String, source: String, password: String) -> Result<Value, Fault> {
    engine.preview(&name, &source, &password)
}

#[tauri::command(async)]
fn restore(engine: App, name: String, source: String, password: String, plan: String) -> Result<Value, Fault> {
    engine.restore(&name, &source, &password, &plan)
}

/// 虛擬硬碟占用與實際使用的位元組數，以及是不是稀疏模式
#[tauri::command(async)]
fn disk(name: String) -> Result<Value, Fault> {
    let distro = wsl::find(&name).ok_or_else(|| Fault::new("gone", &name))?;
    let output = wsl::wsl(&["-d", &name, "-u", "root", "--exec", "df", "-B1", "--output=used", "/"]).output()?;
    let text = String::from_utf8_lossy(&output.stdout).into_owned();
    let used: u64 = text.lines().last().and_then(|l| l.trim().parse().ok()).ok_or_else(|| Fault::new("query", text))?;
    Ok(json!({ "size": std::fs::metadata(&distro.disk)?.len(), "used": used, "sparse": engine::is_sparse(&distro.disk)? }))
}

#[tauri::command(async)]
fn compact(engine: App, name: String, sparse: bool) -> Result<(), Fault> {
    engine.compact(&name, sparse)
}

#[tauri::command(async)]
fn export_all(engine: App, name: String, guid: String, target: String) -> Result<(), Fault> {
    engine.export_all(&name, &guid, Path::new(&target))
}

#[tauri::command(async)]
fn saved_image(engine: App) -> image::Saved {
    image::saved(&engine.images)
}

#[tauri::command(async)]
fn clear_image(engine: App) -> Result<(), Fault> {
    engine.clear_image()
}

#[tauri::command(async)]
fn delete(engine: App, name: String, guid: String) -> Result<Option<String>, Fault> {
    engine.delete(&name, &guid)
}

#[tauri::command(async)]
fn docker_list(engine: App, name: String) -> Result<Value, Fault> {
    engine.docker_list(&name)
}

#[tauri::command(async)]
fn docker_clean(engine: App, name: String, keys: Vec<String>) -> Result<Value, Fault> {
    engine.docker_clean(&name, &keys)
}

#[tauri::command(async)]
fn wsl_setup(app: AppHandle) -> Result<wslconfig::Setup, Fault> {
    let profile = PathBuf::from(std::env::var_os("USERPROFILE").ok_or_else(|| Fault::new("system", "USERPROFILE"))?);
    wslconfig::read(&profile, Path::new(&backup_folder(app)))
}

#[tauri::command(async)]
fn save_config(path: String, text: String) -> Result<(), Fault> {
    wslconfig::save(Path::new(&path), &text)
}

#[tauri::command(async)]
fn list_logs(engine: App) -> Vec<Entry> {
    let active = engine.recording();
    engine.logs.list(active.as_deref())
}

#[tauri::command(async)]
fn read_log(engine: App, id: String) -> Result<Vec<String>, Fault> {
    Ok(engine.logs.read(&id)?)
}

#[tauri::command]
fn open_logs(engine: App) -> Result<(), Fault> {
    Command::new("explorer.exe").arg(&engine.logs.folder).spawn()?;
    Ok(())
}

/// 專案或某個正式版的網頁。只認得 GitHub，其他 git 來源沒有固定的下載頁
fn web_page(repo: &str, version: Option<&str>) -> Option<String> {
    let path = repo.strip_prefix("https://github.com/")?.trim_end_matches('/').trim_end_matches(".git");
    let valid = path.split('/').count() == 2 && path.split('/').all(|p| !p.is_empty());
    let release = version.map(|v| format!("/releases/tag/{v}")).unwrap_or_default();
    valid.then(|| format!("https://github.com/{path}{release}"))
}

/// 桌面版的版本，以及來源有沒有網頁
#[tauri::command]
fn about(app: AppHandle, engine: App) -> Value {
    json!({ "version": format!("v{}", app.package_info().version), "web": web_page(&engine.repo, None).is_some() })
}

#[tauri::command]
fn open_web(engine: App, version: Option<String>) -> Result<(), Fault> {
    // 只接受版本號，不把其他內容組進網址
    let version = version.and_then(|v| latest_release(&format!("refs/tags/{v}")));
    let url = web_page(&engine.repo, version.as_deref()).ok_or_else(|| Fault::new("system", engine.repo.clone()))?;
    Command::new("explorer.exe").arg(url).spawn()?;
    Ok(())
}

#[tauri::command]
fn terminal(name: String) -> Result<(), Fault> {
    let args = ["wsl.exe", "-d", &name, "--cd", "~"];
    // 沒有 Windows Terminal 時，用系統預設的主控台
    if Command::new("wt.exe").args(args).spawn().is_err() {
        wsl::hidden("cmd.exe").args(["/c", "start", ""]).args(args).spawn()?;
    }
    Ok(())
}

#[tauri::command(async)]
fn pick(app: AppHandle, what: String, default: String) -> Option<String> {
    let dialog = app.dialog().file();
    let path = match what.as_str() {
        "folder" => dialog.blocking_pick_folder(),
        "save" => {
            let default = PathBuf::from(default);
            let mut dialog = dialog;
            if let Some(folder) = default.parent().filter(|p| p.is_dir()) {
                dialog = dialog.set_directory(folder);
            }
            dialog.set_file_name(default.file_name().unwrap_or_default().to_string_lossy()).blocking_save_file()
        }
        _ => dialog.blocking_pick_file(),
    };
    path.and_then(|p| p.into_path().ok()).map(|p| p.display().to_string())
}

/// 備份與另存設定檔的預設資料夾：下載資料夾，找不到時用使用者資料夾
#[tauri::command]
fn backup_folder(app: AppHandle) -> String {
    let paths = app.path();
    paths.download_dir().or_else(|_| paths.home_dir()).map(|p| p.display().to_string()).unwrap_or_default()
}

#[tauri::command]
fn notify(app: AppHandle, title: String, body: String) {
    let _ = app.notification().builder().title(title).body(body).show();
}

#[tauri::command]
fn quit(app: AppHandle) {
    app.exit(0);
}

/// 前一個程式剛被強制結束時，WebView2 可能沒有載入介面的程式，留下空白畫面
fn reload_if_blank(app: &AppHandle) {
    for _ in 0..3 {
        std::thread::sleep(LOAD_LIMIT);
        if app.state::<Loaded>().0.load(Ordering::SeqCst) {
            return;
        }
        app.state::<Arc<Engine>>().logs.app("WARN   The page did not load, reloading");
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.reload();
        }
    }
}

fn main() {
    let builder = tauri::Builder::default()
        // 第二次開啟時顯示原本的視窗，兩個程式不能同時操作同一個 WSL
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .manage(Latest::default())
        .manage(Installer::default())
        .manage(Loaded::default())
        .setup(|app| {
            let root = store::root();
            let logs = Logs::new(&root)?;
            logs.app(&format!("INFO   outpost desktop {}", app.package_info().version));
            let repo = std::env::var("OUTPOST_REPO").unwrap_or_else(|_| REPO.into());
            app.manage(Arc::new(Engine::new(app.handle().clone(), Store::new(&root)?, logs, repo, root.join("images"))));
            let handle = app.handle().clone();
            std::thread::spawn(move || reload_if_blank(&handle));
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event
                && let Some(what) = window.state::<Arc<Engine>>().busy()
            {
                api.prevent_close();
                let _ = window.emit("closing", what);
            }
        })
        .invoke_handler(tauri::generate_handler![
            overview,
            latest,
            installer,
            check_location,
            start,
            resume,
            retry,
            stop,
            job,
            details,
            check_update,
            backup,
            preview,
            restore,
            disk,
            compact,
            delete,
            export_all,
            saved_image,
            clear_image,
            docker_list,
            docker_clean,
            wsl_setup,
            save_config,
            list_logs,
            read_log,
            open_logs,
            about,
            open_web,
            terminal,
            pick,
            backup_folder,
            notify,
            quit
        ]);
    builder.run(tauri::generate_context!()).expect("無法啟動 outpost");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn latest_release_ignores_previews_and_sorts_by_number() {
        let refs = "001e# service=git-upload-pack\n0000004aabc refs/heads/main\nabc refs/tags/v1.9.0\nabc refs/tags/v1.10.0\nabc refs/tags/v1.10.0^{}\nabc refs/tags/v2.0.0-rc1\nabc refs/tags/v1.2\n0000";
        assert_eq!(latest_release(refs).as_deref(), Some("v1.10.0"));
        assert_eq!(latest_release("abc refs/tags/v2.0.0-rc1\n"), None);
        assert_eq!(latest_release(""), None);
    }

    #[test]
    fn installer_must_be_attached_to_the_release() {
        let first = "HTTP/2 302 \r\nlocation: https://github.com/a/b/releases/download/v1.10.0/outpost-setup.exe\r\n\r\n";
        assert_eq!(installer_version(&format!("{first}HTTP/2 302 \r\n\r\nHTTP/2 200 \r\n")).as_deref(), Some("v1.10.0"));
        assert_eq!(installer_version(&format!("{first}HTTP/2 404 \r\n")), None);
        // 還沒有任何正式版，或連不到
        assert_eq!(installer_version("HTTP/2 404 \r\n"), None);
        assert_eq!(installer_version(""), None);
    }

    #[test]
    fn current_tag_prefers_release() {
        let tag = |refs| current_tag(refs).unwrap_or_default();
        assert_eq!(tag("refs/tags/v1.0.0-rc1\nrefs/tags/v1.0.0\n"), "v1.0.0");
        assert_eq!(tag("refs/tags/v1.0.0-rc1\n"), "v1.0.0-rc1");
        assert_eq!(tag("refs/tags/test\n"), "test");
        assert_eq!(current_tag(""), None);
    }

    #[test]
    fn current_tag_ignores_a_branch_with_the_same_name() {
        let folder = std::env::temp_dir().join(format!("outpost-tags-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        let git = |args: &[&str]| {
            let config = ["-c", "user.name=test", "-c", "user.email=test@example.com", "-c", "core.warnAmbiguousRefs=true"];
            let output = Command::new("git").current_dir(&folder).args(config).args(args).output().unwrap();
            assert!(output.status.success(), "{}", String::from_utf8_lossy(&output.stderr));
            String::from_utf8(output.stdout).unwrap()
        };
        git(&["init", "--quiet"]);
        // 直接建立 git 物件，不受電腦上的 commit hook 與簽章設定影響
        let tree = git(&["write-tree"]);
        let commit = git(&["commit-tree", "-m", "test", tree.trim()]);
        for name in ["HEAD", "refs/tags/v1.0.0", "refs/heads/v1.0.0"] {
            git(&["update-ref", name, commit.trim()]);
        }
        assert_eq!(current_tag(&git(&TAGS)).as_deref(), Some("v1.0.0"));
        std::fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn web_page_follows_the_git_source() {
        let page = |repo, version| web_page(repo, version).unwrap_or_default();
        assert_eq!(page(REPO, None), "https://github.com/xjin9612/outpost");
        assert_eq!(page(REPO, Some("v1.2.0")), "https://github.com/xjin9612/outpost/releases/tag/v1.2.0");
        assert_eq!(page("https://github.com/someone/fork", Some("v1.2.0")), "https://github.com/someone/fork/releases/tag/v1.2.0");
        for other in [
            "http://127.0.0.1:8000/outpost.git",
            r"D:\repos\outpost",
            "https://github.com/",
            "https://github.com/a",
            "https://gitlab.com/a/b.git",
        ] {
            assert_eq!(web_page(other, None), None, "{other}");
        }
    }

    #[test]
    fn location_must_be_empty_folder_on_local_disk() {
        let folder = std::env::temp_dir().join(format!("outpost-location-{}", std::process::id()));
        std::fs::create_dir_all(folder.join("used/inner")).unwrap();
        let check = |p: &Path| check_location(p.display().to_string());
        assert!(check(&folder.join("new")) && check(&folder.join("used/inner").components().collect::<PathBuf>()));
        assert!(!check(&folder.join("used")));
        for path in [r"C:\", r"WSL\x", r"\\server\share\x", "C:/WSL", r#"C:\a"b"#, "中文路徑"] {
            assert!(!check_location(path.into()), "{path}");
        }
        std::fs::remove_dir_all(folder).unwrap();
    }
}

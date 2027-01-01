//! 保留下載好的 Ubuntu 映像檔，建立下一個環境時不必重新下載。檔名是內容的 SHA-256，官方換版時檔名也不同。
use crate::engine::Fault;
use serde::Serialize;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io::{self, Read};
use std::path::{Path, PathBuf};

/// WSL 官方的發行版清單，和 `wsl --install` 使用的相同
pub const MANIFEST: &str = "https://raw.githubusercontent.com/microsoft/WSL/master/distributions/DistributionInfo.json";

pub struct Image {
    pub url: String,
    sha256: String,
}

fn is_hash(text: &str) -> bool {
    text.len() == 64 && text.bytes().all(|b| b.is_ascii_hexdigit())
}

/// 從清單找出發行版。格式見 https://learn.microsoft.com/en-us/windows/wsl/build-custom-distro
pub fn parse(manifest: &str, distro: &str) -> Option<Image> {
    let manifest: Value = serde_json::from_str(manifest).ok()?;
    let mut all = manifest["ModernDistributions"].as_object()?.values().filter_map(Value::as_array).flatten();
    let source = &all.find(|entry| entry["Name"] == distro)?["Amd64Url"];
    let url = source["Url"].as_str().filter(|url| url.starts_with("https://"))?;
    let sha256 = source["Sha256"].as_str()?.trim_start_matches("0x").to_ascii_lowercase();
    is_hash(&sha256).then(|| Image { url: url.into(), sha256 })
}

/// 回應標頭裡的檔案大小；重新導向時以最後一個回應為準
pub fn content_length(headers: &str) -> Option<u64> {
    let mut values =
        headers.lines().filter_map(|line| line.split_once(':')).filter(|(name, _)| name.eq_ignore_ascii_case("content-length"));
    values.next_back()?.1.trim().parse().ok()
}

fn hash(path: &Path) -> io::Result<String> {
    let mut file = File::open(path)?;
    let mut hasher = Sha256::new();
    let mut buffer = vec![0; 1 << 20];
    loop {
        match file.read(&mut buffer)? {
            0 => return Ok(hasher.finalize().iter().map(|b| format!("{b:02x}")).collect()),
            count => hasher.update(&buffer[..count]),
        }
    }
}

/// 讀取失敗時回傳錯誤，不當成內容不符；防毒軟體可能暫時擋住剛下載的檔案
fn holds(path: &Path, sha256: &str) -> io::Result<bool> {
    match hash(path) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(false),
        found => Ok(found? == sha256),
    }
}

/// 已經存好的檔案占用的空間。complete 是 false 表示只下載了一部分
#[derive(Debug, PartialEq, Serialize)]
pub struct Saved {
    pub size: u64,
    pub complete: bool,
}

fn files(folder: &Path) -> Vec<PathBuf> {
    let ours = |path: &PathBuf| {
        let extension = path.extension().is_some_and(|e| e == "wsl" || e == "part");
        extension && path.file_stem().and_then(|s| s.to_str()).is_some_and(is_hash)
    };
    fs::read_dir(folder).map_or_else(|_| Vec::new(), |entries| entries.flatten().map(|e| e.path()).filter(ours).collect())
}

fn finished(path: &Path) -> bool {
    path.extension().is_some_and(|e| e == "wsl")
}

pub fn saved(folder: &Path) -> Saved {
    let files = files(folder);
    // 寫入中的檔案，目錄記錄的大小不會即時更新，所以不用 DirEntry::metadata
    let size = files.iter().filter_map(|path| fs::metadata(path).ok()).map(|m| m.len()).sum();
    Saved { size, complete: files.iter().any(|path| finished(path)) }
}

/// 只刪除自己的檔案，keep 除外
pub fn clear(folder: &Path, keep: Option<&Path>) -> io::Result<()> {
    files(folder).iter().filter(|path| Some(path.as_path()) != keep).try_for_each(fs::remove_file)
}

/// 準備好內容正確的映像檔並回傳位置。`wsl --install --from-file` 不核對內容，所以每次使用前都要核對。
/// image 是 None 表示查不到清單，這時只使用已經存好的檔案，也沒有時回傳 None。
/// download 從 part 現有的長度接著下載，第三個參數是檔案大小
pub fn prepare(
    folder: &Path,
    image: Option<&Image>,
    length: impl FnOnce(&str) -> Option<u64>,
    download: impl FnOnce(&str, &Path, Option<u64>) -> Result<(), Fault>,
) -> Result<Option<PathBuf>, Fault> {
    let Some(Image { url, sha256 }) = image else {
        let intact = |path: &PathBuf| path.file_stem().and_then(|s| s.to_str()).is_some_and(|name| holds(path, name).unwrap_or(false));
        return Ok(files(folder).into_iter().filter(|path| finished(path)).find(intact));
    };
    fs::create_dir_all(folder)?;
    let (target, part) = (folder.join(format!("{sha256}.wsl")), folder.join(format!("{sha256}.part")));
    if holds(&target, sha256)? {
        return Ok(Some(target));
    }
    let total = length(url);
    let have = || fs::metadata(&part).ok().map(|m| m.len());
    if total.is_some() && have() > total {
        fs::remove_file(&part)?;
    }
    if total.is_none() || have() != total {
        download(url, &part, total)?;
    }
    if !holds(&part, sha256)? {
        fs::remove_file(&part)?;
        return Err(Fault::new("checksum", ""));
    }
    fs::rename(&part, &target)?;
    // 刪不掉舊檔時不影響這次建立
    let _ = clear(folder, Some(&target));
    Ok(Some(target))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;
    use std::io::Write;

    const HELLO: &str = "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824";

    fn hello() -> Image {
        Image { url: "https://x/a.wsl".into(), sha256: HELLO.into() }
    }

    fn folder(name: &str) -> PathBuf {
        let folder = std::env::temp_dir().join(format!("outpost-image-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&folder);
        fs::create_dir_all(&folder).unwrap();
        folder
    }

    /// 接著寫入剩下的內容，回傳下載前已有的長度
    fn append(part: &Path) -> usize {
        let have = fs::read(part).map_or(0, |b| b.len());
        fs::OpenOptions::new().create(true).append(true).open(part).unwrap().write_all(&b"hello"[have..]).unwrap();
        have
    }

    #[test]
    fn finds_the_image_in_the_manifest() {
        let manifest = |url: &str, hash: &str| {
            format!(
                r#"{{"ModernDistributions":{{"Debian":[{{"Name":"Debian"}}],"Ubuntu":[{{"Name":"Ubuntu-26.04","Amd64Url":{{"Url":"{url}","Sha256":"{hash}"}}}}]}}}}"#
            )
        };
        for hash in [HELLO.to_owned(), format!("0x{}", HELLO.to_uppercase())] {
            let image = parse(&manifest("https://x/a.wsl", &hash), "Ubuntu-26.04").unwrap();
            assert_eq!((image.url.as_str(), image.sha256.as_str()), ("https://x/a.wsl", HELLO));
        }
        assert!(parse(&manifest("http://x/a.wsl", HELLO), "Ubuntu-26.04").is_none());
        assert!(parse(&manifest("https://x/a.wsl", "..\\\\x"), "Ubuntu-26.04").is_none());
        assert!(parse(&manifest("https://x/a.wsl", HELLO), "Ubuntu-28.04").is_none());
        assert!(parse("", "Ubuntu-26.04").is_none() && parse("[]", "Ubuntu-26.04").is_none());
    }

    #[test]
    fn reads_the_size_of_the_last_response() {
        let headers = "HTTP/1.1 302 Found\r\nContent-Length: 0\r\n\r\nHTTP/2 200\r\ncontent-length: 418495746\r\n\r\n";
        assert_eq!(content_length(headers), Some(418_495_746));
        assert_eq!(content_length("HTTP/2 200\r\n\r\n"), None);
    }

    #[test]
    fn downloads_once_and_continues_where_it_stopped() {
        let folder = folder("resume");
        let downloads = Cell::new(0);
        let run = |stop: bool| {
            prepare(
                &folder,
                Some(&hello()),
                |_| Some(5),
                |url, part, total| {
                    downloads.set(downloads.get() + 1);
                    assert_eq!((url, total), ("https://x/a.wsl", Some(5)));
                    if stop {
                        fs::write(part, "he").unwrap();
                        return Err(Fault::new("stopped", ""));
                    }
                    assert_eq!(append(part), 2);
                    Ok(())
                },
            )
        };
        fs::write(folder.join(format!("{}.wsl", "0".repeat(64))), "old").unwrap();
        fs::write(folder.join("notes.txt"), "mine").unwrap();
        assert_eq!(run(true).unwrap_err().code, "stopped");
        assert_eq!(saved(&folder), Saved { size: 5, complete: true });
        fs::remove_file(folder.join(format!("{}.wsl", "0".repeat(64)))).unwrap();
        assert_eq!(saved(&folder), Saved { size: 2, complete: false });
        fs::write(folder.join(format!("{}.wsl", "1".repeat(64))), "old").unwrap();
        let path = run(false).unwrap().unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"hello");
        // 舊版已經刪除，不是自己的檔案不動
        assert_eq!((files(&folder), folder.join("notes.txt").exists()), (vec![path.clone()], true));
        assert_eq!((run(true).unwrap(), downloads.get()), (Some(path), 2));
        clear(&folder, None).unwrap();
        assert_eq!((saved(&folder).size, folder.join("notes.txt").exists()), (0, true));
        fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn never_uses_content_that_does_not_match() {
        let folder = folder("checksum");
        let (target, part) = (folder.join(format!("{HELLO}.wsl")), folder.join(format!("{HELLO}.part")));
        // 存好的檔案壞了就重新下載，下載的內容不對就刪掉
        fs::write(&target, "broken").unwrap();
        let wrong = |_: &str, part: &Path, _: Option<u64>| {
            fs::write(part, "jello").unwrap();
            Ok(())
        };
        assert_eq!(prepare(&folder, Some(&hello()), |_| Some(5), wrong).unwrap_err().code, "checksum");
        assert!(!part.exists());
        // 比官方的檔案長時從頭下載；長度剛好時不必再下載
        fs::write(&part, "too long").unwrap();
        let whole = |_: &str, part: &Path, _: Option<u64>| {
            assert_eq!(append(part), 0);
            Ok(())
        };
        prepare(&folder, Some(&hello()), |_| Some(5), whole).unwrap();
        fs::remove_file(&target).unwrap();
        fs::write(&part, "hello").unwrap();
        assert_eq!(prepare(&folder, Some(&hello()), |_| Some(5), |_, _, _| panic!("不必下載")).unwrap(), Some(target));
        // 讀不到內容時保留檔案，不當成內容不符
        assert!(holds(&folder, HELLO).is_err());
        fs::remove_file(folder.join(format!("{HELLO}.wsl"))).unwrap();
        fs::create_dir(&part).unwrap();
        assert_eq!(prepare(&folder, Some(&hello()), |_| None, |_, _, _| Ok(())).unwrap_err().code, "system");
        assert!(part.exists());
        fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn works_offline_with_an_intact_image() {
        let folder = folder("offline");
        let offline = || prepare(&folder, None, |_| panic!("沒有網路"), |_, _, _| panic!("沒有網路"));
        assert_eq!(offline().unwrap(), None);
        let target = folder.join(format!("{HELLO}.wsl"));
        fs::write(folder.join(format!("{HELLO}.part")), "hello").unwrap();
        fs::write(&target, "broken").unwrap();
        assert_eq!(offline().unwrap(), None);
        fs::write(&target, "hello").unwrap();
        assert_eq!(offline().unwrap(), Some(target));
        fs::remove_dir_all(folder).unwrap();
    }
}

#!/usr/bin/python3
"""outpost、notify、outpost-tmp、outpost-docker、設定檔與 common.sh 的單元測試，不會真的發通知。"""
import base64
import contextlib
import importlib.machinery
import importlib.util
import io
import json
import os
import shutil
import signal
import socket
import subprocess
import sys
import tarfile
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

LIB = Path(__file__).resolve().parent.parent / "lib"
sys.dont_write_bytecode = True
sys.path.insert(0, str(LIB))


def load(name: str, folder: Path = LIB):
    module_name = name.replace("-", "_").removesuffix(".py")
    loader = importlib.machinery.SourceFileLoader(module_name, str(folder / name))
    module = importlib.util.module_from_spec(importlib.util.spec_from_loader(module_name, loader))
    sys.modules[module_name] = module
    loader.exec_module(module)
    return module


import outpost_common  # noqa: E402

notify = load("notify")
outpost = load("outpost")
tmp = load("outpost-tmp")
tg_bot = load("tg-bot")
docker = load("outpost-docker")
outdated = load("outdated.py", LIB.parent / ".github/scripts")
LIMITS = {"max_percent": 50}
MB = 1024**2


class Home(unittest.TestCase):
    def setUp(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.home = Path(d.name) / "home"
        self.root = Path(d.name) / "tmp"
        self.home.mkdir()
        self.root.mkdir()
        p = mock.patch.dict(os.environ, HOME=str(self.home))
        p.start()
        self.addCleanup(p.stop)

    def write_config(self, text: str):
        path = outpost_common.config_path()
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")

    def make(self, name: str, files: int, kb: int = 1) -> Path:
        path = self.root / name
        path.mkdir()
        for i in range(files):
            (path / str(i)).write_bytes(b"x" * kb * 1024)
        return path


class ConfigTest(Home):
    def test_missing_file_uses_defaults(self):
        self.assertEqual(outpost_common.load_config(), outpost_common.DEFAULTS)

    def test_example_file_matches_defaults(self):
        text = (LIB.parent / "config" / "config.toml").read_text(encoding="utf-8")
        enabled = "\n".join(
            line[2:] if line.startswith("# ") and " = " in line else line for line in text.splitlines()
        )
        for content in (text, enabled):
            self.write_config(content)
            self.assertEqual(outpost_common.load_config(), outpost_common.DEFAULTS)

    def test_override_keeps_other_defaults(self):
        self.write_config("[monitor.tmp]\nmax_percent = 30\n")
        config = outpost_common.load_config()
        self.assertEqual((config["monitor"]["tmp"]["max_percent"], config["notify"]["idle_minutes"]), (30, 5))

    def test_rejects_bad_config(self):
        for text in ("[notify]\nidle = 1", '[notify]\nidle_minutes = "5"', "[notify]\nidle_minutes = true",
                     "[notify]\nidle_minutes = inf", "[monitor.tmp]\nmax_percent = 0", "[monitor.tmp]\nmax_percent = 101",
                     "[monitor.tmp]\nmax_percent = inf", "[monitor.tmp]\nmax_percent = nan", "notify = 1",
                     '[dirs]\ncreate = [""]', '[dirs]\ncreate = ["work"]',
                     '[backup]\ninclude = ["~/"]', '[backup]\ninclude = ["/etc"]', '[backup]\ninclude = ["~/a/../../b"]',
                     '[backup]\ninclude = ["~/."]', '[backup]\ninclude = ["~/./"]', '[backup]\ninclude = ["~//etc"]',
                     '[backup]\nexclude = ["a/b"]', '[backup]\nexclude = [""]', "[dirs]\ncreate = [1]", "[broken"):
            with self.subTest(text), self.assertRaises(SystemExit):
                self.write_config(text)
                outpost_common.load_config()

    def test_accepts_empty_dirs_and_full_percent(self):
        self.write_config("[dirs]\ncreate = []\n[monitor.tmp]\nmax_percent = 100\n")
        self.assertEqual(outpost_common.load_config()["dirs"]["create"], [])


class NotifyTest(Home):
    CONFIG = outpost_common.DEFAULTS["notify"]

    def run_notify(self, state, configured=True, telegram_ok=True):
        if configured:
            path = self.home / ".config" / "tg-bots" / "outpost.env"
            path.parent.mkdir(parents=True)
            path.touch()
        with mock.patch.object(notify, "windows_toast", return_value=state) as toast, \
                mock.patch.object(notify, "telegram_send", return_value=telegram_ok) as telegram, \
                mock.patch("sys.stderr"):
            result = notify.notify("標題", "內容", self.CONFIG)
        toast.assert_called_once_with("標題", "內容", 300)
        return result, telegram.call_count

    def test_present_only_windows(self):
        self.assertEqual(self.run_notify("present"), (True, 0))

    def test_away_also_telegram(self):
        self.assertEqual(self.run_notify("away"), (True, 1))

    def test_away_without_telegram_config(self):
        self.assertEqual(self.run_notify("away", configured=False), (True, 0))

    def test_away_telegram_failure_still_delivered(self):
        self.assertEqual(self.run_notify("away", telegram_ok=False), (True, 1))

    def test_windows_failure_falls_back_to_telegram(self):
        self.assertEqual(self.run_notify(None), (True, 1))

    def test_nothing_delivered(self):
        self.assertEqual(self.run_notify(None, configured=False), (False, 0))

    def test_toast_retries_once(self):
        with mock.patch.object(notify, "run_powershell", side_effect=[None, "away"]), mock.patch.object(notify.time, "sleep"):
            self.assertEqual(notify.windows_toast("a", "b", 1), "away")

    def test_script_never_contains_raw_content(self):
        title, body = "a’; calc; ’b", "$(calc)\n'x'"
        script = notify.build_script(title, body, 60)
        self.assertNotIn("calc", script)
        for text in (title, body):
            self.assertIn(f"'{base64.b64encode(text.encode()).decode()}'", script)
        self.assertIn("-ge 60)", script)

    def test_unprintable_characters_are_replaced(self):
        self.assertEqual(notify.printable("中\n\x01\udcff😀’"), "中\n\ufffd\ufffd😀’")


class TmpTest(Home):
    def check(self, now, sent=True, available=1 * MB):
        with mock.patch.object(tmp, "send", return_value=sent) as send, \
                mock.patch.object(tmp, "available", return_value=available):
            tmp.check(self.root, LIMITS, now)
        return send

    def test_measures_size_and_ignores_symlink_targets(self):
        self.make("a", 2, kb=512)
        (self.root / "link").symlink_to("/usr")
        self.assertAlmostEqual(tmp.measure(self.root).size / 1024**2, 1, delta=0.05)

    def test_many_small_files_do_not_alert(self):
        path = self.root / "many"
        path.mkdir()
        for i in range(300):
            (path / str(i)).touch()
        self.check(1_000_000).assert_not_called()

    def test_lists_largest_first(self):
        self.make("many", 50)
        self.make("large", 1, kb=900)
        self.assertEqual(tmp.largest(tmp.measure(self.root))[0].path.name, "large")

    def test_quiet_under_limit(self):
        self.make("a", 2)
        self.check(1_000_000).assert_not_called()

    def test_alerts_once_then_reminds_after_a_day(self):
        self.make("big", 2, kb=1024)
        now = 1_000_000
        send = self.check(now)
        title, body = send.call_args.args
        self.assertIn("2 MB", title)
        self.assertIn("big", body)
        self.check(now + 3600).assert_not_called()
        self.check(now + 25 * 3600).assert_called_once()

    def test_alerts_again_after_recovery(self):
        path = self.make("big", 2, kb=1024)
        self.check(1_000_000).assert_called_once()
        path.rename(self.root.parent / "moved")
        self.check(1_000_100).assert_not_called()
        self.make("big", 2, kb=1024)
        self.check(1_000_200).assert_called_once()

    def test_failed_alert_is_retried(self):
        self.make("big", 2, kb=1024)
        self.check(1_000_000, sent=False).assert_called_once()
        self.check(1_000_060).assert_called_once()

    def test_limit_scales_with_available_space(self):
        self.make("big", 2, kb=1024)
        self.check(1_000_000, available=100 * MB).assert_not_called()
        self.check(1_000_000, available=1 * MB).assert_called_once()

    def test_available_uses_smaller_of_guest_and_host(self):
        with mock.patch.object(tmp, "host_free", return_value=5):
            self.assertEqual(tmp.available(self.root, tmpfs=False), 5)
            self.assertGreater(tmp.available(self.root, tmpfs=True), 5)
        with mock.patch.object(tmp, "host_free", return_value=None):
            self.assertGreater(tmp.available(self.root, tmpfs=False), 5)

    def test_parse_drive(self):
        output = "\r\n".join([
            r"HKEY_CURRENT_USER\Software\Lxss", "    DefaultDistribution    REG_SZ    {a}", "",
            r"HKEY_CURRENT_USER\Software\Lxss\{a}", "    DistributionName    REG_SZ    Ubuntu",
            r"    BasePath    REG_SZ    D:\WSL\Ubuntu", "",
            r"HKEY_CURRENT_USER\Software\Lxss\{b}", r"    BasePath    REG_SZ    \\?\E:\My WSL\x",
            "    DistributionName    REG_SZ    outpost",
        ])
        self.assertEqual([tmp.parse_drive(output, n) for n in ("Ubuntu", "outpost", "none")], ["d", "e", None])

    def stale(self):
        # 測試檔的 ctime 是現在，改用未來時間判斷；relatime 掛載時門檻多一天
        return [e.path.name for e in tmp.stale(self.root, 24, time.time() + 49 * 3600)]

    def test_stale_allows_for_delayed_read_times(self):
        self.make("old", 1)
        for flag, expected in ((os.ST_RELATIME, []), (0, ["old"])):
            with self.subTest(flag), mock.patch.object(tmp.os, "statvfs", return_value=mock.Mock(f_flag=flag)):
                self.assertEqual([e.path.name for e in tmp.stale(self.root, 24, time.time() + 30 * 3600)], expected)

    def test_stale_skips_recent_and_open(self):
        self.make("old", 2)
        self.assertEqual([e.path.name for e in tmp.stale(self.root, 24, time.time())], [])
        opened = self.make("opened", 1)
        listening = self.make("listening", 0)
        with open(opened / "0"), socket.socket(socket.AF_UNIX) as s:
            s.bind(str(listening / "s"))
            s.listen()
            self.assertEqual(self.stale(), ["old"])

    def clean(self, answer):
        with mock.patch.object(tmp.time, "time", return_value=time.time() + 49 * 3600), \
                mock.patch("builtins.input", side_effect=answer), mock.patch("builtins.print"):
            return tmp.clean(self.root, 24)

    def test_clean_skips_changes_made_while_waiting(self):
        def add(path):
            (path / "new").touch()

        def replace(path):
            path.rename(self.root.parent / "moved")
            self.make("a", 2)

        def reopen(path):
            f = open(path / "0", "rb")
            self.addCleanup(f.close)

        for change in (add, replace, reopen):
            with self.subTest(change.__name__):
                path, other = self.make("a", 2), self.make("b", 1)

                def answer(_, change=change, path=path):
                    change(path)
                    return "y"

                self.clean(answer)
                self.assertTrue((path / "0").exists())
                self.assertFalse(other.exists())
                shutil.rmtree(path)

    def test_clean_keeps_files_created_after_last_scan(self):
        path, other = self.make("a", 2), self.make("b", 1)
        original = tmp.unchanged

        def race(entry, device):
            result = original(entry, device)
            if entry.path == path:
                (path / "new").touch()
            return result

        with mock.patch.object(tmp, "unchanged", race), mock.patch("sys.stderr"):
            self.assertEqual(self.clean(["y"]), 1)
        self.assertTrue((path / "new").exists())
        self.assertFalse(other.exists())

    def test_clean_keeps_files_rewritten_after_last_scan(self):
        path = self.make("a", 2)
        os.link(path / "0", path / "linked")
        other = self.make("b", 1)
        os.link(other / "0", other / "linked")
        original = tmp.unchanged

        def race(entry, device):
            result = original(entry, device)
            if entry.path == path:
                (path / "1").write_bytes(b"y" * 1024)
            return result

        with mock.patch.object(tmp, "unchanged", race), mock.patch("sys.stderr"):
            self.assertEqual(self.clean(["y"]), 1)
        self.assertEqual((path / "1").read_bytes(), b"y" * 1024)
        self.assertFalse(other.exists())

    def test_stale_skips_unreadable_and_mounts(self):
        self.make("old", 1)
        locked = self.make("locked", 1) / "sub"
        locked.mkdir(0)
        self.addCleanup(locked.chmod, 0o700)
        mounted = self.make("mounted", 1)
        with mock.patch.object(tmp, "mount_points", return_value={str(mounted / "sub")}):
            self.assertEqual(self.stale(), ["old"])

    def test_mount_points_decodes_spaces(self):
        with mock.patch.object(Path, "read_text", return_value="1 2 8:1 / /tmp/a\\040b rw - ext4 x rw\n"):
            self.assertEqual(tmp.mount_points(), {"/tmp/a b"})

    def test_hard_links_are_counted_once(self):
        path, other = self.make("a", 1, kb=1024), self.make("b", 0)
        size = tmp.measure(self.root).size
        os.link(path / "0", path / "again")
        os.link(path / "0", other / "again")
        self.assertAlmostEqual(tmp.measure(self.root).size, size, delta=16 * 1024)
        self.assertGreaterEqual(tmp.scan(other, os.lstat(other).st_dev).size, MB)
        self.assertAlmostEqual(tmp.total(tmp.stale(self.root, 24, time.time() + 49 * 3600)), size, delta=16 * 1024)

    def test_clean_keeps_folders_with_files_of_others(self):
        path, other = self.make("mixed", 1), self.make("mine", 1)
        original = os.lstat

        def lstat(target, **options):
            st = original(target, **options)
            if Path(target).parent != path:
                return st
            return os.stat_result([*st[:4], st.st_uid + 1, *st[5:]], {k: getattr(st, k) for k in ("st_blocks", "st_mtime_ns", "st_ctime_ns")})

        with mock.patch.object(tmp.os, "lstat", lstat):
            self.assertEqual(self.clean(["y"]), 0)
            self.assertGreater(tmp.measure(self.root).size, 0)
        self.assertTrue((path / "0").exists())
        self.assertFalse(other.exists())

    def test_clean_needs_confirmation(self):
        path = self.make("old", 2)
        for answer in (["n"], [""], EOFError):
            self.clean(answer)
            self.assertTrue(path.exists())
        self.assertEqual(self.clean(["y"]), 0)
        self.assertFalse(path.exists())

    def test_clean_does_not_follow_symlink(self):
        outside = self.root.parent / "outside"
        outside.mkdir()
        (outside / "keep").touch()
        (self.root / "link").symlink_to(outside)
        self.clean(["y"])
        self.assertTrue((outside / "keep").exists())
        self.assertFalse((self.root / "link").is_symlink())


class OutpostTest(Home):
    def setUp(self):
        super().setUp()
        # 假的 age：不加密，照參數把 stdin 或檔案送到 stdout；檔案 fail 存在時失敗
        fake = self.root / "bin"
        fake.mkdir()
        (fake / "age").write_text(
            f'#!/bin/sh\n[ -e "{self.root}/fail" ] && exit 1\nif [ "$1" = --decrypt ]; then exec cat "$2"; else exec cat; fi\n'
        )
        (fake / "age").chmod(0o755)
        p = mock.patch.dict(os.environ, PATH=f"{fake}:{os.environ['PATH']}")
        p.start()
        self.addCleanup(p.stop)
        self.file = self.root / "backup.age"

    def put(self, name: str, text: str = "x", mode: int = 0o644) -> Path:
        path = self.home / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text)
        path.chmod(mode)
        return path

    def quiet(self, func, *args, answer="y"):
        with mock.patch("builtins.print"), mock.patch("builtins.input", return_value=answer):
            return func(*args)

    def export(self, with_ssh=False, answer="y"):
        return self.quiet(outpost.export, self.file, with_ssh, {}, answer=answer)

    def names(self) -> set[str]:
        with tarfile.open(self.file, "r:gz") as archive:
            return {m.name for m in archive if not m.isdir()}

    def new_home(self):
        self.home = self.root / "new-home"
        self.home.mkdir()
        os.environ["HOME"] = str(self.home)

    def test_latest_release_ignores_previews_and_sorts_by_number(self):
        refs = "\n".join(f"abc\trefs/tags/{t}" for t in ("v1.9.0", "v1.10.0", "v2.0.0-rc1", "nightly", "v1.2"))
        self.assertEqual(outpost.latest_release(refs), "v1.10.0")
        self.assertIsNone(outpost.latest_release("abc\trefs/tags/v1.0.0-rc1"))

    def test_export_applies_include_and_exclude(self):
        self.write_config('[backup]\ninclude = ["~/work", "~/work/a", "~/missing"]\nexclude = ["node_modules", "*.log"]\n')
        for name in ("work/a/1", "work/b.log", "work/a/node_modules/x/2", "other/3", ".ssh/id"):
            self.put(name)
        self.assertEqual(self.export(), 0)
        self.assertEqual(self.names(), {"work/a/1"})
        self.assertEqual(self.export(with_ssh=True), 0)
        self.assertEqual(self.names(), {"work/a/1", ".ssh/id"})

    def test_default_exclude_skips_build_output(self):
        for name in ("scripts/a.sh", "scripts/app/target/x.jar", "scripts/app/node_modules/x/i.js", "scripts/.venv/bin/python"):
            self.put(name)
        self.export()
        self.assertEqual(self.names(), {"scripts/a.sh"})

    def test_failed_export_keeps_previous_file(self):
        self.put("scripts/a.sh")
        self.file.write_text("previous")
        (self.root / "fail").touch()
        with self.assertRaises(SystemExit):
            self.export()
        (self.root / "fail").unlink()
        locked = self.put("scripts/locked", mode=0)
        with self.assertRaises(SystemExit):
            self.export()
        locked.unlink()
        self.assertEqual(self.export(answer="n"), 1)
        self.assertEqual(self.file.read_text(), "previous")
        self.assertEqual([p.name for p in self.root.iterdir() if p.name.startswith(".")], [])

    def test_import_restores_modes_and_links(self):
        self.put("scripts/run.sh", "run", 0o755)
        self.put("scripts/secret", "s", 0o600)
        (self.home / "scripts/link").symlink_to("/usr/bin/env")
        (self.home / "scripts").chmod(0o700)
        real = self.put("dotfiles/gitconfig", "[user]")
        (self.home / ".gitconfig").symlink_to(real)
        self.export()
        self.new_home()
        self.assertEqual(self.quiet(outpost.import_backup, self.file), 0)
        modes = {n: (self.home / n).stat().st_mode & 0o777 for n in ("scripts", "scripts/run.sh", "scripts/secret")}
        self.assertEqual(modes, {"scripts": 0o700, "scripts/run.sh": 0o755, "scripts/secret": 0o600})
        self.assertEqual(os.readlink(self.home / "scripts/link"), "/usr/bin/env")
        self.assertEqual((self.home / ".gitconfig").read_text(), "[user]")

    def test_import_keeps_replaced_files(self):
        self.put("scripts/a", "backup")
        self.put("scripts/dir", "file in backup")
        self.export()
        self.new_home()
        self.put("scripts/a", "mine")
        self.put("scripts/dir/inner", "mine")
        self.assertEqual(self.quiet(outpost.import_backup, self.file, answer="n"), 1)
        self.assertEqual((self.home / "scripts/a").read_text(), "mine")
        self.assertEqual(self.quiet(outpost.import_backup, self.file), 1)
        self.assertEqual((self.home / "scripts/a").read_text(), "backup")
        self.assertEqual((self.home / "scripts/dir/inner").read_text(), "mine")
        state = self.home / ".local/state/outpost"
        self.assertEqual([(p.stat().st_mode & 0o777, (p / "scripts/a").read_text()) for p in state.iterdir()], [(0o700, "mine")])

    def files(self, root: Path) -> dict[str, str]:
        return {str(p.relative_to(root)): p.read_text() for p in root.rglob("*") if p.is_file()}

    def test_import_preview_changes_nothing(self):
        self.put("scripts/a", "backup")
        self.put("scripts/b", "backup")
        self.put("scripts/c")
        self.export()
        self.new_home()
        self.put("scripts/a", "mine")
        self.put("scripts/c/inner", "mine")
        with mock.patch("builtins.print") as output:
            self.assertEqual(outpost.import_backup(self.file, preview=True), 0)
        changes = json.loads(output.call_args.args[0])
        self.assertEqual({**changes, "id": ""}, {"id": "", "new": ["scripts/b"], "replace": ["scripts/a"], "skip": ["scripts/c"]})
        self.assertEqual(self.files(self.home), {"scripts/a": "mine", "scripts/c/inner": "mine"})

    def preview(self) -> dict:
        with mock.patch("builtins.print") as output:
            self.assertEqual(outpost.import_backup(self.file, preview=True), 0)
        return json.loads(output.call_args.args[0])

    def test_import_plan_stops_when_changes_differ_from_preview(self):
        self.put("scripts/a", "backup")
        self.put("scripts/b", "backup")
        self.export()
        self.new_home()
        self.put("scripts/b", "mine")
        plan = self.preview()["id"]
        self.put("scripts/a", "appeared")
        self.assertEqual(self.quiet(outpost.import_backup, self.file, False, False, plan), outpost.CHANGED)
        self.assertEqual(self.files(self.home), {"scripts/a": "appeared", "scripts/b": "mine"})
        (self.home / "scripts/a").unlink()
        with mock.patch("builtins.print") as output:
            self.assertEqual(outpost.import_backup(self.file, plan=plan), 0)
        result = json.loads(output.call_args.args[0])
        self.assertEqual((result["new"], result["replace"], result["skip"]), (1, 1, 0))
        self.assertEqual((self.home / result["kept"][2:] / "scripts/b").read_text(), "mine")

    def test_import_plan_covers_backup_and_existing_files(self):
        real, new = self.home, self.root / "new"
        path, target = real / "scripts/a", new / "scripts/a"

        def link(place: Path, text: str):
            place.unlink()
            place.symlink_to(text)

        # 預覽之後的變動；只有內容、執行權限或類型不同，項目清單都一樣
        for name, existing, change in (
            ("匯出檔的內容", None, lambda: path.write_text("two")),
            ("匯出檔加上執行權限", None, lambda: path.chmod(0o755)),
            ("匯出檔變成連結", None, lambda: link(path, "one")),
            ("現有檔案的內容", "before", lambda: target.write_text("after")),
            ("現有檔案加上執行權限", "before", lambda: target.chmod(0o755)),
            ("現有檔案變成連結", "before", lambda: link(target, "before")),
        ):
            with self.subTest(name):
                for folder in (real, new):
                    shutil.rmtree(folder, ignore_errors=True)
                self.home = real
                self.put("scripts/a", "one")
                new.mkdir()
                if existing:
                    target.parent.mkdir()
                    target.write_text(existing)
                with mock.patch.dict(os.environ, HOME=str(real)):
                    self.export()
                with mock.patch.dict(os.environ, HOME=str(new)):
                    plan = self.preview()["id"]
                    self.assertEqual(self.preview()["id"], plan)
                change()
                with mock.patch.dict(os.environ, HOME=str(real)):
                    self.export()
                before = self.files(new)
                with mock.patch.dict(os.environ, HOME=str(new)):
                    self.assertEqual(self.quiet(outpost.import_backup, self.file, False, False, plan), outpost.CHANGED)
                self.assertEqual(self.files(new), before)

    def test_import_plan_reports_result_without_changes(self):
        self.put("scripts/a")
        self.export()

        def result(code: int) -> dict:
            plan = self.preview()["id"]
            with mock.patch("builtins.print") as output:
                self.assertEqual(outpost.import_backup(self.file, plan=plan), code)
            return json.loads(output.call_args.args[0])

        self.assertEqual(result(0), {"new": 0, "replace": 0, "skip": 0, "kept": None})
        (self.home / "scripts/a").unlink()
        (self.home / "scripts/a").mkdir()
        self.assertEqual(result(1), {"new": 0, "replace": 0, "skip": 1, "kept": None})

    def test_export_rejects_paths_behind_links(self):
        self.put("data/a")
        self.put("scripts/b")
        for link in (self.home / "data", Path("../data")):
            (self.home / "scripts/shared").unlink(missing_ok=True)
            (self.home / "scripts/shared").symlink_to(link)
            config = {"include": ["~/scripts", "~/scripts/shared/a"], "exclude": []}
            with self.subTest(link), self.assertRaisesRegex(SystemExit, "~/data/a$"):
                self.quiet(outpost.export, self.file, False, config)
            self.assertFalse(self.file.exists())
        # 連結沒有一起匯出，或匯出的是實際內容時，不受影響
        for include, exclude in ((["~/scripts/shared/a"], []), (["~/scripts", "~/scripts/shared/a"], ["shared"]),
                                 (["~/scripts", "~/scripts/shared", "~/scripts/shared/a"], []), (["~/scripts", "~/data/a"], [])):
            with self.subTest(include), mock.patch.dict(os.environ):
                old = self.home
                self.assertEqual(self.quiet(outpost.export, self.file, False, {"include": include, "exclude": exclude}), 0)
                self.new_home()
                self.assertEqual(self.quiet(outpost.import_backup, self.file), 0)
                shutil.rmtree(self.home)
                self.home = old

    def test_export_keeps_file_changed_meanwhile(self):
        self.put("scripts/a")
        real, no_link = outpost.add_tree, mock.patch.object(outpost.os, "link", side_effect=PermissionError)

        def swap():
            (self.root / "other").write_text("mine")
            (self.root / "other").replace(self.file)

        def add_tree(*args):
            swap()
            return real(*args)

        for title, existing, link in (("出現", False, None), ("出現，沒有硬連結", False, no_link), ("被換掉", True, None)):
            with self.subTest(title), contextlib.ExitStack() as stack:
                self.file.unlink(missing_ok=True)
                if existing:
                    self.file.write_text("old!")
                if link:
                    stack.enter_context(link)
                with mock.patch.object(outpost, "add_tree", add_tree), self.assertRaisesRegex(SystemExit, "有變動"):
                    self.export()
                self.assertEqual(self.file.read_text(), "mine")
                self.assertEqual([p.name for p in self.root.iterdir() if self.file.name in p.name], [self.file.name])

    def test_export_never_loses_file_swapped_at_the_last_moment(self):
        self.put("scripts/a")
        no_link = mock.patch.object(outpost.os, "link", side_effect=PermissionError)
        real_replace, real_open, real_link = Path.replace, os.open, os.link

        def swap():
            (self.root / "other").write_text("mine")
            os.replace(self.root / "other", self.file)

        def replace(path, target):
            if path == self.file:
                swap()
            return real_replace(path, target)

        def open_new(path, flags, *args, **options):
            if path == self.file and flags & os.O_EXCL:
                swap()
            return real_open(path, flags, *args, **options)

        def link_new(*args, **options):
            if args[1] == self.file:
                swap()
            return real_link(*args, **options)

        before, after = mock.patch.object(Path, "replace", replace), mock.patch.object(outpost.os, "link", link_new)
        copy = mock.patch.object(outpost.os, "open", open_new)
        for title, patches in (("移開舊檔之前", [before]), ("放入新檔之前", [after]),
                               ("移開舊檔之前，沒有硬連結", [before, no_link]), ("放入新檔之前，沒有硬連結", [copy, no_link])):
            with self.subTest(title):
                with contextlib.ExitStack() as stack:
                    for patch in patches:
                        stack.enter_context(patch)
                    self.file.write_text("old")
                    with self.assertRaisesRegex(SystemExit, "有變動"):
                        self.export()
                self.assertEqual(self.file.read_text(), "mine")
                # 被移開的舊檔放不回去時，保留在旁邊
                for path in self.root.glob(f".{self.file.name}*"):
                    self.assertEqual((path.suffix, path.read_text()), (".old", "old"))
                    path.unlink()

    def test_export_notices_swap_with_same_size_and_time(self):
        self.put("scripts/a")
        self.file.write_text("old!")
        real, times = outpost.add_tree, self.file.stat()

        def add_tree(*args):
            other = self.root / "other"
            other.write_text("mine")
            os.utime(other, ns=(times.st_atime_ns, times.st_mtime_ns))
            other.replace(self.file)
            return real(*args)

        with mock.patch.object(outpost, "add_tree", add_tree), self.assertRaisesRegex(SystemExit, "有變動"):
            self.export()
        self.assertEqual(self.file.read_text(), "mine")

    def test_export_is_not_successful_when_swapped_during_copy(self):
        self.put("scripts/a")
        real = shutil.copyfileobj

        def copy(source, target):
            real(source, target)
            (self.root / "other").write_text("mine")
            os.replace(self.root / "other", self.file)

        for existing in (False, True):
            with self.subTest(existing=existing):
                self.file.unlink(missing_ok=True)
                if existing:
                    self.file.write_text("old")
                with mock.patch.object(outpost.os, "link", side_effect=PermissionError), \
                        mock.patch.object(outpost.shutil, "copyfileobj", copy), self.assertRaisesRegex(SystemExit, "有變動"):
                    self.export()
                self.assertEqual(self.file.read_text(), "mine")
                kept = [p.read_text() for p in self.root.glob(f".{self.file.name}*.old")]
                self.assertEqual(kept, ["old"] if existing else [])

    def test_failed_copy_leaves_no_partial_export(self):
        self.put("scripts/a")
        no_link = mock.patch.object(outpost.os, "link", side_effect=PermissionError)
        real = shutil.copyfileobj
        for existing in (False, True):
            failures = iter([True, False])

            def copy(source, target):
                target.write(b"half")
                if next(failures):
                    raise OSError("disk full")
                target.seek(0)
                target.truncate()
                real(source, target)

            with self.subTest(existing=existing), no_link, mock.patch.object(outpost.shutil, "copyfileobj", copy):
                if existing:
                    self.file.write_text("old")
                with self.assertRaisesRegex(SystemExit, "disk full"):
                    self.export()
            self.assertEqual(self.file.read_text() if self.file.exists() else None, "old" if existing else None)
            self.assertEqual(list(self.root.glob(f".{self.file.name}*")), [])

    def test_export_writes_new_and_agreed_files(self):
        self.put("scripts/a")
        for existing in (False, True):
            for link in (None, mock.patch.object(outpost.os, "link", side_effect=PermissionError)):
                with self.subTest(existing=existing, link=link), link or contextlib.nullcontext():
                    self.file.unlink(missing_ok=True)
                    if existing:
                        self.file.write_text("old")
                    self.assertEqual(self.export(), 0)
                    self.assertEqual(self.names(), {"scripts/a"})
                    self.assertEqual((self.file.stat().st_nlink, self.file.stat().st_mode & 0o777), (1, 0o600))

    def test_status_selects_only_used_steps(self):
        text = "== java\n   ✓ a\n== node\n   [dry-run] b\n== db\n   [dry-run] c\n== docker\n   - 略過：d\n"
        finished = self.home / ".local/state/outpost/steps"
        finished.mkdir(parents=True)
        (finished / "db").touch()

        def selected() -> set[str]:
            done = subprocess.CompletedProcess([], 0, text)
            with mock.patch.object(outpost, "step_versions", return_value={}), mock.patch.object(outpost, "current_release"), \
                    mock.patch.object(outpost.subprocess, "run", return_value=done), mock.patch.object(outpost.json, "dumps") as dumps, \
                    mock.patch("builtins.print"):
                outpost.status()
            return {name for name, step in dumps.call_args.args[0]["steps"].items() if step["selected"]}

        self.assertEqual(selected(), {"db"})
        for name in ("docker", "java"):
            (finished / name).touch()
        self.assertEqual(selected(), {"java", "db", "docker"})

    def test_import_reports_file_in_place_of_empty_folder(self):
        (self.home / "scripts").mkdir()
        self.export()
        self.new_home()
        self.put("scripts", "mine")
        self.assertEqual(self.preview()["skip"], ["scripts"])
        self.assertEqual(self.quiet(outpost.import_backup, self.file), 1)
        self.assertEqual((self.home / "scripts").read_text(), "mine")

    def test_export_keeps_explicitly_listed_files(self):
        for name in ("scripts/a.log", "scripts/b", "scripts/c.log", "scripts/node_modules/x/y", "scripts/node_modules/z"):
            self.put(name)
        lists = {"include": ["~/scripts", "~/scripts/a.log", "~/scripts/node_modules/x"], "exclude": ["*.log", "node_modules"]}
        self.quiet(outpost.export, self.file, False, lists)
        self.assertEqual(self.names(), {"scripts/a.log", "scripts/b", "scripts/node_modules/x/y"})
        with tarfile.open(self.file, "r:gz") as archive:
            names = archive.getnames()
        self.assertEqual(len(names), len(set(names)))

    def test_import_ssh_never_writes_outside_home(self):
        source = self.root / "win-ssh"
        (source / "keys").mkdir(parents=True)
        (source / "id").write_text("KEY")
        (source / "keys/work").write_text("KEY")
        outside = self.root / "outside"
        outside.mkdir()
        ssh = self.home / ".ssh"
        ssh.symlink_to(outside)
        self.assertEqual(self.quiet(outpost.import_ssh, source, True), 1)
        self.assertEqual(list(outside.iterdir()), [])
        ssh.unlink()

        def answer(_):
            ssh.mkdir()
            (ssh / "keys").symlink_to(outside)
            return "y"

        with mock.patch("builtins.print"), mock.patch("builtins.input", side_effect=answer):
            self.assertEqual(outpost.import_ssh(source), 1)
        self.assertEqual(list(outside.iterdir()), [])
        self.assertEqual((ssh / "id").read_text(), "KEY")

    def test_import_ssh_creates_private_folders(self):
        source = self.root / "win-ssh"
        (source / "keys").mkdir(parents=True)
        (source / "keys/work").write_text("KEY")
        self.assertEqual(self.quiet(outpost.import_ssh, source, True), 0)
        self.assertEqual({(self.home / n).stat().st_mode & 0o777 for n in (".ssh", ".ssh/keys")}, {0o700})

    def test_versions_come_from_installed_tools(self):
        fake = self.root / "bin"
        (fake / "yq").write_text('#!/bin/sh\nmkdir "$HOME/junk"\necho "yq (https://x) version v9.8.7"\n')
        (fake / "dpkg-query").write_text('#!/bin/sh\ncase "$3" in gh) printf 99.0.0 ;; git) printf "1:2.53.0-1ubuntu1" ;; *) exit 1 ;; esac\n')
        for name in ("yq", "dpkg-query"):
            (fake / name).chmod(0o755)
        # fnm 把下載中的檔案放在 .downloads
        for version in ("v24.1.0", "v26.2.0", ".downloads"):
            (self.home / ".local/share/fnm/node-versions" / version).mkdir(parents=True)
        with mock.patch.dict(os.environ, PATH=str(fake) + ":/usr/bin:/bin"):
            versions = outpost.step_versions()
        self.assertEqual(versions["git"], [("git", ["2.53.0"]), ("gh", ["99.0.0"])])
        self.assertEqual(versions["cli"], [("yq", ["9.8.7"])])
        self.assertEqual(versions["node"], [("Node.js", ["26.2.0", "24.1.0"]), ("cf", [])])
        self.assertFalse((self.home / "junk").exists())

    def test_import_yes_does_not_ask(self):
        self.put("scripts/a")
        self.export()
        self.new_home()
        with mock.patch("builtins.print"), mock.patch("builtins.input", side_effect=AssertionError):
            self.assertEqual(outpost.import_backup(self.file, yes=True), 0)
        self.assertEqual(self.files(self.home), {"scripts/a": "x"})

    def test_export_options_replace_configured_lists(self):
        for name in ("scripts/a", "notes/b", "notes/skip/c"):
            self.put(name)
        self.assertEqual(self.quiet(outpost.export, self.file, False, {"include": ["~/notes"], "exclude": ["skip"]}), 0)
        self.assertEqual(self.names(), {"notes/b"})
        with self.assertRaises(SystemExit):
            self.quiet(outpost.export, self.file, False, {"include": ["~/."]})

    def test_import_handles_read_only_folders(self):
        self.put("scripts/a", "backup")
        (self.put("scripts/mod/x", "x").parent).chmod(0o555)
        self.export()
        (self.home / "scripts/mod").chmod(0o755)
        self.new_home()
        self.put("scripts/a", "mine")
        self.assertEqual(self.quiet(outpost.import_backup, self.file, answer="n"), 1)
        self.assertEqual(self.files(self.home), {"scripts/a": "mine"})
        self.assertEqual(self.quiet(outpost.import_backup, self.file), 0)
        self.assertEqual(self.files(self.home / "scripts"), {"a": "backup", "mod/x": "x"})
        self.assertEqual((self.home / "scripts/mod").stat().st_mode & 0o777, 0o555)
        (self.home / "scripts/mod").chmod(0o755)

    def test_interrupted_import_keeps_files_and_can_continue(self):
        names = ("a", "b", "c")
        for name in names:
            self.put(f"scripts/{name}", "backup")
        self.export()
        for name in ("move", "copy2", "replace"):
            self.home = self.root / f"home-{name}"
            self.home.mkdir()
            os.environ["HOME"] = str(self.home)
            for n in names:
                self.put(f"scripts/{n}", "mine")
            module = os if name == "replace" else shutil
            original, calls = getattr(module, name), []

            def interrupt(*args, original=original, calls=calls, **kwargs):
                calls.append(args)
                if len(calls) == 2:
                    raise KeyboardInterrupt
                return original(*args, **kwargs)

            with self.subTest(name):
                with mock.patch.object(module, name, interrupt), mock.patch("sys.stderr"), \
                        self.assertRaises(KeyboardInterrupt):
                    self.quiet(outpost.import_backup, self.file)
                found = self.files(self.home / "scripts")
                self.assertEqual((sorted(found), sorted(found.values())), (["a", "b", "c"], ["backup", "mine", "mine"]))
                self.assertEqual(list((self.home / ".local/state/outpost").glob("import-*")), [])
                self.assertEqual(self.quiet(outpost.import_backup, self.file), 0)
                self.assertEqual(set(self.files(self.home / "scripts").values()), {"backup"})

    def test_import_leaves_unrelated_files_alone(self):
        self.put("scripts/a", "backup")
        self.export()
        self.new_home()
        kept = {"scripts/a": "mine", "scripts/.a.outpost-new": "mine", ".local/state/outpost/import-notes/data": "mine"}
        for name, text in kept.items():
            self.put(name, text)
        self.quiet(outpost.import_backup, self.file, False, True)
        self.quiet(outpost.import_backup, self.file, answer="n")
        self.assertEqual(self.files(self.home), kept)
        self.quiet(outpost.import_backup, self.file)
        files = self.files(self.home)
        self.assertEqual({k: files[k] for k in kept}, {**kept, "scripts/a": "backup"})

    def test_import_never_writes_outside_home(self):
        self.put("scripts/a", "backup")
        self.export()
        for case in ("before", "while asking"):
            self.home = self.root / f"home {case}"
            outside = self.root / f"outside {case}"
            self.home.mkdir()
            outside.mkdir()
            os.environ["HOME"] = str(self.home)
            link = self.home / "scripts"

            def answer(_, link=link, outside=outside):
                link.symlink_to(outside)
                return "y"

            if case == "before":
                link.symlink_to(outside)
            with self.subTest(case), mock.patch("builtins.print"), mock.patch("builtins.input", side_effect=answer):
                self.assertEqual(outpost.import_backup(self.file, yes=case == "before"), 1)
                self.assertEqual(list(outside.iterdir()), [])
        inside = self.home / "real"
        inside.mkdir()
        (self.home / "scripts").unlink()
        (self.home / "scripts").symlink_to(inside)
        self.assertEqual(self.quiet(outpost.import_backup, self.file), 0)
        self.assertEqual((inside / "a").read_text(), "backup")

    def test_repeated_import_keeps_every_replaced_file(self):
        self.put("scripts/a", "backup")
        self.export()
        self.new_home()
        with mock.patch.object(outpost.time, "strftime", return_value="20300101-000000"):
            for text in ("first", "second"):
                self.put("scripts/a", text)
                self.quiet(outpost.import_backup, self.file)
        state = self.home / ".local/state/outpost"
        self.assertEqual({(p / "scripts/a").read_text() for p in state.glob("replaced-*")}, {"first", "second"})

    def test_import_creates_empty_folders_and_restores_execute_permission(self):
        self.put("scripts/run.sh", "same", 0o755)
        (self.home / "scripts/empty").mkdir()
        self.export()
        self.new_home()
        self.put("scripts/run.sh", "same", 0o644)
        with mock.patch("builtins.print") as output:
            outpost.import_backup(self.file, preview=True)
        changes = json.loads(output.call_args.args[0])
        self.assertEqual((changes["new"], changes["replace"], changes["skip"]), (["scripts/empty/"], ["scripts/run.sh"], []))
        self.assertEqual(self.quiet(outpost.import_backup, self.file), 0)
        self.assertTrue((self.home / "scripts/empty").is_dir())
        self.assertEqual((self.home / "scripts/run.sh").stat().st_mode & 0o777, 0o755)

    def test_ssh_files_need_the_option(self):
        self.put(".ssh/demo")
        self.put("dotfiles/a")
        (self.home / "keys").symlink_to(self.home / ".ssh")
        include = {"include": ["~/.ssh/demo", "~/.ssh", "~/keys", "~/dotfiles"]}
        self.quiet(outpost.export, self.file, False, include)
        self.assertEqual(self.names(), {"dotfiles/a"})
        self.quiet(outpost.export, self.file, True, include)
        self.assertEqual(self.names(), {"dotfiles/a", ".ssh/demo", "keys/demo"})
        # ~/.ssh 裡的連結指向外面，以及經由另一個連結走進 ~/.ssh
        self.put("real/key")
        (self.home / ".ssh/linked").symlink_to(self.home / "real/key")
        self.quiet(outpost.export, self.file, False, {"include": ["~/.ssh/linked", "~/keys/linked", "~/dotfiles"]})
        self.assertEqual(self.names(), {"dotfiles/a"})
        # 途中經過 ~/.ssh 的多層連結，起點與終點都在外面
        (self.home / "one").symlink_to(".ssh/linked")
        (self.home / "two").symlink_to(self.home / "one")
        (self.home / "folder").symlink_to("dotfiles")
        self.quiet(outpost.export, self.file, False, {"include": ["~/one", "~/two", "~/folder"]})
        self.assertEqual(self.names(), {"folder/a"})
        # ~/.ssh 本身是連結，實際內容在另一個備份項目裡
        shutil.rmtree(self.home / ".ssh")
        (self.home / ".ssh").symlink_to(self.home / "dotfiles/ssh")
        self.put("dotfiles/ssh/id")
        self.quiet(outpost.export, self.file, False, {"include": ["~/dotfiles"]})
        self.assertEqual(self.names(), {"dotfiles/a"})

    def test_import_rechecks_after_confirmation(self):
        self.put("scripts/a", "backup")
        self.put("scripts/b", "backup")
        self.export()
        self.new_home()

        def answer(_):
            self.put("scripts/a", "mine")
            self.put("scripts/b/inner", "mine")
            return "y"

        with mock.patch("builtins.print"), mock.patch("builtins.input", side_effect=answer):
            self.assertEqual(outpost.import_backup(self.file), 1)
        self.assertEqual(self.files(self.home / "scripts"), {"a": "backup", "b/inner": "mine"})
        kept = next((self.home / ".local/state/outpost").glob("replaced-*"))
        self.assertEqual(self.files(kept), {"scripts/a": "mine"})

    def test_import_skips_folder_behind_broken_link(self):
        self.put("scripts/a")
        self.put(".gitconfig", "g")
        self.export()
        self.new_home()
        (self.home / "scripts").symlink_to("/nonexistent/scripts")
        self.assertEqual(self.quiet(outpost.import_backup, self.file), 1)
        self.assertEqual(self.files(self.home), {".gitconfig": "g"})

    def test_import_removes_decrypted_files_when_terminal_closes(self):
        self.put("scripts/a")
        self.export()
        self.new_home()
        state = self.home / ".local/state/outpost"
        leftover = state / "import-old/content"
        leftover.mkdir(parents=True)
        leftover.chmod(0o500)
        (state / "import-old" / outpost.IMPORT_MARKER).touch()
        process = subprocess.Popen([str(LIB / "outpost"), "import", str(self.file)], stdin=subprocess.PIPE,
                                   stdout=subprocess.PIPE, env={**os.environ, "PYTHONUNBUFFERED": "1"})
        self.addCleanup(process.kill)
        while b"\xe6\x96\xb0\xe5\xa2\x9e" not in process.stdout.readline():
            self.assertIsNone(process.poll())
        self.assertFalse(leftover.exists())
        self.assertEqual(len(list(state.iterdir())), 1)
        with self.assertRaises(SystemExit):
            self.quiet(outpost.import_backup, self.file)
        process.send_signal(signal.SIGHUP)
        process.communicate(timeout=10)
        self.assertEqual(list(state.iterdir()), [])

    def test_import_rejects_bad_files(self):
        self.put("scripts/a", "x" * 100_000)
        self.export()
        data = self.file.read_bytes()
        plain = self.root / "plain.tar.gz"
        with tarfile.open(plain, "w:gz") as archive:
            archive.add(self.home / "scripts/a", arcname="scripts/a")
        self.new_home()
        for content in (data[: len(data) // 2], b"junk", plain.read_bytes()):
            with self.subTest(len(content)), self.assertRaises(SystemExit):
                self.file.write_bytes(content)
                self.quiet(outpost.import_backup, self.file)
            self.assertEqual([str(p.relative_to(self.home)) for p in self.home.rglob("*") if p.is_file()], [])

    def test_import_rejects_paths_outside_home(self):
        with tarfile.open(self.file, "w:gz", format=tarfile.PAX_FORMAT, pax_headers=outpost.MARKER) as archive:
            info = tarfile.TarInfo("../escaped")
            archive.addfile(info)
        with self.assertRaises(SystemExit):
            self.quiet(outpost.import_backup, self.file)
        self.assertEqual(list(self.home.parent.rglob("escaped")), [])

    def test_import_rejects_hard_links_outside_the_archive(self):
        self.put(".bashrc", "mine")
        state = self.home / ".local/state/outpost/import-x/content"
        for link in (str(self.home / ".bashrc"), os.path.relpath(self.home / ".bashrc", state)):
            with tarfile.open(self.file, "w:gz", format=tarfile.PAX_FORMAT, pax_headers=outpost.MARKER) as archive:
                info = tarfile.TarInfo("note")
                info.type, info.linkname = tarfile.LNKTYPE, link
                archive.addfile(info)
                info = tarfile.TarInfo("note")
                info.size = 4
                archive.addfile(info, io.BytesIO(b"evil"))
            with self.subTest(link), self.assertRaises(SystemExit):
                self.quiet(outpost.import_backup, self.file, True, True)
            self.assertEqual((self.home / ".bashrc").read_text(), "mine")
            self.assertFalse((self.home / "note").exists())

    def test_import_restores_hard_links_inside_the_archive(self):
        os.link(self.put("scripts/a", "same"), self.home / "scripts/b")
        (self.home / "scripts/c").symlink_to("/usr/bin/env")
        self.export()
        self.new_home()
        self.assertEqual(self.quiet(outpost.import_backup, self.file), 0)
        self.assertEqual([(self.home / "scripts" / n).read_text() for n in "ab"], ["same", "same"])
        self.assertEqual(os.readlink(self.home / "scripts/c"), "/usr/bin/env")

    def test_export_leaves_out_its_own_output(self):
        self.put("scripts/a")
        for name in ("backup.age", "link.age"):
            self.file = self.home / "scripts" / name
            if name == "link.age":
                self.file.symlink_to(self.put("scripts/old.age"))
            for _ in range(2):
                self.assertEqual(self.export(), 0)
                self.assertNotIn(f"scripts/{name}", self.names())
        before = self.file.read_bytes()
        with self.assertRaises(SystemExit) as stop:
            self.quiet(outpost.export, self.file, False, {"include": ["~/scripts", "~/scripts/link.age"]})
        self.assertIn("請換一個檔名", stop.exception.code)
        self.assertEqual(self.file.read_bytes(), before)

    def test_import_ssh(self):
        source = self.root / "win-ssh"
        (source / "keys").mkdir(parents=True)
        for name, content in {"id": "KEY\r\nEND\r\n", "id.pub": "PUB\n", "keys/work": "W\n", "authorized_keys": "A\n",
                              "known_hosts": "windows\n", "config": "Host a\r\n  IdentityFile C:\\keys\\id\r\n"}.items():
            (source / name).write_bytes(content.encode())
        self.put(".ssh/known_hosts", "linux\n")
        self.assertEqual(self.quiet(outpost.import_ssh, source, answer="n"), 1)
        self.assertEqual([p.name for p in (self.home / ".ssh").iterdir()], ["known_hosts"])
        with mock.patch("builtins.print") as output, mock.patch("builtins.input", return_value="y"):
            self.assertEqual(outpost.import_ssh(source), 0)
        self.assertIn("Windows 路徑", output.call_args.args[0])
        ssh = self.home / ".ssh"
        files = {str(p.relative_to(ssh)): (p.stat().st_mode & 0o777, p.read_bytes()) for p in ssh.rglob("*") if p.is_file()}
        self.assertEqual(files["id"], (0o600, b"KEY\nEND\n"))
        self.assertEqual(files["id.pub"], (0o644, b"PUB\n"))
        self.assertEqual(files["keys/work"][0], 0o600)
        self.assertEqual(files["known_hosts"][1], b"linux\n")
        self.assertNotIn("authorized_keys", files)
        self.assertEqual(self.quiet(outpost.import_ssh, source), 0)

    def test_interrupted_import_ssh_can_be_repeated(self):
        source = self.root / "win-ssh"
        source.mkdir()
        (source / "id").write_text("KEY")
        with mock.patch.object(outpost.os, "link", side_effect=OSError(28, "No space")), self.assertRaises(OSError):
            self.quiet(outpost.import_ssh, source)
        self.assertEqual(list((self.home / ".ssh").iterdir()), [])
        self.assertEqual(self.quiet(outpost.import_ssh, source), 0)
        self.assertEqual(self.files(self.home / ".ssh"), {"id": "KEY"})

    def test_parse_rejects_unknown_or_incomplete_options(self):
        self.assertEqual(outpost.parse(["f", "--yes", "--include", "a", "--include", "b"], {"--yes"}, {"--include"}),
                         (["f"], {"--yes"}, {"include": ["a", "b"]}))
        self.assertEqual(outpost.parse(["--include", ""], set(), {"--include"}), ([], set(), {"include": []}))
        for args in (["--no"], ["--include"]):
            with self.subTest(args), self.assertRaises(outpost.UsageError):
                outpost.parse(args, {"--yes"}, {"--include"})

    def test_dry_run_output_gives_step_states(self):
        text = "== base\n   ✓ a\n   ! 保留 b\n== java\n   安裝 x\n   [dry-run] sdk\n== docker\n   - 略過：c\n\n完成\n"
        self.assertEqual(outpost.parse_dry_run(text), {"base": "complete", "java": "missing", "docker": "skipped"})

    def test_changed_steps_covers_every_version(self):
        text = (LIB.parent / "versions.env").read_text()
        versions = outpost.parse_versions(text)
        self.assertEqual({k.split("_")[0] for k in versions}, set(outpost.TOOL_STEPS))
        self.assertEqual(outpost.changed_steps(text, text, ["README.md"]), [])
        # 下一版加入或移除這一版不認得的工具
        self.assertEqual(outpost.changed_steps(text, f"{text}\nNEW_VERSION=1\n", ["scripts/steps/new.sh"]), ["new"])
        self.assertEqual(outpost.changed_steps(f"{text}\nOLD_VERSION=1\n", text, []), [])
        newer = text.replace(f"UV_VERSION={versions['UV_VERSION']}", "UV_VERSION=9")
        self.assertEqual(outpost.changed_steps(text, newer, ["scripts/steps/docker.sh"]), ["docker", "python"])
        files = ["lib/open", "lib/outpost", "config/systemd/outpost-tmp.service", "docs/spec/README.md", "scripts/install.sh"]
        self.assertEqual(outpost.changed_steps(text, text, files), ["cli", "monitor"])
        # 每個安裝到系統的檔案，都要對應到引用它的步驟
        for path in [*(LIB.parent / "lib").glob("*"), *(LIB.parent / "config").glob("*.*")]:
            if path.is_file():
                name = str(path.relative_to(LIB.parent))
                text = (LIB.parent / f"scripts/steps/{outpost.file_step(name)}.sh").read_text()
                self.assertTrue(name in text or path.name in text, name)
        self.assertTrue(set(outpost.TOOL_STEPS.values()) <= {p.stem for p in (LIB.parent / "scripts/steps").iterdir()})

    def test_versions_compare_prerelease_and_unknown_tags(self):
        keys = [outpost.version_key(v) for v in ("v1.0.0-rc1", "v1.0.0", "v1.9.0", "v1.10.0-rc1", "v1.10.0")]
        self.assertEqual(keys, sorted(keys))
        self.assertIsNone(outpost.version_key("test"))

    def test_current_release_prefers_release_tag(self):
        for tags, expected in (("v1.0.0\nv1.0.0-rc1\n", "v1.0.0"), ("test\nv1.0.0-rc1\n", "v1.0.0-rc1"), ("test\n", "test"), ("", None)):
            with self.subTest(tags), mock.patch.object(outpost.subprocess, "run", return_value=subprocess.CompletedProcess([], 0, tags)):
                self.assertEqual(outpost.current_release(self.home), expected)

    def test_update_only_installs_the_confirmed_version(self):
        (self.home / ".local/share/outpost/.git").mkdir(parents=True)
        for current, latest, confirmed, code, installed in (
            ("v1.10.0", "v1.11.0", "v1.11.0", None, "v1.11.0"),
            ("v1.10.0", "v1.12.0", "v1.11.0", outpost.CHANGED, None),
            ("v1.10.0", "v1.9.0", "v1.11.0", outpost.CHANGED, None),
            ("v1.10.0", None, "v1.11.0", outpost.CHANGED, None),
            ("v1.10.0", None, None, f"{outpost.REPO} 還沒有正式版", None),
            # 上次已經取得確認過的版本，之後又有新版
            ("v1.11.0", "v1.12.0", "v1.11.0", None, "v1.11.0"),
            ("v1.10.0", "v1.9.0", None, "目前的 v1.10.0 比最新的正式版 v1.9.0 新，沒有更新", None),
            ("v1.10.0-rc1", "v1.10.0", None, None, "v1.10.0"),
            ("v1.10.0", "v1.10.0", None, None, "v1.10.0"),
            ("test", "v1.9.0", None, None, "v1.9.0"),
        ):
            with self.subTest(current=current, latest=latest, confirmed=confirmed):
                calls = []

                def git(*args):
                    calls.append(args)
                    return f"abc\trefs/tags/{latest}" if args[0] == "ls-remote" and latest else ""

                with mock.patch.object(outpost, "current_release", return_value=current), mock.patch.object(outpost, "git", git), \
                        mock.patch.object(outpost.os, "execv") as run, mock.patch("builtins.print"):
                    try:
                        outpost.update(["--only", "cli"], confirmed)
                        stopped = None
                    except SystemExit as e:
                        stopped = e.code
                self.assertEqual(stopped, code)
                fetched = installed and not (confirmed and confirmed == current)
                self.assertEqual([a[2] for a in calls if a[2] in ("fetch", "checkout")], ["fetch", "checkout"] if fetched else [])
                self.assertEqual([a[-1] for a in calls if "checkout" in a], [f"refs/tags/{installed}"] if fetched else [])
                self.assertEqual(run.call_count, 1 if installed else 0)

    def test_update_never_overwrites_modified_source(self):
        (self.home / ".local/share/outpost/.git").mkdir(parents=True)
        answers = {"ls-remote": "abc\trefs/tags/v1.1.0", "status": " M lib/open"}
        for current, confirmed in (("v1.0.0", None), ("v1.0.0", "v1.1.0"), ("v1.1.0", "v1.1.0")):
            calls = []

            def git(*args):
                calls.append(args[2] if args[0] == "-C" else args[0])
                return answers[calls[-1]]

            with self.subTest(current=current, confirmed=confirmed), mock.patch.object(outpost, "current_release", return_value=current), \
                    mock.patch.object(outpost, "git", git), mock.patch.object(outpost.os, "execv") as run, self.assertRaises(SystemExit) as stop:
                outpost.update([], confirmed)
            self.assertIn("有自行修改的檔案", stop.exception.code)
            self.assertEqual(calls[-1], "status")
            run.assert_not_called()

    def test_update_checks_options_before_anything_else(self):
        only = ["--only", "git"]
        for args, expected in (([], ([], None)), (["--to", "v1.1.0", *only], (only, "v1.1.0")), ([*only, "--to", "v1.1.0"], (only, "v1.1.0")),
                               ([*only, "--dry-run", "--skip", "a,b"], ([*only, "--dry-run", "--skip", "a,b"], None))):
            with self.subTest(args):
                self.assertEqual(outpost.parse_update(args), expected)
        for args in (["--typo"], ["git"], ["--only"], ["--only", ""], ["--only", "--dry-run"], ["--to"], ["--to", "1.1.0"], ["--to", "v1.1.0-rc1"],
                     ["--to", "v1.1.0", "--to", "v1.2.0"], ["--check", *only]):
            with self.subTest(args), mock.patch.object(sys, "argv", ["outpost", "update", *args]), mock.patch.object(outpost, "update") as update, \
                    contextlib.redirect_stderr(io.StringIO()):
                self.assertEqual(outpost.main(), 2)
                update.assert_not_called()
        with mock.patch.object(sys, "argv", ["outpost", "update", "--help"]), mock.patch.object(outpost, "update") as update, mock.patch("builtins.print"):
            self.assertEqual(outpost.main(), 0)
            update.assert_not_called()

    def test_dry_run_update_leaves_source_alone(self):
        def git(*args):
            if args[0] == "ls-remote":
                return "abc\trefs/tags/v1.0.0"
            if args[0] != "init":
                return ""
            install = Path(args[-1]) / "scripts/install.sh"
            install.parent.mkdir(parents=True)
            install.write_text('#!/bin/sh\nexit 3\n')
            install.chmod(0o755)
            return ""

        with mock.patch.object(outpost, "git", git), mock.patch("builtins.print"), self.assertRaises(SystemExit) as stop:
            outpost.update(["--only", "cli", "--dry-run"])
        self.assertEqual(stop.exception.code, 3)
        self.assertEqual(list(self.home.iterdir()), [])

    @unittest.skipUnless(shutil.which("git"), "安裝測試在安裝 git 之前執行單元測試")
    def test_branch_with_the_same_name_is_ignored(self):
        release, source = self.root / "release", self.home / ".local/share/outpost"

        def run(*args):
            return subprocess.run(["git", "-C", str(release), *args], check=True, capture_output=True, text=True).stdout.strip()

        def tree(version, exit_code):
            """直接建立 git 物件；內容只有 versions.env 與 install.sh"""
            install = release / "scripts/install.sh"
            install.parent.mkdir(exist_ok=True)
            install.write_text(f"#!/bin/sh\nexit {exit_code}\n")
            install.chmod(0o755)
            (release / "versions.env").write_text(f"UV_VERSION={version}\n")
            run("add", "-A")
            return run("write-tree")

        release.mkdir()
        run("init", "--quiet", "-b", "main")
        identity = {f"GIT_{who}_{what}": "t" for who in ("AUTHOR", "COMMITTER") for what in ("NAME", "EMAIL")}
        with mock.patch.dict(os.environ, identity):
            wrong, right = (run("commit-tree", "-m", "test: release", tree(*values)) for values in ((1, 1), (2, 2)))
        run("update-ref", "refs/heads/main", wrong)
        run("update-ref", "refs/heads/v2.0.0", wrong)
        run("update-ref", "refs/tags/v2.0.0", right)
        with mock.patch.object(outpost, "REPO", str(release)), mock.patch("builtins.print") as show, contextlib.redirect_stderr(io.StringIO()):
            with self.assertRaises(SystemExit) as stop:
                outpost.update(["--dry-run"])
            self.assertEqual(stop.exception.code, 2)
            subprocess.run(["git", "clone", "--quiet", str(release), str(source)], check=True)
            subprocess.run(["git", "-C", str(source), "branch", "v2.0.0"], check=True)
            outpost.check_update()
            self.assertEqual(json.loads(show.call_args.args[0])["steps"], ["python"])
            with mock.patch.object(outpost.os, "execv"):
                outpost.update([])
        self.assertEqual(subprocess.run(["git", "-C", str(source), "rev-parse", "HEAD"], capture_output=True, text=True).stdout.strip(), right)

    def test_failed_first_update_can_be_repeated(self):
        calls = []

        def git(*args):
            calls.append(args)
            if args[0] == "ls-remote":
                return "abc\trefs/tags/v1.0.0"
            if args[0] == "clone":
                (Path(args[-1]) / ".git").mkdir(parents=True)
            elif "checkout" in args and len(calls) == 3:
                sys.exit("斷線")
            return ""

        share = self.home / ".local/share"
        with mock.patch.object(outpost, "git", git), mock.patch.object(outpost.os, "execv") as run, mock.patch("builtins.print"):
            with self.assertRaises(SystemExit):
                outpost.update([])
            self.assertEqual(list(share.iterdir()), [])
            outpost.update(["--skip", "docker"])
        self.assertTrue((share / "outpost/.git").is_dir())
        self.assertEqual(run.call_args.args[1][1:], ["--skip", "docker"])


class DockerTest(Home):
    # 假的 docker：內容放在 STATE，刪除時改寫它
    FAKE = """#!/usr/bin/python3
import json, os, sys
path = os.environ["STATE"]; state = json.load(open(path)); args = sys.argv[1:]
if state.get("offline"): sys.exit("Cannot connect to the Docker daemon")
total = lambda rows, key: sum(int(r[key][:-2]) for r in rows)
if args[0] == "info": print("Ubuntu 26.04 LTS")
elif args[:3] == ["system", "df", "-v"]:
    # 和真正的 docker 一樣，每個 image 只列第一個標籤
    print(json.dumps({"Images": list({i["ID"]: i for i in reversed(state["images"])}.values()), "Volumes": state["volumes"]}))
elif args[:2] == ["image", "ls"]: [print(json.dumps(i)) for i in state["images"]]
elif args[:2] == ["image", "rm"] and sum(i["ID"] == args[2] for i in state["images"]) > 1: sys.exit("must be forced")
elif args[:2] == ["system", "df"]:
    for kind, size, free in (("Images", total(state["images"], "UniqueSize"), 0), ("Local Volumes", total(state["volumes"], "Size"), 0), ("Build Cache", state["cache"], state["cache"])):
        print(json.dumps({"Type": kind, "Size": f"{size}MB", "Reclaimable": f"{free}MB"}))
elif args[:2] == ["volume", "inspect"]:
    for v in state["volumes"]:
        if v["Name"] in args and v["Name"] != state.get("vanished"): print(json.dumps(v))
    if state.get("vanished"): sys.exit("no such volume")
else:
    if args[:2] == ["builder", "prune"]: state["cache"] = 0
    elif args[:2] == ["volume", "rm"]:
        if args[2] == state.get("busy"): sys.exit("volume is in use")
        state["volumes"] = [v for v in state["volumes"] if v["Name"] != args[2]]
    elif args[:2] == ["image", "rm"]:
        state["images"] = [i for i in state["images"] if not {i["ID"], i["Repository"] + ":" + i["Tag"]} & {*args[2:]}]
    else: sys.exit(f"unexpected {args}")
    state.setdefault("calls", []).append(args); state.update(state.pop("then", {})); json.dump(state, open(path, "w"))
"""

    def setUp(self):
        super().setUp()
        (self.root / "docker").write_text(self.FAKE)
        (self.root / "docker").chmod(0o755)
        self.state = self.root / "state"
        p = mock.patch.dict(os.environ, PATH=f"{self.root}:{os.environ['PATH']}", STATE=str(self.state))
        p.start()
        self.addCleanup(p.stop)
        self.anonymous = [c * 64 for c in "abc"]
        self.setUpState()

    def setUpState(self):
        self.save(
            calls=[],
            images=[self.image("1", "app", "1"), self.image("1", "app", "latest"), self.image("2", "used", "1", "1"), self.image("3")],
            volumes=[self.volume(self.anonymous[0]), self.volume(self.anonymous[1], links="1"), self.volume(self.anonymous[2]),
                     self.volume("data", None), self.volume("d" * 64, {"project": "keep"})],
            cache=5,
        )

    def key(self, n: int) -> str:
        return f"volume:{self.anonymous[n]}@2026-01-02T03:04:05Z"

    def volume(self, name: str, labels: dict | None = {"com.docker.volume.anonymous": ""}, links: str = "0") -> dict:  # noqa: B006
        return {"Name": name, "Links": links, "Size": "10MB", "Labels": labels, "CreatedAt": "2026-01-02T03:04:05Z"}

    def image(self, digit: str, repository: str = "<none>", tag: str = "<none>", containers: str = "0") -> dict:
        return {"ID": f"sha256:{digit * 64}", "Repository": repository, "Tag": tag, "Containers": containers,
                "CreatedAt": "2026-01-02 03:04:05 +0800 CST", "UniqueSize": "20MB"}

    def save(self, **values):
        self.state.write_text(json.dumps({**(json.loads(self.state.read_text()) if self.state.exists() else {}), **values}))

    def calls(self) -> list[str]:
        return [" ".join(args) for args in json.loads(self.state.read_text()).get("calls", [])]

    def keys(self) -> dict[str, list[str]]:
        items = docker.collect()["items"]
        return {kind: [i["key"] for i in items if i["kind"] == kind] for kind in docker.KINDS}

    def test_lists_only_unused_items(self):
        one, three = (f"sha256:{d * 64}" for d in "13")
        self.assertEqual(self.keys(), {"untagged": [f"image:@{three}"], "cache": ["cache"],
                                       "image": [f"image:app:1,app:latest@{one}"],
                                       "volume": [self.key(0), self.key(2)]})

    def test_remove_checks_items_again(self):
        keys = self.keys()
        self.save(busy=self.anonymous[2], images=[self.image("4", "app", "1"), self.image("1", "app", "latest"), self.image("3", containers="1")])
        keys["image"].append(next(k for k in self.keys()["image"] if "app:latest" in k))
        with mock.patch("builtins.print"):
            result = docker.remove([*keys["volume"], *keys["untagged"], *keys["image"], "volume:data"])
        self.assertEqual(self.calls(), [f"image rm sha256:{'1' * 64}", f"volume rm {self.anonymous[0]}"])
        # 失敗的是標籤有變動、開始使用、使用中的 volume，以及具名 volume
        self.assertEqual(result, {"removed": 2, "failed": 4, "freed": 30_000_000})

    def test_named_volume_is_kept_whatever_its_name_looks_like(self):
        key = self.key(0)
        self.assertIn(key, self.keys()["volume"])
        # 確認之後，同名的換成具名 volume
        self.save(volumes=[self.volume(self.anonymous[0], {"project": "keep"}), self.volume("d" * 64, None)])
        with mock.patch("builtins.print"):
            result = docker.remove([key, f"volume:{'d' * 64}@2026-01-02T03:04:05Z"])
        self.assertEqual((result["removed"], result["failed"], self.calls()), (0, 2, []))

    def test_each_item_is_checked_right_before_removal(self):
        one, three = (f"sha256:{d * 64}" for d in "13")
        images, volumes = self.keys()["image"] + self.keys()["untagged"], self.keys()["volume"]
        named = [self.volume(name, {"project": "keep"}) for name in self.anonymous]
        newer = [{**self.volume(name), "CreatedAt": "2026-02-02T00:00:00Z"} for name in self.anonymous]
        moved = [self.image("5", "app", "1"), self.image("1", "app", "latest"), self.image("3")]
        tagged = [self.image("1", "app", "1"), self.image("1", "app", "latest"), self.image("3", "new", "1")]
        # 第一個項目刪除之後，其他項目才換掉
        for title, keys, then, calls in (
            ("換成具名 volume", ["cache", volumes[0]], {"volumes": named}, ["builder prune --force"]),
            ("換成另一個匿名 volume", volumes, {"volumes": newer}, [f"volume rm {self.anonymous[0]}"]),
            ("標籤改指向其他 image", images[::-1], {"images": moved}, [f"image rm {three}"]),
            ("加上標籤", images, {"images": tagged}, ["image rm app:1 app:latest"]),
        ):
            with self.subTest(title), mock.patch("builtins.print"):
                self.setUpState()
                self.save(then=then)
                result = docker.remove(keys)
                self.assertEqual((self.calls(), result["removed"], result["failed"]), (calls, 1, 1))

    def test_volume_that_vanishes_does_not_hide_the_others(self):
        self.save(vanished=self.anonymous[0])
        self.assertEqual(self.keys()["volume"], [self.key(2)])

    def test_image_with_several_tags_is_one_item(self):
        [item] = [i for i in docker.collect()["items"] if i["kind"] == "image"]
        self.assertEqual((item["name"], item["size"]), ("app:1, app:latest", 20_000_000))
        with mock.patch("builtins.print"):
            self.assertEqual(docker.remove([item["key"]]), {"removed": 1, "failed": 0, "freed": 20_000_000})
        self.assertEqual(self.calls(), ["image rm app:1 app:latest"])

    def test_clean_shows_every_volume_before_asking(self):
        for count in (0, 5, 6, 40):
            names = [f"{n:064x}" for n in range(count)]
            self.save(volumes=[self.volume(name) for name in names], images=[], cache=0, calls=[])
            for answer in ("n", "y"):
                shown = []
                ask = mock.Mock(side_effect=lambda _: shown.append(printed.call_args_list[:]) or answer)
                with self.subTest(count=count, answer=answer), mock.patch("builtins.print") as printed, mock.patch("builtins.input", ask):
                    docker.clean(False)
                    self.assertEqual(ask.call_count, min(count, 1))
                    text = "\n".join(str(c.args[0]) for calls in shown for c in calls)
                    self.assertEqual(sum(f"  {name[:12]}（" in text for name in names), count)
                    self.assertEqual(sorted(self.calls()), sorted(f"volume rm {name}" for name in names) if answer == "y" else [])

    def test_clean_asks_about_volumes_separately(self):
        for everything, answers, expected in (
            (False, ["n", "n"], []),
            (False, ["y", "n"], [f"image rm sha256:{'3' * 64}", "builder prune --force"]),
            (True, ["n", "y"], [f"volume rm {self.anonymous[0]}", f"volume rm {self.anonymous[2]}"]),
        ):
            with self.subTest(everything=everything, answers=answers), mock.patch("builtins.print"), \
                    mock.patch("builtins.input", side_effect=answers):
                self.save(calls=[])
                self.assertEqual(docker.clean(everything), 0)
                self.assertEqual(self.calls(), expected)

    def test_reports_why_docker_is_unavailable(self):
        def reason():
            with mock.patch.object(sys, "argv", ["outpost-docker", "list"]), mock.patch("builtins.print") as output:
                self.assertEqual(docker.main(), 0)
            return json.loads(output.call_args.args[0])["reason"]

        self.save(offline=True)
        self.assertEqual(reason(), "offline")
        with mock.patch.dict(os.environ, PATH=str(self.home)):
            self.assertEqual(reason(), "missing")
        # Docker Desktop 沒有整合這個 WSL 時，仍找得到 Windows 端只會提示的同名程式
        for path, expected in (("/mnt/c/Program Files/Docker/docker", "missing"), ("/usr/bin/docker", "offline")):
            with self.subTest(path), mock.patch.object(docker.shutil, "which", return_value=path):
                self.assertEqual(reason(), expected)

    def test_sizes_use_decimal_units(self):
        for text, size, shown in (("0B", 0, "0 B"), ("409.6kB", 409600, "410 kB"), ("454.8MB", 454_800_000, "455 MB"), ("1.5GB (71%)", 1_500_000_000, "1.5 GB")):
            self.assertEqual((docker.parse_size(text), docker.human(size)), (size, shown))


class UnattendedTest(Home):
    """桌面版在虛擬終端機執行指令的輔助程式"""
    CODE = (LIB.parent / "desktop/src-tauri/src/linux/run.py").read_text()

    def start(self, script: str, password: str = "secret"):
        boot = "import json,sys;j=json.loads(sys.stdin.buffer.readline());exec(j.pop('code'),{'j':j})"
        process = subprocess.Popen([sys.executable, "-c", boot], stdin=subprocess.PIPE, stdout=subprocess.PIPE)
        self.addCleanup(process.stdout.close)
        self.addCleanup(process.stdin.close)
        data = {"code": self.CODE, "args": ["bash", "-c", script], "password": password, "env": {"EXTRA": "from env"}}
        process.stdin.write(json.dumps(data).encode() + b"\n")
        process.stdin.flush()
        return process

    def test_answers_each_password_prompt_without_leaking_it(self):
        process = self.start('read -rsp "Password: " a; echo; echo middle; read -rsp "Again: " b; echo "*****"; [ "$a$b" = secretsecret ]; echo "$? $EXTRA"')
        output = process.stdout.read().decode()
        self.assertEqual(process.wait(), 0)
        self.assertIn("middle", output)
        self.assertIn("0 from env", output)
        # 密碼提示要自成一行，後面的步驟名稱才認得出來
        self.assertIn("middle", output.splitlines())
        self.assertNotIn("secret", output)
        self.assertNotIn("*", output)

    def test_password_is_not_sent_to_commands_run_by_sudo(self):
        # 和 sudo 相同：把外層終端機設成 raw 模式，在另一個虛擬終端機執行指令並轉送
        relay = self.root / "relay.py"
        relay.write_text("import pty, sys\npty.spawn(sys.argv[1:])\n")
        got = self.root / "got"
        slow = "for i in 1 2 3; do echo line$i; sleep 0.3; done"
        process = self.start(f"""python3 {relay} bash -c 'read -rt 0.5 a; echo "[$a]" > {got}; {slow}'; echo after""")
        output = process.stdout.read().decode()
        self.assertEqual((process.wait(), got.read_text()), (0, "[]\n"))
        self.assertNotIn("secret", output)
        self.assertEqual(output.split(), ["line1", "line2", "line3", "after"])

    def test_only_the_program_path_is_expanded(self):
        data = {"code": self.CODE, "password": "", "env": {}, "args": ["~/.local/share/outpost/show", "~/.local/share/outpost/config", "~/x"]}
        program = self.home / ".local/share/outpost/show"
        program.parent.mkdir(parents=True)
        program.write_text('#!/bin/sh\necho "$@"\n')
        program.chmod(0o755)
        boot = "import json,sys;j=json.loads(sys.stdin.buffer.readline());exec(j.pop('code'),{'j':j})"
        process = subprocess.Popen([sys.executable, "-c", boot], stdin=subprocess.PIPE, stdout=subprocess.PIPE)
        self.addCleanup(process.stdout.close)
        self.addCleanup(process.stdin.close)
        process.stdin.write(json.dumps(data).encode() + b"\n")
        process.stdin.flush()
        self.assertEqual(process.stdout.read().decode().split(), ["~/.local/share/outpost/config", "~/x"])
        self.assertEqual(process.wait(), 0)

    def test_returns_exit_code(self):
        process = self.start("exit 7")
        process.stdout.read()
        self.assertEqual(process.wait(), 7)

    def test_closing_input_stops_the_command(self):
        marker = self.root / "stopped"
        process = self.start(f'trap "touch {marker}; exit" HUP; echo ready; while :; do sleep 0.1; done')
        while b"ready" not in process.stdout.readline():
            pass
        process.stdin.close()
        self.assertEqual(process.wait(timeout=10), 130)
        self.assertTrue(marker.exists())


class AccountTest(Home):
    """桌面版建立 Linux 帳號的輔助程式；帳號與指令都用替身"""
    CODE = (LIB.parent / "desktop/src-tauri/src/linux/user.py").read_text()

    def run_code(self, account: str, conf: str | None) -> tuple[int | None, list[str]]:
        path = self.root / "wsl.conf"
        path.unlink(missing_ok=True)
        if conf is not None:
            path.write_text(conf)
        users = [mock.Mock(pw_name=n, pw_uid=u) for n, u in (("root", 0), ("nobody", 65534), ("dev", 1000))]
        groups = [mock.Mock(gr_name=n) for n in ("root", "sudo", "dev")]
        code = self.CODE.replace("/etc/wsl.conf", str(path))
        with mock.patch("pwd.getpwall", return_value=users), \
                mock.patch("pwd.getpwnam", side_effect=lambda name: {u.pw_name: u for u in users}[name]), mock.patch("grp.getgrall", return_value=groups), \
                mock.patch("shutil.which", return_value=None), mock.patch("subprocess.run") as run:
            try:
                exec(code, {"j": {"account": account, "password": "x"}})
                result = None
            except SystemExit as e:
                result = e.code
        return result, [c.args[0][0] for c in run.call_args_list]

    def test_names_used_by_the_system_are_rejected(self):
        for name in ("root", "nobody", "sudo"):
            with self.subTest(name):
                self.assertEqual(self.run_code(name, None), (3, []))

    def test_account_can_be_created_again(self):
        self.assertEqual(self.run_code("new", None), (None, ["adduser", "usermod", "chpasswd"]))
        self.assertEqual(self.run_code("dev", None), (None, ["usermod", "chpasswd"]))

    def test_default_account_is_replaced(self):
        for conf, expected in ((None, ""), ("[boot]\nsystemd=true\n", "[boot]\nsystemd=true\n\n"),
                               ("[user]\ndefault=old\n\n[boot]\nsystemd=true\n", "[boot]\nsystemd=true\n\n")):
            with self.subTest(conf):
                self.run_code("new", conf)
                self.assertEqual((self.root / "wsl.conf").read_text(), f"{expected}[user]\ndefault=new\n")


class LinksTest(Home):
    """桌面版檢查搬移來的環境的輔助程式"""

    def test_lists_links_to_missing_folders_only(self):
        (self.home / "win").symlink_to(self.root / "gone")
        (self.home / "Downloads").symlink_to(self.root)
        (self.home / "Screenshots").mkdir()
        code = LIB.parent / "desktop/src-tauri/src/linux/links.py"
        r = subprocess.run([sys.executable, str(code)], capture_output=True, text=True, env={**os.environ, "HOME": str(self.home)})
        self.assertEqual((r.returncode, r.stdout), (0, "broken: ~/win\n"))


class InstallTest(Home):
    def test_stops_outside_wsl(self):
        script = LIB.parent / "scripts/install.sh"
        # 只取檢查環境的部分，不執行任何步驟
        text = script.read_text()
        check = text[text.index("wsl=0"):text.index("(( DRY_RUN )) || sudo true")]
        for env, kernel, passed in (({}, "6.8.0-generic", False), ({}, "6.18.58.1-microsoft-standard-WSL2", True), ({}, "4.4.0-Microsoft", True),
                                    ({"WSL_DISTRO_NAME": "dev"}, "6.18.0-custom", True), ({"OUTPOST_WSL": "0"}, "x-microsoft", False),
                                    ({"OUTPOST_WSL": "1"}, "6.8.0-azure", True)):
            with self.subTest(env=env, kernel=kernel):
                release = self.root / "osrelease"
                release.write_text(kernel + "\n")
                code = "set -euo pipefail; die() { echo \"$*\"; exit 2; }; " + check.replace("/proc/sys/kernel/osrelease", str(release))
                r = subprocess.run(["bash", "-c", code], capture_output=True, text=True, env={"PATH": os.environ["PATH"], **env})
                self.assertEqual(r.returncode, 0 if passed else 2, r.stderr)


class OutdatedTest(unittest.TestCase):
    NOW = 1_800_000_000  # 2027-01-15

    def test_waits_for_settled_stable_releases(self):
        releases = {"v1.9.0": "2026-11-01T00:00:00Z", "v1.10.0": "2026-12-31T00:00:00Z", "v1.11.0": "2027-01-10", "v2.0.0-rc.1": "2026-11-01T00:00:00Z",
                    "created": "2020-01-01T00:00:00Z"}
        self.assertEqual(outdated.newest(releases, self.NOW), "v1.10.0")
        self.assertEqual(outdated.newest({"3.10.4": None, "4.0.0-beta-1": None}, self.NOW), "3.10.4")

    def test_each_major_version_is_compared_with_its_own_line(self):
        java = dict.fromkeys(["25.0.5.1+2-tem", "25.0.10+1-tem", "21.0.13.1+2-tem", "26.0.1-tem", "21.0.13.1+1-tem", "21.0.13+9-tem"])
        self.assertEqual(outdated.by_line(["25.0.5.1+2-tem", "21.0.13.1+2-tem"], java, self.NOW), [("25.0.5.1+2-tem", "25.0.10+1-tem")])
        # 來源的格式有變動時不能當成已是最新版
        with self.assertRaises(ValueError):
            outdated.by_line(["17.0.1-tem"], java, self.NOW)

    def test_every_pinned_version_is_checked(self):
        versions = outdated.read_versions((LIB.parent / "versions.env").read_text())
        names = {n.removesuffix("_VERSION") for n in versions if n.endswith("_VERSION")}
        self.assertEqual(names, {*outdated.RELEASES, *outdated.NPM, "MAVEN"})
        for version in [*versions["NODE_VERSIONS"].split(), *versions["JAVA_VERSIONS"].split(), *(versions[f"{n}_VERSION"] for n in names)]:
            self.assertIsNotNone(outdated.key(version), version)

    def test_rust_waits_like_the_other_tools(self):
        versions = outdated.read_versions((LIB.parent / "versions.env").read_text())
        old = "2020-01-01T00:00:00Z"

        def release(tag, at=old):
            return {"tag_name": tag, "published_at": at, "draft": False, "prerelease": False}

        def fetch(url):
            if "/rust-lang/rust/" in url:
                return json.dumps([release("99.1.0", "2027-01-14T00:00:00Z"), release("99.0.0")])
            if url.startswith("https://api.github.com/"):
                return json.dumps([release("v0.0.1")])
            if "npmjs" in url:
                return json.dumps({"time": {"0.0.1": old}})
            if "nodejs" in url:
                return json.dumps([{"version": f"v{v}", "date": "2020-01-01"} for v in versions["NODE_VERSIONS"].split()])
            if "pypi" in url:
                return json.dumps({"releases": {"0.0.1": [{"upload_time_iso_8601": old}]}})
            return ",".join(versions["JAVA_VERSIONS"].split()) if "java" in url else "0.0.1"

        with mock.patch.object(outdated, "fetch", fetch):
            found = outdated.collect(self.NOW)
        self.assertEqual([(name, new) for name, _, new in found], [("rust-toolchain.toml", "99.0.0")])

    def test_manifest_has_what_the_desktop_app_reads(self):
        def manifest(url="https://x/a.wsl", sha="0x" + "a" * 64, name="Ubuntu-26.04"):
            return json.dumps({"ModernDistributions": {"Ubuntu": [{"Name": name, "Amd64Url": {"Url": url, "Sha256": sha}}]}})

        outdated.check_manifest(manifest())
        for broken, error in ((manifest(url="http://x"), ValueError), (manifest(sha="x"), ValueError), (manifest(name="Ubuntu"), StopIteration), ("{}", KeyError)):
            with self.subTest(broken), self.assertRaises(error):
                outdated.check_manifest(broken)


class TokenTest(unittest.TestCase):
    def test_token_may_end_with_punctuation(self):
        for end in "A-_":
            token = "123456789:" + "x" * 34 + end
            self.assertEqual(tg_bot.TOKEN_RE.search(f"Use this token:\n{token}\nKeep it")[1], token)


class ClipboardTest(Home):
    """以假的 powershell.exe 與 wslpath 執行，不碰剪貼簿"""

    FAKE = """#!/usr/bin/python3
import base64, os, re, sys
open(os.environ["LOG"], "wb").write(sys.stdin.buffer.read())
code = int(os.environ.get("CODE", "0"))
saved = re.search(r"FromBase64String\\('([^']+)'", sys.argv[-1])
if saved and not code: open(base64.b64decode(saved[1]).decode("utf-16-le").replace("\\\\", "/"), "x").close()
sys.stdout.write(os.environ.get("CLIPBOARD", "")); sys.exit(code)
"""

    def setUp(self):
        super().setUp()
        for name, text in (("powershell.exe", self.FAKE), ("wslpath", "#!/bin/sh\necho \"$2\"\n"),
                           # uutils 0.8.0 的 date 忽略 %3N 的位數
                           ("date", "#!/bin/sh\nexec /usr/bin/date \"$(echo \"$1\" | sed 's/%3N/%N/')\"\n")):
            (self.root / name).write_text(text)
            (self.root / name).chmod(0o755)
        self.log = self.root / "log"

    def call(self, name: str, *args: str, text: str = "", path: str | None = None, **env: str) -> subprocess.CompletedProcess:
        env = {**os.environ, "PATH": path or f"{self.root}:{os.environ['PATH']}", "LOG": str(self.log), **env}
        return subprocess.run([str(LIB / name), *args], input=text.encode(), capture_output=True, env=env)

    def test_shot_saves_and_prints_the_path(self):
        # PowerShell 把彎引號也當成引號
        target = self.root / "it's O’Brien 圖片"
        target.mkdir()
        (self.home / "Screenshots").symlink_to(target)
        r = self.call("shot")
        self.assertEqual(r.returncode, 0, r.stderr)
        path = Path(r.stdout.decode().removesuffix("\n"))
        self.assertEqual((path.parent, [p.name for p in target.iterdir()]), (self.home / "Screenshots", [path.name]))
        self.assertRegex(path.name, r"^shot-\d{8}-\d{6}-\d{3}\.png$")
        # 連續執行時不互相覆寫，也不受語系影響
        self.assertEqual(self.call("shot", LC_ALL="C").returncode, 0)
        self.assertEqual(len(list(target.iterdir())), 2)

    def test_shot_explains_a_dead_link(self):
        (self.home / "Screenshots").symlink_to("/none/gone")
        for args in ((), ("--last",)):
            with self.subTest(args):
                r = self.call("shot", *args)
                self.assertEqual((r.returncode, r.stdout), (1, b""))
                self.assertIn("/none/gone", r.stderr.decode())
                self.assertIn("outpost update --only shell", r.stderr.decode())
        self.assertEqual(self.call("shot", "--unknown").returncode, 2)

    def test_shot_explains_failures(self):
        for code, message in (("3", "沒有圖片"), ("1", "存檔失敗")):
            with self.subTest(code):
                r = self.call("shot", CODE=code)
                self.assertEqual((r.returncode, r.stdout), (1, b""))
                self.assertIn(message, r.stderr.decode())
        self.assertEqual(self.call("shot", "--unknown").returncode, 2)

    def test_last_shot_is_the_newest_image(self):
        self.assertEqual(self.call("shot", "--last").returncode, 1)
        folder = self.home / "Screenshots"
        folder.mkdir()
        self.assertEqual(self.call("shot", "--last").returncode, 1)
        for age, name in enumerate(("notes.txt", "新 圖.PNG", "old.png")):
            (folder / name).touch()
            os.utime(folder / name, (1000 - age, 1000 - age))
        self.assertEqual(self.call("shot", "--last").stdout.decode(), f"{folder}/新 圖.PNG\n")

    def test_text_is_copied_unchanged(self):
        text = "中文 'a' $b\n\n"
        self.assertEqual(self.call("wcopy", text=text).returncode, 0)
        self.assertEqual(self.log.read_text(), text)
        self.assertEqual(self.call("wcopy", "a  b", "c", text="ignored").returncode, 0)
        self.assertEqual(self.log.read_text(), "a  b c")
        r = self.call("wcopy", CODE="3")
        self.assertEqual((r.returncode, "沒有要複製的內容" in r.stderr.decode()), (1, True))

    def test_paste_converts_newlines(self):
        r = self.call("wpaste", CLIPBOARD="中文\r\n第二行\r\n")
        self.assertEqual((r.returncode, r.stdout.decode()), (0, "中文\n第二行\n"))
        self.assertEqual(self.call("wpaste", CODE="1").returncode, 1)

    def test_reports_missing_windows(self):
        for name in ("shot", "wcopy", "wpaste"):
            with self.subTest(name):
                r = self.call(name, path="/usr/bin:/bin")
                self.assertEqual((r.returncode, "找不到 powershell.exe" in r.stderr.decode()), (1, True))


class ShellTest(Home):
    BEGIN, END = "# >>> outpost >>>", "# <<< outpost <<<"

    def sh(self, script: str):
        # 以函式取代 sudo，只在暫存目錄操作
        code = f'set -- ; . "{LIB.parent}/scripts/lib/common.sh"; sudo() {{ "$@"; }}; cd "{self.root}"; {script}'
        return subprocess.run(["bash", "-c", code], capture_output=True, text=True, env={**os.environ, "DRY_RUN": "0"})

    def put_block(self, *lines: str):
        rc = self.root / "rc"
        rc.write_text("".join(f"{line}\n" for line in lines))
        (self.root / "new").write_text("NEW\n")
        return self.sh('put_block "$PWD/rc" "$PWD/new"').returncode, rc.read_text().splitlines()

    def test_put_block_appends_or_replaces(self):
        block = [self.BEGIN, "NEW", self.END]
        self.assertEqual(self.put_block("a"), (0, ["a", "", *block]))
        self.assertEqual(self.put_block("a", self.BEGIN, "old", self.END, "b"), (0, ["a", *block, "b"]))

    def test_put_block_rejects_broken_markers(self):
        b, e = self.BEGIN, self.END
        for lines in (["a", b, "x"], ["a", e, "x"], [e, "x", b], [b, e, "x", b, e], [b, b, "x", e, e]):
            with self.subTest(lines):
                self.assertEqual(self.put_block(*lines), (1, lines))

    def test_put_block_keeps_file_when_write_fails(self):
        real = self.root / "real"
        real.write_text("mine\n" * 1000)
        real.chmod(0o600)
        (self.root / "rc").symlink_to(real)
        (self.root / "new").write_text("NEW\n")
        command = 'put_block "$PWD/rc" "$PWD/new"'
        # 只讓寫入正式檔案的 cat 失敗
        r = self.sh(f'cat() {{ [[ $1 != */block ]] || {{ echo part; return 1; }}; command cat "$@"; }}; {command}')
        self.assertEqual((r.returncode, real.read_text()), (1, "mine\n" * 1000), r.stderr)
        self.assertEqual({p.name for p in self.root.iterdir()}, {"real", "rc", "new"})
        self.assertEqual(self.sh(command).returncode, 0)
        self.assertIn("NEW", real.read_text())
        self.assertEqual(((self.root / "rc").is_symlink(), real.stat().st_mode & 0o777), (True, 0o600))

    def test_retry_stops_at_first_success(self):
        for succeeds_at, code, calls in ((1, 0, 1), (3, 0, 3), (4, 1, 3)):
            with self.subTest(succeeds_at):
                r = self.sh(f'n=0; sleep() {{ :; }}; try() {{ n=$((n + 1)); (( n >= {succeeds_at} )); }}; code=0; retry try || code=$?; echo "$code $n"')
                self.assertEqual(r.stdout.split(), [str(code), str(calls)], r.stderr)

    def test_default_version_follows_user_choice(self):
        r = self.sh('''choose_default java "" 25; record_default java 25
            choose_default java 25 26; choose_default java 17 26; choose_default java "" 26''')
        self.assertEqual(r.stdout.split(), ["25", "26", "17", "26"], r.stderr)

    def test_dry_run_lists_default_only_when_it_would_change(self):
        # outpost status 以有沒有 [dry-run] 判斷步驟是否完整
        r = self.sh("record_default java 25; DRY_RUN=1; record_default java 25; echo --; record_default java 26; cat $DEFAULTS_DIR/java")
        self.assertEqual(r.stdout.splitlines(), ["--", "   [dry-run] write_default java 26", "25"], r.stderr)

    def test_link_file_keeps_existing(self):
        (self.root / "file").write_text("mine")
        (self.root / "link").symlink_to("/elsewhere")
        r = self.sh("link_file /target file; link_file /target link; link_file /target new; link_file /target new")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual((self.root / "file").read_text(), "mine")
        self.assertEqual([os.readlink(self.root / n) for n in ("link", "new")], ["/elsewhere", "/target"])

    def test_windows_folder_is_created_only_when_asked(self):
        text = (LIB.parent / "scripts/steps/shell.sh").read_text()
        function = text[text.index("link_windows() {"):].partition("\n}\n")[0] + "\n}\n"
        (self.root / "Pictures").mkdir()
        stub = function + 'windows_dir() { echo "$PWD/$1"; }; '
        for dry_run, target, create, linked in ((0, "Pictures/Shots", "", False), (1, "Pictures/Shots", "create", False),
                                                (0, "none/Shots", "create", False), (0, "Pictures/Shots", "create", True)):
            with self.subTest(dry_run=dry_run, target=target, create=create):
                r = self.sh(f"{stub} DRY_RUN={dry_run}; link_windows link {target} {create}")
                self.assertEqual(r.returncode, 0, r.stderr)
                self.assertEqual(((self.root / "link").is_symlink(), (self.root / target).is_dir()), (linked, linked))
        self.assertEqual(os.readlink(self.root / "link"), str(self.root / "Pictures/Shots"))

    def test_windows_links_report_what_cannot_be_linked(self):
        """執行 shell.sh 建立連結的那一段，powershell.exe 依查詢的內容回答"""
        text = (LIB.parent / "scripts/steps/shell.sh").read_text()
        block = text[text.index("# windows_dir <"):text.index('if exists "$HOME/.config/starship.toml"')]
        (self.root / "powershell.exe").write_text("""#!/bin/sh
[ -z "$QUIET" ] || exit 1
case "$*" in *UserProfile*) echo "$WIN" ;; *shell:Downloads*) echo "$WIN/Downloads" ;;
*B7BEDE81-DF94-4682-A7D8-57A52620B86F*MyPictures*) echo "$WIN/Pictures/Screenshots" ;; esac
""")
        (self.root / "wslpath").write_text('#!/bin/sh\necho "$2"\n')
        for name in ("powershell.exe", "wslpath"):
            (self.root / name).chmod(0o755)
        windows = self.root / "user"
        (windows / "Pictures").mkdir(parents=True)
        (windows / "Downloads").mkdir()
        shots = windows / "Pictures/Screenshots"

        def run():
            with mock.patch.dict(os.environ, PATH=f"{self.root}:{os.environ['PATH']}", WIN=str(windows)):
                r = self.sh(block)
            self.assertEqual(r.returncode, 0, r.stderr)
            return r.stdout

        with mock.patch.dict(os.environ, QUIET="1"):
            self.assertEqual(run().count("查不到 Windows 的資料夾"), 3)
        # 同名的檔案不能當成資料夾，也不能讓整個安裝停止
        shots.touch()
        self.assertIn(f"{shots} 不是資料夾", run())
        self.assertFalse((self.home / "Screenshots").is_symlink())
        shots.unlink()
        run()
        links = {p.name: os.readlink(p) for p in self.home.iterdir() if p.is_symlink()}
        self.assertEqual(links, {"win": str(windows), "Downloads": f"{windows}/Downloads", "Screenshots": str(shots)})
        self.assertEqual(run().count("✓"), 3)
        # 資料夾搬走之後說明怎麼重建，不自行更換連結
        shots.rmdir()
        output = run()
        self.assertEqual(output.count("✓"), 2)
        self.assertIn(f"rm {self.home}/Screenshots", output)
        self.assertEqual(os.readlink(self.home / "Screenshots"), str(shots))

    def test_has_version_leaves_home_untouched(self):
        tool = self.root / "tool"
        tool.write_text('#!/bin/sh\nmkdir "$HOME/junk"\necho tool 1.2.3\n')
        tool.chmod(0o755)
        r = self.sh('for v in 1.2.3 1.2 11.2.3; do has_version $v "$PWD/tool" && echo "$v"; done; true')
        self.assertEqual((r.stdout.split(), list(self.home.iterdir())), (["1.2.3"], []))

    def test_ini_set_matches_section_despite_crlf_and_spaces(self):
        for text in ("[boot]\nold=1\n\n[user]\ndefault=me\n", "[boot]\r\nold=1\r\n\r\n[user]\r\ndefault=me\r\n",
                     "  [boot] \nold=1\n\n [user]\ndefault=me\n"):
            with self.subTest(text):
                ini = self.root / "ini"
                ini.write_bytes(text.encode())
                r = self.sh('install() { cp "$7" "$8"; }; ini_has ini boot old && ini_set ini boot new 2 && ini_set ini boot new 2')
                self.assertIn("✓", r.stdout, r.stderr)
                result = ini.read_bytes().decode()
                self.assertEqual(result.replace("new=2\n", ""), text)
                self.assertLess(result.index("new=2"), result.index("[user]"))

    def test_ini_set_writes_through_links(self):
        (self.root / "real").write_text("[boot]\nold=1\n")
        (self.root / "ini").symlink_to("real")
        r = self.sh('install() { cp --remove-destination "$7" "$8"; }; ini_set ini boot new 2')
        self.assertEqual((r.returncode, os.readlink(self.root / "ini")), (0, "real"), r.stderr)
        self.assertEqual((self.root / "real").read_text(), "[boot]\nold=1\nnew=2\n")
        (self.root / "broken").symlink_to("none")
        r = self.sh("ini_set broken boot new 2")
        self.assertIn("沒有修改", r.stderr)
        self.assertEqual((r.returncode, os.readlink(self.root / "broken")), (1, "none"))

    def test_install_file_restores_permissions(self):
        (self.root / "source").write_text("x")
        (self.root / "tool").write_text("x")
        (self.root / "tool").chmod(0o644)
        r = self.sh("DRY_RUN=1; install_file source tool 0755; DRY_RUN=0; install_file source tool 0755; echo --; install_file source tool 0755")
        before, after = r.stdout.split("--")
        self.assertIn("[dry-run]", before, r.stderr)
        self.assertEqual((after.strip(), (self.root / "tool").stat().st_mode & 0o777), ("✓ tool", 0o755))

    def test_steps_keep_broken_links_to_settings(self):
        """只執行寫入設定檔的那一段"""
        steps = LIB.parent / "scripts/steps"
        for name, setting in (("shell", "$HOME/.config/outpost/config.toml"), ("shell", "$HOME/.config/starship.toml"), ("python", "/etc/uv/uv.toml")):
            link = self.root / "link"
            link.unlink(missing_ok=True)
            link.symlink_to("/none/target")
            text = (steps / f"{name}.sh").read_text().replace(setting, str(link))
            block = next(b for b in text.split("\n\n") if str(link) in b)
            with self.subTest(setting):
                r = self.sh(block)
                self.assertEqual((r.returncode, os.readlink(link)), (0, "/none/target"), r.stderr)

    def test_ini_has_checks_section(self):
        (self.root / "ini").write_text("[a]\nkey = 1\n[b]\n# key=2\n")
        r = self.sh('for s in a b c; do ini_has ini "$s" key && echo "$s"; done; ini_has none a key || echo missing')
        self.assertEqual(r.stdout.split(), ["a", "missing"])


if __name__ == "__main__":
    unittest.main()

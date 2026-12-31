#!/usr/bin/python3
"""notify、outpost-tmp、outpost-docker、設定檔與 common.sh 的單元測試，不會真的發通知。"""
import base64
import importlib.machinery
import importlib.util
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

LIB = Path(__file__).resolve().parent.parent / "lib"
sys.dont_write_bytecode = True
sys.path.insert(0, str(LIB))


def load(name: str):
    module_name = name.replace("-", "_")
    loader = importlib.machinery.SourceFileLoader(module_name, str(LIB / name))
    module = importlib.util.module_from_spec(importlib.util.spec_from_loader(module_name, loader))
    sys.modules[module_name] = module
    loader.exec_module(module)
    return module


import outpost_common  # noqa: E402

notify = load("notify")
tmp = load("outpost-tmp")
tg_bot = load("tg-bot")
docker = load("outpost-docker")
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
                     '[dirs]\ncreate = [""]', '[dirs]\ncreate = ["work"]', "[dirs]\ncreate = [1]", "[broken"):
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
        self.assertGreater(tmp.scan(other, os.lstat(other).st_dev).size, MB)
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

    def test_sizes_use_decimal_units(self):
        for text, size, shown in (("0B", 0, "0 B"), ("409.6kB", 409600, "410 kB"), ("454.8MB", 454_800_000, "455 MB"), ("1.5GB (71%)", 1_500_000_000, "1.5 GB")):
            self.assertEqual((docker.parse_size(text), docker.human(size)), (size, shown))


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


class TokenTest(unittest.TestCase):
    def test_token_may_end_with_punctuation(self):
        for end in "A-_":
            token = "123456789:" + "x" * 34 + end
            self.assertEqual(tg_bot.TOKEN_RE.search(f"Use this token:\n{token}\nKeep it")[1], token)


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
        # 已完成的步驟重跑時沒有要做的事
        r = self.sh("record_default java 25; DRY_RUN=1; record_default java 25; echo --; record_default java 26; cat $DEFAULTS_DIR/java")
        self.assertEqual(r.stdout.splitlines(), ["--", "   [dry-run] write_default java 26", "25"], r.stderr)

    def test_link_file_keeps_existing(self):
        (self.root / "file").write_text("mine")
        (self.root / "link").symlink_to("/elsewhere")
        r = self.sh("link_file /target file; link_file /target link; link_file /target new; link_file /target new")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual((self.root / "file").read_text(), "mine")
        self.assertEqual([os.readlink(self.root / n) for n in ("link", "new")], ["/elsewhere", "/target"])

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

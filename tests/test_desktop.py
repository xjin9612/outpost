#!/usr/bin/env python3
"""桌面版介面的測試：用假的後端在 Chromium 操作，不會碰到 WSL。先在 desktop/ 執行 npm run build。

需要 playwright；環境變數 SHOTS 指定資料夾時，另外存下各畫面的截圖。
"""
import functools
import http.server
import json
import os
import re
import sys
import threading
import unittest
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

DIST = Path(__file__).resolve().parent.parent / "desktop" / "dist"
GB = 1024**3
TOOLS = ["base", "cli", "git", "python", "node", "java", "db", "sync", "fonts", "shell", "monitor", "docker"]

# 假的後端：replies 是各命令的回應，值為 {"fault": ...} 時失敗，{"hang": true} 時沒有回應，{"wait": true} 時由 answer() 回應；calls 記錄收到的呼叫
BACKEND = """
window.calls = []; window.handlers = {}; window.replies = %s;
window.__TAURI_INTERNALS__ = {
  transformCallback: f => { const id = Math.random(); window.handlers[id] = f; return id; },
  invoke: async (command, args = {}) => {
    if (command === 'plugin:event|listen') { window.handlers[args.event] = window.handlers[args.handler]; return 1; }
    window.calls.push([command, args]);
    const reply = window.replies[command];
    if (reply?.fault) throw reply.fault;
    if (reply?.hang) return new Promise(() => {});
    if (reply?.wait) return new Promise((resolve, reject) => (window.waiting ??= []).push({ resolve, reject }));
    return structuredClone(reply ?? null);
  },
};
window.send = (event, payload) => window.handlers[event]({ payload });
"""


def environment(name="outpost", **values):
    return {"name": name, "guid": f"{{{name}}}", "folder": f"D:\\WSL\\{name}", "running": True, "size": 12 * GB, "version": "v1.0.0", "lastBackup": None, "partial": None, "importing": False, **values}


def job(**values):
    steps = ["setup", "user", "download", *TOOLS, "restart"]
    return {"kind": "create", "name": "dev", "steps": steps, "index": 0, "state": "working", "started": 0, "finished": None,
            "error": None, "warnings": [], "skipped": [], "created": False, "log": "1-create-dev.log", **values}


STATUS = {
    "version": "v1.0.0",
    "steps": {t: {"state": "missing" if t == "docker" else "complete", "selected": t != "docker",
                  "versions": [["git", ["2.53.0"]], ["gh", []]] if t == "git" else []} for t in TOOLS},
    "backup": {"include": ["~/.gitconfig", "~/scripts"], "exclude": ["node_modules", "target"]},
}
REPLIES = {
    "overview": {"wsl": "ok", "names": ["Ubuntu", "outpost"], "environments": [environment()]},
    "latest": "v1.1.0", "installer": "v1.1.0", "job": None, "details": STATUS, "disk": {"size": 12 * GB, "used": 9 * GB, "sparse": False}, "backup": [], "backup_folder": "C:\\\\Backups",
    "check_location": True, "check_update": {"current": "v1.0.0", "latest": "v1.1.0", "steps": ["node", "docker"]},
    "restore": {"new": 1, "replace": 1, "skip": 1, "kept": "~/.local/state/outpost/replaced-x"},
    "preview": {"id": "plan-1", "new": ["scripts/a"], "replace": [".gitconfig"], "skip": ["scripts/b"]},
    "list_logs": [{"id": "2-update-outpost.log", "kind": "update", "name": "outpost", "at": 0, "state": "failed"},
                  {"id": "1-backup-outpost.log", "kind": "backup", "name": "outpost", "at": 0, "state": "done"}],
    "about": {"version": "v1.0.0", "web": True},
    "docker_list": {"server": "Ubuntu 26.04 LTS", "items": [
        *({"key": f"volume:{n:064x}", "kind": "volume", "name": f"{n:012x}", "created": "2026-01-02", "size": (60 - n) * GB // 4} for n in range(1, 40)),
        {"key": "cache", "kind": "cache", "name": "建置快取", "created": "", "size": 3 * GB},
        {"key": "image:mongo:7,mongo:7.0.4@sha256:1", "kind": "image", "name": "mongo:7, mongo:7.0.4", "created": "2023-12-20", "size": GB},
        {"key": "image:registry@sha256:2", "kind": "image", "name": "registry.example.com/team/a-service-with-a-long-name:2026.01.02-build.1234",
         "created": "2025-12-20", "size": GB // 2},
        {"key": "image:sha256:3@sha256:3", "kind": "untagged", "name": "65ad406b90f2", "created": "2025-09-16", "size": GB // 2},
        {"key": "image:sha256:4@sha256:4", "kind": "untagged", "name": "75ad406b90f2", "created": "2025-09-15", "size": GB // 4},
    ]},
    "wsl_setup": {"memory": 32, "processors": 10, "windows": 26200, "installed": True, "wsl": [3, 0, 5],
                  "existing": None, "target": "C:\\Users\\dev\\.wslconfig"},
    "docker_clean": {"removed": 3, "failed": 0, "freed": 4 * GB},
    "saved_image": {"size": 399 * 1024**2, "complete": True},
    "read_log": ["10:00:00  == node", "10:00:01  curl: (28) timed out", "10:00:02  end"],
}


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        # 有些 Chromium 會自動要求網站圖示，桌面版沒有這個檔案
        if self.path == "/favicon.ico":
            self.send_response(204)
            self.end_headers()
        else:
            super().do_GET()


class DesktopTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(DIST)))
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()
        cls.playwright = sync_playwright().start()
        cls.browser = cls.playwright.chromium.launch(executable_path=os.environ.get("CHROMIUM"))

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.playwright.stop()
        cls.server.shutdown()
        cls.server.server_close()

    def open(self, locale="zh-TW", size=(1040, 720), scheme="light", **replies):
        context = self.browser.new_context(locale=locale, color_scheme=scheme, viewport={"width": size[0], "height": size[1]},
                                           permissions=["clipboard-read", "clipboard-write"])
        context.set_default_timeout(5000)
        self.addCleanup(context.close)
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("console", lambda m: m.type == "error" and errors.append(m.text))
        self.addCleanup(lambda: self.assertEqual(errors, []))
        page.add_init_script(BACKEND % json.dumps({**REPLIES, **replies}))
        page.goto(f"http://127.0.0.1:{self.server.server_port}/")
        page.wait_for_selector("h1")
        page.wait_for_selector("[aria-busy=true].empty", state="detached")
        return page

    def click(self, page, action):
        page.locator(f'[data-action="{action}"] button').first.click()

    def fill(self, page, **fields):
        for name, value in fields.items():
            page.locator(f"#{name} input").first.fill(value)

    def calls(self, page, command):
        return [args for name, args in page.evaluate("window.calls") if name == command]

    def title(self, page):
        return page.locator("h1").inner_text()

    def answer(self, page, index, value, how="resolve"):
        """回應第 index 個還沒有結果的呼叫。"""
        page.wait_for_function("i => window.waiting?.length > i", arg=index)
        page.evaluate("async ([i, value, how]) => { window.waiting[i][how](value); await new Promise(r => setTimeout(r)); }", [index, value, how])

    def create(self, page):
        self.click(page, "create")
        self.fill(page, account="dev", password="right", repeat="right")

    def test_home_shows_environment_and_update(self):
        page = self.open()
        expect(page.locator(".facts")).to_contain_text("12 GB")
        expect(page.locator('[data-action="update"]')).to_contain_text("v1.1.0")
        self.click(page, "terminal")
        self.assertEqual(self.calls(page, "terminal"), [{"name": "outpost"}])

    def test_home_without_wsl_or_environment(self):
        for overview, text in (({"wsl": "missing"}, "wsl --install"), ({"wsl": "old"}, "wsl --update"), ({}, "建立環境")):
            with self.subTest(overview):
                page = self.open(overview={"wsl": "ok", "names": [], "environments": [], **overview})
                expect(page.locator("main")).to_contain_text(text)

    def test_create_checks_each_page_before_moving_on(self):
        page = self.open()
        self.click(page, "create")
        self.assertEqual(page.locator("#name input").input_value(), "outpost-2")
        self.assertTrue(page.locator('[data-action="page:tools"] button').is_disabled())
        cases = [({"name": "a b"}, "name"), ({"name": "UBUNTU"}, "name"), ({"name": "dev"}, "account"), ({"account": "Dev"}, "account"),
                 ({"account": "dev"}, "password"), ({"password": "a", "repeat": "b"}, "repeat")]
        for fields, wrong in cases:
            with self.subTest(fields):
                self.fill(page, **fields)
                self.click(page, "next")
                expect(page.locator(f"#{wrong}")).to_have_attribute("error", re.compile("."))
        self.fill(page, repeat="a")
        self.click(page, "next")
        page.locator("#tools").get_by_text("Docker").click()
        self.click(page, "next")
        self.fill(page, archive="D:\\x.age", gitEmail="wrong")
        self.click(page, "next")
        expect(page.locator("#archivePassword")).to_have_attribute("error", re.compile("."))
        self.fill(page, archivePassword="secret", gitEmail="a@example.com")
        self.click(page, "next")
        expect(page.locator("main")).to_contain_text("a@example.com")
        self.assertNotIn("secret", page.locator("main").inner_text())
        self.click(page, "install")
        page.wait_for_function("window.calls.some(c => c[0] === 'start')")
        request = self.calls(page, "start")[0]["request"]
        self.assertEqual((request["name"], request["password"], request["archivePassword"]), ("dev", "a", "secret"))
        self.assertEqual(request["plan"]["tools"], [t for t in TOOLS if t != "docker"])

    def review(self, page, **extras):
        """填好基本設定與選填項目，走到確認頁"""
        self.create(page)
        self.click(page, "next")
        self.click(page, "next")
        self.fill(page, **extras)
        self.click(page, "next")
        page.wait_for_selector(".work.review")

    def test_changes_must_be_confirmed_again(self):
        page = self.open()
        self.review(page, archive="D:\\x.age", archivePassword="secret")
        self.click(page, "prev")
        self.fill(page, archive="", archivePassword="")
        self.click(page, "prev")
        page.wait_for_selector("#tools")
        self.assertTrue(page.locator('[data-action="page:review"] button').is_disabled())
        self.click(page, "page:extras")
        self.click(page, "next")
        self.click(page, "install")
        page.wait_for_function("window.calls.some(c => c[0] === 'start')")
        request = self.calls(page, "start")[0]["request"]
        self.assertEqual((request["plan"]["archive"], request["archivePassword"]), ("", ""))

    def test_picked_file_must_be_confirmed_again(self):
        page = self.open(pick="D:\\y.age")
        self.review(page, archive="D:\\x.age", archivePassword="secret")
        self.click(page, "prev")
        self.click(page, "pick:archive:file")
        expect(page.locator("#archive input")).to_have_value("D:\\y.age")
        self.assertTrue(page.locator('[data-action="page:review"] button').is_disabled())

    def inert(self, page):
        return page.locator(".scroller").evaluate("e => e.inert")

    def test_location_cannot_change_while_it_is_checked(self):
        page = self.open(check_location={"wait": True})
        self.create(page)
        self.fill(page, location="D:\\ok")
        self.click(page, "next")
        page.wait_for_function("window.waiting?.length")
        self.assertTrue(self.inert(page))
        self.answer(page, 0, False)
        expect(page.locator("#location")).to_have_attribute("error", re.compile("."))
        self.assertFalse(self.inert(page))

    def test_reserved_account_names(self):
        page = self.open()
        self.create(page)
        for account in ("root", "backup", "sudo"):
            with self.subTest(account):
                self.fill(page, account=account)
                self.click(page, "next")
                expect(page.locator("#account")).to_have_attribute("error", re.compile("保留"))

    def test_account_can_be_replaced_before_it_is_created(self):
        page = self.start()
        self.send(page, index=1, state="failed", error="account:docker", finished=5000)
        expect(page.locator("#jobActions")).not_to_contain_text("重試")
        partial = {"kind": "create", "step": "user", "log": "1-create-dev.log", "plan": {"account": "docker", "archive": ""}}
        page.evaluate("overview => { window.replies.overview = overview }", {
            "wsl": "ok", "names": ["outpost", "dev"], "environments": [environment(), environment("dev", partial=partial)]})
        self.click(page, "leave")
        expect(page.locator("#account input")).to_have_value("docker")
        self.fill(page, account="root", password="right")
        self.click(page, "resume")
        expect(page.locator("#account")).to_have_attribute("error", re.compile("保留"))
        self.fill(page, account="dev")
        self.click(page, "resume")
        page.wait_for_function("window.calls.some(c => c[0] === 'resume')")
        self.assertEqual(self.calls(page, "resume"), [{"name": "dev", "password": "right", "archivePassword": "", "account": "dev"}])

    def test_partly_restored_backup_is_reported(self):
        page = self.start()
        self.send(page, index=15, state="done", warnings=["partial"], finished=5000)
        expect(page.locator("#headline")).to_contain_text("部分項目沒有還原")
        # 繼續之前寫入的原因也在同一份日誌裡
        page.evaluate("window.replies.list_logs = [{ id: '1-create-dev.log', kind: 'create', name: 'dev', at: 0, state: 'done' }]")
        page.evaluate("window.replies.read_log = ['10:00:00    略過 ~/x：現有的項目是目錄']")
        self.click(page, "showLog")
        expect(page.locator("curio-terminal")).to_contain_text("現有的項目是目錄")
        self.assertEqual(self.calls(page, "read_log")[-1], {"id": "1-create-dev.log"})

    def test_restored_backup_needs_no_password_to_continue(self):
        partial = {"kind": "create", "step": "extras", "log": "1-create-dev.log", "plan": {"archive": "D:\\x.age"}, "restored": True}
        page = self.open(overview={"wsl": "ok", "names": ["dev"], "environments": [environment("dev", partial=partial)]})
        expect(page.locator("#password")).to_be_visible()
        expect(page.locator("#archivePassword")).to_have_count(0)

    def test_stopping_explains_whether_the_environment_is_kept(self):
        for created, before, after in ((False, "已經下載的 Ubuntu 會保留", "請重新開始"), (True, "已完成的步驟會保留", "")):
            with self.subTest(created=created):
                page = self.start()
                self.send(page, created=created)
                self.click(page, "askStop")
                expect(page.locator("#dialog")).to_contain_text(before)
                self.click(page, "stopNow")
                expect(page.locator("h1")).to_have_text("開發環境")
                expect(page.locator("#message")).to_have_text(re.compile(after) if after else "")

    def test_stopping_leaves_a_wsl_it_cannot_recognize(self):
        page = self.start(stop={"wait": True})
        self.click(page, "askStop")
        self.click(page, "stopNow")
        page.wait_for_function("window.waiting?.length")
        self.send(page, state="stopped", warnings=["left"], finished=1)
        self.answer(page, 0, None)
        expect(page.locator("#message")).to_contain_text("wsl --unregister dev")

    def test_environment_still_importing_cannot_continue_yet(self):
        partial = {"kind": "move", "step": "setup", "log": "1-move-dev.log", "plan": {"account": "", "archive": "E:\\move.tar.gz"}, "restored": False}
        listed = lambda importing: {"wsl": "ok", "names": ["dev"], "environments": [environment("dev", partial=partial, importing=importing)]}
        page = self.open(overview=listed(True))
        expect(page.locator(".home")).to_contain_text("無法中途取消")
        expect(page.locator('[data-action="resume"]')).to_have_count(0)
        # 完成後自動更新
        page.evaluate("overview => { window.replies.overview = overview }", listed(False))
        expect(page.locator('[data-action="resume"]')).to_be_visible(timeout=8000)

    def test_environment_created_while_stopping_is_not_reported_as_lost(self):
        page = self.start(stop={"wait": True})
        self.click(page, "askStop")
        self.click(page, "stopNow")
        page.wait_for_function("window.waiting?.length")
        self.send(page, created=True, state="stopped", finished=1)
        self.answer(page, 0, None)
        expect(page.locator("h1")).to_have_text("開發環境")
        expect(page.locator("#message")).to_have_text("")

    def test_bad_location_is_rejected(self):
        page = self.open(check_location=False)
        self.create(page)
        self.fill(page, location="C:\\Windows")
        self.click(page, "next")
        expect(page.locator("#location")).to_have_attribute("error", re.compile("."))

    def start(self, **replies):
        page = self.open(**replies)
        self.create(page)
        for _ in range(3):
            self.click(page, "next")
        page.evaluate("job => { window.replies.job = job }", job())
        self.click(page, "install")
        page.wait_for_selector(".timeline")
        return page

    def send(self, page, **values):
        page.evaluate("job => window.send('job', job)", job(**values))

    def test_progress_failure_and_retry(self):
        page = self.start()
        self.send(page, index=8)
        expect(page.locator("#headline")).to_contain_text("Java")
        bar = page.get_by_role("progressbar", name="已完成 8 / 16 步")
        self.assertEqual(bar.evaluate("e => e.position"), 0.5)
        page.wait_for_timeout(1100)
        expect(page.locator("#elapsed")).to_contain_text("已完成 8 / 16 步")
        self.click(page, "toggleLog")
        page.evaluate("window.send('line', { log: '1-create-dev.log', line: '10:00:00  hello' })")
        expect(page.locator("curio-logs")).to_contain_text("hello")
        self.send(page, index=8, state="failed", error="curl: (28) timed out", finished=5000)
        expect(page.locator("#headline")).to_contain_text("curl: (28) timed out")
        self.click(page, "retry")
        self.assertEqual(len(self.calls(page, "retry")), 1)
        self.send(page, index=8, state="failed", error="incomplete:java, docker", finished=5000)
        expect(page.locator("#headline")).to_contain_text("Java, Docker")
        self.send(page, index=15, state="done", warnings=["ssh"], finished=5000)
        expect(page.locator("#headline code")).to_have_text("outpost import-ssh")
        expect(page.get_by_role("progressbar")).to_have_count(0)
        self.click(page, "leave")
        expect(page.locator("h1")).to_have_text("開發環境")

    def test_skipped_step_is_not_shown_as_done(self):
        page = self.start()
        docker = page.locator(".timeline li", has_text="Docker")
        self.send(page, index=15)
        expect(docker).to_contain_text("完成")
        self.send(page, index=15, state="done", skipped=["docker"], finished=5000)
        expect(docker).to_contain_text("略過")
        expect(page.locator(".timeline .done")).to_have_count(15)
        expect(page.locator("#headline")).to_contain_text("另一個 WSL 正在執行 Docker 服務")
        expect(page.locator('#jobActions [data-action="showLog"]')).to_be_visible()

    def test_history_opens_the_current_run(self):
        entries = [{"id": "1-create-dev.log", "kind": "create", "name": "dev", "at": 0, "state": "stopped"}, *REPLIES["list_logs"]]
        page = self.start(list_logs=entries)
        # 先前只看有問題的紀錄，這次的紀錄仍要出現在清單裡
        self.click(page, "logs")
        page.locator("curio-segment").get_by_text("有問題").click()
        self.click(page, "return")
        self.send(page, index=15, state="done", finished=5000)
        page.evaluate("window.replies.list_logs[0].state = 'done'")
        self.click(page, "logs")
        self.assertEqual(self.calls(page, "read_log")[-1], {"id": "1-create-dev.log"})
        expect(page.locator(".logRail [data-current=true]")).to_contain_text("建立 dev")

    def test_delete_needs_the_exact_name(self):
        overview = {**REPLIES["overview"], "environments": [environment(), environment("dev")]}
        page = self.open(overview=overview, delete={"wait": True})
        self.click(page, "env:dev")
        self.click(page, "askDelete")
        expect(page.get_by_role("dialog", name="要刪除「dev」嗎？", exact=True)).to_be_visible()
        for text in ("無法復原", "D:\\WSL\\dev", "12 GB", "還沒備份"):
            expect(page.locator("#dialog")).to_contain_text(text.replace(" GB", "\u00a0GB"))
        for wrong in ("", "outpost", "DEV"):
            self.fill(page, confirmName=wrong)
            page.locator("#dialog .danger button").click()
            expect(page.locator("#confirmName")).to_have_attribute("error", "請輸入 dev。")
        self.assertEqual(self.calls(page, "delete"), [])
        self.fill(page, confirmName="de")
        copy = page.locator("#dialog .copy")
        copy.click()
        expect(copy).to_have_accessible_name("已複製環境名稱")
        self.assertEqual(page.evaluate("navigator.clipboard.readText()"), "dev")
        # 輸入錯的內容也要能直接貼上換掉
        page.keyboard.press("Control+v")
        self.assertEqual(page.locator("#confirmName input").input_value(), "dev")
        # 取消後再打開，要重新輸入
        self.fill(page, confirmName="dev")
        self.click(page, "dismiss")
        self.click(page, "askDelete")
        page.locator("#dialog .danger button").click()
        self.assertEqual(self.calls(page, "delete"), [])
        self.fill(page, confirmName="dev")
        page.locator("#dialog .danger button").click()
        expect(page.locator("[aria-busy=true]")).to_contain_text("正在刪除 dev")
        self.assertEqual(self.calls(page, "delete"), [{"name": "dev", "guid": "{dev}"}])
        page.evaluate("window.replies.overview.environments.pop()")
        self.answer(page, 0, None)
        expect(page.locator("#message")).to_have_text("已刪除 dev。")
        expect(page.locator(".hero h2")).to_have_text("outpost")

    def test_delete_reports_after_returning_from_history(self):
        for left, shown in ((None, "已刪除 dev。"), ("D:\\WSL\\dev\\ext4.vhdx", "D:\\WSL\\dev\\ext4.vhdx")):
            for aside in (False, True):
                with self.subTest(left=left, aside=aside):
                    running = {"id": "3-delete-dev.log", "kind": "delete", "name": "dev", "at": 0, "state": "working"}
                    page = self.open(overview={**REPLIES["overview"], "environments": [environment("dev"), environment()]}, delete={"wait": True},
                                     list_logs=[running, *REPLIES["list_logs"]])
                    self.click(page, "askDelete")
                    self.fill(page, confirmName="dev")
                    page.locator("#dialog .danger button").click()
                    page.wait_for_function("window.waiting?.length")
                    if aside:
                        self.click(page, "logs")
                        expect(page.locator(".logRail")).to_contain_text("刪除 dev")
                        expect(page.locator(".logRail")).to_contain_text("處理中")
                    page.evaluate("window.replies.overview.environments.shift()")
                    self.answer(page, 0, left)
                    if aside:
                        self.click(page, "return")
                    expect(page.locator("#dialog" if left else "#message")).to_contain_text(shown)
                    if left:
                        expect(page.locator("#dialog")).to_contain_text("檔案可能還在")
                    expect(page.locator(".hero h2")).to_have_text("outpost")

    def test_history_updates_when_an_operation_ends(self):
        entries = [{"id": "3-delete-dev.log", "kind": "delete", "name": "dev", "at": 0, "state": "working"}, *REPLIES["list_logs"]]
        page = self.open(list_logs=entries)
        self.click(page, "logs")
        self.click(page, "record:3-delete-dev.log")
        item = page.locator('[data-action="record:3-delete-dev.log"]')
        expect(item).to_contain_text("處理中")
        # 打開紀錄後，焦點在它的標題
        title = page.locator(".logView h2")
        expect(title).to_be_focused()
        page.evaluate("window.replies.list_logs[0].state = 'done'; window.send('idle', null)")
        expect(page.locator(".logView")).to_contain_text("完成")
        expect(title).to_be_focused()
        item.locator("button").focus()
        before = len(self.calls(page, "read_log"))
        page.evaluate("window.replies.list_logs[0].state = 'failed'; window.send('idle', null)")
        expect(item).to_contain_text("失敗")
        expect(page.locator(".logView")).to_contain_text("失敗")
        # 選取的紀錄與焦點不變，內容也不重讀
        expect(item).to_have_attribute("data-current", "true")
        expect(item.locator("button")).to_be_focused()
        self.assertEqual(len(self.calls(page, "read_log")), before)
        # 不在這一頁時不讀取
        self.click(page, "return")
        before = len(self.calls(page, "list_logs"))
        page.evaluate("window.send('idle', null)")
        self.assertEqual(len(self.calls(page, "list_logs")), before)

    def test_failed_delete_keeps_the_environment(self):
        partial = {"kind": "create", "step": "java", "log": "1-create-dev.log", "plan": {"archive": ""}}
        # WSL 1 查不到大小
        page = self.open(overview={**REPLIES["overview"], "environments": [environment("dev", partial=partial, size=None)]}, delete={"fault": {"code": "gone", "detail": "dev"}})
        self.click(page, "askDelete")
        expect(page.locator("#dialog")).to_contain_text("無法取得")
        self.fill(page, confirmName="dev")
        page.locator("#confirmName input").press("Enter")
        expect(page.locator("#message")).to_contain_text("找不到這個環境")
        expect(page.locator(".work h2")).to_have_text("dev")

    def test_browser_menu_and_shortcuts_are_disabled(self):
        page = self.open()
        self.create(page)
        page.evaluate("window.seen = []; for (const type of ['contextmenu', 'keydown']) window.addEventListener(type, e => { if (e.key !== 'Control') seen.push(e.defaultPrevented); })")
        page.locator("h1").click(button="right")
        page.locator("#account input").click(button="right")
        for keys in ("F5", "Control+r", "Control+p"):
            page.keyboard.press(keys)
        page.keyboard.press("Control+a")
        self.assertEqual(page.evaluate("window.seen"), [True] * 5 + [False])
        self.assertEqual(page.locator("#account input").input_value(), "dev")

    def test_ubuntu_download_is_visible(self):
        page = self.start()
        headline, bar = page.locator("#headline"), page.locator("#headline progress")
        self.send(page)
        expect(headline).to_contain_text("正在建立 WSL 環境")
        for bytes_, total, text, value in ((0, 400, "已下載 0 MB / 400 MB（0%）", 0), (210, 400, "已下載 210 MB / 400 MB（52%）", 0.525),
                                           (210, None, "已下載 210 MB", 0.525), (400, 400, "已下載 400 MB / 400 MB（100%）", 1)):
            with self.subTest(text):
                page.evaluate("value => window.send('downloaded', value)", {"bytes": bytes_ * 1024**2, "total": total and total * 1024**2})
                expect(headline).to_contain_text("正在下載 Ubuntu")
                expect(page.locator("#downloaded")).to_have_text(text.replace(" MB", "\u00a0MB"))
                self.assertAlmostEqual(bar.evaluate("e => e.value"), value)
        page.evaluate("window.send('downloaded', null)")
        expect(headline).to_contain_text("正在建立 WSL 環境")
        expect(headline).not_to_contain_text("已下載")
        # 匯入時不後退，換下一步時也不多算
        self.assertEqual(bar.evaluate("e => e.value"), 1)
        self.send(page, index=1)
        self.assertEqual(bar.evaluate("e => e.value"), 1)

    def test_saved_image_can_be_deleted(self):
        page = self.open(saved_image={"size": 120 * 1024**2, "complete": False})
        self.click(page, "settings")
        expect(page.locator(".image")).to_contain_text("還沒完成")
        page = self.open()
        self.click(page, "settings")
        row = page.locator(".image")
        expect(row).to_contain_text("占用 399")
        page.evaluate("window.replies.clear_image = { fault: { code: 'busy', detail: '' } }")
        self.click(page, "clearImage")
        self.assertNotEqual(page.locator("#message").inner_text(), "")
        expect(row).to_contain_text("占用 399")
        page.evaluate("Object.assign(window.replies, { clear_image: null, saved_image: { size: 0, complete: false } })")
        self.click(page, "clearImage")
        expect(page.locator("#message")).to_contain_text("已刪除映像檔")
        expect(row).to_contain_text("建立環境時下載")
        expect(page.locator('[data-action="clearImage"]')).to_have_count(0)
        expect(row.locator("b")).to_be_focused()

    def test_closing_window_explains_what_happens(self):
        page = self.start()
        page.evaluate("window.send('closing', 'job')")
        expect(page.locator("#dialog")).to_contain_text("已經下載的 Ubuntu 會保留")
        self.send(page, index=8)
        expect(page.locator("#dialog")).to_contain_text("「Java」重新執行")
        self.click(page, "dismiss")
        self.assertEqual(self.calls(page, "stop"), [])
        page.evaluate("window.send('closing', 'job')")
        self.click(page, "stopClose")
        page.wait_for_function("window.calls.some(c => c[0] === 'quit')")
        page.evaluate("window.send('closing', 'compact')")
        expect(page.locator("#dialog")).to_contain_text("現在不能關閉")

    def test_content_follows_window_size(self):
        page = self.start()
        self.click(page, "toggleLog")
        for width, height in ((1040, 720), (1920, 1080), (800, 600)):
            with self.subTest(width=width):
                page.set_viewport_size({"width": width, "height": height})
                panel = page.locator(".panel").bounding_box()
                logs = page.locator("curio-logs").bounding_box()
                self.assertLessEqual(panel["x"], 48)
                self.assertLessEqual(height - panel["y"] - panel["height"], 36)
                self.assertGreater(logs["height"], height * 0.2)
                self.assertFalse(page.evaluate("(e => e.scrollHeight > e.clientHeight + 1)(document.querySelector('.job .scroller'))"))

    def test_dialog_closes_when_job_ends(self):
        page = self.start()
        self.click(page, "askStop")
        self.send(page, index=15, state="done", finished=1)
        expect(page.locator("#dialog")).not_to_be_visible()

    def test_unfinished_environment_needs_password_to_continue(self):
        partial = {"kind": "create", "step": "java", "log": "1-create-dev.log", "plan": {"archive": "D:\\x.age"}}
        overview = {**REPLIES["overview"], "environments": [environment("dev", partial=partial)]}
        page = self.open(overview=overview, resume={"fault": {"code": "password", "detail": ""}})
        self.fill(page, password="wrong", archivePassword="secret")
        self.click(page, "resume")
        expect(page.locator("#password")).to_have_attribute("error", "密碼不正確。")
        self.assertEqual(self.calls(page, "resume"), [{"name": "dev", "password": "wrong", "archivePassword": "secret", "account": ""}])

    def test_buttons_line_up(self):
        for view, buttons in (("home", ".facts curio-button"), ("details", ".toolRow curio-button")):
            for width in (800, 1040, 1920):
                for locale in ("zh-TW", "en-US"):
                    with self.subTest(view=view, width=width, locale=locale):
                        page = self.open(locale, (width, 800))
                        if view != "home":
                            self.click(page, view)
                        page.wait_for_selector(buttons)
                        boxes = page.evaluate("s => [...document.querySelectorAll(s)].map(e => { const b = e.shadowRoot.querySelector('button').getBoundingClientRect(), n = e.shadowRoot.querySelector('.n').getBoundingClientRect(); return [b.x, b.y, b.width, b.height, n.x + n.width / 2 - b.x - b.width / 2].map(Math.round) })", buttons)
                        # 同寬、同高，內容置中
                        self.assertEqual({(w, h, off) for _, _, w, h, off in boxes}, {(*boxes[0][2:4], 0)}, boxes)
                        columns = {"home": 3 if width >= 1400 else 1, "details": 2 if width >= 1400 else 1}[view]
                        self.assertEqual(len({x for x, *_ in boxes}), columns, boxes)
                        self.assertEqual(len({y for _, y, *_ in boxes}), -(-len(boxes) // columns), boxes)

    def test_details_mark_tools_that_need_attention(self):
        steps = {"python": {"state": "complete", "selected": True, "versions": [["uv", ["0.13.15"]]]},
                 "java": {"state": "missing", "selected": True, "versions": []},
                 "docker": {"state": "missing", "selected": False, "versions": []},
                 "git": {"state": "complete", "selected": True, "versions": [["git", ["2.53.0"]], ["gh", []]]}}
        page = self.open(details={**REPLIES["details"], "steps": steps})
        self.click(page, "details")
        for tool, cls, text, action in (("python", "good", "uv 0.13.15", "檢查並修復"), ("java", "alert", "沒有裝完整", "補齊"),
                                        ("docker", "", "沒有安裝", "補裝"), ("git", "alert", "git 2.53.0、gh 版本不明", "檢查並修復")):
            row = page.locator(".toolRow").filter(has=page.locator(f'[data-action="tool:{tool}"]'))
            self.assertEqual(row.get_attribute("class").split()[1:], [cls] if cls else [])
            expect(row.locator("span").first).to_have_text(text)
            expect(row.locator("curio-button")).to_have_attribute("label", action)

    def test_only_newer_versions_are_offered(self):
        for local, remote, offered in (("v1.9.0", "v1.10.0", True), ("v1.10.0", "v1.9.0", False), ("v1.10.0", "v1.10.0", False), ("v1.10.0", None, False)):
            with self.subTest(local=local, remote=remote):
                overview = {**REPLIES["overview"], "environments": [environment(version=local)]}
                page = self.open(overview=overview, about={"version": local, "web": True}, latest=remote, installer=remote, check_update={"current": local, "latest": remote or local, "steps": []})
                expect(page.locator('[data-action="update"]')).to_have_count(int(offered))
                expect(page.locator(".facts .ok")).to_have_text([] if offered else ["已是最新版本" if remote else ""])
                self.click(page, "settings")
                expect(page.locator(".about small")).to_have_count(0)
                expect(page.locator(".about .new")).to_have_count(int(offered))
                expect(page.locator(".about curio-button")).to_have_attribute("label", f"下載 {remote}" if offered else "開啟專案網頁")
                page.locator(".about curio-button button").click()
                self.assertEqual(self.calls(page, "open_web"), [{"version": remote if offered else None}])

    def test_prerelease_and_unknown_tags(self):
        for local, remote, shown, offered in (("v1.0.0-rc1", "v1.0.0", "v1.0.0-rc1", True), ("test", "v1.0.0", "不明", True),
                                              ("v1.1.0-rc1", "v1.0.0", "v1.1.0-rc1", False)):
            with self.subTest(local):
                page = self.open(overview={**REPLIES["overview"], "environments": [environment(version=local)]}, latest=remote,
                                 check_update={"current": local, "latest": remote, "steps": []})
                expect(page.locator(".facts b").first).to_have_text(shown)
                expect(page.locator(".facts .ok")).to_have_count(0 if offered else 1)
                if offered:
                    self.click(page, "update")
                    expect(page.locator(".jump")).to_contain_text(shown)
                    expect(page.locator('[data-action="startUpdate"]')).to_have_count(1)

    def test_update_installs_the_confirmed_version(self):
        page = self.open()
        self.click(page, "update")
        self.fill(page, password="right")
        page.evaluate("job => { window.replies.job = job }", job(kind="update", name="outpost"))
        self.click(page, "startUpdate")
        page.wait_for_selector(".timeline")
        self.assertEqual(self.calls(page, "start")[0]["request"]["plan"], {"version": "v1.1.0"})
        self.send(page, kind="update", name="outpost", state="failed", error="changed:v1.1.0", finished=5000)
        expect(page.locator("#headline")).to_contain_text("沒有安裝任何東西")
        expect(page.locator('[data-action="retry"]')).to_have_count(0)
        page.evaluate("window.replies.check_update = { current: 'v1.0.0', latest: 'v1.2.0', steps: [] }")
        self.click(page, "reconfirm")
        expect(page.locator(".jump")).to_contain_text("v1.2.0")
        self.assertEqual(len(self.calls(page, "stop")), 1)

    def test_late_answer_does_not_replace_the_confirmed_version(self):
        page = self.open(check_update={"wait": True})
        self.click(page, "update")
        self.click(page, "home")
        self.click(page, "update")
        self.answer(page, 1, {"current": "v1.0.0", "latest": "v1.1.0", "steps": []})
        self.answer(page, 0, {"current": "v1.0.0", "latest": "v1.2.0", "steps": []})
        expect(page.locator(".jump")).to_contain_text("v1.1.0")
        self.fill(page, password="right")
        self.click(page, "startUpdate")
        page.wait_for_function("window.calls.some(c => c[0] === 'start')")
        self.assertEqual(self.calls(page, "start")[0]["request"]["plan"], {"version": "v1.1.0"})

    def test_late_answer_of_another_environment_is_ignored(self):
        other = {**STATUS, "backup": {"include": ["~/other"], "exclude": []}}
        page = self.open(details={"wait": True}, overview={**REPLIES["overview"], "environments": [environment(), environment("dev")]})
        self.click(page, "backup")
        self.click(page, "home")
        self.click(page, "env:dev")
        self.click(page, "backup")
        self.answer(page, 1, STATUS)
        self.answer(page, 0, other)
        self.fill(page, encrypt="right", again="right")
        self.click(page, "startBackup")
        page.wait_for_function("window.calls.some(c => c[0] === 'backup')")
        sent = self.calls(page, "backup")[0]
        self.assertEqual(sent["name"], "dev")
        self.assertIn("~/scripts", sent["options"])
        self.assertNotIn("~/other", sent["options"])

    def test_returning_while_loading_reads_again(self):
        busy = "main [aria-busy=true]"
        for command, action in (("check_update", "update"), ("details", "details"), ("details", "backup"), ("disk", "compact"), ("docker_list", "docker")):
            for aside in ("settings", "logs"):
                with self.subTest(action=action, aside=aside):
                    page = self.open(**{command: {"wait": True}})
                    self.click(page, action)
                    self.click(page, aside)
                    self.answer(page, 0, {"code": "failed", "detail": "late"}, "reject")
                    self.click(page, "return")
                    expect(page.locator(busy)).to_have_count(1)
                    self.answer(page, 1, REPLIES[command])
                    expect(page.locator(busy)).to_have_count(0)
                    self.assertEqual(len(self.calls(page, command)), 2)
        page = self.open(check_update={"wait": True})
        self.click(page, "update")
        self.click(page, "settings")
        self.click(page, "return")
        self.answer(page, 1, {"code": "failed", "detail": "timed out"}, "reject")
        expect(page.locator(".overview")).to_have_count(1)

    def test_installer_must_exist_before_download_is_offered(self):
        page = self.open(installer=None)
        self.click(page, "settings")
        expect(page.locator(".about curio-button")).to_have_attribute("label", "開啟專案網頁")
        expect(page.locator(".about small")).to_have_count(0)

    def test_update_page_does_not_offer_older_version(self):
        page = self.open(check_update={"current": "v1.10.0", "latest": "v1.9.0", "steps": []})
        self.click(page, "update")
        expect(page.locator("main")).to_contain_text("v1.10.0")
        expect(page.locator('[data-action="startUpdate"]')).to_have_count(0)

    def test_settings_button_shows_that_a_new_version_exists(self):
        for installer, marked in ((None, False), ("v1.0.0", False), ("v1.1.0", True)):
            with self.subTest(installer):
                page = self.open(installer=installer)
                page.wait_for_function("window.calls.some(c => c[0] === 'installer')")
                expect(page.locator(".prefs.new")).to_have_count(int(marked))
                expect(page.get_by_role("button", name=re.compile("^設定"))).to_have_accessible_name("設定：有新版 v1.1.0" if marked else "設定")
        # 換到其他頁時還在
        self.click(page, "create")
        expect(page.locator(".prefs.new")).to_have_count(1)
        # 之後又有更新的版本
        page.evaluate("window.replies.installer = 'v1.2.0'")
        self.click(page, "home")
        expect(page.locator(".prefs")).to_have_attribute("title", "設定：有新版 v1.2.0")

    def test_settings_follow_late_version_check(self):
        page = self.open(installer=None)
        page.evaluate("""() => { const real = window.__TAURI_INTERNALS__.invoke; window.__TAURI_INTERNALS__.invoke = (c, a) =>
            c === 'installer' ? new Promise(done => { window.answer = done }) : real(c, a) }""")
        self.click(page, "settings")
        page.wait_for_function("!!window.answer")
        button = page.locator(".about curio-button")
        button.locator("button").click()
        page.evaluate("async () => { window.answer(null); window.answer = null; await new Promise(r => setTimeout(r)) }")
        expect(button.locator("button")).to_be_focused()
        self.click(page, "return")
        self.click(page, "settings")
        page.wait_for_function("!!window.answer")
        button.locator("button").focus()
        page.evaluate("window.answer('v1.1.0')")
        expect(button).to_have_attribute("label", "下載 v1.1.0")
        expect(button.locator("button")).to_be_focused()
        button.locator("button").click()
        self.assertEqual(self.calls(page, "open_web"), [{"version": None}, {"version": "v1.1.0"}])

    def test_new_version_returns_after_a_failed_check(self):
        page = self.open()
        expect(page.locator(".prefs.new")).to_have_count(1)
        page.evaluate("""() => { const real = window.__TAURI_INTERNALS__.invoke; window.answers = []; window.__TAURI_INTERNALS__.invoke = (c, a) =>
            c === 'installer' ? new Promise(done => window.answers.push(done)) : real(c, a) }""")
        # 兩次檢查同時進行，第一次查不到
        self.click(page, "create")
        self.click(page, "home")
        self.click(page, "settings")
        page.wait_for_function("window.answers.length === 2")
        button = page.locator(".about curio-button")
        page.evaluate("window.answers[0](null)")
        expect(button).to_have_attribute("label", "開啟專案網頁")
        page.evaluate("window.answers[1]('v1.1.0')")
        expect(button).to_have_attribute("label", "下載 v1.1.0")

    def test_buttons_in_a_group_have_the_same_width(self):
        sizes = """() => [...document.querySelectorAll('.buttons')].filter(e => e.checkVisibility()).map(e => [...e.children].map(b => {
            const r = b.$('button').getBoundingClientRect(); return [b.dataset.action.split(':')[0], Math.round(r.width), Math.round(r.top), r.height] }))"""
        partial = {"kind": "create", "step": "node", "log": "1-create-dev.log", "plan": {"account": "dev", "archive": ""}, "restored": False}
        empty = {"wsl": "ok", "names": [], "environments": []}
        unfinished = {"wsl": "ok", "names": ["dev"], "environments": [environment("dev", partial=partial)]}
        failed = job(index=8, state="failed", error="E: Unable to fetch", finished=9000)
        changed = job(kind="update", index=0, state="failed", error="changed:", finished=9000)
        done = job(index=3, state="done", finished=9000, warnings=["ssh"])
        # 每一項是回應、依序按下的按鈕，以及最後一組應有的按鈕
        cases = (({"overview": empty}, (), ["create", "move"]), ({"overview": unfinished}, (), ["showLog", "resume"]), ({}, (), ["terminal", "askDelete"]),
                 ({"job": failed}, (), ["leave", "showLog", "retry"]), ({"job": changed}, (), ["leave", "showLog", "reconfirm"]), ({"job": done}, (), ["leave", "showLog", "terminal"]),
                 ({}, ("create",), ["home", "next"]), ({}, ("compact",), ["home", "goCompact"]), ({}, ("update",), ["home", "startUpdate"]),
                 ({}, ("docker", "askClean"), ["dismiss", "goClean"]), ({}, ("askDelete",), ["dismiss", "goDelete"]), ({}, ("logs",), ["openLogs", "copyLog"]))
        for locale, size in (("zh-TW", (1040, 720)), ("en-US", (1040, 720)), ("en-US", (800, 600)), ("en-US", (800, 720))):
            for replies, actions, expected in cases:
                with self.subTest(locale=locale, size=size, expected=expected):
                    page = self.open(locale, size, **replies)
                    for action in actions:
                        self.click(page, action)
                    page.wait_for_function("name => document.querySelector(`.buttons [data-action^=${name}]`)", arg=expected[-1])
                    found = page.evaluate(sizes)[-1]
                    self.assertEqual([name for name, *_ in found], expected)
                    if expected != ["create", "move"]:
                        self.assertEqual(len({top for _, _, top, _ in found}), 1, found)
                    # 放不下時可以不等寬，但字不能折成兩行
                    self.assertEqual({height for *_, height in found}, {44}, found)
                    outside = page.evaluate("""() => [...document.querySelectorAll('.buttons')].filter(e => e.checkVisibility()).flatMap(e =>
                        [...e.children].map(b => b.$('button').getBoundingClientRect().right - e.getBoundingClientRect().right))""")
                    self.assertLess(max(outside), 1)
                    if size == (1040, 720) and (locale, expected[-1]) != ("en-US", "reconfirm"):
                        self.assertEqual(len({width for _, width, _, _ in found}), 1, found)
                        self.assertGreaterEqual(found[0][1], 128)
        # 刪除 volume 的按鈕寫出數量，是字最多的確認框
        page = self.open("en-US")
        self.click(page, "docker")
        self.click(page, "dockerKind:volume")
        page.locator("#pickAll").click()
        self.click(page, "askClean")
        self.assertEqual({height for *_, height in page.evaluate(sizes)[-1]}, {44})
        for locale in ("zh-TW", "en-US"):
            page = self.open(locale)
            self.click(page, "settings")
            buttons = page.locator(".pref curio-button").evaluate_all("all => all.map(e => Math.round(e.$('button').getBoundingClientRect().width))")
            self.assertEqual((len(buttons), len(set(buttons))), (3, 1), buttons)

    def test_submitted_job_cannot_look_cancelled(self):
        page = self.open(start={"wait": True})
        self.click(page, "update")
        self.fill(page, password="right")
        self.click(page, "startUpdate")
        page.wait_for_function("window.waiting?.length")
        for where in ("footer", ".heading"):
            page.locator(f'{where} [data-action="home"] button').click()
            expect(page.locator("h1")).to_have_text("更新")
            expect(page.locator("#message")).to_contain_text("還在處理")
        # 已經開始、還沒讀到狀態時也一樣
        page.evaluate("window.replies.job = { wait: true }")
        self.answer(page, 0, None)
        page.wait_for_function("window.waiting.length > 1")
        page.locator('.heading [data-action="home"] button').click()
        expect(page.locator("h1")).to_have_text("更新")
        self.answer(page, 1, job(kind="update"))
        expect(page.locator("h1")).to_have_text("更新進度")
        expect(page.locator("#message")).to_have_text("")

        # 對話框裡的「取消」與 Esc 也一樣；沒有開始時可以再取消
        page = self.open(start={"wait": True})
        self.click(page, "details")
        self.click(page, "tool:python")
        self.fill(page, password="wrong")
        self.click(page, "startTool:python")
        page.wait_for_function("window.waiting?.length")
        cancel = page.locator('#dialog [data-action="dismiss"] button')
        expect(cancel).to_be_disabled()
        # 連按，以及焦點離開對話框之後再按
        for key in ("Escape",) * 4 + ("Tab", "Escape", "Escape", "Escape"):
            page.keyboard.press(key)
            page.wait_for_timeout(50)
        page.evaluate("document.activeElement.blur()")
        page.keyboard.press("Escape")
        page.wait_for_timeout(50)
        expect(page.locator("#dialog")).to_be_visible()
        self.answer(page, 0, {"code": "password", "detail": ""}, "reject")
        expect(page.locator("#password")).to_have_attribute("error", re.compile("."))
        page.keyboard.press("Escape")
        expect(page.locator("#dialog")).to_be_hidden()

        # 檢查安裝位置時也不能離開，否則會清掉要送出的內容
        page = self.open(check_location={"wait": True})
        self.click(page, "create")
        self.click(page, "move")
        self.fill(page, archive="E:\\move.tar.gz", location="D:\\dev")
        self.click(page, "startMove")
        page.wait_for_function("window.waiting?.length")
        page.locator('footer [data-action="home"] button').click()
        expect(page.locator("h1")).to_have_text("從搬移檔建立")
        page.evaluate("job => { window.replies.job = job }", job(kind="move", steps=["setup", "check"]))
        self.answer(page, 0, True)
        expect(page.locator("h1")).to_have_text("安裝進度")

    def test_dot_is_visible_in_high_contrast(self):
        page = self.open()
        self.click(page, "settings")
        page.emulate_media(forced_colors="active")
        # 強制高對比會拿掉底色，只留下邊框
        width, color, canvas = page.locator(".about .new").evaluate(
            "e => { const s = getComputedStyle(e, '::after'); return [s.borderTopWidth, s.borderTopColor, getComputedStyle(document.body).backgroundColor] }")
        self.assertEqual(width, "5px")
        self.assertNotEqual(color, canvas)

    def test_switching_pages_keeps_the_title_in_place(self):
        top = lambda page: page.locator(".scroller h2").first.evaluate("e => { const r = document.createRange(); r.selectNodeContents(e); const b = r.getBoundingClientRect(); return (b.top + b.bottom) / 2 }")
        for size in ((1040, 720), (800, 600)):
            with self.subTest(size):
                page = self.open(size=size)
                self.click(page, "backup")
                tops = []
                for tab in ("備份", "還原", "搬移"):
                    page.get_by_role("tab", name=tab).click()
                    tops.append(top(page))
                self.assertLess(max(tops) - min(tops), 1, tops)
                page = self.open(size=size)
                self.create(page)
                tops = [top(page)]
                for title in ("選擇開發工具", "移轉資料與個人設定", "確認安裝"):
                    self.click(page, "next")
                    expect(page.locator(".scroller h2").first).to_have_text(title)
                    tops.append(top(page))
                self.assertLess(max(tops) - min(tops), 1, tops)

    def test_labels_are_closer_to_their_own_field(self):
        page = self.open()
        self.click(page, "create")
        box = lambda selector: page.locator(selector).bounding_box()
        hint, label = box("#account .msg"), box("#password label")
        self.assertGreaterEqual(label["y"] - hint["y"] - hint["height"], 2 * (box("#password .box")["y"] - label["y"] - label["height"]))
        self.assertEqual(box("#password label")["y"], box("#repeat label")["y"])

    def test_controls_line_up_with_the_first_line(self):
        page = self.open()
        self.create(page)
        self.click(page, "next")
        middle = "e => { const b = e.getBoundingClientRect(); return b.top + b.height / 2 }"
        row = page.locator("#tools label").first
        self.assertAlmostEqual(row.locator(".bx").evaluate(middle), row.locator(".n").evaluate(middle), delta=3)
        # 同一排的說明有一行也有兩行
        page = self.open("en-US", (800, 600))
        self.create(page)
        self.click(page, "next")
        names = page.locator("#tools .n")
        self.assertEqual(names.nth(0).evaluate(middle), names.nth(1).evaluate(middle))
        page = self.open()
        self.click(page, "settings")
        self.click(page, "wslconfig")
        row = page.locator(".option label").nth(1)
        self.assertAlmostEqual(row.locator("input").evaluate(middle), row.locator("b").evaluate(middle), delta=3)

    def test_long_waits_show_the_elapsed_time(self):
        for replies, actions, text in (({"compact": {"wait": True}}, ("compact", "goCompact"), "正在壓縮虛擬硬碟"), ({"docker_clean": {"wait": True}}, ("docker", "askClean", "goClean"), "正在"),
                                       ({"disk": {"wait": True}}, ("compact",), "outpost")):
            with self.subTest(actions):
                page = self.open(**replies)
                for action in actions:
                    self.click(page, action)
                expect(page.locator("main")).to_contain_text(text)
                clock = page.locator(".clock")
                expect(clock).to_have_text("")
                page.evaluate("() => { const now = Date.now; Date.now = () => now() + 65000 }")
                expect(clock).to_have_text(re.compile(r"^已用時 01:0\d$"))
                # 看過日誌再回來，時間不會重算
                self.click(page, "logs")
                self.click(page, "return")
                expect(clock).to_have_text(re.compile(r"^已用時 01:"))

    def test_later_steps_say_why_they_are_disabled(self):
        page = self.open()
        self.create(page)
        order = page.locator("#order")
        later = page.locator('.createNav [data-action="page:tools"] button, .createNav [data-action="page:extras"] button, .createNav [data-action="page:review"] button')
        disabled = lambda: later.evaluate_all("all => all.map(e => e.disabled)")
        expect(order).to_be_visible()
        expect(order).to_contain_text("下一步")
        self.assertEqual(disabled(), [True] * 3)
        for _ in range(3):
            self.click(page, "next")
        expect(order).to_be_hidden()
        self.assertEqual(disabled(), [False] * 3)
        self.click(page, "page:basic")
        self.fill(page, account="other")
        expect(order).to_be_visible()
        self.assertEqual(disabled(), [True] * 3)

    def test_unfinished_environment_does_not_look_healthy(self):
        partial = {"kind": "create", "step": "node", "log": "1-create-dev.log", "plan": {"account": "dev", "archive": ""}, "restored": False}
        page = self.open(overview={"wsl": "ok", "names": ["dev", "ok"], "environments": [environment("dev", partial=partial), environment("ok")]})
        dots = page.locator(".rail .dot").evaluate_all("all => all.map(e => e.className)")
        self.assertEqual(dots, ["dot wait", "dot run"])

    def test_command_to_install_wsl_can_be_copied(self):
        for state, command in (("missing", "wsl --install --no-distribution"), ("old", "wsl --update")):
            with self.subTest(state):
                page = self.open(overview={"wsl": state, "names": [], "environments": []})
                self.click(page, "copyCommand")
                expect(page.locator("#message")).to_have_text("已複製指令。")
                self.assertEqual(page.evaluate("navigator.clipboard.readText()"), command)

    def test_settings_without_web_page(self):
        page = self.open(about={"version": "v1.0.0", "web": False})
        self.click(page, "settings")
        expect(page.locator(".about")).to_contain_text("有新版 v1.1.0")
        expect(page.locator(".about curio-button")).to_have_count(0)

    def test_repair_explains_and_runs_one_step(self):
        page = self.open()
        self.click(page, "details")
        self.click(page, "tool:python")
        expect(page.locator("#dialog")).to_contain_text("補上缺少或版本不符的項目")
        self.click(page, "dismiss")
        self.assertEqual(self.calls(page, "start"), [])
        self.click(page, "tool:python")
        self.fill(page, password="right")
        self.click(page, "startTool:python")
        page.wait_for_function("window.calls.some(c => c[0] === 'start')")
        self.assertEqual(self.calls(page, "start")[0]["request"]["plan"], {"tools": ["python"]})

    def test_tool_count_follows_selection(self):
        for locale, texts in (("zh-TW", ("必裝 5 項，已選 7／7 項", "必裝 5 項，已選 6／7 項", "必裝 5 項，已選 0／7 項")),
                              ("en-US", ("5 required, 7 of 7 selected", "5 required, 6 of 7 selected", "5 required, 0 of 7 selected"))):
            page = self.open(locale)
            self.create(page)
            self.click(page, "next")
            note = page.locator('[data-action="page:tools"] .note')
            boxes = page.locator("#tools label")
            for remaining, text in zip((0, 1, 7), texts):
                for i in range({0: 0, 1: 1, 7: 7}[remaining]):
                    if boxes.nth(i).get_attribute("data-on") == "true":
                        boxes.nth(i).click()
                expect(note).to_have_text(text)

    def test_failure_summary_can_be_copied(self):
        page = self.start()
        page.evaluate("for (let i = 0; i < 30; i++) window.send('line', { log: '1-create-dev.log', line: `10:00:00  line ${i}` })")
        for error, reason in (("curl: (28) timed out", "curl: (28) timed out"), ("incomplete:java", "這些工具沒有裝完整：Java。"),
                              ("reboot:", "Windows 還沒有完全啟用 WSL"), ("duplicate:", "已經有同名的 WSL"),
                              ("account:root", "「root」是系統保留的帳號名稱"), ("", "這一步沒有完成")):
            with self.subTest(error):
                self.send(page, index=8)
                self.send(page, index=8, state="failed", error=error, finished=5000)
                self.click(page, "copyError")
                expect(page.locator("#message")).to_contain_text("帳號與路徑")
                text = page.evaluate("navigator.clipboard.readText()").splitlines()
                self.assertEqual(text[:2], ["outpost v1.0.0", "「Java」失敗"])
                self.assertIn(reason, text[2])
                self.assertEqual((text[4], text[-1], len(text)), ("10:00:00  line 10", "10:00:00  line 29", 24))

    def test_long_path_can_be_read_in_full(self):
        page = self.open()
        self.click(page, "backup")
        expect(page.locator("#destination")).to_have_attribute("title", re.compile(r"^C:.*\.tar\.gz\.age$"))
        self.fill(page, destination="D:\\a\\b.age")
        expect(page.locator("#destination")).to_have_attribute("title", "D:\\a\\b.age")

    def test_tool_and_update_ask_for_password(self):
        page = self.open()
        self.click(page, "details")
        expect(page.locator(".toolRow").last).to_contain_text("沒有安裝")
        expect(page.locator(".toolRow").nth(2)).to_contain_text("gh 版本不明")
        self.click(page, "tool:docker")
        self.fill(page, password="right")
        page.keyboard.press("Enter")
        page.wait_for_function("window.calls.some(c => c[0] === 'start')")
        request = self.calls(page, "start")[0]["request"]
        self.assertEqual((request["kind"], request["plan"], request["password"]), ("tool", {"tools": ["docker"]}, "right"))
        page = self.open()
        self.click(page, "update")
        expect(page.locator("main")).to_contain_text("Node.js")
        self.click(page, "startUpdate")
        expect(page.locator("#password")).to_have_attribute("error", re.compile("."))

    def test_backup_sends_selected_folders(self):
        page = self.open()
        self.click(page, "backup")
        self.click(page, "addDir")
        self.fill(page, dir="~/../x")
        self.click(page, "add")
        expect(page.locator("#dir")).to_have_attribute("error", re.compile("."))
        self.fill(page, dir="~/notes")
        self.click(page, "add")
        page.locator("#source").get_by_text("~/.gitconfig").click()
        page.locator("#keys").get_by_text("~/.ssh").click()
        self.fill(page, encrypt="a", again="a")
        self.click(page, "startBackup")
        expect(page.locator("main")).to_contain_text("已建立加密備份")
        call = self.calls(page, "backup")[0]
        self.assertEqual(call["options"], ["--include", "", "--include", "~/scripts", "--include", "~/notes", "--exclude", "", "--exclude",
                                           "node_modules", "--exclude", "target", "--with-ssh"])
        self.assertRegex(call["target"], r"^C:\\+Backups\\outpost-\d{8}-\d{6}\.tar\.gz\.age$")

    def test_closing_a_dialog_forgets_the_password(self):
        page = self.open()
        self.click(page, "details")
        self.click(page, "tool:node")
        self.fill(page, password="right")
        page.keyboard.press("Escape")
        expect(page.locator("#dialog")).not_to_be_visible()
        expect(page.locator("#dialog > *")).to_have_count(0)
        self.click(page, "tool:java")
        self.click(page, "startTool:java")
        expect(page.locator("#password")).to_have_attribute("error", re.compile("."))
        self.assertEqual(self.calls(page, "start"), [])

    def test_closed_dialogs_keep_nothing(self):
        for finish in ("dismiss", "startTool:node"):
            with self.subTest(finish):
                page = self.open()
                self.click(page, "details")
                self.click(page, "tool:node")
                self.fill(page, password="right")
                page.evaluate("job => { window.replies.job = job }", job(kind="tool", name="outpost", steps=["node", "check"]))
                self.click(page, finish)
                expect(page.locator("#dialog")).not_to_be_visible()
                expect(page.locator("#dialog > *")).to_have_count(0)

    def test_results_are_not_lost(self):
        """等待結果時不能回首頁"""
        def backup(page):
            self.fill(page, encrypt="a", again="a")
            self.click(page, "startBackup")

        def restore(page):
            page.locator("curio-tabs").get_by_text("還原").click()
            self.fill(page, archive="D:\\x.age", decrypt="secret")
            self.click(page, "preview")
            page.wait_for_selector(".changes")
            self.click(page, "restore")

        def clean(page):
            self.click(page, "askClean")
            self.click(page, "goClean")

        for view, command, run, reply, text in (
            ("backup", "backup", backup, ["~/note"], "~/note"), ("backup", "restore", restore, REPLIES["restore"], "還原完成"),
            ("docker", "docker_clean", clean, {"removed": 1, "failed": 2, "freed": GB}, "2 項沒有刪除"),
        ):
            with self.subTest(command):
                page = self.open(**{command: {"wait": True}})
                self.click(page, view)
                page.wait_for_selector("footer")
                run(page)
                page.wait_for_function("window.waiting?.length")
                title = self.title(page)
                page.locator('.heading [data-action="home"] button').click()
                expect(page.locator("#message")).to_contain_text("完成後會顯示結果")
                self.assertEqual(self.title(page), title)
                self.answer(page, 0, reply)
                expect(page.locator("main")).to_contain_text(text)
                page.locator('.heading [data-action="home"] button').click()
                expect(page.locator("h1")).to_have_text("開發環境")

    def test_errors_are_shown_after_returning_from_the_logs(self):
        def leave_and_answer(page, index, fault, aside):
            self.click(page, aside)
            page.wait_for_selector('[data-action="return"]')
            self.answer(page, index, fault, "reject")
            page.evaluate("document.querySelector('#message').textContent = ''")
            self.click(page, "return")

        page = self.open(backup={"wait": True})
        self.click(page, "backup")
        self.fill(page, encrypt="a", again="a")
        self.click(page, "startBackup")
        leave_and_answer(page, 0, {"code": "exists", "detail": ""}, "logs")
        expect(page.locator("#destination")).to_have_attribute("error", re.compile("已經存在"))
        self.click(page, "startBackup")
        leave_and_answer(page, 1, {"code": "failed", "detail": "加密失敗"}, "settings")
        expect(page.locator("#message")).to_contain_text("加密失敗")

        page = self.open(restore={"fault": {"code": "changed", "detail": ""}})
        self.click(page, "backup")
        page.locator("curio-tabs").get_by_text("還原").click()
        self.fill(page, archive="D:\\x.age", decrypt="secret")
        self.click(page, "preview")
        page.wait_for_selector(".changes")
        page.evaluate("window.replies.preview = { wait: true }")
        self.click(page, "restore")
        leave_and_answer(page, 0, {"code": "file", "detail": ""}, "settings")
        expect(page.locator("#archive")).to_have_attribute("error", re.compile("無法讀取"))

        page.evaluate("window.replies.preview = { id: 'plan-1', new: ['a'], replace: [], skip: [] }")
        self.click(page, "preview")
        page.wait_for_selector(".changes")
        page.evaluate("window.replies.restore = { wait: true }")
        self.click(page, "restore")
        leave_and_answer(page, 1, {"code": "changed", "detail": ""}, "logs")
        expect(page.locator("#message")).to_contain_text("重新確認")
        expect(page.locator(".changes")).to_be_visible()

    def test_second_preview_locks_the_form_even_when_it_starts_elsewhere(self):
        for aside in ("logs", "settings"):
            with self.subTest(aside):
                page = self.open()
                self.click(page, "backup")
                page.locator("curio-tabs").get_by_text("還原").click()
                self.fill(page, archive="D:\\a.age", decrypt="secret")
                self.click(page, "preview")
                page.wait_for_selector(".changes")
                page.evaluate("window.replies.restore = window.replies.preview = { wait: true }")
                self.click(page, "restore")
                self.click(page, aside)
                page.wait_for_selector('[data-action="return"]')
                self.answer(page, 0, {"code": "changed", "detail": ""}, "reject")
                page.wait_for_function("window.waiting.length === 2")
                # 日誌與設定本身仍然可以操作
                self.assertFalse(page.evaluate("[...document.querySelectorAll('.scroller, curio-tabs')].some(e => e.inert)"))
                self.click(page, "return")
                page.wait_for_selector("#archive")
                self.assertTrue(self.inert(page))
                self.assertTrue(page.locator("curio-tabs").evaluate("e => e.inert"))
                self.answer(page, 1, {"id": "plan-2", "new": ["b"], "replace": [], "skip": []})
                page.wait_for_selector(".changes")
                self.assertFalse(self.inert(page))
                self.click(page, "restore")
                self.answer(page, 2, REPLIES["restore"])
                expect(page.locator("main")).to_contain_text("還原完成")
                self.assertEqual(self.calls(page, "restore")[-1], {"name": "outpost", "source": "D:\\a.age", "password": "secret", "plan": "plan-2"})

    def test_long_result_can_be_read_from_the_top(self):
        page = self.open(size=(800, 600), backup=[f"~/missing-{i}" for i in range(60)])
        self.click(page, "backup")
        self.fill(page, encrypt="a", again="a")
        self.click(page, "startBackup")
        page.wait_for_selector(".empty code")
        top, bottom = page.evaluate("""() => { const box = document.querySelector('.empty'), all = [...box.children], r = box.getBoundingClientRect();
          box.scrollTop = 0; const top = all[0].getBoundingClientRect().top - r.top;
          box.scrollTop = box.scrollHeight; return [top, r.bottom - all.at(-1).getBoundingClientRect().bottom] }""")
        self.assertGreaterEqual(top, 0)
        self.assertGreaterEqual(bottom, 0)

    def test_blank_passwords_are_treated_the_same_everywhere(self):
        page = self.open()
        self.click(page, "backup")
        self.fill(page, encrypt="   ", again="   ")
        self.click(page, "startBackup")
        expect(page.locator("main")).to_contain_text("已建立加密備份")
        self.click(page, "home")
        self.click(page, "backup")
        page.locator("curio-tabs").get_by_text("還原").click()
        self.fill(page, archive="D:\\x.age", decrypt="   ")
        self.click(page, "preview")
        page.wait_for_selector(".changes")
        self.assertEqual(self.calls(page, "preview")[0]["password"], "   ")

    def test_backup_reports_what_was_left_out_and_where_it_went(self):
        page = self.open(backup={"wait": True})
        self.click(page, "backup")
        self.fill(page, encrypt="a", again="a", destination="D:\\real.age")
        self.click(page, "startBackup")
        page.wait_for_function("window.waiting?.length")
        self.assertTrue(self.inert(page))
        # 離開再回來，仍然不能修改
        self.click(page, "logs")
        self.click(page, "return")
        self.assertTrue(self.inert(page))
        self.answer(page, 0, ["~/note", "~/<b>"])
        expect(page.locator("main")).to_contain_text("D:\\real.age")
        expect(page.locator("main")).to_contain_text("沒有備份")
        expect(page.locator(".empty code").last).to_have_text("~/note~/<b>")
        self.assertEqual(self.calls(page, "backup")[0]["target"], "D:\\real.age")

    def test_exclude_names_may_contain_commas(self):
        details = {**STATUS, "backup": {"include": ["~/scripts"], "exclude": ["a,b", "c、d"]}}
        page = self.open(details=details)
        self.click(page, "backup")
        page.locator("summary").click()
        page.locator("#exclude input").fill("e,f")
        page.keyboard.press("Enter")
        self.fill(page, encrypt="a", again="a")
        self.click(page, "startBackup")
        page.wait_for_function("window.calls.some(c => c[0] === 'backup')")
        options = self.calls(page, "backup")[0]["options"]
        self.assertEqual([v for k, v in zip(options, options[1:]) if k == "--exclude"], ["", "a,b", "c、d", "e", "f"])

    def test_backup_to_existing_file(self):
        page = self.open(backup={"fault": {"code": "exists", "detail": ""}})
        self.click(page, "backup")
        self.fill(page, encrypt="a", again="a")
        self.click(page, "startBackup")
        expect(page.locator("#destination")).to_have_attribute("error", re.compile("."))

    def open_whole(self, **replies):
        page = self.open(export_all={"wait": True}, **replies)
        self.click(page, "backup")
        page.get_by_role("tab", name="搬移").click()
        return page

    def test_whole_environment_is_exported(self):
        page = self.open_whole()
        expect(page.locator(".scroller")).to_contain_text("沒有加密")
        expect(page.locator("footer")).to_contain_text("會停止這個環境")
        expect(page.locator("#whole input")).to_have_value(re.compile(r"outpost-.*-whole\.tar\.gz$"))
        self.fill(page, whole="E:\\move.tar.gz")
        self.click(page, "exportAll")
        page.wait_for_function("window.waiting?.length")
        page.evaluate("size => window.send('exported', { bytes: size, total: null })", 3 * GB)
        expect(page.locator("#exported")).to_contain_text("3 GB")
        # 等待時可以看日誌，但不能回首頁；返回後仍看得到結果
        self.click(page, "home")
        expect(page.locator("h1")).to_have_text("備份與還原")
        self.click(page, "logs")
        self.answer(page, 0, None)
        self.click(page, "return")
        expect(page.locator("main")).to_contain_text("E:\\move.tar.gz")
        expect(page.locator("main")).to_contain_text("已匯出整個環境")
        self.assertEqual(self.calls(page, "export_all"), [{"name": "outpost", "guid": "{outpost}", "target": "E:\\move.tar.gz"}])

    def test_whole_environment_is_not_exported_over_a_file(self):
        for aside in (False, True):
            with self.subTest(aside=aside):
                page = self.open_whole()
                self.fill(page, whole="E:\\move.tar.gz")
                self.click(page, "exportAll")
                if aside:
                    self.click(page, "logs")
                self.answer(page, 0, {"code": "exists", "detail": ""}, "reject")
                if aside:
                    self.click(page, "return")
                expect(page.locator("#whole")).to_have_attribute("error", re.compile("已經存在"))
                expect(page.locator("#whole input")).to_have_value("E:\\move.tar.gz")

    def test_environment_is_created_from_a_file(self):
        page = self.open()
        self.click(page, "create")
        self.click(page, "move")
        self.click(page, "startMove")
        expect(page.locator("#archive")).to_have_attribute("error", re.compile("."))
        self.fill(page, archive=" E:\\move.tar.gz ", name="Outpost")
        self.click(page, "startMove")
        expect(page.locator("#name")).to_have_attribute("error", re.compile("已有這個名稱"))
        self.fill(page, name="dev", location="D:\\dev")
        moving = job(kind="move", steps=["setup", "check"])
        page.evaluate("job => { window.replies.job = job }", moving)
        self.click(page, "startMove")
        page.wait_for_selector(".timeline")
        self.assertEqual(self.calls(page, "start"), [{"request": {
            "kind": "move", "name": "dev", "plan": {"archive": "E:\\move.tar.gz", "location": "D:\\dev"}, "password": ""}}])
        expect(page.locator("h1")).to_have_text("安裝進度")
        expect(page.locator("#headline")).to_contain_text("正在從搬移檔建立環境")
        self.click(page, "askStop")
        expect(page.locator("#dialog")).to_contain_text("搬移檔會保留")
        self.click(page, "dismiss")
        page.evaluate("job => window.send('job', job)", {**moving, "index": 1, "state": "failed", "error": "foreign:", "finished": 1})
        expect(page.locator("#headline")).to_contain_text("沒有 outpost")
        expect(page.locator("#jobActions")).not_to_contain_text("重試")
        page.evaluate("job => window.send('job', job)", {**moving, "index": 1, "state": "done", "warnings": ["moved", "links"], "finished": 1})
        expect(page.locator("#headline")).to_contain_text("安裝完成")
        expect(page.locator("#headline code")).to_contain_text("outpost update --only shell")
        expect(page.locator("#headline")).to_contain_text("有工具沒有裝完整")

    def test_unfinished_move_needs_no_password(self):
        partial = {"kind": "move", "step": "setup", "log": "1-move-dev.log", "plan": {"account": "", "archive": "E:\\move.tar.gz"}, "restored": False}
        page = self.open(overview={"wsl": "ok", "names": ["dev"], "environments": [environment("dev", partial=partial)]})
        expect(page.locator('[data-action="resume"]')).to_be_visible()
        expect(page.locator("main curio-field")).to_have_count(0)
        self.click(page, "resume")
        page.wait_for_function("window.calls.some(c => c[0] === 'resume')")
        self.assertEqual(self.calls(page, "resume"), [{"name": "dev", "password": "", "archivePassword": "", "account": ""}])

    def test_restore_previews_before_writing(self):
        page = self.open()
        self.click(page, "backup")
        page.locator("curio-tabs").get_by_text("還原").click()
        self.fill(page, archive="D:\\x.age", decrypt="secret")
        self.click(page, "preview")
        expect(page.locator(".changes")).to_contain_text("~/scripts/b")
        self.assertEqual(self.calls(page, "restore"), [])
        self.click(page, "restore")
        expect(page.locator("main")).to_contain_text("還原完成")
        self.assertEqual(self.calls(page, "restore"), [{"name": "outpost", "source": "D:\\x.age", "password": "secret", "plan": "plan-1"}])
        expect(page.locator("main")).to_contain_text("~/.local/state/outpost/replaced-x")

    def test_restore_tabs_wait_for_the_preview(self):
        page = self.open(preview={"wait": True})
        self.click(page, "backup")
        page.locator("curio-tabs").get_by_text("還原").click()
        self.fill(page, archive="D:\\x.age", decrypt="secret")
        self.click(page, "preview")
        page.wait_for_function("window.waiting?.length")
        self.assertTrue(page.locator("curio-tabs").evaluate("e => e.inert"))
        self.answer(page, 0, REPLIES["preview"])
        self.click(page, "restore")
        expect(page.locator("main")).to_contain_text("還原完成")
        self.assertEqual(self.calls(page, "restore")[0]["password"], "secret")

    def test_outdated_changes_cannot_be_confirmed(self):
        for reply, message in (({"id": "plan-2", "new": [], "replace": [], "skip": []}, "都相同"), ({"fault": {"code": "failed", "detail": "x"}}, "沒有完成"),
                               ({"fault": {"code": "file", "detail": ""}}, "")):
            with self.subTest(reply):
                page = self.open(restore={"fault": {"code": "changed", "detail": ""}})
                self.click(page, "backup")
                page.locator("curio-tabs").get_by_text("還原").click()
                self.fill(page, archive="D:\\x.age", decrypt="secret")
                self.click(page, "preview")
                page.wait_for_selector(".changes")
                page.evaluate("reply => { window.replies.preview = reply }", reply)
                self.click(page, "restore")
                page.wait_for_selector("#decrypt")
                expect(page.locator("#message")).to_contain_text(message)
                expect(page.locator(".changes")).to_have_count(0)
                self.assertEqual(page.locator("#decrypt input").input_value(), "secret")

    def test_restore_asks_again_when_files_changed(self):
        page = self.open(restore={"fault": {"code": "changed", "detail": ""}})
        self.click(page, "backup")
        page.locator("curio-tabs").get_by_text("還原").click()
        self.fill(page, archive="D:\\x.age", decrypt="secret")
        self.click(page, "preview")
        page.wait_for_selector(".changes")
        page.evaluate("window.replies.preview = { id: 'plan-2', new: [], replace: ['scripts/a'], skip: [] }")
        self.click(page, "restore")
        expect(page.locator("#message")).to_contain_text("重新確認")
        expect(page.locator(".changes .replace")).to_contain_text("~/scripts/a")
        expect(page.locator("h1")).to_have_text("備份與還原")

    def test_compact(self):
        page = self.open()
        self.click(page, "compact")
        expect(page.locator("main")).to_contain_text("3 GB")
        self.click(page, "goCompact")
        expect(page.locator("h1")).to_have_text("開發環境")
        self.assertEqual(self.calls(page, "compact"), [{"name": "outpost", "sparse": False}])

    def test_sparse_disk_does_not_claim_to_stop_the_environment(self):
        page = self.open(disk={"size": 12 * GB, "used": 9 * GB, "sparse": True}, compact={"wait": True})
        self.click(page, "compact")
        expect(page.locator("main")).to_contain_text("執行中的程式不受影響")
        expect(page.locator('[data-action="goCompact"]')).to_have_attribute("label", "釋放空間")
        command = "wsl --terminate outpost; wsl --manage outpost --set-sparse false"
        self.click(page, "copyCommand")
        expect(page.locator(".warn code")).to_have_text(command)
        # 關閉時已釋放的空間會重新占用
        expect(page.locator("main .warn")).to_contain_text(re.compile(r"占滿 12\sGB，請確認磁碟空間足夠"))
        self.assertEqual(page.evaluate("navigator.clipboard.readText()"), command)
        self.click(page, "goCompact")
        expect(page.locator("main")).to_contain_text("正在釋放空間")
        self.answer(page, 0, None)
        expect(page.locator("#message")).to_have_text("已釋放空間")
        self.assertEqual(self.calls(page, "compact"), [{"name": "outpost", "sparse": True}])

    def test_compact_explains_how_to_recover(self):
        page = self.open(compact={"fault": {"code": "readonly", "detail": ""}})
        self.click(page, "compact")
        self.click(page, "goCompact")
        expect(page.locator("#dialog")).to_contain_text("wsl --shutdown")
        # 下方的訊息在對話框後面，所以結果也顯示在按鈕上；指令裡的冒號也要完整
        page.locator("#dialog code").evaluate("e => { e.textContent = 'wsl --shutdown: a:b' }")
        button = page.locator('#dialog [data-action="copyCommand"]')
        page.clock.install()
        self.click(page, "copyCommand")
        expect(button).to_have_attribute("label", "已複製指令。")
        self.assertEqual(page.evaluate("navigator.clipboard.readText()"), "wsl --shutdown: a:b")
        # 再按一次時重新計時
        page.clock.run_for(4000)
        button.evaluate("e => { e.title = '' }")
        self.click(page, "copyCommand")
        expect(button).to_have_attribute("title", "已複製指令。")
        page.clock.run_for(2000)
        expect(button).to_have_attribute("label", "已複製指令。")
        page.clock.run_for(4000)
        expect(button).to_have_attribute("label", "複製")
        self.click(page, "dismiss")
        expect(page.locator("h1")).to_have_text("開發環境")

    def test_docker_summary_wraps_only_before_the_size(self):
        # 說明文字每一行的內容
        lines = """notes => notes.map(note => { const text = note.lastChild, rows = []; let bottom = 0;
          for (let i = 0; i < text.length; i++) { const range = document.createRange(); range.setStart(text, i); range.setEnd(text, i + 1);
            const box = range.getBoundingClientRect(); if (box.top >= bottom - 2) { rows.push(''); bottom = box.bottom } rows[rows.length - 1] += text.data[i] }
          return rows.map(row => row.replaceAll('\\u00a0', ' ').trim()) })"""
        items = [{"key": f"volume:{n}", "kind": "volume", "name": str(n), "created": "", "size": GB * 1.1} for n in range(134)]
        for locale, first in (("zh-TW", "已選 134／134 項，"), ("en-US", "134 of 134 selected ·")):
            with self.subTest(locale):
                page = self.open(locale, (800, 600), docker_list={"server": None, "items": [*items, *REPLIES["docker_list"]["items"][-2:]]})
                self.click(page, "docker")
                self.click(page, "dockerKind:volume")
                page.locator("#pickAll").check()
                notes = page.locator(".rail .nav .note").evaluate_all(lines)
                self.assertEqual([len(row) for row in notes], [1, 1, 1, 2], notes)
                self.assertEqual(notes[3], [first, "147.4 GB"])

    def test_docker_cleans_selected_items_after_confirmation(self):
        page = self.open()
        self.click(page, "docker")
        # 刪除後不影響使用的類別先勾好，其他的不勾
        expect(page.locator("#picked")).to_contain_text("3 項")
        expect(page.locator("#pickAll")).to_be_checked()
        page.locator(".picks li input").first.uncheck()
        self.assertTrue(page.evaluate("document.querySelector('#pickAll').indeterminate"))
        self.click(page, "dockerKind:volume")
        expect(page.locator(".picks .warn")).to_contain_text("無法復原")
        expect(page.locator(".picks li input:checked")).to_have_count(0)
        page.locator("#pickAll").check()
        expect(page.locator("#picked")).to_contain_text("41 項")
        page.locator("#pickAll").uncheck()
        page.locator(".picks li").nth(1).click()
        # 側欄只算勾選的大小，合計和頁尾一致
        expect(page.locator('[data-action="dockerKind:volume"] .note')).to_have_text("已選 1／39 項，14.5 GB")
        expect(page.locator('[data-action="dockerKind:image"] .note')).to_have_text("2 項，1.5 GB")
        expect(page.locator("#picked")).to_have_text("共選 3 項，約 17.8 GB")
        self.click(page, "askClean")
        expect(page.locator("#dialog")).to_contain_text("匿名 volume：1 項")
        self.assertEqual(page.locator("#dialog .targets li li span").all_inner_texts(), ["75ad406b90f2", f"{2:012x}"])
        expect(page.locator('#dialog [data-action="goClean"]')).to_contain_text("永久刪除 3 項")
        expect(page.locator("#dialog .warn")).to_contain_text("無法復原")
        self.click(page, "dismiss")
        self.assertEqual(self.calls(page, "docker_clean"), [])
        self.click(page, "askClean")
        self.click(page, "goClean")
        expect(page.locator("main")).to_contain_text("釋放約 4 GB")
        expect(page.locator('[data-action="compact"]')).to_be_visible()
        keys = ["cache", f"volume:{2:064x}", "image:sha256:4@sha256:4"]
        self.assertEqual([sorted(c["keys"]) for c in self.calls(page, "docker_clean")], [sorted(keys)])

    def test_docker_needs_a_selection(self):
        page = self.open()
        self.click(page, "docker")
        page.locator("#pickAll").uncheck()
        self.click(page, "dockerKind:cache")
        page.locator(".picks li input").uncheck()
        self.click(page, "askClean")
        expect(page.locator("#message")).to_contain_text("至少選一個")
        expect(page.locator("#dialog")).not_to_be_visible()

    def test_docker_failure_keeps_selection(self):
        page = self.open(docker_clean={"fault": {"code": "failed", "detail": "x"}})
        self.click(page, "docker")
        self.click(page, "askClean")
        self.click(page, "goClean")
        expect(page.locator("#message")).to_contain_text("沒有完成")
        expect(page.locator("#picked")).to_contain_text("3 項")

    def test_docker_explains_partial_result_and_shared_desktop(self):
        logs = [{"id": "3-docker-outpost.log", "kind": "docker", "name": "outpost", "at": 0, "state": "done"}, *REPLIES["list_logs"]]
        page = self.open(docker_list={**REPLIES["docker_list"], "server": "Docker Desktop"}, docker_clean={"removed": 2, "failed": 1, "freed": GB}, list_logs=logs)
        self.click(page, "docker")
        expect(page.locator(".rail p.note")).to_contain_text("其他 WSL")
        self.click(page, "askClean")
        expect(page.locator("#dialog")).to_contain_text("其他 WSL")
        expect(page.locator('#dialog [data-action="goClean"]')).to_have_attribute("label", "清理")
        self.click(page, "goClean")
        expect(page.locator("main")).to_contain_text("有 1 項沒有刪除")
        expect(page.locator("main")).to_contain_text("由 Docker Desktop 管理")
        expect(page.locator('main [data-action="compact"]')).to_have_count(0)
        self.click(page, "cleanLog")
        expect(page.locator(".logView h2")).to_have_text("清理 outpost 的 Docker")

    def test_docker_unavailable_or_empty(self):
        for reply, text, action in (({"reason": "missing", "detail": "x", "items": []}, "沒有 Docker", "details"),
                                    ({"reason": "offline", "detail": "Cannot connect", "items": []}, "Cannot connect", "docker"),
                                    ({"server": "x", "items": []}, "沒有可以清理", "home")):
            with self.subTest(text):
                page = self.open(docker_list=reply)
                self.click(page, "docker")
                expect(page.locator("main")).to_contain_text(text)
                expect(page.locator(f'main .empty [data-action="{action}"]')).to_be_visible()

    def test_slow_requests_do_not_block_other_buttons(self):
        page = self.open(latest={"hang": True})
        self.click(page, "details")
        page.wait_for_selector(".toolRow")
        page.evaluate("window.replies.overview = { hang: true }")
        self.click(page, "home")
        self.click(page, "backup")
        page.wait_for_selector("#encrypt")
        page.evaluate("window.replies.details = { hang: true }")
        self.click(page, "home")
        self.click(page, "details")
        self.click(page, "home")
        expect(page.locator("h1")).to_have_text("開發環境")

    def test_failed_query_returns_home_with_reason(self):
        page = self.open(details={"fault": {"code": "query", "detail": "no python"}})
        self.click(page, "details")
        expect(page.locator("#message")).to_contain_text("no python")
        expect(page.locator("h1")).to_have_text("開發環境")

    def test_logs_filter_copy_and_return(self):
        page = self.open()
        self.create(page)
        self.click(page, "logs")
        expect(page.locator(".logRail curio-button")).to_have_count(3)
        page.locator("curio-segment").get_by_text("有問題").click()
        expect(page.locator(".logRail curio-button")).to_have_count(1)
        expect(page.locator("curio-terminal .pin")).to_contain_text("timed out")
        self.click(page, "copyLog")
        expect(page.locator("#message")).to_have_text("已複製紀錄。")
        self.click(page, "return")
        self.assertEqual(page.locator("#password input").input_value(), "right")

    def test_logs_and_settings_open_from_any_page(self):
        page = self.open()
        self.click(page, "details")
        self.click(page, "settings")
        expect(page.locator('.heading [data-action="settings"]')).to_have_count(0)
        self.click(page, "logs")
        expect(page.locator('.heading [data-action="logs"]')).to_have_count(0)
        self.click(page, "return")
        expect(page.locator("h1")).to_have_text("環境詳細資料")

    def test_languages_keep_their_own_names(self):
        page = self.open()
        self.click(page, "settings")
        options = page.locator("[data-key=lang] [role=radio]")
        expect(options).to_have_text(["跟隨系統", "繁體中文", "English"])
        options.nth(2).click()
        expect(page.locator("h1")).to_have_text("Settings")
        expect(options).to_have_text(["System", "繁體中文", "English"])
        options.nth(1).click()
        expect(page.locator("h1")).to_have_text("設定")

    def test_settings_are_remembered(self):
        page = self.open()
        self.click(page, "settings")
        page.locator("[data-key=lang]").get_by_text("English").click()
        page.locator("[data-key=theme]").get_by_text("Dark").click()
        self.assertEqual(self.title(page), "Settings")
        page.reload()
        expect(page.locator("h1")).to_have_text("Environments")
        self.assertEqual(page.evaluate("document.documentElement.style.getPropertyValue('--curio-scheme')"), "dark")

    def config(self, page, existing=None, use="ide", keep=False, mirrored=False, lowest=False, **setup):
        """不經過畫面，直接計算建議的設定檔。"""
        setup = {**REPLIES["wsl_setup"], "existing": existing, **setup}
        answers = {"use": use, "keep": keep, "mirrored": mirrored, "lowest": lowest}
        return page.evaluate("async ([setup, answers]) => (await import('/js/wslconfig.js')).build(setup, answers)", [setup, answers])

    def settings(self, built):
        return [line["text"] for line in built["lines"] if line["kind"] in ("setting", "kept")]

    def open_config(self, locale="zh-TW", **setup):
        page = self.open(locale, wsl_setup={**REPLIES["wsl_setup"], **setup})
        self.click(page, "settings")
        self.click(page, "wslconfig")
        page.wait_for_selector(".asks")
        return page

    def test_config_follows_the_computer(self):
        page = self.open()
        cases = [
            (32, 10, "light", ["memory=24GB"]), (32, 10, "ide", ["memory=20GB"]), (32, 10, "heavy", ["processors=8"]),
            # 不超過一半時沿用預設值，最多使用四分之三
            (16, 8, "light", []), (24, 8, "light", ["memory=16GB"]), (8, 8, "light", []), (128, 32, "light", ["memory=96GB"]),
            (64, 32, "heavy", ["memory=48GB", "processors=30"]), (32, 4, "heavy", []),
        ]
        for memory, processors, use, expected in cases:
            with self.subTest(memory=memory, use=use):
                built = self.config(page, use=use, memory=memory, processors=processors)
                self.assertEqual(self.settings(built), expected)
                self.assertEqual(built["text"] == "", not expected)
        self.assertEqual(self.config(page, keep=True, mirrored=True, lowest=True)["text"], """[wsl2]
# 記憶體上限。這台電腦可用 32 GB，留 12 GB 給 Windows
memory=20GB
# 讓 WSL 能用 127.0.0.1 連到 Windows 的程式
networkingMode=mirrored

[general]
# 關掉終端機後，Docker 等背景服務繼續執行
instanceIdleTimeout=-1

[experimental]
# 閒置時分批清掉快取，把記憶體還給 Windows
autoMemoryReclaim=gradual
""")

    def test_config_leaves_out_what_the_versions_do_not_support(self):
        page = self.open()
        both = ["networkingMode=mirrored", "instanceIdleTimeout=-1"]
        for setup, expected in (({"wsl": [2, 5, 3], "windows": 22000}, []), ({"wsl": [2, 5, 4], "windows": 22621}, both), ({"wsl": [3, 0, 0]}, both),
                                ({"wsl": None, "installed": False}, both), ({"wsl": None}, both[:1])):
            with self.subTest(**setup):
                self.assertEqual(self.settings(self.config(page, keep=True, mirrored=True, memory=16, **setup)), expected)
        # 不能使用的選項沒有辦法選，現有的值也不動
        existing = "[wsl2]\nnetworkingMode=mirrored\n[general]\ninstanceIdleTimeout=-1"
        self.assertEqual(self.config(page, existing, memory=16, wsl=None, windows=0)["text"], existing)

    def test_config_changes_only_its_own_settings(self):
        page = self.open()
        existing = r"""# 公司電腦
[WSL2] # 共用
# 舊的上限
Memory = 24GB # 之前的
memory=8GB

# 換過磁碟
swapFile = "D:\\wsl #1\\swap.vhdx" # 放 D 槽
kernelCommandLine=a \
  b=1
這行看不懂
# networkingMode=nat

[custom]
networkingMode=none
[experimental]
networkingMode=mirrored
ignoredPorts=3000,3001
"""
        expected = existing.replace("Memory = 24GB # 之前的", "# 記憶體上限。這台電腦可用 32 GB，留 12 GB 給 Windows\nMemory=20GB # 之前的")
        for ending in ("\n", "\r\n"):
            with self.subTest(ending=ending):
                built = self.config(page, existing.replace("\n", ending), mirrored=True)
                self.assertEqual(built["text"], expected)
                self.assertEqual(built["changes"], [{"name": "Memory", "from": "24GB", "to": "20GB"}])
                built = self.config(page, existing.replace("\n", ending))
                self.assertEqual(built["text"], expected.replace("[experimental]\nnetworkingMode=mirrored\n", "[experimental]\n"))
                self.assertEqual(built["changes"][1:], [{"name": "networkingMode", "from": "mirrored", "to": None}])

    def test_config_leaves_a_matching_file_alone(self):
        page = self.open()
        for memory, existing in ((32, "[wsl2]\n# 每週執行大型建置\nmemory=20GB # 先確認其他服務"), (32, "[wsl2]\nmemory=21474836480"),
                                 (16, "[wsl2]\n# 保留這段說明\n?看不懂的內容"), (16, (DIST.parent.parent / "windows/wslconfig.example").read_text(encoding="utf-8").strip())):
            with self.subTest(existing[:40]):
                built = self.config(page, existing, memory=memory)
                self.assertEqual((built["text"], built["same"], built["changes"]), (existing, True, []))

    def test_config_is_read_the_way_wsl_reads_it(self):
        page = self.open()
        firewall = lambda text: [risk["name"] for risk in self.config(page, text, memory=16)["risks"]] == ["firewall"]
        cases = [
            # 先出現的生效，[experimental] 與 [wsl2] 的同名設定是同一項
            ("[experimental]\nfirewall=true\n[wsl2]\nfirewall=false", False), ("[experimental]\nfirewall=0\n[wsl2]\nfirewall=true", True),
            ("[custom]\nfirewall=true\n[wsl2]\nfirewall=FALSE", True), ("firewall=false", False),
            # 有語法錯誤的一行不算
            ('[wsl2]\nfirewall="true\nfirewall=false', True), ("[wsl2]\nfirewall=\\false\nfirewall=false", True), ("[wsl2]\n[wsl-2]\nfirewall=false", False),
            ("[wsl2]\n[wsl2-x]\nfirewall=false", True), ("[wsl2] # a\u2028b\nfirewall=false", True),
            # 引號內的井字號不是註釋，反斜線接續到下一行
            ('[wsl2]\nkernelCommandLine="a\\\n#b\\\nfirewall=false"', False), ("[wsl2]\nkernelCommandLine=a \\\nfirewall=false", False),
            ("[wsl2]\nkernelCommandLine=a \\ \nfirewall=false", True), ('[wsl2]\nfirewall = "false" # x', True), ("[wsl2]\nfirewall=fal\\\nse", True),
            ("# firewall=false", False),
        ]
        for text, expected in cases:
            with self.subTest(text):
                self.assertEqual(firewall(text), expected)

    def test_config_reads_numbers_the_way_wsl_reads_them(self):
        page = self.open()
        for value, use, processors, expected in (("010", "heavy", 12, "010"), ("0xC", "heavy", 12, "10"), ("12", "heavy", 12, "10"), ("4", "heavy", 12, "4"),
                                                 ("many", "heavy", 12, "10"), ("4", "ide", 12, "4"), ('" +4"', "heavy", 12, '" +4"'), ("99999999999", "heavy", 12, "10")):
            with self.subTest(processors=value, use=use):
                built = self.config(page, f"[wsl2]\nprocessors={value}", use=use, memory=16, processors=processors)
                self.assertEqual(self.settings(built), [f"processors={expected}"])
        for value in ("+20GB", '" 20GB"', "20480M", "21474836480"):
            self.assertEqual(self.config(page, f"[wsl2]\nmemory={value}")["changes"], [])
        # 單位要大寫，小寫的 WSL 不採用
        self.assertEqual(self.config(page, "[wsl2]\nmemory=20gb")["changes"], [{"name": "memory", "from": "20gb", "to": "20GB"}])

    def test_config_stays_the_same_when_it_is_opened_again(self):
        page = self.open()
        found = page.evaluate(r"""async () => {
          const { answersFrom, build } = await import('/js/wslconfig.js');
          const { setLanguage } = await import('/js/i18n.js');
          const files = [null, '[wsl2]\nswap=0', '# x\n[wsl2]\n# y\nprocessors=4', '[wsl2]\nmemory=9GB\nmemory=8GB\nprocessors=99\nfirewall=false',
            '[experimental]\nnetworkingMode=nat\nautoMemoryReclaim=disabled\n[wsl2]\nnetworkingMode=mirrored', '[general]\ninstanceIdleTimeout=60000'];
          const wrong = [];
          let total = 0;
          for (const memory of [8, 15, 16, 24, 28, 32, 40, 64, 128]) for (const processors of [2, 4, 6, 10, 32]) for (const existing of files)
          for (const use of ['light', 'ide', 'heavy']) for (let bits = 0; bits < 8; bits++) for (const recent of [true, false]) {
            const setup = { memory, processors, windows: recent ? 26200 : 19045, installed: true, wsl: recent ? [3, 0, 5] : [2, 4, 4], existing, target: '' };
            const answers = { use, keep: !!(bits & 1), mirrored: !!(bits & 2), lowest: !!(bits & 4) };
            setLanguage('zh');
            const first = build(setup, answers);
            if (!first.text) continue;
            total++;
            const again = { ...setup, existing: first.text };
            const second = build(again, answersFrom(again));
            setLanguage('en');
            const english = build(again, answers);
            // 換語言時只更新這一頁寫的說明，不會多出一份
            if (!second.same || english.changes.length || english.lines.length !== first.lines.length) wrong.push([setup, answers, first.text, second.text]);
          }
          return { total, wrong: wrong.slice(0, 3) };
        }""")
        self.assertGreater(found["total"], 5000)
        self.assertEqual(found["wrong"], [])

    def test_config_can_be_undone(self):
        page = self.open()
        for existing in ("[wsl2]\nswap=0\n", "[wsl2]\nswap=0", "# x\n\n[wsl2] # y\n\n[custom]\na=1\n", "[experimental]\nsparseVhd=false\n\n[wsl2]\n# z\n"):
            with self.subTest(existing):
                full = self.config(page, existing, use="heavy", keep=True, mirrored=True, lowest=True)
                self.assertEqual(self.config(page, full["text"], memory=16)["text"], existing)

    def test_config_keeps_the_comment_of_a_removed_setting(self):
        page = self.open()
        built = self.config(page, "[wsl2]\nmemory=8GB # 調整前請先確認\n", memory=16)
        self.assertEqual(built["text"], "[wsl2]\n# 調整前請先確認\n")

    def test_config_with_only_comments_left_stays_the_same(self):
        page = self.open()
        text = self.config(page, "# 個人備註\n[wsl2]\nmemory=20GB\n", use="heavy", processors=4)["text"]
        self.assertEqual(text, "# 個人備註\n")
        again = page.evaluate("async setup => { const { answersFrom, build } = await import('/js/wslconfig.js'); return build(setup, answersFrom(setup)) }",
                              {**REPLIES["wsl_setup"], "processors": 4, "existing": text})
        self.assertTrue(again["same"])

    def test_config_does_not_revive_a_broken_last_line(self):
        page = self.open()
        for ending in ("\\ \n", "\\"):
            with self.subTest(ending):
                built = self.config(page, "[wsl2]\nfirewall=false" + ending, memory=16, keep=True)
                self.assertTrue(built["text"].startswith("[wsl2]\nfirewall=false\\ \n"), built["text"])
                self.assertEqual(built["risks"], [])
        # 接續到檔案最後的空行，仍然有效
        self.assertEqual(self.settings(self.config(page, "[wsl2]\nprocessors=4\\\n", memory=16, use="heavy")), ["processors=4\\\n"])

    def test_config_shows_the_setting_that_takes_over(self):
        page = self.open()
        built = self.config(page, "[experimental]\nnetworkingMode=mirrored\n[wsl2]\nnetworkingMode=none\n", memory=16)
        self.assertEqual(built["text"], "[wsl2]\nnetworkingMode=none\n")
        self.assertEqual(built["changes"], [{"name": "networkingMode", "from": "mirrored", "to": "none"}])

    def test_config_respects_values_chosen_by_the_user(self):
        page = self.open()
        existing = "[wsl2]\nprocessors=6\nnetworkingMode=none\n[general]\ninstanceIdleTimeout=60000\n[experimental]\nautoMemoryReclaim=dropCache"
        for use, setup, cpu in (("ide", {}, "processors=6"), ("heavy", {}, "processors=6"), ("heavy", {"processors": 6}, "processors=4")):
            with self.subTest(use=use, **setup):
                found = self.settings(self.config(page, existing, use=use, **setup))
                self.assertEqual([s for s in found if not s.startswith("memory")], [cpu, "networkingMode=none", "instanceIdleTimeout=60000", "autoMemoryReclaim=dropCache"])
        found = self.settings(self.config(page, existing, keep=True, mirrored=True, lowest=True))
        self.assertEqual(found, ["memory=20GB", "processors=6", "networkingMode=mirrored", "instanceIdleTimeout=-1", "autoMemoryReclaim=gradual"])

    def test_config_warns_about_risky_settings_that_have_an_effect(self):
        page = self.open()
        cases = [
            ("[wsl2]\nfirewall=true\nfirewall=false", {}, []),
            # 使用鏡像網路時，WSL 一律啟用防火牆
            ("[wsl2]\nfirewall=false", {"mirrored": True}, []),
            ("[experimental]\nautoMemoryReclaim=Disabled\nsparseVhd=true", {}, ["autoMemoryReclaim", "sparseVhd"]),
            ("[experimental]\nautoMemoryReclaim=disabled", {"lowest": True}, []), ("[wsl2]\nsparseVhd=true", {}, []),
        ]
        for existing, answers, expected in cases:
            with self.subTest(existing, **answers):
                self.assertEqual([risk["name"] for risk in self.config(page, existing, **answers)["risks"]], expected)

    def test_config_page_starts_from_the_existing_file(self):
        own = "[wsl2]\nmemory={}\nprocessors={}\nnetworkingMode=Mirrored\n[experimental]\nautoMemoryReclaim=gradual"
        for existing, use, on in ((None, "適中", ["keep"]), ("", "適中", []), (own.format("24GB", 10), "少一點", ["mirrored", "lowest"]),
                                  (own.format("20480MB", 10), "適中", ["mirrored", "lowest"]), (own.format("16GB", 8), "適中", ["mirrored", "lowest"]),
                                  ("[wsl2]\nprocessors=8\n[general]\ninstanceIdleTimeout=-1", "多一點", ["keep"])):
            with self.subTest(existing):
                page = self.open_config(existing=existing)
                expect(page.locator(".use:has(:checked)")).to_contain_text(use)
                self.assertEqual(page.evaluate("[...document.querySelectorAll('[data-switch]:checked')].map(e => e.dataset.switch)"), on)

    def test_config_page_only_offers_choices_that_differ(self):
        def shown(page):
            return [" ".join(text.replace("\u00a0", " ").split()) for text in page.locator(".use").all_inner_texts()]

        self.assertEqual(shown(self.open_config()), [
            "少一點 一般使用 WSL 24 GB Windows 8 GB", "適中 IDE 與瀏覽器 WSL 20 GB Windows 12 GB", "多一點 大型程式或遊戲 WSL 16 GB Windows 16 GB 另留 2 個處理器"])
        # 前兩種的建議相同，預設選的是第二種
        page = self.open_config(memory=64)
        self.assertEqual(shown(page), ["少一點 一般使用、IDE 與瀏覽器 WSL 48 GB Windows 16 GB", "多一點 大型程式或遊戲 WSL 48 GB Windows 16 GB 另留 2 個處理器"])
        expect(page.get_by_role("radio", name="少一點")).to_be_checked()
        # 現有的處理器上限更低，三種都不會改它
        page = self.open_config(memory=16, existing="[wsl2]\nmemory=8GB\nprocessors=4")
        self.assertEqual(shown(page), [])
        expect(page.locator(".asks")).to_contain_text("建議 WSL 最多使用 8 GB，留 8 GB 給 Windows")
        # 存檔後現有的檔案變了，選項跟著更新
        page.evaluate("Object.assign(window.replies, { pick: 'D:\\\\x' }); window.replies.wsl_setup.existing = '[wsl2]\\nprocessors=10'")
        self.click(page, "saveConfig")
        expect(page.locator(".use")).to_have_count(2)

    def test_config_page_updates_and_copies(self):
        page = self.open_config(existing="[wsl2]\nmemory=24GB\nfirewall=false\n")
        expect(page.locator(".changed")).to_have_text("設定和現有的檔案相同")
        expect(page.locator(".risks")).to_contain_text("firewall=false")
        page.get_by_role("radio", name="適中").check()
        expect(page.locator(".changed")).to_have_text("memory 24GB → 20GB")
        self.assertEqual(page.locator("#allocation i").evaluate("e => e.style.width"), "62.5%")
        mirrored = page.get_by_role("switch", name="使用鏡像網路")
        mirrored.focus()
        page.keyboard.press("Space")
        expect(mirrored).to_be_focused()
        expect(page.locator("#dockerNote")).to_contain_text("Docker")
        expect(page.locator(".risks")).to_have_count(0)
        expect(page.locator("#live")).to_contain_text("networkingMode=mirrored")
        self.click(page, "copyConfig")
        expect(page.locator("#message")).to_have_text("已複製設定檔內容。")
        # Windows 的剪貼簿會把換行改成 CRLF
        self.assertEqual(page.evaluate("navigator.clipboard.readText()").replace("\r\n", "\n"),
                         "[wsl2]\n# 記憶體上限。這台電腦可用 32 GB，留 12 GB 給 Windows\nmemory=20GB\n# 讓 WSL 能用 127.0.0.1 連到 Windows 的程式\nnetworkingMode=mirrored\nfirewall=false\n")
        # 關掉之後，提醒重新出現，也會念出來
        mirrored.press("Space")
        expect(page.locator("#live")).to_contain_text("memory 24GB → 20GB")
        expect(page.locator("#live")).to_contain_text("firewall=false Windows 防火牆不會過濾")

    def test_config_is_saved_as_a_new_file(self):
        page = self.open_config()
        page.evaluate("window.replies.pick = { wait: true }")
        self.click(page, "saveConfig")
        page.wait_for_function("window.waiting?.length")
        # 視窗開著時再按一次，不會打開第二個
        self.click(page, "saveConfig")
        self.answer(page, 0, "D:\\new.txt")
        expect(page.locator("#message")).to_have_text("已存到 D:\\new.txt")
        self.assertEqual(self.calls(page, "pick"), [{"what": "save", "default": "C:\\Users\\dev\\.wslconfig"}])
        saved = self.calls(page, "save_config")
        self.assertEqual((len(saved), saved[0]["path"]), (1, "D:\\new.txt"))
        self.assertIn("instanceIdleTimeout=-1", saved[0]["text"])
        # 取消時不存檔
        page.evaluate("Object.assign(window.replies, { pick: null })")
        self.click(page, "saveConfig")
        self.assertEqual(len(self.calls(page, "save_config")), 1)
        page.evaluate("Object.assign(window.replies, { pick: 'D:\\\\new.txt', save_config: { fault: { code: 'exists', detail: '' } } })")
        self.click(page, "saveConfig")
        expect(page.locator("#message")).to_contain_text("已經存在")
        self.assertEqual(len(self.calls(page, "save_config")), 2)

    def test_config_page_compares_with_the_file_it_just_saved(self):
        page = self.open_config()
        page.evaluate("window.replies.pick = window.replies.wsl_setup.target")
        page.get_by_role("radio", name="少一點").check()
        page.evaluate("async () => { const { configFile } = await import('/js/wslview.js'); Object.assign(window.replies.wsl_setup, { existing: configFile().text, target: 'D:\\\\other' }) }")
        self.click(page, "saveConfig")
        expect(page.locator(".changed")).to_have_text("設定和現有的檔案相同")
        expect(page.locator(".apply")).to_contain_text("後生效")
        page.get_by_role("radio", name="適中").check()
        expect(page.locator(".changed")).to_have_text("memory 24GB → 20GB")
        expect(page.locator(".apply")).to_contain_text("取代")
        self.click(page, "saveConfig")
        page.wait_for_function("window.calls.filter(c => c[0] === 'pick').length === 2")
        self.assertEqual(self.calls(page, "pick")[1]["default"], "D:\\other")

    def test_config_page_after_saving_uses_the_latest_file(self):
        page = self.open_config(existing=None)
        setup = REPLIES["wsl_setup"]
        page.evaluate("Object.assign(window.replies, { pick: 'D:\\\\x', wsl_setup: { wait: true } })")
        self.click(page, "saveConfig")
        page.wait_for_function("window.waiting?.length === 1")
        self.click(page, "settings")
        self.click(page, "wslconfig")
        self.answer(page, 1, {**setup, "existing": "[wsl2]\nswap=0\n"})
        expect(page.locator(".editor")).to_contain_text("swap=0")
        # 存檔後的讀取比較晚回來，不能蓋掉新的內容
        self.answer(page, 0, setup)
        expect(page.locator(".editor")).to_contain_text("swap=0")
        # 存檔還沒完成就重新打開，後來才完成的存檔讀到的比較新
        page.evaluate("Object.assign(window.replies, { save_config: { wait: true } })")
        self.click(page, "saveConfig")
        page.wait_for_function("window.waiting.length === 3")
        self.click(page, "settings")
        self.click(page, "wslconfig")
        self.answer(page, 2, None)
        self.answer(page, 4, {**setup, "existing": "[wsl2]\nswap=1\n"})
        self.answer(page, 3, {**setup, "existing": "[wsl2]\nswap=0\n"})
        expect(page.locator(".editor")).to_contain_text("swap=1")
        page.evaluate("window.replies.save_config = null")
        # 讀不到時說明檔案已經存好
        page.evaluate("window.replies.wsl_setup = { fault: { code: 'system', detail: 'x' } }")
        self.click(page, "saveConfig")
        expect(page.locator("#message")).to_contain_text("沒有重新讀到")

    def test_config_page_follows_the_wsl_version_after_saving(self):
        page = self.open_config()
        keep = page.get_by_role("switch", name="關掉終端機後，服務繼續執行")
        expect(keep).to_be_checked()
        page.evaluate("Object.assign(window.replies, { pick: 'D:\\\\x' }); window.replies.wsl_setup.wsl = null")
        self.click(page, "saveConfig")
        expect(keep).to_be_disabled()
        expect(keep).not_to_be_checked()
        expect(page.locator(".editor")).not_to_contain_text("instanceIdleTimeout")

    def test_config_answers_survive_a_change_of_language(self):
        page = self.open_config()
        page.get_by_role("radio", name="少一點").check()
        page.get_by_role("switch", name="使用鏡像網路").check()
        self.click(page, "settings")
        page.locator("[data-key=lang]").get_by_text("English").click()
        page.evaluate("window.replies.wsl_setup.target = 'D:\\\\other'")
        self.click(page, "wslconfig")
        expect(page.locator(".use:has(:checked)")).to_contain_text("Less")
        self.assertTrue(page.get_by_role("switch", name="Use mirrored networking").is_checked())
        expect(page.locator(".editor")).to_contain_text("8 GB stays with Windows")

    def test_config_page_explains_old_versions_and_defaults(self):
        page = self.open_config(memory=16, windows=19045, wsl=[2, 4, 4])
        for switch, reason in (("keep", "WSL 2.5.4"), ("mirrored", "22H2")):
            self.assertTrue(page.locator(f"[data-switch={switch}]").is_disabled())
            expect(page.locator(f"#{switch}Needs")).to_contain_text(reason)
        expect(page.locator(".editor")).to_contain_text("預設值就很合適")
        for action in ("copyConfig", "saveConfig"):
            self.assertTrue(page.locator(f"[data-action={action}] button").is_disabled())
        page.get_by_role("switch", name="將閒置記憶體用量降到最低").check()
        self.assertFalse(page.locator("[data-action=saveConfig] button").is_disabled())
        page = self.open_config(memory=16, existing="[wsl2]\nmemory=8GB")
        expect(page.locator(".apply")).to_contain_text("可以刪除")

    def test_config_page_does_not_disturb_other_work(self):
        page = self.open(backup={"wait": True})
        self.click(page, "backup")
        self.fill(page, encrypt="secret", again="secret")
        self.click(page, "startBackup")
        page.wait_for_function("window.waiting?.length")
        self.click(page, "settings")
        page.evaluate("window.replies.wsl_setup = { fault: { code: 'system', detail: 'denied' } }")
        self.click(page, "wslconfig")
        expect(page.locator("#message")).to_contain_text("denied")
        expect(page.locator("h1")).to_have_text("設定")
        page.evaluate("setup => { window.replies.wsl_setup = setup }", REPLIES["wsl_setup"])
        self.click(page, "wslconfig")
        page.wait_for_selector(".asks")
        self.click(page, "copyConfig")
        expect(page.locator("#message")).to_have_text("已複製設定檔內容。")
        page.get_by_role("switch", name="使用鏡像網路").focus()
        self.answer(page, 0, [])
        expect(page.get_by_role("switch", name="使用鏡像網路")).to_be_focused()
        self.click(page, "settings")
        self.click(page, "return")
        expect(page.locator("main")).to_contain_text("已建立加密備份")

    def test_finished_compacting_does_not_leave_the_current_page(self):
        page = self.open(compact={"wait": True})
        self.click(page, "compact")
        self.click(page, "goCompact")
        page.wait_for_function("window.waiting?.length")
        self.click(page, "settings")
        self.click(page, "wslconfig")
        page.wait_for_selector(".asks")
        self.answer(page, 0, None)
        expect(page.locator("#message")).to_have_text("壓縮完成")
        expect(page.locator("h1")).to_have_text("WSL 設定建議")
        self.click(page, "settings")
        self.click(page, "return")
        expect(page.locator("h1")).to_have_text("開發環境")
        expect(page.locator(".overview h2")).to_have_text("outpost")

    def test_failed_compacting_is_explained_after_returning(self):
        for code, text, where in (("failed", "沒有完成", "#message"), ("readonly", "wsl --shutdown", "#dialog")):
            with self.subTest(code):
                page = self.open(compact={"wait": True})
                self.click(page, "compact")
                self.click(page, "goCompact")
                page.wait_for_function("window.waiting?.length")
                self.click(page, "settings")
                self.answer(page, 0, {"code": code, "detail": ""}, "reject")
                expect(page.locator("#message")).to_have_text(re.compile("."))
                expect(page.locator("#dialog")).not_to_be_visible()
                page.evaluate("document.querySelector('#message').textContent = ''")
                self.click(page, "return")
                expect(page.locator(where)).to_contain_text(text)
                expect(page.locator("h1")).to_have_text("開發環境")

    def test_explanation_is_shown_before_home_is_read(self):
        page = self.open(compact={"wait": True})
        self.click(page, "compact")
        self.click(page, "goCompact")
        self.click(page, "settings")
        self.answer(page, 0, {"code": "readonly", "detail": ""}, "reject")
        page.evaluate("window.replies.overview = { wait: true }")
        self.click(page, "return")
        # 不等首頁讀完，之後才不會蓋掉使用者打開的對話框，或因為再次離開而遺失
        expect(page.locator("#dialog")).to_contain_text("wsl --shutdown")
        self.answer(page, 1, REPLIES["overview"])
        expect(page.locator("#dialog")).to_be_visible()
        expect(page.locator("#dialog [data-action=dismiss]")).to_be_focused()
        self.click(page, "dismiss")
        self.click(page, "settings")
        self.click(page, "return")
        expect(page.locator("#dialog")).not_to_be_visible()

    def test_older_home_read_does_not_replace_a_newer_one(self):
        page = self.open()
        self.click(page, "details")
        page.evaluate("window.replies.overview = { wait: true }")
        self.click(page, "home")
        page.evaluate("window.dispatchEvent(new Event('focus'))")
        for index, version in ((1, "v1.0.1"), (0, "v1.0.0")):
            self.answer(page, index, {**REPLIES["overview"], "environments": [environment(version=version)]})
            expect(page.locator(".facts")).to_contain_text("v1.0.1")

    def test_older_log_read_does_not_replace_the_chosen_log(self):
        page = self.open()
        self.click(page, "logs")
        self.click(page, "settings")
        page.evaluate("window.replies.read_log = { wait: true }")
        self.click(page, "logs")
        self.click(page, "record:2-update-outpost.log")
        self.answer(page, 1, ["newer"])
        self.answer(page, 0, ["older"])
        expect(page.locator("curio-terminal")).to_contain_text("newer")

    def test_config_page_keeps_the_newest_successful_read(self):
        setup = REPLIES["wsl_setup"]
        older, newer = ({**setup, "wsl": None, "existing": f"[wsl2]\nswap={n}GB\n"} for n in (1, 2))

        def reopen():
            """存檔期間重新打開：第 1 次是打開時的讀取，第 2 次是存檔後的讀取"""
            page = self.open_config(existing=None)
            page.evaluate("Object.assign(window.replies, { pick: 'D:\\\\x', save_config: { wait: true }, wsl_setup: { wait: true } })")
            for action in ("saveConfig", "settings", "wslconfig"):
                self.click(page, action)
            self.answer(page, 0, None)
            page.wait_for_function("window.waiting.length === 3")
            return page

        for order in ((1, 2), (2, 1)):
            with self.subTest("存檔後讀不到", order=order):
                page = reopen()
                for index in order:
                    self.answer(page, index, *((older,) if index == 1 else ({"code": "system", "detail": "x"}, "reject")))
                expect(page.locator(".editor")).to_contain_text("swap=1GB")
                expect(page.locator(".editor")).not_to_contain_text("instanceIdleTimeout")
        for result in ((older,), ({"code": "system", "detail": "x"}, "reject")):
            with self.subTest("較舊的讀取比較晚回來", result=result):
                page = reopen()
                self.answer(page, 2, newer)
                expect(page.locator(".asks")).to_have_count(0)
                self.answer(page, 1, *result)
                expect(page.locator(".editor")).to_contain_text("swap=2GB")
                expect(page.locator("h1")).to_have_text("WSL 設定建議")

    def test_missed_success_does_not_replace_a_newer_failure(self):
        overview = {"wsl": "ok", "names": ["outpost", "dev"], "environments": [environment(), environment("dev")]}
        page = self.open(compact={"wait": True}, overview=overview)
        self.click(page, "compact")
        self.click(page, "goCompact")
        self.click(page, "settings")
        self.answer(page, 0, None)
        page.evaluate("window.replies.overview = { wait: true }")
        self.click(page, "return")
        for action in ("env:dev", "compact", "goCompact"):
            self.click(page, action)
        self.answer(page, 2, {"code": "failed", "detail": ""}, "reject")
        self.answer(page, 3, overview)
        expect(page.locator("#message")).to_contain_text("沒有完成")

    def open_unfinished(self, **replies):
        """兩個未完成的環境都停在建立帳號，之後讀取首頁都要等待"""
        partials = [{"kind": "create", "step": "user", "log": "1-create-dev.log", "plan": {"account": account, "archive": ""}} for account in ("alice", "bob")]
        overview = {"wsl": "ok", "names": ["dev", "test"],
                    "environments": [environment(name, partial=partial) for name, partial in zip(("dev", "test"), partials)]}
        page = self.open(overview=overview, **replies)
        page.evaluate("window.replies.overview = { wait: true }")
        return page, overview

    def refresh(self, page):
        page.evaluate("window.dispatchEvent(new Event('focus'))")

    def values(self, page):
        return [page.locator(f"#{field} input").input_value() for field in ("account", "password")]

    def test_wrong_password_is_shown_only_for_its_environment(self):
        page, overview = self.open_unfinished(resume={"wait": True})
        self.fill(page, password="wrong")
        self.click(page, "resume")
        self.click(page, "settings")
        self.refresh(page)
        self.answer(page, 0, {"code": "password", "detail": ""}, "reject")
        self.click(page, "return")
        expect(page.locator("#password")).to_have_attribute("error", re.compile("."))
        self.click(page, "env:test")
        expect(page.locator("#password")).not_to_have_attribute("error", re.compile("."))
        self.click(page, "settings")
        self.click(page, "return")
        self.answer(page, 1, overview)
        expect(page.locator(".work h2")).to_have_text("test")
        expect(page.locator("#password")).not_to_have_attribute("error", re.compile("."))

    def test_refreshing_home_does_not_interrupt_typing(self):
        page, overview = self.open_unfinished()
        # 還沒有輸入密碼時，也保留焦點與選取的範圍
        self.refresh(page)
        page.locator("#account input").press_sequentially("abcd")
        page.keyboard.press("Control+a")
        self.answer(page, 0, overview)
        page.keyboard.type("dev")
        self.assertEqual(self.values(page), ["dev", ""])
        page, overview = self.open_unfinished()
        self.refresh(page)
        page.locator("#password input").press_sequentially("abcd")
        page.keyboard.press("Tab")
        self.answer(page, 0, overview)
        page.keyboard.press("Enter")
        expect(page.locator("#password input")).to_have_attribute("type", "text")
        self.assertEqual(self.calls(page, "resume"), [])

    def test_home_is_updated_while_typing(self):
        page, overview = self.open_unfinished()
        self.fill(page, password="right", account="Bad!")
        self.click(page, "resume")
        expect(page.locator("#account")).to_have_attribute("error", re.compile("."))
        self.refresh(page)
        # 只更新左邊的清單，表單的內容、焦點與錯誤訊息都還在
        self.answer(page, 0, {**overview, "environments": [*overview["environments"], environment("new")]})
        expect(page.locator(".rail")).to_contain_text("new")
        self.assertEqual(self.values(page), ["Bad!", "right"])
        expect(page.locator("#account input")).to_be_focused()
        expect(page.locator("#account")).to_have_attribute("error", re.compile("."))

    def test_background_refresh_keeps_focus_and_input(self):
        page, overview = self.open_unfinished()
        self.fill(page, account="carol")
        self.click(page, "settings")
        self.click(page, "return")
        page.locator('[data-action="env:dev"] button').focus()
        added = {**overview, "environments": [*overview["environments"], environment("new")]}
        self.answer(page, 0, added)
        expect(page.locator(".rail")).to_contain_text("new")
        expect(page.locator('[data-action="env:dev"]')).to_be_focused()
        self.assertEqual(self.values(page), ["carol", ""])
        # 環境換成別的時，焦點不留在同名的按鈕上
        page.locator('[data-action="resume"] button').focus()
        self.refresh(page)
        self.answer(page, 1, {**overview, "environments": added["environments"][1:]})
        expect(page.locator(".work h2")).to_have_text("test")
        expect(page.locator("h1")).to_be_focused()

    def test_unchanged_home_is_not_drawn_again(self):
        overview = {"wsl": "ok", "names": ["outpost"], "environments": [environment()]}
        page = self.open(overview=overview)
        page.evaluate("window.replies.overview = { wait: true }")
        for index, leave in enumerate((lambda: self.refresh(page), lambda: self.click(page, "return"), lambda: self.click(page, "home"))):
            if index:
                self.click(page, "settings" if index == 1 else "create")
            leave()
            page.evaluate("window.button = document.querySelector('[data-action=terminal]')")
            self.answer(page, index, overview)
            self.assertTrue(page.evaluate("window.button.isConnected"), index)

    def test_list_stays_where_it_was_scrolled(self):
        names = [f"dev{n}" for n in range(12)]
        overview = {"wsl": "ok", "names": names, "environments": [environment(name) for name in names]}
        page = self.open(overview=overview)
        page.evaluate("window.replies.overview = { wait: true }")
        top = lambda: page.evaluate("document.querySelector('.rail').scrollTop")
        scroll = lambda: page.evaluate("document.querySelector('.rail').scrollTop = 200")
        changed = lambda count: {**overview, "environments": [environment(name, running=n >= count) for n, name in enumerate(names)]}
        for index, leave in enumerate(("settings", "create")):
            self.click(page, leave)
            self.click(page, "return" if leave == "settings" else "home")
            scroll()
            self.answer(page, index, changed(index + 1))
            expect(page.locator(".rail [data-dot=off]")).to_have_count(index + 1)
            self.assertEqual(top(), 200)
        self.click(page, "env:dev7")
        expect(page.locator(".overview h2")).to_have_text("dev7")
        self.assertEqual(top(), 200)

    def test_log_list_stays_where_it_was_scrolled(self):
        entry = {"kind": "update", "name": "outpost", "at": 0, "state": "done"}
        page = self.open(list_logs=[{**entry, "id": f"{n}-update-outpost.log"} for n in range(20)])
        self.click(page, "logs")
        page.evaluate("document.querySelector('.rail').scrollTop = 300")
        self.click(page, "record:8-update-outpost.log")
        expect(page.locator('[data-action="record:8-update-outpost.log"]')).to_have_attribute("data-current", "true")
        self.assertEqual(page.evaluate("document.querySelector('.rail').scrollTop"), 300)

    def test_home_is_updated_while_other_work_continues(self):
        page, overview = self.open_unfinished()
        running = {**overview, "environments": [overview["environments"][0], environment("test")]}
        # 返回時日誌還沒讀完
        self.click(page, "logs")
        page.evaluate("window.replies.read_log = { wait: true }")
        self.click(page, "record:1-backup-outpost.log")
        self.click(page, "return")
        self.answer(page, 1, running)
        expect(page.locator('[data-action="env:test"]')).to_have_attribute("data-dot", "run")
        self.answer(page, 0, [])
        expect(page.locator("h1")).to_have_text("開發環境")

    def test_docker_can_be_cleaned_after_scrolling_the_list(self):
        page = self.open(docker_clean={"wait": True})
        self.click(page, "docker")
        page.add_style_tag(content=".rail { max-height: 200px }")
        page.evaluate("document.querySelector('.rail').scrollTop = 100")
        self.assertGreater(page.evaluate("document.querySelector('.rail').scrollTop"), 0)
        self.click(page, "askClean")
        self.click(page, "goClean")
        self.answer(page, 0, REPLIES["docker_clean"])
        expect(page.locator("main")).to_contain_text("釋放約 4 GB")

    def test_answers_are_not_used_for_another_environment(self):
        page, overview = self.open_unfinished()
        self.fill(page, account="carol")
        self.click(page, "settings")
        self.click(page, "return")
        self.answer(page, 0, {**overview, "environments": overview["environments"][1:]})
        expect(page.locator(".work h2")).to_have_text("test")
        self.assertEqual(self.values(page), ["bob", ""])

    def test_unfinished_environment_is_shown_after_home_is_read(self):
        page, overview = self.open_unfinished()
        self.click(page, "create")
        self.click(page, "home")
        # 停在哪一步可能已經不同，先不讓使用者輸入
        expect(page.locator(".rail")).to_contain_text("dev")
        expect(page.locator("#password")).to_have_count(0)
        self.answer(page, 0, overview)
        expect(page.locator("#password")).to_be_visible()

    def test_new_environment_is_not_mistaken_for_another(self):
        page = self.start()
        self.send(page, index=1, state="failed", error="account:docker", finished=5000)
        page.evaluate("window.replies.overview = { wait: true }")
        self.click(page, "leave")
        # 清單還沒有 dev，不能顯示成其他環境
        expect(page.locator("main")).not_to_contain_text("outpost")
        self.answer(page, 0, {"wsl": "ok", "names": ["outpost", "dev"], "environments": [environment(), environment("dev")]})
        expect(page.locator(".overview h2")).to_have_text("dev")

    def test_started_work_does_not_leave_the_current_page(self):
        page = self.open(start={"wait": True})
        self.click(page, "update")
        self.fill(page, password="right")
        self.click(page, "startUpdate")
        page.wait_for_function("window.waiting?.length")
        self.click(page, "settings")
        page.evaluate("job => { window.replies.job = job }", job(kind="update", name="outpost"))
        self.answer(page, 0, None)
        expect(page.locator("h1")).to_have_text("設定")
        self.click(page, "return")
        expect(page.locator(".timeline")).to_be_visible()

    def test_location_is_checked_while_the_settings_are_open(self):
        for valid in (True, False):
            with self.subTest(valid=valid):
                page = self.open(check_location={"wait": True})
                self.create(page)
                self.fill(page, location="D:\\x")
                self.click(page, "next")
                page.wait_for_function("window.waiting?.length")
                self.click(page, "settings")
                theme = page.locator("[data-key=theme] [aria-checked=true]")
                theme.focus()
                self.answer(page, 0, valid)
                expect(theme).to_be_focused()
                self.click(page, "return")
                if valid:
                    expect(page.locator("#tools")).to_be_visible()
                else:
                    expect(page.locator("#location")).to_have_attribute("error", re.compile("."))

    def check_views(self, locale, size, scheme):
        chinese = """() => { const found = []; const walk = n => { if (n.nodeType === 3) { if (/[\\u4e00-\\u9fff]/.test(n.data) &&
          n.parentElement?.getClientRects().length) found.push(n.data.trim()) } else if (!/^(STYLE|SCRIPT)$/.test(n.nodeName)) {
          if (n.shadowRoot) walk(n.shadowRoot); n.childNodes.forEach(walk) } }; walk(document.body); return found }"""
        overflow = """() => [document.documentElement, ...document.querySelectorAll('.panel, .work, .rail, .scroller, .heading, .editor, footer, .facts > div, .toolRow, .picks li')]
          .filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.className || e.tagName)"""
        shots = os.environ.get("SHOTS")
        for view in ("home", "create", "tools", "extras", "details", "update", "compact", "sparse", "backup", "restore", "whole", "move", "docker", "volumes", "logs", "settings", "wslconfig", "failed"):
            with self.subTest(locale=locale, size=size, view=view):
                page = self.open(locale, size, scheme, job=job(index=8, state="failed", error="E: Unable to fetch", finished=9000) if view == "failed" else None)
                if view in ("create", "tools", "extras"):
                    self.create(page)
                    for _ in range(("create", "tools", "extras").index(view)):
                        self.click(page, "next")
                elif view == "restore":
                    self.click(page, "backup")
                    page.locator("curio-tabs [role=tab]").nth(1).click()
                elif view == "sparse":
                    page.evaluate("window.replies.disk.sparse = true")
                    self.click(page, "compact")
                elif view == "whole":
                    self.click(page, "backup")
                    page.locator("curio-tabs [role=tab]").nth(2).click()
                elif view == "move":
                    self.click(page, "create")
                    self.click(page, "move")
                elif view == "volumes":
                    self.click(page, "docker")
                    self.click(page, "dockerKind:volume")
                elif view == "wslconfig":
                    self.click(page, "settings")
                    self.click(page, view)
                    page.wait_for_selector(".asks")
                elif view not in ("home", "failed"):
                    self.click(page, view)
                page.wait_for_selector("[aria-busy=true].empty", state="detached")
                page.wait_for_timeout(250 if shots else 60)
                if shots:
                    page.screenshot(path=f"{shots}/{view}-{locale}-{size[0]}.png")
                self.assertEqual(page.evaluate(overflow), [])
                if locale == "en-US":
                    self.assertEqual([x for x in page.evaluate(chinese) if x not in ("繁體中文",)], [])

    def test_every_view_fits_default_size(self):
        self.check_views("zh-TW", (1040, 720), "light")

    def test_every_view_fits_default_size_in_english(self):
        self.check_views("en-US", (1040, 720), "dark")

    def test_every_view_fits_smallest_size(self):
        self.check_views("zh-TW", (800, 600), "dark")

    def test_every_view_fits_smallest_size_in_english(self):
        self.check_views("en-US", (800, 600), "light")

    def test_every_view_fits_large_size(self):
        self.check_views("zh-TW", (1920, 1080), "light")


if __name__ == "__main__":
    if not (DIST / "js/main.js").exists():
        sys.exit("請先在 desktop/ 執行 npm run build")
    unittest.main()

"""Cross-session tests use isolated Markdown projects and local Git only."""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

CLI = Path(__file__).resolve().parents[1] / "skills/caw-flow/scripts/caw.py"
STEP = ("--done", "缓存已写入 cache.py", "--next", "测试断网重启")
FULL = (*STEP, "--scope", "仅离线缓存，不做导出", "--verify", "单测通过，未测真机",
        "--pending", "待确认过期时间")


class ContinuityTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name) / "临时工程"
        self.root.mkdir()
        self.docs = self.root / "docs"
        self.state = self.docs / "STATE.md"
        self.changes = self.docs / "changes"
        self.call("init", "--apply")

    def call(self, *args, ok=True):
        result = subprocess.run([sys.executable, CLI, *args], cwd=self.root, text=True,
                                timeout=20, capture_output=True)
        out = result.stdout + result.stderr
        self.assertEqual(result.returncode, 0 if ok else 1, out)
        return out

    def git(self, *args):
        return subprocess.check_output(["git", "-c", "user.name=Test", "-c",
            "user.email=test@example.invalid", "-c", "commit.gpgsign=false", *args],
            text=True, cwd=self.root).strip()

    def test_status_reads_multiple_tasks_and_fresh_git_without_writing(self):
        self.git("init", "-q")
        self.call("expand", ".", "change:export", "handoff:map", "--apply")
        self.call("handoff", "--change", "map", *FULL, "--apply")
        self.call("checkpoint", "--change", "export", "--done", "准备导出",
                  "--next", "核对 CSV | JSON", "--apply")
        self.call("checkpoint", "--project", "--done", "确定里程碑", "--next", "安排验收", "--apply")
        self.git("add", ".")
        self.git("commit", "-qm", "status baseline")
        clean = self.call("status", str(self.root))
        self.assertIn("未提交文件 0 项", clean)
        self.assertIn(self.git("rev-parse", "HEAD"), clean)
        (self.root / "notes.txt").write_text("draft")
        before = self.git("status", "--porcelain")
        output = self.call("status")
        for text in ("查询于", "项目级进展", "确定里程碑", "docs/changes/map/handoff.md",
                     "待确认过期时间", "单测通过，未测真机", "准备导出", "核对 CSV &#124; JSON",
                     "未提交文件 1 项"):
            self.assertIn(text, output)
        self.assertEqual(before, self.git("status", "--porcelain"))

    def test_status_keeps_sources_for_manual_and_missing_records(self):
        self.call("expand", ".", "change:manual", "change:missing", "--apply")
        (self.changes / "manual.md").write_text("# 手写记录\n讨论仍在进行。\n")
        (self.changes / "missing.md").unlink()
        with self.state.open("a") as stream:
            stream.write("\n[旧任务](changes/archive/finished.md)\n")
        output = self.call("status")
        for text in ("需查阅原文以确认状态", "[manual](docs/changes/manual.md)", "读取缺口",
                     "缺少可用记录 · `docs/changes/missing.md`", "无可用 Git"):
            self.assertIn(text, output)
        self.assertNotIn("finished.md", output)
        self.assertNotIn("| [manual]", output)

    def test_project_only_checkpoint_is_lightweight_and_resume_read_only(self):
        before = self.state.read_bytes()
        self.assertIn("仅预览", self.call("checkpoint", *STEP))
        self.assertEqual(before, self.state.read_bytes())
        self.call("checkpoint", *STEP, "--apply")
        saved = self.state.read_bytes()
        self.assertTrue(saved.startswith(before))
        output = self.call("resume")
        for word in ("缓存已写入", "断网重启", "阶段保存", "未记录验证", "无 Git", "不授予权限"):
            self.assertIn(word, output)
        self.assertEqual(saved, self.state.read_bytes())
        self.assertFalse(self.changes.exists())
        self.call("check")

    def test_handoff_requires_explicit_evidence_and_bounds(self):
        before = self.state.read_bytes()
        self.assertIn("待补充", self.call("handoff"))
        out = self.call("handoff", *STEP, "--apply", ok=False)
        for key in ("--verify", "--pending", "--scope"):
            self.assertIn(key, out)
        for value in ("", "  ", "第一行\n第二行", "<!-- /caw:progress -->"):
            self.call("checkpoint", "--done", value, "--next", "回归", "--apply", ok=False)
        self.assertEqual(before, self.state.read_bytes())

    def test_single_task_keeps_manual_prose_and_latest_checkpoint(self):
        self.call("expand", ".", "change:map", "--apply")
        page = self.changes / "map.md"
        page.write_bytes("# 手写决定\r\n优先本地\r\n".encode())
        self.call("handoff", *FULL, "--apply")
        self.assertIn("下一步 测试断网重启", self.state.read_text())
        self.assertNotIn("单测通过", self.state.read_text())
        for n in range(3):
            self.call("checkpoint", "--done", f"检查第{n}项", "--next", "验证关闭", "--apply")
        self.assertTrue(page.read_bytes().startswith("# 手写决定\r\n优先本地\r\n".encode()))
        self.assertNotIn(b"\n", page.read_bytes().replace(b"\r\n", b""))
        self.assertEqual(self.state.read_text().count("(changes/map.md)"), 1)
        out = self.call("resume", "--change", "map")
        self.assertIn("检查第2项", out)
        self.assertNotIn("检查第1项", out)
        self.assertIn("上次交接（历史）", out)
        self.assertIn("单测通过，未测真机", out)
        self.assertIn("未记录验证", out)
        self.assertIn("待确认过期时间", out)
        self.call("handoff", *FULL, "--apply")
        self.assertNotIn("上次交接（历史）", page.read_text())
        self.assertEqual(page.read_text().count("<!-- caw:progress -->"), 1)
        self.call("check")

    def test_split_and_single_tasks_never_share_work_notes(self):
        self.call("expand", ".", "change:export", "tasks:map", "handoff:map", "--apply")
        for action in ("resume", "handoff", "checkpoint"):
            self.assertIn("多个在途任务", self.call(action, ok=False))
        self.call("checkpoint", "--change", "export", "--done", "准备导出",
                  "--next", "仅导出可发布", "--apply")
        other = self.changes / "export.md"
        untouched = other.read_bytes()
        task = self.changes / "map"
        proposal = (task / "proposal.md").read_bytes()
        (task / "tasks.md").write_text("已验证缓存")
        self.call("handoff", "--change", "map", *FULL, "--apply")
        self.assertIn("工作交接", (task / "handoff.md").read_text())
        self.assertEqual(proposal, (task / "proposal.md").read_bytes())
        out = self.call("resume", "--change", "map")
        self.assertIn("已验证缓存", out)
        self.assertNotIn("仅导出可发布", out)
        self.assertNotIn("准备导出", out)
        self.assertEqual(other.read_bytes(), untouched)
        self.call("checkpoint", "--project", *STEP, "--apply")
        self.assertIn("阶段保存", self.call("resume", "--project"))
        self.call("check")

    def test_legacy_task_and_split_without_handoff(self):
        self.call("expand", ".", "proposal:map", "--apply")
        page = self.changes / "map/proposal.md"
        page.write_text("手写进展，已暂停")
        self.assertIn("手写进展", self.call("resume"))
        self.call("checkpoint", *STEP, "--apply")
        self.assertIn("阶段保存", page.read_text())
        self.assertFalse((page.parent / "handoff.md").exists())
        self.call("expand", ".", "handoff:map", "--apply")
        self.assertIn("测试断网重启", self.call("resume"))
        self.call("handoff", *FULL, "--apply")
        self.assertEqual(self.call("resume").count("测试断网重启"), 1)
        (page.parent / "handoff.md").unlink()
        self.assertIn("缺少", self.call("resume", ok=False))

    def test_partial_and_malformed_records_are_not_overwritten_silently(self):
        self.call("expand", ".", "change:map", "--apply")
        page = self.changes / "map.md"
        original = page.read_bytes()
        with self.state.open("a") as stream:
            stream.write("\n<!-- caw:task-map -->\n")
        self.call("checkpoint", *STEP, "--apply", ok=False)
        self.assertEqual(page.read_bytes(), original)
        self.assertIn("标记", self.call("check", ok=False))

    def test_check_notices_lost_section_and_incomplete_evidence(self):
        self.call("handoff", *FULL, "--apply")
        self.state.write_text(self.state.read_text().replace("- 验证与缺口", "- 待补"))
        self.assertIn("验证与缺口", self.call("check", ok=False))

    def test_bad_selection_and_link_targets_cannot_write(self):
        for key in ("../STATE", "absent", "archive", "README"):
            self.call("checkpoint", "--change", key, *STEP, "--apply", ok=False)
        self.call("expand", ".", "change:map", "--apply")
        page = self.changes / "map.md"
        backup = page.rename(self.root.parent / "outside.md")
        original = backup.read_bytes()
        page.symlink_to(backup)
        self.call("handoff", *FULL, "--apply", ok=False)
        self.assertEqual(original, backup.read_bytes())
        page.unlink()
        os.link(backup, page)
        self.call("handoff", *FULL, "--apply", ok=False)
        self.assertEqual(original, backup.read_bytes())

    def test_resume_compares_commit_branch_and_already_dirty_file(self):
        self.git("init", "-q")
        self.call("expand", ".", "change:map", "--apply")
        code = self.root / "带 空格.py"
        code.write_text("base")
        self.git("add", ".")
        self.git("commit", "-qm", "base")
        code.write_text("changed")
        extra = self.root / "local.txt"
        extra.write_text("私人草稿")
        self.call("handoff", *FULL, "--apply")
        text = (self.changes / "map.md").read_text()
        self.assertIn(self.git("rev-parse", "HEAD"), text)
        self.assertNotIn("local.txt", text)
        self.assertNotIn("私人草稿", text)
        before = self.git("status", "--short")
        out = self.call("resume")
        self.assertIn("未发现分支", out)
        self.assertEqual(before, self.git("status", "--short"))
        code.write_text("changed again")
        self.assertIn("未提交现场已变化", self.call("resume"))
        self.git("checkout", "-qb", "second")
        self.git("add", code.name)
        self.git("commit", "-qm", "later")
        out = self.call("resume")
        for word in ("分支已变化", "基准提交已变化", "两次提交之间", "带 空格.py", "local.txt"):
            self.assertIn(word, out)

    def test_new_git_project_and_copy_without_git(self):
        self.git("init", "-q")
        self.call("checkpoint", *STEP, "--apply")
        self.assertIn("未发现分支", self.call("resume"))
        self.git("add", "docs")
        self.git("commit", "-qm", "initial")
        self.assertIn("基准提交已变化", self.call("resume"))
        moved = shutil.copytree(self.root, self.root.parent / "moved", ignore=shutil.ignore_patterns(".git"))
        self.root = moved
        self.assertIn("无法自动判断", self.call("resume"))

    def test_upgrade_preserves_local_templates_and_adds_rules_once(self):
        workflow = self.docs / "WORKFLOW.md"
        original = workflow.read_text()
        original = original[:original.index("## 阶段保存、交接与接手")] + original[original.index("## 何时调整"):]
        workflow.write_text(original)
        agents = self.root / "AGENTS.md"
        agents.write_text("[状态](docs/STATE.md) [背景](docs/PROJECT.md)\n请保留这条规则。")
        local = self.root / ".caw/templates/CHANGE.md"
        local.write_text("# 定制变更模板")
        self.assertIn("阶段保存、交接与接手", self.call("adopt", "--merge"))
        self.assertEqual(workflow.read_text(), original)
        self.call("adopt", "--merge", "--apply")
        self.assertTrue(workflow.read_text().startswith(original))
        self.assertEqual(workflow.read_text().count("## 阶段保存、交接与接手"), 1)
        self.assertIn("请保留这条规则", agents.read_text())
        self.assertIn("阶段保存", agents.read_text())
        self.assertEqual(local.read_text(), "# 定制变更模板")
        self.assertIn("无需写入", self.call("adopt", "--merge"))

    def test_unavailable_history_and_staging_only_change(self):
        self.git("init", "-q")
        self.git("add", ".")
        self.git("commit", "-qm", "base")
        self.call("checkpoint", *STEP, "--apply")
        old = self.git("rev-parse", "HEAD")
        self.state.write_text(self.state.read_text().replace(old, "a" * len(old)))
        self.assertIn("无法读取旧提交", self.call("resume"))
        code = self.root / "sample.py"
        code.write_text("sample")
        self.call("checkpoint", *STEP, "--apply")
        self.git("add", "sample.py")
        self.assertIn("未提交现场已变化", self.call("resume"))

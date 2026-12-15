"""Exercise the distributed Skill in isolated, disposable projects."""
from pathlib import Path
from shutil import copytree
import subprocess
import sys
import tempfile
import unittest

SKILL = Path(__file__).resolve().parents[1] / "skills/caw-flow"


class MemoryTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.base = Path(temp.name)
        self.project = self.base / "行程 笔记"
        self.project.mkdir()
        self.script = copytree(SKILL, self.base / "caw-flow") / "scripts/memory.py"

    def call(self, action, *args, ok=True):
        result = subprocess.run([sys.executable, self.script, action, self.project, *args],
                                cwd=self.base, capture_output=True, text=True)
        self.assertEqual(result.returncode, 0 if ok else 1, result.stderr + result.stdout)
        return result.stdout if ok else result.stderr

    def test_init_is_non_destructive_and_does_not_generate_a_readme(self):
        self.call("init")
        self.assertFalse(list(self.project.iterdir()))
        self.call("init", "--apply", "--goal", "验证离线记录")
        self.assertFalse((self.project / "README.md").exists())
        self.assertEqual((self.project / "CLAUDE.md").read_text().strip(), "@AGENTS.md")
        docs = self.project / "docs"
        self.assertEqual({p.name for p in docs.iterdir()}, {"PROJECT.md", "STATE.md"})
        self.assertIn("验证离线记录", (docs / "PROJECT.md").read_text())
        state = docs / "STATE.md"
        state.write_text("未决：要不要定位？")
        self.call("init", "--apply")
        self.assertEqual(state.read_text(), "未决：要不要定位？")
        self.call("check")

    def test_adoption_keeps_custom_instructions_and_original_paths(self):
        files = {"README.md": "面向读者", "CLAUDE.md": "原有指引",
                 "历史/功能 (A).md": "旧规格", ".archive/private.md": "不加载"}
        for rel, value in files.items():
            dest = self.project / rel
            dest.parent.mkdir(exist_ok=True)
            dest.write_text(value)
        self.assertIn("功能 (A)", self.call("adopt"))
        self.assertFalse((self.project / "docs").exists())
        self.call("adopt", "--apply")
        self.assertFalse((self.project / "AGENTS.md").exists())
        context = self.call("context")
        self.assertIn("功能 (A)", context)
        self.assertIn("读者说明", context)
        self.assertNotIn("private", context)
        self.assertNotIn("面向读者", context)
        for rel, value in files.items():
            self.assertEqual((self.project / rel).read_text(), value)
        self.call("check")
        (self.project / "历史/功能 (A).md").rename(self.project / "历史/新名称.md")
        self.assertIn("PROJECT.md", self.call("check", ok=False))

    def test_selected_change_excludes_other_tasks(self):
        self.call("init", "--apply")
        changes = self.project / "docs/changes"
        changes.mkdir()
        (changes / "sync.md").write_text("继续比较冲突策略。仅讨论。")
        (changes / "export.md").write_text("允许修复导出")
        context = self.call("context", "--change", "sync")
        self.assertIn("继续比较冲突策略", context)
        self.assertNotIn("允许修复导出", context)
        self.call("context", "--change", "../PROJECT", ok=False)
        self.call("context", "--change", "missing", ok=False)

    def test_git_changes_visible_without_modifying_the_worktree(self):
        def git(*args):
            return subprocess.check_output(["git", *args], cwd=self.project, text=True)

        git("init", "-q")
        self.call("init", "--apply")
        git("add", "docs")
        git("-c", "user.name=Test", "-c", "user.email=test@example.invalid",
            "-c", "commit.gpgsign=false", "commit", "-qm", "baseline")
        (self.project / "docs/STATE.md").write_text("记录待核实")
        before = git("status", "--short")
        context = self.call("context")
        self.assertIn("baseline", context)
        self.assertIn("M docs/STATE.md", context)
        self.assertEqual(before, git("status", "--short"))

    def test_symlink_does_not_redirect_writes(self):
        (self.project / "docs").symlink_to(self.base, target_is_directory=True)
        self.call("init", "--apply", ok=False)
        self.assertFalse((self.base / "PROJECT.md").exists())
        self.assertFalse((self.project / "AGENTS.md").exists())

    def test_existing_agents_and_old_records_are_preserved(self):
        (self.project / "AGENTS.md").write_text("原有约定")
        old = self.project / ".caw"
        old.mkdir()
        (old / "project.json").write_text("{}")
        self.call("init", "--apply", ok=False)
        self.assertIn("历史", self.call("adopt", "--apply"))
        self.assertEqual((self.project / "AGENTS.md").read_text(), "原有约定")
        self.assertEqual((old / "project.json").read_text(), "{}")
        self.assertFalse((self.project / "CLAUDE.md").exists())

    def test_nested_instructions_are_not_shadowed(self):
        rules = self.project / ".claude"
        rules.mkdir()
        (rules / "CLAUDE.md").write_text("既有项目要求")
        self.call("adopt", "--apply")
        for entry in ("CLAUDE.md", "AGENTS.md"):
            self.assertFalse((self.project / entry).exists())
        self.call("check")

    def test_recovers_an_interrupted_initialization(self):
        self.call("init", "--apply")
        (self.project / "CLAUDE.md").unlink()
        self.call("init", "--apply")
        self.assertEqual((self.project / "CLAUDE.md").read_text().strip(), "@AGENTS.md")

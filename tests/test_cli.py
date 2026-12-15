"""Only install into throwaway user directories. Never run a client or load user configuration."""
import os
from pathlib import Path
from shutil import copytree
import subprocess
import sys
import tempfile
import unittest


SKILL = Path(__file__).resolve().parents[1] / "skills/caw-flow"


@unittest.skipUnless(os.name == "posix", "user-local CLI requires POSIX symlinks")
class CliTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name).resolve()
        self.home = self.base / "用户 空间"
        self.home.mkdir()
        self.shared = self.home / ".agents/skills/caw-flow"
        self.claude = self.home / ".claude/skills/caw-flow"
        self.command = self.home / ".local/bin/caw-flow"
        self.source = copytree(SKILL, self.base / "distribution")
        self.project = self.base / "离线 地图"
        self.project.mkdir()
        # Do not inherit personal client locations, PATH or credentials.
        self.bin = self.base / "bin"
        self.bin.mkdir()
        (self.bin / "python3").symlink_to(sys.executable)
        self.env = {"HOME": str(self.home), "PATH": os.pathsep.join(
            [str(self.command.parent), str(self.bin)]), "PYTHONUTF8": "1"}

    def cli(self, *args, installed=False, ok=True):
        cmd = ["caw-flow"] if installed else [sys.executable, "-B", self.source / "scripts/caw.py"]
        run = subprocess.run([*cmd, *args], cwd=self.project, env=self.env, text=True,
                             capture_output=True, timeout=15)
        self.assertEqual(run.returncode, 0 if ok else 1, run.stdout + run.stderr)
        return run.stdout + run.stderr

    def test_install_and_run_without_source_checkout_or_clients(self):
        preview = self.cli("install", "--dry-run")
        for message in ("Codex", "OpenCode", "Claude Code", "Python", "PATH 中未找到"):
            self.assertIn(message, preview)
        self.assertEqual(list(self.home.iterdir()), [])
        self.cli("install")
        self.assertTrue(self.command.is_symlink())
        self.assertTrue(self.claude.samefile(self.shared))
        for file in SKILL.rglob("*"):
            if file.suffix in {".md", ".py"}:
                self.assertEqual((self.shared / file.relative_to(SKILL)).read_bytes(), file.read_bytes())
        self.assertIn("无需写入", self.cli("install"))
        self.source.rename(self.base / "moved")
        self.assertIn("检查通过", self.cli("doctor", installed=True))
        self.assertIn("caw-flow", self.cli("--version", installed=True))
        self.assertIn("仅预览", self.cli("init", installed=True))
        self.assertFalse(list(self.project.iterdir()))
        self.cli("init", "--goal", "离线记录", "--apply", installed=True)
        self.cli("expand", ".", "change:offline", "--apply", installed=True)
        self.cli("checkpoint", "--done", "缓存可读", "--next", "复测", "--apply", installed=True)
        self.assertIn("缓存可读", self.cli("resume", installed=True))
        self.cli("handoff", "--done", "本地读取已完成", "--scope", "仅读取", "--verify", "未测",
                 "--pending", "无", "--next", "检查重启", "--apply", installed=True)
        self.assertIn("检查重启", self.cli("resume", "--change", "offline", installed=True))
        self.assertIn("离线记录", self.cli("context", "--change", "offline", installed=True))
        self.assertIn("无需写入", self.cli("adopt", "--merge", installed=True))
        self.cli("check", installed=True)
        self.assertEqual(len(list((self.project / ".caw/templates").rglob("*.md"))), 22)
        self.assertIn("caw-flow init", (self.claude / "SKILL.md").read_text())

    def test_conflicting_claude_entry_does_not_partially_install(self):
        self.claude.mkdir(parents=True)
        (self.claude / "SKILL.md").write_text("个人版本")
        self.assertIn("保留原内容", self.cli("install", ok=False))
        self.assertFalse(self.shared.exists())
        self.assertFalse(self.command.is_symlink())
        self.assertEqual((self.claude / "SKILL.md").read_text(), "个人版本")

    def test_existing_command_and_unrelated_symlink_are_preserved(self):
        self.command.parent.mkdir(parents=True)
        self.command.write_text("存在的个人命令")
        self.cli("install", ok=False)
        self.assertEqual(self.command.read_text(), "存在的个人命令")
        self.assertFalse(self.shared.exists())
        self.command.unlink()
        self.command.symlink_to(self.base / "missing")
        self.cli("install", ok=False)
        self.assertEqual(self.command.readlink(), self.base / "missing")

    def test_custom_skill_is_preserved_and_missing_link_can_be_repaired(self):
        self.cli("install")
        self.claude.unlink()
        self.assertIn("不完整", self.cli("doctor", installed=True, ok=False))
        self.cli("install", installed=True)
        self.assertTrue(self.shared.samefile(self.claude))
        custom = self.shared / "templates/ROADMAP.md"
        custom.write_text("原有内容")
        self.assertIn("不同版本", self.cli("install", ok=False))
        self.assertEqual(custom.read_text(), "原有内容")

    def test_path_warning_and_custom_claude_directory(self):
        self.env["PATH"] = str(self.bin)
        custom = self.home / "自定义 Claude"
        self.env["CLAUDE_CONFIG_DIR"] = str(custom)
        self.assertIn("export PATH=", self.cli("install"))
        self.assertTrue((custom / "skills/caw-flow").samefile(self.shared))
        self.assertFalse(self.claude.exists())
        self.assertIn("未进入 PATH", self.cli("doctor", ok=False))

    def test_missing_payload_and_redirected_installation_are_rejected(self):
        (self.home / ".agents").symlink_to(self.project)
        self.cli("install", ok=False)
        self.assertFalse(list(self.project.iterdir()))
        (self.home / ".agents").unlink()
        (self.source / "templates/WORKFLOW.md").unlink()
        self.assertIn("缺少安装文件", self.cli("install", ok=False))
        self.assertFalse(list(self.home.iterdir()))

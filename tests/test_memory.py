"""Exercise the distributed Skill in isolated, disposable projects."""
from pathlib import Path
import re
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
        self.assertEqual({p.name for p in docs.iterdir()}, {"PROJECT.md", "STATE.md", "WORKFLOW.md"})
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
        self.assertIn("入口", self.call("check", ok=False))
        self.call("adopt", "--merge", "--apply")
        self.assertTrue((self.project / "CLAUDE.md").read_text().startswith("原有指引"))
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
        self.assertIn(".claude/CLAUDE.md", self.call("check", ok=False))
        self.call("adopt", "--merge", "--apply")
        self.assertIn("../docs/STATE.md", (rules / "CLAUDE.md").read_text())
        self.call("check")

    def test_recovers_an_interrupted_initialization(self):
        self.call("init", "--apply")
        (self.project / "CLAUDE.md").unlink()
        self.call("init", "--apply")
        self.assertEqual((self.project / "CLAUDE.md").read_text().strip(), "@AGENTS.md")

    def test_project_can_be_carried_alone(self):
        self.call("init", "--goal", "支持离线旅行", "--apply")
        self.call("expand", "change:offline", "decisions", "--apply")
        isolated = copytree(self.project, self.base / "新副本")
        self.script.parents[1].rename(self.base / "unavailable")
        self.assertFalse(self.script.exists())
        self.assertEqual((isolated / "CLAUDE.md").read_text().strip(), "@AGENTS.md")
        entry = (isolated / "AGENTS.md").read_text()
        self.assertIn("独立判断", entry)
        self.assertIn("转阶段", entry)
        self.assertIn("(docs/PROJECT.md)", entry)
        self.assertIn("(docs/STATE.md)", entry)
        docs = isolated / "docs"
        brief = (docs / "PROJECT.md").read_text()
        self.assertIn("(docs/WORKFLOW.md)", entry)
        self.assertNotIn("## 协作与交接", brief)
        for word in ("支持离线旅行", "(WORKFLOW.md)", "(DECISIONS.md)"):
            self.assertIn(word, brief)
        workflow = (docs / "WORKFLOW.md").read_text()
        for word in ("协作与交接", "未提交", "重评", "重提", "验证", "按需建档"):
            self.assertIn(word, workflow)
        state = docs / "STATE.md"
        self.assertIn("(changes/offline.md)", state.read_text())
        for path in isolated.rglob("*.md"):
            if ".caw" in path.parts:
                continue  # Template placeholders are filled only in live documents.
            self.assertNotRegex(path.read_text(), r"SKILL\.md|caw-flow|memory\.py|\{\{\w+\}\}")
        with state.open("a") as stream:
            stream.write("\n已验证离线缓存，待检查重新联网。\n")
        self.assertIn("待检查重新联网", (copytree(isolated, self.base / "下一位") /
                                 "docs/STATE.md").read_text())

    def test_long_inventory_is_persistent_and_incremental(self):
        (self.project / "README.md").write_text("只给读者")
        for i in range(1, 15):
            (self.project / f"资料{i:02d}.md").write_text("候选原文")
        self.call("adopt", "--apply")
        self.assertIn("(SOURCES.md)", self.call("context"))
        inventory = self.project / "docs/SOURCES.md"
        before = inventory.read_text()
        self.assertIn("读者说明", before)
        self.assertNotIn("只给读者", before)
        for i in range(1, 15):
            self.assertEqual(before.count(f"资料{i:02d}.md"), 1)
        (self.project / "late.md").write_text("新资料")
        self.assertIn("接入未完成", self.call("adopt", "--apply"))
        self.assertEqual(inventory.read_text(), before)
        self.call("adopt", "--merge", "--apply")
        self.assertTrue(inventory.read_text().startswith(before))
        self.assertIn("late.md", inventory.read_text())
        self.assertIn("无需写入", self.call("adopt", "--merge", "--apply"))
        self.call("check")

    def test_explicit_merge_preserves_original_bytes_and_existing_entries(self):
        files = {"AGENTS.md": "[当前](docs/STATE.md) [背景](docs/PROJECT.md)",
                 "AGENTS.override.md": "先跑单元测试\r\n", "CLAUDE.md": "@AGENTS.md\n",
                 "docs/PROJECT.md": "# 原约定\r\n", "docs/STATE.md": "先调研",
                 "old.md": "仍需核实", "README.md": "原说明"}
        for rel, content in files.items():
            path = self.project / rel
            path.parent.mkdir(exist_ok=True)
            path.write_bytes(content.encode())
        self.assertIn("AGENTS.override.md", self.call("check", ok=False))
        preview = self.call("adopt", "--merge")
        self.assertIn("拟追加 · docs/PROJECT.md", preview)
        self.assertIn("old.md", preview)
        for rel, content in files.items():
            self.assertEqual((self.project / rel).read_bytes(), content.encode())
        self.call("adopt", "--merge", "--apply")
        for rel, content in files.items():
            self.assertTrue((self.project / rel).read_bytes().startswith(content.encode()))
        self.assertEqual((self.project / "CLAUDE.md").read_text(), "@AGENTS.md\n")
        self.assertEqual((self.project / "README.md").read_text(), "原说明")
        self.assertIn("转阶段", (self.project / "AGENTS.md").read_text())
        self.assertIn("old.md", (self.project / "docs/SOURCES.md").read_text())
        self.assertIn("无需写入", self.call("adopt", "--merge", "--apply"))
        self.call("check")

    def test_entry_examples_and_external_skill_are_not_navigation(self):
        self.call("init", "--apply")
        claude = self.project / "CLAUDE.md"
        claude.write_text("@wrong.md\n```md\n@AGENTS.md\n```\n`[背景](docs/PROJECT.md)`")
        issues = self.call("check", ok=False)
        self.assertIn("wrong.md", issues)
        self.assertIn("CLAUDE.md 无法到达 docs/PROJECT.md", issues)
        claude.write_text("@AGENTS.md\n")
        (self.project / "SKILL.md").write_text("[当前](docs/STATE.md)")
        (self.project / "AGENTS.md").write_text("[指引](SKILL.md)")
        self.assertIn("AGENTS.md 无法到达 docs/STATE.md", self.call("check", ok=False))

    def test_repair_detached_tasks_decisions_and_split_pages(self):
        self.call("init", "--apply")
        docs = self.project / "docs"
        split = docs / "changes/sync"
        split.mkdir(parents=True)
        (split / "proposal.md").write_text("只做同步")
        (split / "tasks.md").write_text("验证断网")
        (split.parent / "export.md").write_text("另一任务")
        (docs / "DECISIONS.md").write_text("保留本地副本")
        errors = self.call("check", ok=False)
        for name in ("sync/proposal.md", "sync/tasks.md", "export.md", "DECISIONS.md"):
            self.assertIn(name, errors)
        self.call("adopt", "--merge", "--apply")
        self.call("check")
        self.assertIn("(tasks.md)", (split / "proposal.md").read_text())
        self.assertNotIn("tasks.md", (docs / "STATE.md").read_text())
        self.assertIn("无需写入", self.call("adopt", "--merge", "--apply"))

    def test_catalog_and_expand_all_optional_documents(self):
        catalog = (SKILL / "references/documents.md").read_text()
        for path in (SKILL / "templates").rglob("*.md"):
            self.assertIn(f"(../{path.relative_to(SKILL)})", catalog)
        self.call("init", "--apply")
        items = ("principles", "roadmap", "decisions", "spec:离线", "module:db",
                 "change:small", "design:sync", "tasks:sync", "handoff:sync",
                 "release:v1.0", "reference:field", "archive")
        preview = self.call("expand", *items)
        self.assertIn("拟新增 · docs/specs/overview.md", preview)
        self.assertIn("拟追加 · docs/STATE.md", preview)
        docs = self.project / "docs"
        self.assertEqual(len(list(docs.iterdir())), 3)
        self.call("expand", *items, "--apply")
        self.call("check")
        for rel in ("PRINCIPLES.md", "ROADMAP.md", "DECISIONS.md", "specs/离线.md",
                    "specs/overview.md", "architecture/db.md", "architecture/overview.md",
                    "changes/small.md", "changes/sync/proposal.md", "changes/sync/design.md",
                    "changes/sync/tasks.md", "changes/sync/handoff.md", "releases/v1.0.md",
                    "references/field.md", "changes/archive/index.md"):
            self.assertTrue((docs / rel).is_file(), rel)
        state = (docs / "STATE.md").read_text()
        self.assertEqual(state.count("## 在途任务索引"), 1)
        self.assertNotIn("archive", state)
        self.assertIn("无需写入", self.call("expand", *items, "--apply"))
        self.assertIn("无需写入", self.call("adopt", "--merge", "--apply"))

    def test_split_context_only_loads_selected_handoff(self):
        self.call("init", "--apply")
        self.call("expand", "handoff:sync", "tasks:sync", "design:sync", "handoff:export", "--apply")
        changes = self.project / "docs/changes"
        (changes / "sync/handoff.md").write_text("等待查明同步错误")
        (changes / "sync/tasks.md").write_text("复核冲突")
        (changes / "sync/design.md").write_text("详细技术设计")
        (changes / "export/handoff.md").write_text("授权导出")
        context = self.call("context", "--change", "sync")
        self.assertIn("等待查明同步错误", context)
        self.assertIn("复核冲突", context)
        self.assertNotIn("授权导出", context)
        self.assertNotIn("详细技术设计", context)
        (changes / "sync/tasks.md").unlink()
        self.assertIn("sync/tasks.md", self.call("check", ok=False))

    def test_invalid_expansion_leaves_no_partial_drafts(self):
        self.call("init", "--apply")
        for specs in (("spec:../outside",), ("module:overview",), ("unknown",),
                      ("change:archive",), ("change:sync", "tasks:sync")):
            self.call("expand", "roadmap", *specs, "--apply", ok=False)
        self.call("expand", "change:sync", "--apply")
        self.call("expand", "roadmap", "proposal:sync", "--apply", ok=False)
        self.assertFalse((self.project / "docs/ROADMAP.md").exists())
        self.assertFalse((self.project / "docs/changes/sync").exists())
        self.call("check")

    def test_existing_workflow_and_inventory_do_not_hide_missing_navigation(self):
        docs = self.project / "docs"
        (docs / "specs").mkdir(parents=True)
        (docs / "changes").mkdir()
        (docs / "PROJECT.md").write_text("# 原有背景")
        (docs / "WORKFLOW.md").write_text("先核对既有测试并写回进展。")
        (docs / "SOURCES.md").write_text("[撤销规格](specs/cancel.md)")
        (docs / "specs/cancel.md").write_text("# 撤销条件")
        (docs / "changes/README.md").write_text("# 如何组织变更")
        self.call("adopt", "--merge", "--apply")
        self.call("check")
        background = (docs / "PROJECT.md").read_text()
        self.assertIn("(WORKFLOW.md)", background)
        self.assertIn("(specs/cancel.md)", background)
        self.assertNotIn("## 协作与交接", background)
        workflow = (docs / "WORKFLOW.md").read_text()
        self.assertTrue(workflow.startswith("先核对既有测试并写回进展。"))
        self.assertIn("## 按需建档", workflow)
        self.assertNotIn("README", (docs / "STATE.md").read_text())
        self.assertIn("无需写入", self.call("adopt", "--merge"))

    def test_archived_change_does_not_reappear_as_active(self):
        self.call("init", "--apply")
        self.call("expand", "archive", "--apply")
        archive = self.project / "docs/changes/archive"
        (archive / "done.md").write_text("已交付")
        with (archive / "index.md").open("a") as stream:
            stream.write("\n[已完成](done.md)\n")
        self.call("check")
        self.assertIn("无需写入", self.call("adopt", "--merge", "--apply"))
        self.assertNotIn("done.md", (self.project / "docs/STATE.md").read_text())

    def test_initial_files_alone_describe_every_optional_page_and_parent(self):
        """Build every page from the project's own links and templates, with the Skill absent."""
        self.call("init", "--apply")
        live = [p for p in self.project.rglob("*.md") if ".caw" not in p.parts]
        self.assertEqual(len(live), 5)
        library = self.project / ".caw/templates"
        templates = {p.relative_to(library): p.read_bytes() for p in library.rglob("*.md")}
        self.assertEqual(len(templates), 22)
        self.assertEqual(templates, {p.relative_to(SKILL / "templates"): p.read_bytes()
                                     for p in (SKILL / "templates").rglob("*.md")})
        package = self.script.parents[1]
        moved = package.rename(self.base / "removed")
        self.assertFalse(self.script.exists())
        docs = self.project / "docs"
        rows = [line.strip("|").split("|") for line in (docs / "WORKFLOW.md").read_text().splitlines()
                if line.startswith("| `")]
        created = set()
        for row in rows:
            name, trigger, contents, parent, source = (item.strip(" `") for item in row)
            self.assertTrue(trigger and contents)
            original = (docs / re.search(r"\]\(([^)]+)\)", source)[1]).resolve()
            self.assertTrue(original.is_relative_to(library.resolve()))
            # Use different topics for a single-page task and a split task.
            topic = "small" if name == "changes/<主题>.md" else "sync"
            target = re.sub(r"<[^>]+>", topic, name)
            owner = docs / re.sub(r"<[^>]+>", topic, parent)
            self.assertTrue(owner.is_file(), owner)
            path = docs / target
            self.assertTrue(path.resolve().is_relative_to(docs.resolve()))
            self.assertFalse(path.exists())
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(original.read_bytes())
            self.assertTrue(path.read_text().startswith("# "))
            with owner.open("a") as stream:
                stream.write(f"\n- [{target}]({path.relative_to(owner.parent).as_posix()})\n")
            created.add(target)
        self.assertEqual(created, {
            "PRINCIPLES.md", "ROADMAP.md", "DECISIONS.md", "SOURCES.md",
            "specs/overview.md", "specs/sync.md", "architecture/overview.md",
            "architecture/sync.md", "changes/small.md", "changes/sync/proposal.md",
            "changes/sync/design.md", "changes/sync/tasks.md", "changes/sync/handoff.md",
            "references/sync.md", "releases/sync.md", "changes/archive/index.md"})
        self.assertEqual(templates, {p.relative_to(library): p.read_bytes()
                                     for p in library.rglob("*.md")})
        moved.rename(package)
        self.call("check")
        self.assertIn("无需写入", self.call("expand", "principles", "roadmap", "decisions",
                      "spec:sync", "module:sync", "change:small", "design:sync", "tasks:sync",
                      "handoff:sync", "release:sync", "reference:sync", "archive"))

    def test_previous_inline_workflow_is_preserved_and_new_file_is_required(self):
        self.call("init", "--apply")
        docs = self.project / "docs"
        (docs / "WORKFLOW.md").unlink()
        project = docs / "PROJECT.md"
        previous = "# 项目背景\n\n## 协作与交接\n\n发布前需要两人核实。\n"
        project.write_text(previous)
        self.assertIn("WORKFLOW.md", self.call("check", ok=False))
        preview = self.call("adopt", "--merge")
        self.assertIn("项目特有规则", preview)
        self.assertIn("拟新增 · docs/WORKFLOW.md", preview)
        self.assertFalse((docs / "WORKFLOW.md").exists())
        self.call("adopt", "--merge", "--apply")
        self.assertTrue(project.read_text().startswith(previous))
        self.assertIn("(WORKFLOW.md)", project.read_text())
        self.assertIn("无需写入", self.call("adopt", "--merge"))
        self.call("check")

    def test_local_template_wins_and_missing_templates_are_repaired(self):
        preview = self.call("init")
        self.assertIn(".caw/templates/specs/feature.md", preview)
        self.assertFalse((self.project / ".caw").exists())
        self.call("init", "--apply")
        self.assertIn("无需写入", self.call("init", "--apply"))
        library = self.project / ".caw/templates"
        custom = library / "specs/feature.md"
        custom.write_text("# 规格\n\n## 项目专有的核验步骤\n")
        missing = library / "changes/design.md"
        missing.unlink()
        self.assertIn(".caw/templates/changes/design.md", self.call("check", ok=False))
        self.assertIn("拟新增 · .caw/templates/changes/design.md", self.call("adopt", "--merge"))
        self.assertFalse(missing.exists())
        self.call("adopt", "--apply")
        self.assertEqual(missing.read_bytes(), (SKILL / "templates/changes/design.md").read_bytes())
        self.assertIn("无需写入", self.call("adopt", "--merge"))
        self.call("expand", "spec:offline", "--apply")
        self.assertIn("项目专有的核验步骤", (self.project / "docs/specs/offline.md").read_text())
        self.assertNotIn("项目专有的核验步骤", self.call("context"))
        self.assertIn("项目专有的核验步骤", custom.read_text())
        self.call("check")

    def test_adopt_upgrades_previous_workflow_without_replacing_it(self):
        docs = self.project / "docs"
        docs.mkdir()
        old = "# 协作与交接\n\n## 按需建档\n\n已有约定\n"
        workflow = docs / "WORKFLOW.md"
        workflow.write_text(old)
        self.call("adopt", "--apply")
        self.assertEqual(workflow.read_text(), old)
        self.assertIn("项目模板位置", self.call("check", ok=False))
        self.call("adopt", "--merge", "--apply")
        self.assertTrue(workflow.read_text().startswith(old))
        self.assertEqual(workflow.read_text().count("## 项目模板"), 1)
        self.assertIn("无需写入", self.call("adopt", "--merge"))
        self.assertNotIn(".caw/templates", (docs / "PROJECT.md").read_text())
        self.call("check")

    def test_template_directory_cannot_redirect_initialization(self):
        library = self.project / ".caw/templates"
        library.mkdir(parents=True)
        (library / "specs").symlink_to(self.base, target_is_directory=True)
        self.call("init", "--apply", ok=False)
        self.assertFalse((self.base / "feature.md").exists())
        self.assertFalse((library / "AGENTS.md").exists())
        self.assertFalse((self.project / "AGENTS.md").exists())

    def test_local_template_cannot_serve_as_live_navigation(self):
        self.call("init", "--apply")
        (self.project / "AGENTS.md").write_text("[旧示例](.caw/templates/CHANGE.md)")
        (self.project / ".caw/templates/CHANGE.md").write_text("[状态](../../docs/STATE.md)")
        self.assertIn("AGENTS.md 无法到达 docs/STATE.md", self.call("check", ok=False))

    def test_ignored_project_templates_are_reported_without_editing_git_rules(self):
        subprocess.run(["git", "init", "-q"], cwd=self.project, check=True)
        ignore = self.project / ".gitignore"
        ignore.write_text("/.caw/\n")
        self.assertIn("Git 忽略", self.call("init", "--apply"))
        self.assertIn("Git 忽略", self.call("check"))
        self.assertEqual(ignore.read_text(), "/.caw/\n")

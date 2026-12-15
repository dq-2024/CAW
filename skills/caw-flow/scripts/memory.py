"""Optional Markdown helpers for independent project handoffs. Python 3.9+."""
import argparse
from datetime import date, datetime
from html import escape
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
from urllib.parse import quote, unquote

sys.dont_write_bytecode = True
import continuity

TEMPLATES = Path(__file__).resolve().parents[1] / "templates"
LOCAL_TEMPLATES = Path(".caw/templates")
PROJECT, STATE, SOURCES = map(Path, ("docs/PROJECT.md", "docs/STATE.md", "docs/SOURCES.md"))
AGENTS, CLAUDE, OVERRIDE, NESTED = map(
    Path, ("AGENTS.md", "CLAUDE.md", "AGENTS.override.md", ".claude/CLAUDE.md"))
ENTRIES = (AGENTS, CLAUDE, OVERRIDE, NESTED)
CHANGES = Path("docs/changes")
WORKFLOW = Path("docs/WORKFLOW.md")
DOCS = {
    "principles": "PRINCIPLES.md", "roadmap": "ROADMAP.md",
    "decisions": "DECISIONS.md", "specs": "specs/overview.md",
    "architecture": "architecture/overview.md", "archive": "changes/archive/index.md",
}
DETAILS = {
    "spec": ("specs/feature.md", "specs/{key}.md", "specs"),
    "module": ("architecture/module.md", "architecture/{key}.md", "architecture"),
    "change": ("CHANGE.md", "changes/{key}.md", "state"),
    "proposal": ("changes/proposal.md", "changes/{key}/proposal.md", "state"),
    "release": ("releases/version.md", "releases/{key}.md", "project"),
    "reference": ("references/source.md", "references/{key}.md", "project"),
}
for page in ("design", "tasks", "handoff"):
    DETAILS[page] = (f"changes/{page}.md", "changes/{key}/" + page + ".md", "proposal")
ROOT_DOCS = {Path("docs") / value for value in DOCS.values()} | {WORKFLOW}
TEMPLATE_NAMES = sorted({"AGENTS.md", "CLAUDE.md", "PROJECT.md", "STATE.md", "WORKFLOW.md",
                         "SOURCES.md", "DECISION.md", *DOCS.values(),
                         *(source for source, _, _ in DETAILS.values())})


def inside(root, path):
    target = root / path
    if not target.resolve().is_relative_to(root):
        raise ValueError(f"路径超出项目 · {path}")
    for part in (target, *target.parents):
        if part == root:
            break
        if part.is_symlink():
            raise ValueError(f"请先核对符号链接 · {path}")
    return target


def read(root, rel):
    path = inside(root, rel)
    if not path.exists():
        return None
    if not path.is_file():
        raise ValueError(f"目标不是普通文件 · {rel}")
    return path.read_bytes().decode("utf-8")


def template(root, filename, **values):
    rel = LOCAL_TEMPLATES / filename
    text = read(root, rel)
    if text is None:
        text = (TEMPLATES / filename).read_text(encoding="utf-8")
    if not text.strip():
        raise ValueError(f"模板为空，请核对 {rel}")
    try:
        return re.sub(r"\{\{(\w+)\}\}", lambda m: values[m[1]], text)
    except KeyError as error:
        raise ValueError(f"{rel} 有未知模板字段 {error}") from error


def link(source, dest, label=None):
    label = label or re.sub(r"[\[\]\\\r\n]", " ", dest.as_posix())
    href = quote(os.path.relpath(dest, source.parent), safe="/")
    return f"[{label}]({href})"


def references(rel, text):
    """Local inline links and standalone instruction imports, outside code."""
    fence = None
    for line in text.splitlines():
        marker = re.match(r"^\s*(`{3,}|~{3,})", line)
        if marker:
            if not fence:
                fence = marker[1]
            elif marker[1].startswith(fence):
                fence = None
            continue
        if fence:
            continue
        line = re.sub(r"`[^`]*`", "", line)
        hrefs = re.findall(r"\]\((?:<([^>]+)>|([^\s)]+))(?:\s+\"[^\"]*\")?\)", line)
        paths = [a or b for a, b in hrefs]
        if rel in ENTRIES and re.fullmatch(r"@\S+", line.strip()):
            paths.append(line.strip()[1:])
        for href in paths:
            name = unquote(href.split("#")[0])
            if not name or re.match(r"^[a-zA-Z][\w+.-]*:", name):
                continue
            yield Path(os.path.normpath(rel.parent / name))


def candidates(root):
    """Inventory filenames only. The agent reviews the contents and authority."""
    for base, dirs, names in os.walk(root):
        dirs[:] = sorted(d for d in dirs if not d.startswith(".")
                         and d not in {"node_modules", "vendor", "dist", "build", "target"}
                         and not (Path(base) / d).is_symlink()
                         and not (Path(base) / d / ".git").exists()
                         and not (Path(base) / d / "SKILL.md").is_file())
        for name in sorted(names):
            file = Path(base) / name
            rel = file.relative_to(root)
            if (file.suffix.lower() in {".md", ".mdx", ".rst"} and not name.startswith(".")
                    and rel not in {PROJECT, STATE, SOURCES, *ENTRIES}
                    and file.is_file() and not file.is_symlink()):
                yield rel


def active(rel):
    return (CHANGES in rel.parents and rel.parts[2] != "archive"
            and rel.name.lower() not in {"readme.md", "index.md"})


def change_entry(rel):
    return active(rel) and (rel.parent == CHANGES or rel.name == "proposal.md")


def index_section(text, links, title="相关文档"):
    if not links:
        return ""
    heading = "## " + title
    headings = re.findall(r"^#{1,2} .+$", text, re.MULTILINE)
    return links if headings and headings[-1] == heading else heading + "\n\n" + links


def append(text, section):
    return text + ("\n" if text.endswith("\n") else "\n\n") + section.rstrip() + "\n"


def warn_ignored_templates(root):
    if not (root / ".git").exists():
        return
    try:
        result = subprocess.run(["git", "--no-optional-locks", "-c", "core.fsmonitor=false",
                                 "check-ignore", "--stdin"], cwd=root, text=True,
                                input="".join(f"{LOCAL_TEMPLATES}/{n}\n" for n in TEMPLATE_NAMES),
                                capture_output=True, timeout=5)
    except (OSError, subprocess.TimeoutExpired):
        return
    if result.returncode == 0:
        print("提醒 · Git 忽略了部分项目模板，换工作副本前请核对忽略规则及同步范围。")


def publish(root, files, apply):
    """Preflight all targets, then create exclusively or append to reviewed originals."""
    for rel, (before, _) in files.items():
        if read(root, rel) != before:
            raise ValueError(f"{rel} 已变化，请重新预览")
        if before is not None and inside(root, rel).stat().st_nlink > 1:
            raise ValueError(f"{rel} 有多个硬链接，请手工合并")
    for rel, (before, after) in files.items():
        action = "新增" if before is None else "追加"
        added = after[len(before or ""):]
        if not apply:
            print(f"拟{action} · {rel}")
            if LOCAL_TEMPLATES not in rel.parents:
                print(added.rstrip())
            continue
        path = inside(root, rel)
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("xb" if before is None else "ab") as stream:
            stream.write(added.encode("utf-8"))
        print(f"已{action} · {rel}")
    if not files:
        print("无需写入。")
    if not apply:
        print("仅预览，未写入。")


def expand(root, args):
    """Plan only requested documents and their local navigation links."""
    files, forms = {}, {}
    for required in (PROJECT, STATE):
        if not read(root, required):
            raise ValueError(f"请先建立 {required}")

    def ensure(spec):
        role, _, key = spec.partition(":")
        if spec in DOCS:
            source = DOCS[role]
            dest, parent = Path("docs") / source, PROJECT
        elif role in DETAILS and re.fullmatch(r"[\w-]+(?:\.[\w-]+)*", key):
            if (key.lower() in {"readme", "index"}
                    or (role in {"module", "spec"} and key.lower() == "overview")
                    or (role in {"change", "proposal", "design", "tasks", "handoff"}
                        and (key.lower() == "archive" or "." in key))):
                raise ValueError(f"请更换主题名 · {spec}")
            source, pattern, owner = DETAILS[role]
            dest = Path("docs") / pattern.format(key=key)
            if active(dest):
                single = role == "change"
                other = CHANGES / (key if single else key + ".md")
                if forms.setdefault(key.casefold(), single) != single or inside(root, other).exists():
                    raise ValueError(f"已有另一种形式的变更 · {other}，请先核对并迁移")
            if owner in {"state", "project"}:
                parent = STATE if owner == "state" else PROJECT
            else:
                parent = ensure("proposal:" + key if owner == "proposal" else owner)
        else:
            raise ValueError(f"未知类型或主题名 · {spec}，见 expand --help")
        old = read(root, dest)
        if old is None and dest not in files:
            body = template(root, source)
            if key:
                body = body.replace("# ", f"# {key} · ", 1)
            files[dest] = (None, body)
        if parent not in files:
            text = read(root, parent)
            if text is None:
                raise ValueError(f"请先建立 {parent}")
            files[parent] = (text, text)
        before, content = files[parent]
        if dest not in references(parent, content):
            title = "在途任务索引" if parent == STATE else "相关文档"
            section = index_section(content, "- " + link(parent, dest) + " · 待整理", title)
            files[parent] = (before, append(content, section))
        return dest

    for spec in args.documents:
        ensure(spec)
    publish(root, {p: pair for p, pair in files.items() if pair[0] != pair[1]}, args.apply)


def prepare(root, args):
    adopting = args.action == "adopt"
    folder = inside(root, LOCAL_TEMPLATES.parent)
    legacy = folder.exists() and any(p.name != "templates" and not p.name.startswith(".")
                                     for p in folder.iterdir())
    if not adopting and (legacy or (root / OVERRIDE).exists()):
        raise ValueError("发现旧管理记录或覆盖指引，请先用 adopt 盘点。")
    if legacy:
        print("发现 .caw/ 中的其他记录，仅作历史线索，保留原文。")
    existing = {p: read(root, p) for p in (*ENTRIES, PROJECT, STATE, WORKFLOW, SOURCES)}
    files = {}
    pending = []
    for name in TEMPLATE_NAMES:
        rel = LOCAL_TEMPLATES / name
        if read(root, rel) is None:
            files[rel] = (None, (TEMPLATES / name).read_bytes().decode("utf-8"))

    def offer(rel, content):
        old = existing[rel]
        if old is None:
            files[rel] = (None, content)
        elif content.strip():
            if args.merge:
                files[rel] = (old, append(old, content))
            else:
                pending.append(rel)
                print(f"保留 · {rel}，待合并以下内容\n{content.strip()}")

    def refs(rel):
        return set(references(rel, existing[rel] or ""))

    docs = list(candidates(root)) if adopting else []
    state_refs, project_refs = refs(STATE), refs(PROJECT)
    if existing[WORKFLOW] is None or adopting:
        source = (TEMPLATES / "WORKFLOW.md").read_text(encoding="utf-8")
        workflow = existing[WORKFLOW]
        additions = []
        if workflow is None:
            workflow = template(root, "WORKFLOW.md")
            additions.append(workflow.rstrip())
        heading = "## 阶段保存、交接与接手"
        if heading not in workflow:
            additions.append(source[source.index(heading):source.index("## 何时调整")].rstrip())
        if "## 按需建档" not in workflow or ".caw/templates" not in workflow:
            heading = "## 按需建档" if "## 按需建档" not in workflow else "## 项目模板"
            additions.append(source[source.index(heading):].rstrip())
        if additions:
            offer(WORKFLOW, "\n\n".join(additions) + "\n")
    if "## 协作与交接" in (existing[PROJECT] or ""):
        print("PROJECT 内仍有协作约定。请核对并将项目特有规则合并到 WORKFLOW，保留原文直至确认。")
    tasks = [p for p in docs if change_entry(p) and p not in state_refs]
    # Candidate links don't promote a document into the current project contract.
    direct = [p for p in docs if p in ROOT_DOCS and p != WORKFLOW and p not in project_refs]
    linked = project_refs | state_refs | set(direct) | {WORKFLOW}
    for p in docs:
        if p in ROOT_DOCS or change_entry(p):
            linked.update(references(p, read(root, p)))
    # Existing split changes keep a single entry in STATE. Repair child links in place.
    for task in docs:
        if not change_entry(task) or task.parent == CHANGES:
            continue
        existing[task] = read(root, task)
        children = [p for p in docs if p.parent == task.parent and p != task]
        missing = [p for p in children if p not in refs(task)]
        links = "\n".join(f"- {link(task, p)} · 待核实" for p in missing)
        offer(task, index_section(existing[task], links))
    for p in docs:
        if p not in linked and p.parts[:2] in (("docs", "specs"), ("docs", "architecture"),
                                               ("docs", "releases"), ("docs", "references")):
            direct.append(p)
            linked.add(p)
    inventoried = linked | refs(SOURCES)
    material = [p for p in docs if p not in inventoried and not active(p)]
    for p in docs:
        print(f"盘点 · {p}")
    # Keep long or incremental inventories out of the short project brief.
    separate = (existing[PROJECT] is not None or existing[SOURCES] is not None
                or len(material) > 12)
    owner = SOURCES if separate else PROJECT
    links = []
    for path in material:
        note = "读者说明，供核对对外用法" if path.stem.casefold() == "readme" else "待核实"
        links.append(f"- {link(owner, path)} · {note}")
    inventory = "\n".join(links)
    if separate and links:
        heading = template(root, "SOURCES.md") + "\n"
        offer(SOURCES, (heading if existing[SOURCES] is None else "") + inventory + "\n")
    additions = [f"- {link(PROJECT, p)} · 待核实" for p in direct]
    if (existing[SOURCES] is not None or SOURCES in files) and SOURCES not in project_refs:
        additions.append("- " + link(PROJECT, SOURCES, "待核实资料清单"))
    if existing[PROJECT] is None:
        if not separate and links:
            additions.extend(["以下只列出原文位置，核实后按用途保留链接。", inventory])
        offer(PROJECT, template(root, "PROJECT.md", name=" ".join(root.name.splitlines()),
              goal=args.goal or "项目目标待确认。",
              references="\n\n".join(additions) or "有依据时在此链接原文和重要决定。"))
    else:
        if WORKFLOW not in project_refs:
            additions.append("- " + link(PROJECT, WORKFLOW, "协作与交接"))
        offer(PROJECT, index_section(existing[PROJECT], "\n".join(additions)))

    lines = "\n".join("- " + link(STATE, p) + " · 待核实进度及范围" for p in tasks)
    if existing[STATE] is None:
        offer(STATE, template(root, "STATE.md", name=" ".join(root.name.splitlines()),
              date=date.today().isoformat(), tasks=index_section("", lines, "在途任务索引"),
              focus="核对原有资料与在途工作。" if adopting else "确定首个可验证的交付目标。",
              next="确认现行要求并列出冲突。" if adopting else "明确第一项验收场景与本次工作范围。").rstrip() + "\n")
    else:
        missing = []
        if PROJECT not in state_refs:
            missing.append(link(STATE, PROJECT, "项目背景"))
        if lines:
            missing.append(index_section(existing[STATE], lines, "在途任务索引"))
        offer(STATE, "\n\n".join(missing))

    agents = template(root, "AGENTS.md")
    special = any(existing[p] is not None for p in (CLAUDE, NESTED, OVERRIDE))
    if existing[AGENTS] is None:
        if not special or args.merge:
            original = [link(AGENTS, p) for p in (CLAUDE, NESTED)
                        if existing[p] and AGENTS not in refs(p)]
            prior = "先核对已有项目指引 " + "、".join(original) + "。\n\n" if original else ""
            offer(AGENTS, prior + agents)
        else:
            pending.append(AGENTS)
            print("已有其他入口，保留原行为。新增 AGENTS.md 前请确认不会遮蔽原指引。")
    for rel in ENTRIES:
        text = existing[rel]
        if text is None:
            continue
        if rel in (CLAUDE, NESTED) and AGENTS in refs(rel):
            continue
        parts = []
        if not {STATE, PROJECT}.issubset(refs(rel)):
            parts.append(f"接手先读 {link(rel, STATE, '当前状态')}，按需查阅"
                         f"{link(rel, PROJECT, '项目背景')}。"
                         "切换或收尾时写回进展、验证缺口和下一步。")
        if WORKFLOW not in refs(rel):
            parts.append(f"建档、调整阶段或交接时查{link(rel, WORKFLOW, '协作与交接')}。")
        if "阶段保存" not in text:
            parts.append("关键进展做阶段保存，暂停或切换任务前完成交接。接手时简述目标、现场变化、验证缺口和下一步，授权明确且无冲突就继续。")
        if not re.search(r"转阶段|阶段变化|阶段转换|阶段变更", text):
            parts.append("普通讨论与局部修复直接处理。项目可能转阶段或重要拆分前，"
                         "一次说明理由与文件变化，确认后再调整。已明确的事项不重复问。")
        if "## 独立判断" not in text:
            parts.append("## 独立判断" + (TEMPLATES / "AGENTS.md").read_text(
                encoding="utf-8").split("## 独立判断", 1)[1])
        offer(rel, "\n\n".join(parts))
    if existing[CLAUDE] is None and existing[NESTED] is None and (
            AGENTS in files or existing[AGENTS] == agents or args.merge):
        offer(CLAUDE, template(root, "CLAUDE.md"))
    publish(root, files, args.apply)
    warn_ignored_templates(root)
    if pending:
        print("接入未完成 · 请先预览 adopt --merge，经确认后追加，或手工合并缺失的导航与约定。")


def check(root):
    issues = []
    for name in TEMPLATE_NAMES:
        rel = LOCAL_TEMPLATES / name
        if not (read(root, rel) or "").strip():
            issues.append(f"项目模板缺失或为空 · {rel}")
    # Count only real navigation, never examples in code or the candidate inventory.
    entries = [p for p in ENTRIES if inside(root, p).exists()]
    if AGENTS not in entries and OVERRIDE not in entries:
        issues.append("缺少可用的 AGENTS 入口，请核对现有指引后合并导航")
    for p in (STATE, PROJECT, WORKFLOW):
        if not inside(root, p).is_file():
            issues.append(f"缺少 {p}")
    groups = {"changes", "specs", "architecture", "releases", "references"}
    known = {p for p in candidates(root) if p.suffix.lower() == ".md" and (
        p in ROOT_DOCS or (len(p.parts) >= 3 and p.parts[0] == "docs" and p.parts[1] in groups
                           and p.name.lower() not in {"readme.md", "index.md"}))}
    graph = {}
    todo = [*entries, PROJECT, STATE, WORKFLOW, *known]
    if inside(root, SOURCES).is_file():
        todo.append(SOURCES)
    while todo:
        rel = todo.pop()
        if rel in graph:
            continue
        graph[rel] = set()
        text = read(root, rel)
        if text is None:
            continue
        if not text.strip():
            issues.append(f"{rel} 内容为空")
        if re.search(r"\{\{\w+\}\}", text):
            issues.append(f"{rel} 存在未替换的模板字段")
        if rel == STATE or active(rel):
            try:
                continuity.verify_records(text)
            except ValueError as error:
                issues.append(f"{rel} · {error}")
        for dest in references(rel, text):
            if dest.is_absolute() or ".." in dest.parts or dest.parts[:1] in [
                    (".git",), (".archive",)]:
                issues.append(f"{rel} 非项目内引用 · {dest}")
                continue
            path = inside(root, dest)
            if not path.exists():
                issues.append(f"{rel} 引用不可用 · {dest}")
                continue
            # Avoid using an installed skill or a candidate file as a route to project memory.
            if (rel == SOURCES or "skills" in dest.parts or dest.name == "SKILL.md"
                    or dest.parts[:1] == (".caw",)):
                continue
            graph[rel].add(dest)
            if path.is_file() and dest.suffix.lower() == ".md" and dest.name.lower() != "readme.md":
                todo.append(dest)

    def reachable(start):
        seen, pending = set(), [start]
        while pending:
            p = pending.pop()
            if p not in seen:
                seen.add(p)
                pending.extend(graph.get(p, ()))
        return seen

    for entry in entries:
        for missing in sorted({STATE, PROJECT, WORKFLOW} - reachable(entry)):
            issues.append(f"{entry} 无法到达 {missing}，请核对入口或预览 adopt --merge")
    if not entries:
        issues.append("没有项目接手入口")
    if WORKFLOW not in graph.get(PROJECT, set()):
        issues.append("请从 PROJECT 链接 docs/WORKFLOW.md")
    if ".caw/templates" not in (read(root, WORKFLOW) or ""):
        issues.append("请在 WORKFLOW 指明项目模板位置 .caw/templates，或预览 adopt --merge")
    background, current = reachable(PROJECT), reachable(STATE)
    tasks = graph.get(STATE, set())
    if inside(root, SOURCES).is_file() and SOURCES not in background:
        issues.append(f"{PROJECT} 未链接待核实清单 {SOURCES}")
    for rel in sorted(known):
        if active(rel):
            if rel.parent == CHANGES and (root / rel.with_suffix("")).is_dir():
                issues.append(f"变更同时存在单页与目录 · {rel}")
            if change_entry(rel) and rel not in tasks:
                issues.append(f"{STATE} 未直接列出在途变更 · {rel}")
            elif not change_entry(rel) and rel not in graph.get(rel.parent / "proposal.md", set()):
                issues.append(f"变更入口 proposal.md 未链接 · {rel}")
            elif rel not in current:
                issues.append(f"{STATE} 无法到达在途变更 · {rel}")
        elif rel not in background and rel not in current:
            issues.append(f"缺少资料导航 · {rel}")
    if issues:
        raise ValueError("\n".join(issues))
    print("入口、记录、项目模板与本地链接检查通过。请另核对事实、权限及待确认来源。")
    warn_ignored_templates(root)


def selected_change(root, change):
    if not re.fullmatch(r"[\w-]+", change) or change.lower() in {"archive", "index", "readme"}:
        raise ValueError("请提供变更主题，不含目录或后缀。")
    single = CHANGES / (change + ".md")
    folder = CHANGES / change
    if inside(root, single).is_file():
        if inside(root, folder).is_dir():
            raise ValueError("同一主题同时有单文件和目录，请核对有效记录。")
        return [single]
    return [folder / name for name in ("proposal.md", "handoff.md", "tasks.md")
            if name == "proposal.md" or inside(root, folder / name).is_file()]


def save_summaries(root, updates, apply):
    """Replace only delimited summaries. Write the task before its short index."""
    for rel, (before, after) in updates.items():
        if not apply:
            print(f"拟更新 · {rel}")
        if read(root, rel) != before or inside(root, rel).stat().st_nlink != 1:
            raise ValueError(f"{rel} 已变化或存在硬链接，请先核对")
    if not apply:
        print("仅预览，未写入。")
        return
    for rel, (before, after) in updates.items():
        path = inside(root, rel)
        with tempfile.TemporaryDirectory(dir=path.parent) as tmp:
            draft = Path(tmp) / "record.md"
            draft.write_bytes(after.encode("utf-8"))
            draft.chmod(path.stat().st_mode & 0o777)
            if read(root, rel) != before:
                raise ValueError(f"{rel} 已并发修改，请核对任务与 STATE")
            draft.replace(path)
        print(f"已更新 · {rel}")


def continue_task(root, args):
    state = read(root, STATE)
    if not state or not read(root, PROJECT):
        raise ValueError("请先建立 STATE 和 PROJECT")
    entries = sorted({p for p in references(STATE, state) if change_entry(p)})
    change = args.change
    if change is not None and not change.strip():
        raise ValueError("请给出有效的变更主题")
    if not change and not args.project:
        if len(entries) > 1:
            choices = "、".join(str(p) for p in entries)
            raise ValueError(f"有多个在途任务，请用 --change 主题 选择，或 --project 仅处理项目。\n{choices}")
        if entries:
            entry = entries[0]
            change = entry.stem if entry.parent == CHANGES else entry.parent.name
    selected = selected_change(root, change) if change else [STATE]
    entry = selected[0]
    if change and entry not in entries:
        raise ValueError(f"STATE 未列出 {entry}，请先核对任务或用 expand 建立入口")
    pages = {p: read(root, p) for p in selected}
    for p, text in pages.items():
        if not text:
            raise ValueError(f"缺少可用的 {p}，请先核对记录")
        continuity.verify_records(text)
        if p != entry and p not in references(entry, pages[entry]):
            raise ValueError(f"{entry} 未链接 {p}，请先核对变更入口")
    if entry.name == "proposal.md":
        for p in references(entry, pages[entry]):
            if p.name in {"handoff.md", "tasks.md"} and p.parent == entry.parent and p not in pages:
                raise ValueError(f"缺少 {p}，请先核对变更入口")
    detail = entry.parent / "handoff.md"
    target = detail if detail in pages else entry
    text = pages[target]
    previous = continuity.block(text, continuity.PROGRESS)
    if not previous and target != entry:
        previous = continuity.block(pages[entry], continuity.PROGRESS)
    current, paths = continuity.snapshot(root, {STATE, target})
    print(f"接手位置 · {target}")
    if args.action == "resume":
        if not previous:
            print("没有标准记录，以下为已有原文。请先手工确认接手位置。")
        elif "### 阶段保存" in previous:
            print("最近一次为阶段保存，请复核未收尾的工作和验证缺口。")
        if previous:
            print(previous.split("\n", 1)[-1].rsplit("\n", 1)[0])
        for p, body in pages.items():
            original = body.replace(continuity.block(body, continuity.PROGRESS), "").strip()
            if original:
                print(f"\n── {p} ──\n{original}")
        continuity.compare(root, previous, current, paths)
        print("\n接手前核对 docs/PROJECT.md、关联要求和决定。复述目标、变化、验证缺口与下一步。"
              "旧记录不授予权限，依本次请求执行。")
        return
    title, body, next_step = continuity.record(args, previous, current)
    updated = continuity.update(text, args.action, body)
    continuity.verify_records(updated)
    updates = {target: (text, updated)}
    print(body)
    if change:
        summary = f"- {link(STATE, entry, change)} · {title} · 下一步 {next_step}"
        placeholder = "- " + link(STATE, entry) + " · 待整理"
        updates[STATE] = (state, continuity.put(state, "task-" + change, summary, placeholder))
        continuity.verify_records(updates[STATE][1])
        print(summary)
    save_summaries(root, updates, args.apply)


def context(root, change):
    selected = [STATE, PROJECT]
    if change:
        selected.extend(selected_change(root, change))
    for rel in selected:
        path = inside(root, rel)
        if not path.is_file():
            raise ValueError(f"未找到 {rel}，请先核对项目入口。")
        print(f"\n── {rel} ──\n{path.read_text(encoding='utf-8').rstrip()}")
    print("\n── 当前工作区 ──")
    if not (root / ".git").exists():
        print("当前目录无独立 Git 元数据，请直接核对文件。")
        return
    for args in (["status", "--short", "--branch"], ["log", "-1", "--oneline"]):
        try:
            result = subprocess.run(["git", "--no-optional-locks", "-c", "core.fsmonitor=false",
                                     "-c", "core.quotePath=false", *args],
                                    cwd=root, capture_output=True, text=True, timeout=10)
        except (OSError, subprocess.TimeoutExpired):
            print("Git 不可用，请直接核对当前项目文件。")
            return
        print(result.stdout.strip() if result.returncode == 0 else "无法读取 Git " + args[0])


def status(root):
    """Show recorded progress and a fresh Git snapshot for a chat summary."""
    gaps = []

    def source(rel):
        try:
            text = read(root, rel)
            if text and text.strip():
                return text
            gaps.append(f"缺少可用记录 · `{rel}`")
        except (OSError, ValueError) as error:
            gaps.append(f"无法读取 `{rel}` · {error}")
        return ""

    def progress(text, rel):
        try:
            return continuity.block(text, continuity.PROGRESS)
        except ValueError as error:
            gaps.append(f"`{rel}` · {error}")
            return ""

    def cell(text):
        return escape(text).replace("|", "&#124;").replace("[", "&#91;").replace("]", "&#93;") or "—"

    queried_at = datetime.now().astimezone().isoformat(timespec="seconds")
    state = source(STATE)
    project = source(PROJECT)
    print(f"# 项目状态\n\n查询于 {queried_at}\n")
    sources = [link(Path("."), path) for path, text in ((STATE, state), (PROJECT, project)) if text]
    if sources:
        print("项目原文 · " + " · ".join(sources) + "\n")

    print("## 记录中的任务与进展\n")
    rows = []
    unstructured = []
    if record := progress(state, STATE):
        rows.append(("项目级进展", STATE, record))
    entries = sorted({rel for rel in references(STATE, state)
                      if rel.suffix == ".md" and change_entry(rel)})
    for entry in entries:
        text = source(entry)
        record = progress(text, entry)
        detail = entry.parent / "handoff.md"
        if entry.name == "proposal.md" and detail in references(entry, text):
            if handoff := progress(source(detail), detail):
                record = handoff
                entry = detail
        name = entry.stem if entry.parent == CHANGES else entry.parent.name
        if record:
            rows.append((name, entry, record))
        else:
            unstructured.append(link(Path("."), entry, cell(name)))

    if rows:
        print("以 STATE 索引及任务原文为准。保存类型与时间仅表示记录来源。\n")
        print("| 记录 | 最近保存 | 已做与位置 | 未决事项 | 验证与缺口 | 下一步 |")
        print("| --- | --- | --- | --- | --- | --- |")
        for name, path, record in rows:
            title = re.search(r"^### (.+)$", record, re.MULTILINE)
            cells = [title[1].strip() if title else "查阅原文",
                     *(continuity.field(record, continuity.FIELDS[key])
                       for key in ("done", "pending", "verify", "next"))]
            cells = [link(Path("."), path, cell(name)), *(cell(value) for value in cells)]
            print("| " + " | ".join(cells) + " |")
        print()
    else:
        print("未找到结构化进展。项目级任务与讨论以 STATE 原文为准。\n")
    if unstructured:
        print("STATE 中需查阅原文以确认状态的变更 · " + " · ".join(unstructured) + "\n")

    print("## 当前工作区\n")
    current, paths = continuity.snapshot(root, set())
    if current:
        print(f"- 分支 `{current['分支']}` · 当前提交 `{current['基准提交']}`")
        print(f"- 未提交文件 {len(paths)} 项（跳过 `.archive` 与 `.caw/templates`）")
    else:
        print("无可用 Git 现场，请按文件核对。")
    if gaps:
        print("\n## 读取缺口\n")
        for gap in gaps:
            print(f"- {gap}")


def project_commands(modes):
    for action, summary in (("init", "初始化项目"), ("adopt", "盘点并接入旧项目"),
                            ("expand", "按需建立文档"), ("context", "查看交接和 Git 现场"),
                            ("status", "以 Markdown 查看项目进展与当前工作区"),
                            ("check", "检查项目入口、模板与链接"),
                            ("checkpoint", "保存阶段进展及下一步"),
                            ("handoff", "记录完整交接与验证缺口"),
                            ("resume", "只读接手并比对现场")):
        sub = modes.add_parser(action, help=summary)
        if action == "expand":
            sub.add_argument("root", type=Path, help="已有项目根目录")
        else:
            sub.add_argument("root", type=Path, nargs="?", default=Path("."),
                             help="项目根目录，省略时使用当前目录")
        if action in {"init", "adopt", "expand", "checkpoint", "handoff"}:
            sub.add_argument("--apply", action="store_true", help="写入预览中的文档变更")
        if action in {"checkpoint", "handoff", "resume"}:
            group = sub.add_mutually_exclusive_group()
            group.add_argument("--change", help="选择在途变更主题")
            group.add_argument("--project", action="store_true", help="仅处理项目级记录")
        if action in continuity.KINDS:
            for key, label in continuity.FIELDS.items():
                required = action == "handoff" or key in {"done", "next"}
                sub.add_argument("--" + key, help=label + ("（写入时必填）" if required else ""))
        if action in {"init", "adopt"}:
            sub.add_argument("--goal", help="已确认的项目目标")
        if action == "expand":
            sub.add_argument("documents", nargs="+", help="、".join(
                [*DOCS, *(key + ":主题" for key in DETAILS)]))
        if action == "adopt":
            sub.add_argument("--merge", action="store_true", help="预览或追加缺失的导航及协作约定")
        if action == "context":
            sub.add_argument("--change", help="指定要继续的变更")
        if action == "init":
            sub.set_defaults(merge=False)


def project_action(args):
    root = args.root.resolve(strict=True)
    if not root.is_dir() or root in (Path(root.anchor), Path.home().resolve()):
        raise ValueError("请指定独立项目目录。")
    if args.action == "check":
        check(root)
    elif args.action == "context":
        context(root, args.change)
    elif args.action == "status":
        status(root)
    elif args.action == "expand":
        expand(root, args)
    elif args.action in {"checkpoint", "handoff", "resume"}:
        continue_task(root, args)
    else:
        prepare(root, args)


if __name__ == "__main__":
    try:
        parser = argparse.ArgumentParser(description="CAW 项目记忆助手")
        project_commands(parser.add_subparsers(dest="action", required=True))
        project_action(parser.parse_args())
    except (OSError, ValueError, RuntimeError, subprocess.TimeoutExpired) as error:
        print(error, file=sys.stderr)
        sys.exit(1)

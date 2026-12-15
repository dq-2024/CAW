"""Small, replaceable Markdown summaries and read-only workspace comparison."""
from datetime import datetime
from hashlib import sha256
import os
from pathlib import Path
import re
import subprocess

FIELDS = {"done": "已做与位置", "verify": "验证与缺口", "pending": "未决事项",
          "scope": "目标与边界", "next": "下一步"}
KINDS = {"checkpoint": "阶段保存", "handoff": "工作交接"}
PROGRESS = "progress"
LAST = "last-handoff"


def git(root, *args):
    result = subprocess.run(["git", "--no-optional-locks", "-c", "core.fsmonitor=false",
                             "-c", "core.quotePath=false", *args], cwd=root,
                            capture_output=True, timeout=10)
    if result.returncode:
        raise ValueError("Git 读取失败")
    return result.stdout


def snapshot(root, excluded):
    """Persist only the branch, commit, count and digest. Never copy a patch or file list."""
    if not (root / ".git").exists():
        return {}, []
    try:
        data = git(root, "status", "--porcelain=v2", "--branch", "-z", "--no-renames",
                   "--untracked-files=all", "--", ".", ":(exclude).archive",
                   ":(exclude).caw/templates", *(":(exclude)" + str(p) for p in excluded))
        values, paths = {}, []
        digest = sha256()
        for row in data.split(b"\0"):
            if row.startswith(b"# branch.oid "):
                values["基准提交"] = row[13:].decode("ascii")
            if row.startswith(b"# branch.head "):
                values["分支"] = row[14:].decode("utf-8", "replace")
            if not row or row.startswith(b"# "):
                continue
            # Porcelain v2 includes both staging status and index object IDs.
            limit = {b"1": 8, b"u": 10, b"?": 1}.get(row[:1])
            if not limit:
                return {}, []
            raw = row.split(b" ", limit)[-1]
            path = Path(os.fsdecode(raw))
            if path.is_absolute() or ".." in path.parts:
                return {}, []
            digest.update(row + b"\0")
            try:
                st = (root / path).lstat()
                digest.update(f"{st.st_size}/{st.st_mtime_ns}/{st.st_mode}".encode())
            except FileNotFoundError:
                digest.update(b"deleted")
            paths.append(raw.decode("utf-8", "replace"))
        if len(values) != 2:
            return {}, []
        values["工作区"] = f"{len(paths)} 项 · {digest.hexdigest()[:20]}"
        return values, paths
    except (OSError, ValueError, subprocess.TimeoutExpired):
        return {}, []


def field(body, label):
    match = re.search(r"^- " + label + "　(.+)$", body, re.MULTILINE)
    return match[1].strip() if match else ""


def compare(root, previous, current, paths):
    print("\n── 现场复核 ──")
    if not current:
        print("无 Git 现场或读取失败。请按文件核对，无法自动判断变化。")
        return
    print(f"当前分支 {current['分支']} · 提交 {current['基准提交']}")
    base = field(previous, "基准提交")
    if not base or not field(previous, "工作区"):
        print("上次缺少可比的 Git 记录，请核对当前现场。")
    else:
        if field(previous, "分支") != current["分支"]:
            print("分支已变化，请先确认工作分支。")
        if base != current["基准提交"]:
            print("基准提交已变化，请重新判断上次验证是否仍适用。")
            if re.fullmatch(r"[a-f0-9]{40}|[a-f0-9]{64}", base):
                try:
                    names = git(root, "diff", "--no-ext-diff", "--no-textconv", "--name-only",
                                "-z", base, "HEAD", "--", ".", ":(exclude).archive")
                    show_paths("两次提交之间的差异", [n.decode("utf-8", "replace")
                                                     for n in names.split(b"\0") if n])
                except (ValueError, OSError, subprocess.TimeoutExpired):
                    print("无法读取旧提交，请核实历史是否完整。")
        if field(previous, "工作区") != current["工作区"]:
            print("未提交现场已变化，请核对已暂存、未暂存和新增文件。")
        if all(field(previous, key) == value for key, value in current.items()):
            print("未发现分支、提交或受检文件状态变化。仍需核对实际内容和验证依据。")
    show_paths("当前未提交文件", paths)


def show_paths(label, paths):
    if paths:
        print(f"{label}（{len(paths)} 项）")
        for name in paths[:12]:
            print("  " + repr(name))
        if len(paths) > 12:
            print("  其余路径请查看 Git 现场。")


def markers(key):
    return f"<!-- caw:{key} -->", f"<!-- /caw:{key} -->"


def block(text, key):
    start, end = markers(key)
    if start not in text and end not in text:
        return ""
    if text.count(start) != 1 or text.count(end) != 1 or text.index(start) > text.index(end):
        raise ValueError(f"接手记录标记重复或不完整 · {key}，请先核对原文")
    value = text[text.index(start):text.index(end) + len(end)]
    if (value.count("<!-- caw:") != 1 or value.count("<!-- /caw:") != 1
            or not all(token in text.splitlines() for token in (start, end))):
        raise ValueError("接手记录互相嵌套，请先核对原文")
    return value


def verify_records(text):
    """Validate only explicitly marked sections. Handwritten records stay free-form."""
    for key in (PROGRESS, LAST):
        section = block(text, key)
        if section:
            missing = [label for label in FIELDS.values() if not field(section, label)]
            if missing:
                raise ValueError("接手记录缺少 " + "、".join(missing))
            if not (field(section, "现场") or all(field(section, label) for label in
                                                 ("分支", "基准提交", "工作区"))):
                raise ValueError("接手记录缺少现场或 Git 基准")
    for key in set(re.findall(r"<!-- /?caw:(task-[\w-]+) -->", text)):
        block(text, key)


def put(text, key, body, pending_line=None):
    old = block(text, key)
    start, end = markers(key)
    nl = "\r\n" if "\r\n" in text else "\n"
    replacement = nl.join([start, *body.splitlines(), end])
    if old:
        return text.replace(old, replacement)
    if pending_line and text.splitlines().count(pending_line) == 1:
        return re.sub("^" + re.escape(pending_line) + r"(?=\r?$)", lambda _: replacement,
                      text, count=1, flags=re.MULTILINE)
    return text + (nl if text.endswith("\n") else nl * 2) + replacement + nl


def update(text, action, body):
    # A checkpoint after a handoff must not discard its verification or open issues.
    old = block(text, PROGRESS)
    last = block(text, LAST)
    if action == "checkpoint" and "### 工作交接" in old:
        prior = old.split("\n", 1)[1].rsplit("\n", 1)[0]
        text = put(text, LAST, prior.replace("### 工作交接", "### 上次交接（历史）", 1))
    elif action == "handoff" and last:
        nl = "\r\n" if "\r\n" in text else "\n"
        text = text.replace(nl * 2 + last, "") if nl * 2 + last in text else text.replace(last, "")
    return put(text, PROGRESS, body)


def record(args, previous, current):
    values = {}
    missing = []
    for key, label in FIELDS.items():
        value = (getattr(args, key) or "").strip()
        if value and (len(value.splitlines()) != 1 or "<!--" in value or "](" in value):
            raise ValueError(f"--{key} 仅接受单行摘要，链接和注释放入任务正文")
        if not value and args.action == "checkpoint" and key in ("verify", "scope", "pending"):
            value = {"verify": "本次未记录验证，需复核", "scope": "按当前请求核对",
                     "pending": "待核实"}[key]
            if key != "verify":
                value = field(previous, label) or value
        if not value:
            missing.append("--" + key)
        values[label] = value or "待填写"
    if missing and args.apply:
        raise ValueError("未写入，请明确填写 " + "、".join(missing) + "。未验证或无未决项请如实说明。")
    when = datetime.now().astimezone().isoformat(timespec="seconds")
    title = f"{KINDS[args.action]} · {when}"
    lines = [f"### {title}", ""]
    lines += [f"- {label}　{value}" for label, value in values.items()]
    lines += [f"- {label}　{value}" for label, value in current.items()]
    if not current:
        lines.append("- 现场　无可用 Git 基准，按文件核对")
    if missing:
        print("待补充 " + "、".join(missing))
    return title, "\n".join(lines), values["下一步"]

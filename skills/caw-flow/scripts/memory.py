"""Optional helpers for caw-flow. Markdown is the only persistent state."""
import argparse
from datetime import date
import os
from pathlib import Path
import re
import subprocess
import sys
from urllib.parse import quote, unquote

TEMPLATES = Path(__file__).resolve().parents[1] / "templates"
PROJECT = Path("docs/PROJECT.md")
STATE = Path("docs/STATE.md")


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


def candidates(root):
    """Inventory names only. The agent reviews and selects actual sources."""
    result = []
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
                    and rel not in {PROJECT, STATE, Path("AGENTS.md"), Path("CLAUDE.md")}
                    and file.is_file() and not file.is_symlink()):
                result.append(rel)
    return result


def prepare(root, args):
    adopting = args.action == "adopt"
    legacy = (root / ".caw").exists()
    if not adopting and (legacy or (root / "AGENTS.override.md").exists()):
        raise ValueError("发现旧管理记录或覆盖指引，请先用 adopt 盘点。")
    sources = candidates(root) if adopting else []
    if legacy:
        print("发现旧 .caw/，仅作历史资料，需核对未完成事项与验证记录。")
    if sources:
        print("待核实的资料（未判定优先级）")
        for rel in sources:
            print(f"  {rel}")
    links = []
    for rel in sources[:12]:
        label = re.sub(r"[\[\]\\\r\n]", " ", rel.as_posix())
        href = quote(os.path.relpath(rel, PROJECT.parent), safe="/")
        role = "读者说明，供核对对外用法" if rel.stem.casefold() == "readme" else "待核实"
        links.append(f"- [{label}]({href}) · {role}")
    values = {
        "name": " ".join(root.name.splitlines()),
        "date": date.today().isoformat(),
        "goal": args.goal or "项目目标待确认。",
        "focus": "核对原有资料与在途工作。" if adopting else "确定首个可验证的交付目标。",
        "next": "对照原文与实现，确认现行要求并列出冲突。" if adopting
                else "明确第一项验收场景与本次允许的工作范围。",
        "references": ("以下只列出原文位置。核实后按用途保留链接。\n\n" + "\n".join(links)
                       if links else "有依据时在此链接原文和重要决定。"),
    }
    if len(sources) > 12:
        print("仅将前 12 项列为候选，请按实际用途筛选完整清单。")
    files = {}
    for rel in (PROJECT, STATE, Path("AGENTS.md"), Path("CLAUDE.md")):
        target = inside(root, rel)
        if target.exists():
            if not target.is_file():
                raise ValueError(f"目标不是普通文件 · {rel}")
            print(f"保留 · {rel}，请核对内容")
            continue
        if rel.name == "AGENTS.md" and any((root / n).exists() for n in
                ("CLAUDE.md", ".claude/CLAUDE.md", "AGENTS.override.md")):
            print("已有其他入口，跳过新增 AGENTS.md，请核对后手工合并导航。")
            continue
        if rel.name == "CLAUDE.md":
            agents = root / "AGENTS.md"
            if agents not in files and not (agents.is_file() and
                    agents.read_bytes() == (TEMPLATES / "AGENTS.md").read_bytes()):
                print("保留现有入口行为，未添加 CLAUDE.md。")
                continue
            files[target] = "@AGENTS.md\n"
        else:
            template = (TEMPLATES / rel.name).read_text(encoding="utf-8")
            files[target] = re.sub(r"\{\{(\w+)\}\}", lambda m: values[m[1]], template)
    for target, content in files.items():
        if args.apply:
            target.parent.mkdir(parents=True, exist_ok=True)
            with target.open("x", encoding="utf-8") as stream:
                stream.write(content)
        print(("已新增" if args.apply else "拟新增") + f" · {target.relative_to(root)}")
    if not args.apply:
        print("仅预览，未写入。")
    elif not files:
        print("未新增文件。")


def documents(root):
    for rel in (STATE, PROJECT, Path("AGENTS.md"), Path("docs/DECISIONS.md")):
        yield rel
    folder = inside(root, Path("docs/changes"))
    for path in sorted(folder.glob("*.md")):
        yield path.relative_to(root)


def check(root):
    issues = []
    for rel in documents(root):
        path = inside(root, rel)
        if not path.is_file():
            if rel in (STATE, PROJECT):
                issues.append(f"缺少 {rel}")
            continue
        text = path.read_text(encoding="utf-8")
        if not text.strip():
            issues.append(f"{rel} 内容为空")
        if re.search(r"\{\{\w+\}\}", text):
            issues.append(f"{rel} 存在未替换的模板字段")
        for href in re.findall(r"\]\(([^)\s]+)\)", text):
            name = unquote(href.split("#")[0])
            if not name or re.match(r"^[a-zA-Z][\w+.-]*:", name):
                continue
            dest = (path.parent / name).resolve()
            if not dest.is_relative_to(root) or not dest.exists():
                issues.append(f"{rel} 引用不可用 · {href}")
    if issues:
        raise ValueError("\n".join(issues))
    print("项目记忆文件和本地链接检查通过。内容是否准确需结合原文与代码核对。")


def context(root, change):
    selected = [STATE, PROJECT]
    if change:
        if not re.fullmatch(r"[\w-]+", change):
            raise ValueError("请提供变更文件名，不含目录和 .md 后缀。")
        selected.append(Path("docs/changes") / (change + ".md"))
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


def main():
    parser = argparse.ArgumentParser(description="CAW 项目记忆助手")
    modes = parser.add_subparsers(dest="action", required=True)
    for action in ("init", "adopt", "context", "check"):
        sub = modes.add_parser(action)
        sub.add_argument("root", type=Path, help="已有项目根目录")
        if action in {"init", "adopt"}:
            sub.add_argument("--apply", action="store_true", help="写入缺失文件")
            sub.add_argument("--goal", help="已确认的项目目标")
        if action == "context":
            sub.add_argument("--change", help="指定要继续的变更")
    args = parser.parse_args()
    root = args.root.resolve(strict=True)
    if not root.is_dir() or root in (Path(root.anchor), Path.home().resolve()):
        raise ValueError("请指定独立项目目录。")
    if args.action == "check":
        check(root)
    elif args.action == "context":
        context(root, args.change)
    else:
        prepare(root, args)


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, RuntimeError, subprocess.TimeoutExpired) as error:
        print(error, file=sys.stderr)
        sys.exit(1)

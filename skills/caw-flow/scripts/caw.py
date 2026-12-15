#!/usr/bin/env python3
"""User-local CAW CLI and Skill installer. Requires only the Python standard library."""
import argparse
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

if sys.version_info < (3, 9):
    sys.exit("caw-flow 需要 Python 3.9 或更高版本。")

SCRIPT = Path(__file__).resolve()
SOURCE = SCRIPT.parents[1]
sys.dont_write_bytecode = True
for module in ("memory.py", "continuity.py"):
    if not SCRIPT.with_name(module).is_file():
        sys.exit(f"缺少同目录下的 {module}，请解压完整的 caw-flow 安装包。")
sys.path.insert(0, str(SCRIPT.parent))
import memory

NAME = "caw-flow"
VERSION = "0.3.0"
FILES = ("SKILL.md", "references/documents.md", "scripts/caw.py", "scripts/memory.py",
         "scripts/continuity.py",
         *("templates/" + name for name in memory.TEMPLATE_NAMES))


def locations():
    home = Path.home().resolve()
    if not home.is_dir() or home == Path(home.anchor):
        raise ValueError("请使用独立的用户主目录。")
    shared = home / ".agents/skills" / NAME
    claude = Path(os.environ.get("CLAUDE_CONFIG_DIR") or home / ".claude").expanduser()
    if not claude.is_absolute():
        raise ValueError("CLAUDE_CONFIG_DIR 需要绝对路径。")
    return shared, claude / "skills" / NAME, home / ".local/bin" / NAME


def environment(command):
    if os.name != "posix":
        raise ValueError("自动安装支持 macOS 和 Linux。其他系统可直接使用项目文档。")
    print(f"Python {sys.version.split()[0]} · {sys.executable}")
    for tool in ("git", "codex", "opencode", "claude"):
        print(f"{tool} · {shutil.which(tool) or 'PATH 中未找到，可选'}")
    python = shutil.which("python3")
    if not python:
        raise ValueError("命令入口需要 PATH 中有 python3。")
    if not Path(python).samefile(sys.executable):
        # macOS can resolve /usr/bin/python3 to an Xcode launcher.
        probe = subprocess.run([python, "-IB", "-c", "import sys; sys.exit(sys.version_info < (3, 9))"],
                               capture_output=True, timeout=10)
        if probe.returncode:
            raise ValueError("请核对 PATH 中的 python3，命令入口需要 Python 3.9+。")
    found = shutil.which(NAME)
    if found and Path(found).absolute() != command:
        raise ValueError(f"PATH 中已有其他同名命令，请先核对 {found}")
    if str(command.parent) not in os.get_exec_path():
        print('当前 PATH 缺少命令目录。可运行 export PATH="$HOME/.local/bin:$PATH"')


def payload(folder):
    result = {}
    for rel in FILES:
        file = memory.inside(folder, Path(rel))
        if not file.is_file() or not file.stat().st_size:
            raise ValueError(f"缺少安装文件或文件为空 · {file}")
        result[rel] = file.read_bytes()
    header = result["SKILL.md"].split(b"---", 2)
    if len(header) != 3 or header[0].strip() or b"name: caw-flow" not in header[1].splitlines():
        raise ValueError(f"Skill 名称异常 · {folder}")
    return result


def writable_parent(path):
    parent = path.parent
    while not parent.exists():
        if parent.is_symlink():
            raise ValueError(f"上级目录链接失效 · {parent}")
        parent = parent.parent
    if not parent.is_dir() or not os.access(parent, os.W_OK | os.X_OK):
        raise ValueError(f"安装目录不可写 · {parent}")


def verify_link(path, target):
    if path.is_symlink() and path.resolve() == target.resolve():
        return True
    if path.is_symlink() or path.exists():
        raise ValueError(f"已有同名文件或目录，保留原内容 · {path}")
    return False


def setup(*, doctor=False, preview=False):
    shared, claude, command = locations()
    environment(command)
    expected = payload(SOURCE)
    print(f"Codex / OpenCode · {shared}")
    print(f"Claude Code · {claude}")
    print(f"命令 · {command}")
    for path in (shared, claude, command):
        if path.parent.resolve() != path.parent:
            raise ValueError(f"安装目录经过符号链接，请先核对 · {path.parent}")
    if shared in claude.parents or command in claude.parents:
        raise ValueError("Claude Code 配置目录不能放在安装目标内。")
    if shared.is_symlink() or (shared.exists() and not shared.is_dir()):
        raise ValueError(f"已有同名文件或链接，保留原内容 · {shared}")
    new_skill = not shared.exists()
    if not new_skill:
        if payload(shared) != expected:
            raise ValueError(f"已有不同版本的 Skill，保留原内容。请先核对并移走旧目录 · {shared}")
        if not os.access(shared / "scripts/caw.py", os.X_OK):
            raise ValueError(f"已有入口缺少执行权限 · {shared / 'scripts/caw.py'}")
    links = [(command, shared / "scripts/caw.py")]
    if claude != shared:
        links.append((claude, shared))
    missing = [(path, target) for path, target in links if not verify_link(path, target)]
    if doctor:
        if new_skill or missing:
            raise ValueError("安装不完整，请从完整的发行包重新执行 install。")
        if not shutil.which(NAME):
            raise ValueError("命令未进入 PATH。可直接使用 ~/.local/bin/caw-flow。")
        print("检查通过 · 命令、共享 Skill 和 Claude Code 入口可用。未调用模型。")
        return

    for path in ([shared] if new_skill else []) + [p for p, _ in missing]:
        writable_parent(path)
    if preview:
        print("仅预览，未写入。")
        return
    if not new_skill and not missing:
        print("已安装，无需写入。")
        return

    # Validate every destination before publishing. Never overwrite a user-owned entry.
    created = []
    try:
        for path, target in missing:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.symlink_to(target)
            created.append((path, target))
        if new_skill:
            shared.parent.mkdir(parents=True, exist_ok=True)
            with tempfile.TemporaryDirectory(dir=shared.parent) as staging:
                staged = Path(staging) / NAME
                for rel, data in expected.items():
                    file = staged / rel
                    file.parent.mkdir(parents=True, exist_ok=True)
                    file.write_bytes(data)
                (staged / "scripts/caw.py").chmod(0o755)
                if shared.exists() or shared.is_symlink():
                    raise ValueError(f"安装目标已变化 · {shared}")
                staged.rename(shared)
        if payload(shared) != expected or not os.access(command, os.X_OK):
            raise ValueError("安装后校验失败。")
    except (OSError, ValueError):
        for path, target in reversed(created):
            if path.is_symlink() and os.readlink(path) == str(target):
                path.unlink()
        raise
    print("已安装。新开 Agent 会话使用 caw-flow，运行 ~/.local/bin/caw-flow doctor 复查。")


def main():
    parser = argparse.ArgumentParser(prog=NAME, description="CAW 项目协作 · 仅使用本地文件")
    parser.add_argument("--version", action="version", version=f"{NAME} {VERSION}")
    modes = parser.add_subparsers(dest="action", required=True)
    install = modes.add_parser("install", help="检查环境，安装当前用户的 CLI 和共享 Skill")
    install.add_argument("--dry-run", action="store_true", help="仅检查并预览安装位置")
    modes.add_parser("doctor", help="只读检查安装与客户端入口")
    memory.project_commands(modes)
    args = parser.parse_args()
    if args.action == "install":
        setup(preview=args.dry_run)
    elif args.action == "doctor":
        setup(doctor=True)
    else:
        memory.project_action(args)


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, RuntimeError, subprocess.TimeoutExpired) as error:
        sys.exit(str(error))

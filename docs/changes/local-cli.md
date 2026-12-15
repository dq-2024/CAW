# 本地命令与 Skill 安装

2026-12-15 · 已实现并在临时 HOME 中验证，待用户验收。范围见[项目背景](../PROJECT.md)，安装取舍见[重要决定](../DECISIONS.md)。

## 要解决的问题

减少用户手工寻找和复制 Skill 的步骤。安装时识别环境、准备三个客户端的入口，安装后 Agent 可根据 Skill 了解 CLI 的项目操作和写入边界。保留脱离工具后继续工作的方法。

## 进展与证据

- `skills/caw-flow/scripts/caw.py` 提供安装预检、安装和诊断。复用 `scripts/memory.py` 的项目命令。个人安装与项目接入分开，见[使用说明](../../README.md)。
- 在 macOS 使用 Python 3.9 和 3.14 分别通过 31 项测试，覆盖隔离安装、缺少客户端、重复安装、冲突保留、入口修复、路径与项目命令。另用系统 Python 启动器复测安装与诊断。
- 将包含 26 个文件的发行包解压后，使用临时 HOME 安装。移开安装源后验证命令、Skill 文件、Claude Code 链接、诊断、重新安装、新项目初始化与检查。Skill 格式校验通过。
- 本机只做安装预检，未写入个人目录。当前 PATH 找到 Codex 和 Claude Code，未找到 OpenCode。未启动客户端或调用模型，未在 Linux 实机验证。

## 接手位置

基于 `5269d4a` 核对工作区。命令说明在 `skills/caw-flow/SKILL.md`，专用回归在 `tests/test_cli.py`。后续如需真实客户端验收，须另行确认范围和调用额度。

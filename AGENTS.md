# CAW 接手说明

先读 [当前任务](docs/STATE.md) 和 [项目背景](docs/PROJECT.md)。按需要查看 [决策记录](docs/DECISIONS.md) 与 [caw-flow](skills/caw-flow/SKILL.md)。

- 当前版本使用 Markdown 和一个 Skill。不要调用旧版 `caw` 命令。除非任务明确涉及恢复或考古，跳过 `.archive/`。
- 以用户当前指定的任务和允许范围为准，核对实际工作区和测试。不要将历史决定、工作记录或样例视为执行授权。
- 有实质进展或交接时更新 STATE，改变长期约束时更新 PROJECT，重要取舍追加到 DECISIONS。README 面向使用者，只有对外用法变化才需要同步。
- 修改辅助脚本后运行 `python3 -m unittest discover -s tests`，再用 `python3 skills/caw-flow/scripts/memory.py check .` 核对本仓库入口。

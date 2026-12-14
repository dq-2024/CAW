---
name: caw-handoff
description: 在包含 .caw/project.json 的项目中，按指定工作线恢复受控任务、检查变化或记录交接进展。适用于切换会话、切换 Agent 和暂停后接续。
---

# 工作线交接

在项目根目录使用本地的 caw 命令。如果项目指定了 CLI 位置，使用指定的命令。无 CLI 时只读 .caw/project.json 和 .caw/work/ 下对应的记录，说明尚未保存和无法核对的内容。

1. 运行 `caw context <id> --json`。工作线不明确时使用 `caw list`，若有多条候选，先确认目标。核对项目 ID、工作线 ID 和当前用户要求。
2. 读取 work 中的目标、决定、授权依据和下一步，核对 review 中的 Git 状态、输入变化和证据。参考关联文件。将事实与推测分开，不沿用其他线的授权。
3. pauseRequested 时停止推进，使用 `caw ack-pause <id> --agent <名称> --expected <token>` 确认。paused 时等待用户恢复。ready 和 active 时在授权范围内继续。discuss 限讨论和管理文档。implement 仅限明确授权的本地工作。两者都不授权发布。
4. 阶段性进展或交接时，将 JSON 经标准输入交给 `caw checkpoint <id> --stdin`。expected 填本次读取的完整 token。决策只记录明确确认的内容，证据只写实际验证过的结果。相对路径从项目根起算。

```json
{"expected":"<token>","agent":"<名称>","progress":"已完成的工作和未决事项","next":"下一步"}
```

遇到版本冲突时重新读取并比较，不能直接替换 token 重试。遇到拒绝时提供待保存的摘要，标记未保存。不要手改工作线 JSON 绕过校验。

## 已配置工作流时

从 context 读取 gates.stage、gates.issues 和 gates.canImplement。只有当前状态和授权都允许，且 canImplement 为 true 时，才推进本地实施。completed 表示已经结束。不要用普通进展代替用户决定。

记录用户明确批准的动作时，核对本次审阅的 gates.bindings 对应值、版本和范围。内容变化后先展示差异。验证报告使用模板中的 check 名称并包含实际产物路径。模拟发布只可提出申请，批准和撤销由隔离端独立处理，禁止用项目记录或自建密钥冒充执行端的批准。

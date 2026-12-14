# Controlled Agent Workflow

本地优先的个人研发工具。通过 Coding Agent 记录创意、立项、接管旧项目和复用经验。在浏览器查阅文档和处理决策。工作台关闭后仍可使用 CLI 继续工作。

**[CAW 安装与使用指南](docs/guide.md)** 覆盖首次安装、练习项目、Agent 交接、四种工作流、故障排查、升级与卸载。工作台左下角的「安装与使用」也可离线查阅。维护者修改指南后重新运行 `pnpm build`。

## 从想法到交付

执行 `caw templates` 查看 Explore、Build、Change 和 Adopt。工作台的「创意库」可直接记录想法、补充、暂缓、放弃或重启。「模板与资产」展示节点的输入、产出、人工判断、程序检查和失败处理。可查看个人资产的适用条件、JSON 原文和已登记来源。立项、接管、创建工作线与跨项目应用由 Agent 调用 CLI，见 [操作说明](skills/caw-handoff/lifecycle.md)。

从源码运行时用 `node dist/cli.js` 替代 `caw`。本地分发可用 `pnpm build && pnpm pack` 生成包，在独立目录中运行 `npm install --ignore-scripts <包的完整路径>`。使用该目录下的 `node_modules/.bin/caw`。先运行 `caw guides` 预览可选入口及 Skill。卸载指引后可在安装目录执行 `npm uninstall controlled-agent-workflow`，保留个人与项目记录。没有公开发布步骤。

## 打开工作台

使用 Node.js 24 和 pnpm 10.33.2。首次从源码使用时运行 `pnpm install --frozen-lockfile` 和 `pnpm build`。工作台只绑定本机回环地址，不依赖 Docker、数据库或模型服务。

- `pnpm ui --demo` 打开临时工作空间，包含三个示例项目。可以尝试审批、暂停、恢复和文档搜索。演示空间禁止登记个人项目，正常停止后清除示例。
- `pnpm ui` 启动个人工作台。浏览器打开终端显示的地址，默认是 http://127.0.0.1:4173 。可用 `--port 0` 自动选择可用端口。通过 Ctrl+C 停止。
- 在「项目库」里输入已初始化项目的绝对路径。项目清单默认写入 `~/.caw/workspace.json`，可用 `--workspace <个人目录>` 或环境变量 `CAW_HOME` 指定。多个副本各自登记。移动后重新定位会校验项目 ID，归档保留原项目文件。
- 侧栏优先显示固定关注的副本，再补足五个最近有动态的快捷入口。「项目库」按优先级或最近动态排序，可比较各项目的阶段、版本、重点、风险和待办。进入项目默认显示「项目概览」，可切到「工作线」「版本与里程碑」「决策与历史」「动态摘要」，接管项目另有「接管清单」。
- 通过「编辑概览」记录项目资料和里程碑，或用 `caw project` 核对项目记录，再用 `caw project --stdin` 更新。阶段与工作线独立。历史记录可跳回依据原文或对应工作线。旧项目缺少的记录可逐步补充。
- 在「待我处理」选择工作线，查看依据，再记录决定。方案确认、实施授权、验收和推进分别操作。恢复后复制交接指引，交给具备 CLI 的 Agent。暂停请求等待执行端确认，工作台不会直接启停 Agent 进程，也不提供发布操作。
- 「待 Agent 处理」收集已授权范围内的复验、修复和补证。点「查看变化」核对文件路径与内容摘要，再复制对应指令到 Agent 会话。复制不改变状态。缺少资料、权限不符等情况在「异常与阻塞」中查看，分析指令仅允许调查。
- 文档范围包括项目根目录、`docs/` 和项目或工作线引用的 Markdown。支持中文子串检索、相对链接、目录和当前标签页的阅读位置记忆。单文件上限 2 MiB，跳过隐藏路径、符号链接、原始 HTML 和远程图片。可按用途、状态及范围组合筛选。未经标注或内容变化时标为待确认，分类不改动原文件。

可见页面每 30 秒刷新，重新聚焦或手动刷新也会更新。只登记可信本地项目。遇到版本冲突时关闭旧对话框，刷新并重新核对依据。详见 [M3 验证记录](docs/m3-verification.md)。

## 项目交接与变更

在项目根目录运行 `caw summary` 查看动态摘要，`caw summary --json` 输出与工作台共用的资料。记录交接基线后可追踪已登记文件、工作线与项目变化。实际实施前用 `caw context <id> --json` 重新核对权限。

Build 和 Change 可先创建仅讨论工作线，后续独立批准实施。审批前检查方案和必需依据，驳回验收可选择补证、返工或调整范围。详情见[使用指南](docs/guide.md)及 [CLI 示例](skills/caw-handoff/lifecycle.md)。旧项目读取时无需迁移，写入新字段前请备份并同步升级 CLI 和工作台。

## 本地试用

在仓库根目录用 Node.js 24 和 pnpm 10.33.2 构建。以下示例只写临时目录。

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test
demo=$(mktemp -d)
git -C "$demo" init -q
node dist/cli.js --root "$demo" init "临时项目"
node dist/cli.js --root "$demo" create sync --goal "讨论同步" --next "选冲突策略"
node dist/cli.js --root "$demo" create export --goal "修复导出" --next "复现" --mode implement --authorization "仅限临时仓库中的本地测试"
node dist/cli.js --root "$demo" list
node dist/cli.js --root "$demo" context sync --json
```

`pnpm test` 会先构建，单独构建用 `pnpm build`。执行入口为 `node dist/cli.js`，安装包命令名为 `caw`。省略 `--root` 时以当前目录为项目根。在新会话中重新运行 context，无需将聊天记录或旧 token 贴给另一端。

## 保存进展

在上例同一终端中，先核对输出，再使用这次读取的 token。

```sh
snapshot=$(node dist/cli.js --root "$demo" context sync --json)
echo "$snapshot"
token=$(printf '%s' "$snapshot" | node -p 'JSON.parse(require("node:fs").readFileSync(0,"utf8")).token')
node dist/cli.js --root "$demo" checkpoint sync --stdin <<EOF
{
  "expected":"$token",
  "agent":"demo",
  "progress":"已决定仅支持手动同步",
  "decisions":[{"summary":"首版仅支持手动同步"}],
  "next":"比较冲突时保留两份或选定一份"
}
EOF
node dist/cli.js --root "$demo" context sync
```

每次写入后 token 都会改变。可选的 `inputs` 是相对文件路径数组，创建时可重复指定 `--input`。决定的 `ref` 为可选文件路径。验证报告格式示例为 `"evidence":[{"summary":"导出回归","result":"passed","inputs":["src/export.ts"]}]`。报告由调用方提供，文件发生变化时 context 标记 stale，缺失时标记 unknown。报告和授权文字均无法充当系统权限凭证。

| 操作 | 参数与实际效果 |
| --- | --- |
| context [id 或关键词] | 优先精确 ID，多个匹配时返回候选。机器读取加 --json |
| pause id | 待接手直接暂停，进行中记录请求 |
| ack-pause id --agent 名称 | 执行方停止推进后确认暂停 |
| resume id | 已暂停转为待接手，保留原权限 |
| priority id low/normal/high | 只调优先级，不刷新验证基线 |

以上四个写操作都要附加 `--expected <token>`。错误以 JSON 输出到 stderr。遇到 CONFLICT 时重读并核对，遇到 BUSY 时确认写入者状态，异常退出可能留下锁文件。遇到格式冲突先保留原文。直接编辑文件的外部程序不参与 CLI 锁，关键写回前应避免并行手改。

## 接入 Agent

使用 [交接 Skill](skills/caw-handoff/SKILL.md) 或显式指引。可将该目录放在测试项目的 `.agents/skills/caw-handoff/`。使用本地构建时，告知 Agent 真实的 CLI 路径。项目资料在 `.caw/project.json` 和 `.caw/work/`，换副本前需同步这些文件及关联资料。当前不自动提交、推送、启动其他 Agent 或执行发布。

## M2 阶段检查

已有工作线可以继续使用 M1 命令。需要阶段检查时，用 `configure export --stdin` 为该线保存一次模板快照。以文件为依据，方案和产物均使用项目相对路径。下例保留一个检查项。

```json
{
  "expected": "<当前 token>",
  "template": {
    "name": "export-fix",
    "version": 1,
    "plan": "plan.md",
    "artifact": "export.txt",
    "checks": ["regression", "manual"],
    "delivery": "local"
  },
  "checks": ["regression"]
}
```

1. 用 `context export --json` 查看 `gates.stage`、`gates.issues` 和 `gates.canImplement`。方案确认、实施授权和成果验收分别对应 `plan`、`implement`、`accept`。每次批准需提交该动作当时的 `gates.bindings` 摘要。以下为 `decision export --stdin` 的输入示例。

   ```json
   {"expected":"<当前 token>","kind":"plan","outcome":"approve","source":"用户确认","reason":"范围仅含导出修复","binding":"<gates.bindings.plan>"}
   ```

2. 决定可以是 `approve`、`reject` 或 `revoke`，可附 UTC 时间 `expires`。用 `advance export --expected <最新 token>` 逐步推进。方案变化后，撤销被替代的决定以回到该阶段，再核对并记录新决定。已有决定留在 `work.workflow.history`。
3. 在 `verify` 阶段，通过普通 checkpoint 的 evidence 数组提交具名结果，例如 `{"check":"regression","summary":"空值回归","result":"passed","inputs":["export.txt","test.ts"]}`。每项检查采用最新报告，必须覆盖产物。输入变动后重新验证。验收通过后，本地交付进入 done。
4. 隔离样本可选 `delivery: "simulation"`。仅可在 release 阶段生成申请并用受信回执完成，详情见 [M2 验证与复现](docs/m2-verification.md)。日常使用和 `pnpm test` 无需 Docker。

[M1 验证记录](docs/m1-verification.md) · [实施计划](docs/implementation-plan.md) · [架构](docs/architecture.md) · [需求](docs/prd.md)

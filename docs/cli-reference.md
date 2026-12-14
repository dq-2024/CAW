# CAW 进阶命令与开发示例

面向需要脚本化操作或开发 CAW 的读者。日常使用可从 [README](../README.md) 开始。[完整流程输入示例](../skills/caw-handoff/lifecycle.md)覆盖接管、立项、阶段检查和交接。

## 本地试用

在仓库根目录用 Node.js 24 和 pnpm 10.33.2 构建。以下示例只写临时目录。

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test
demo=$(mktemp -d)
git -C "$demo" init -q
node dist/cli.js --root "$demo" init --local-only "临时项目"
node dist/cli.js --root "$demo" create sync --goal "讨论同步" --next "选冲突策略"
node dist/cli.js --root "$demo" create export --goal "修复导出" --next "复现" --mode implement --authorization "仅限临时仓库中的本地测试"
node dist/cli.js --root "$demo" list
node dist/cli.js --root "$demo" context sync --json
```

`pnpm test` 会先构建，单独构建用 `pnpm build`。执行入口为 `node dist/cli.js`，安装包命令名为 `caw`。在项目子目录使用 `context` 会向上寻找项目入口，遇到嵌套的 Git 仓库时停止。在新会话中重新运行 context，无需将聊天记录或旧 token 贴给另一端。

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

使用 [交接 Skill](../skills/caw-handoff/SKILL.md) 或显式指引。可将该目录放在测试项目的 `.agents/skills/caw-handoff/`。使用本地构建时，告知 Agent 真实的 CLI 路径。项目资料在 `.caw/project.json` 和 `.caw/work/`，换副本前需同步这些文件及关联资料。当前不自动提交、推送、启动其他 Agent 或执行发布。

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
4. 隔离样本可选 `delivery: "simulation"`。仅可在 release 阶段生成申请并用受信回执完成，详情见 [M2 验证与复现](./m2-verification.md)。日常使用和 `pnpm test` 无需 Docker。

[M1 验证记录](./m1-verification.md) · [实施计划](./implementation-plan.md) · [架构](./architecture.md) · [需求](./prd.md)

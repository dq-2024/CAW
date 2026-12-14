# CAW 本地操作说明

使用 Node.js 24。下列对象通过标准输入传给带 `--stdin` 的命令。个人目录可通过 `--workspace` 或 `CAW_HOME` 指定，项目目录可通过 `--root` 指定。ID 使用小写字母、数字、短横线与下划线。先读 `caw --help` 和 `caw templates`。

## Explore · 创意不依赖仓库

```sh
echo '{"action":"capture","title":"离线地图","reason":"用户希望弱网下查看路线","source":"用户讨论","hypotheses":["提前缓存可用"],"unknowns":["存储上限"]}' | caw idea map --stdin
caw idea map
```

用返回的 version 作为后续输入的 expected。每次提供 reason、source。用 note 记录 hypotheses、evidence、unknowns。pause 或 drop 之后用 restart 重启。用户决定立项后，向 `caw idea map --root <已有目录> --stdin` 传入以下对象，先核对进入项目的标题、摘要、原因、来源和未决问题。遇到索引写入中断时可重试相同输入。

```json
{"action":"promote","expected":"<version>","summary":"先验证离线查看","reason":"完成适用性调研","source":"立项确认记录","unknowns":["缓存上限"]}
```

## Build 与 Change · 新建并交接工作线

先准备项目内的方案文件。向 `caw build offline --stdin` 或 `caw change offline --stdin` 提交预览，Change 必填 impact。预览会显示检查项的增减。确认时用同一份输入，另加 `confirm` 字段并填入预览返回的 confirmation。需要按工作线重新记录授权，不会自动通过阶段。

```json
{"goal":"离线查看路线","next":"确认范围","source":"产品讨论","plan":"docs/map.md","artifact":"docs/map-report.md","impact":"保留原在线查看行为，新增离线分支","authorization":"仅限本地开发和测试","checks":["regression"]}
```

1. 读取 `caw context offline --json`。只有用户确认过的动作，才可将 kind、outcome、source、reason、expected 和对应的 binding 交给 `caw decision offline --stdin`。示例为 `{"kind":"plan","outcome":"approve","reason":"已确认范围","source":"讨论记录","expected":"<token>","binding":"<gates.bindings.plan>"}`。
2. 用 `caw advance offline --expected <token>` 推进。每次写入后更新 token。plan 和 implement 分开确认。执行前确认 gates.canImplement 和本次用户授权均允许。
3. 在 verify 阶段，用 checkpoint 写回真实结果。evidence 中每项包含 check、summary、result 和 inputs。inputs 需包含指定产物相对路径。推进至 accept 等用户验收。仅用户确认后记录 accept 决定，advance 完成本地交付。

## Adopt · 旧工程

先运行 `caw adopt` 检查项目指引、文档和 Git 状态。Agent 核对业务代码及在途任务，用户确认迁移清单后再执行。向 `caw adopt --stdin` 提交以下格式，存在指引冲突时补充 resolution。复用预览的 confirmation 作为 confirm 再提交。保留原文档、工程结构及指引，导入的工作线仅可讨论。按实际目录在工作台登记。

```json
{"name":"旧项目","source":"原任务清单","refs":["README.md"],"gaps":["尚未完成接续验证"],"work":[{"id":"review","goal":"核对旧任务","source":"历史记录","next":"确认中断位置"}]}
```

完成一次脱离旧系统的真实 Change 后，向 `caw adoption --stdin` 提交 `{"action":"verify","line":"<change-id>","expected":"<token>","independent":true,"evidence":"<验证依据>","resolved":"<缺口处理>"}`。只在核实独立工作后使用。需要回退时停止写入，使用 `{"action":"restore"}` 预览，再加 confirm 执行。只将 .caw 移至备份目录，保留独立业务改动。恢复管理时先确认没有新的 .caw，再把备份改回原名。

## 复用资产和可选入口

- `caw asset lean --stdin` 使用 `{"work":"offline","principle":"先验证核心路径","skill":"caw-handoff"}`。先审阅通用文字与检查项，移除私有信息，确认后附 confirm 重提。个人库中的 JSON 可直接编辑，读取时校验。结构检查无法识别所有敏感文字，仍需人工核对。
- `caw asset lean` 获取最新 version。目标项目的 build 或 change 输入加 asset 和 assetVersion，重新核对本次方案、路径与权限。只带入确认的内容，Skill 名称需要在宿主上单独核实。
- `caw guides` 预览入口。用 `caw guides --stdin` 传 `{"action":"install","confirm":"<confirmation>"}` 安装。卸载时先传 `{"action":"uninstall"}` 查看清单，再加 confirm 执行。保留已有文件和用户修改过的指引。

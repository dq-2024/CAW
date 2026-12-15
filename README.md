# CAW · 换个会话，接着做

CAW 帮你把项目目标、关键决定和手上做到一半的工作留在仓库里。今天用 Codex 讨论一个需求，下周换 OpenCode，可以从上次没决定的问题继续。

**接入后，换会话只需打开同一项目。** 新 Agent 可以按仓库里的 Markdown 核对现场、继续工作并写回进度。即使没有安装 Skill，也可以告诉它「从 AGENTS.md 进入，接着做离线记录」。

## 一次安装

支持 macOS 和 Linux，需要 Python 3.9 或更高版本，无第三方依赖。解压 `caw-flow.zip` 后进入 `caw-flow/` 目录，运行以下命令。

```sh
python3 scripts/caw.py install
caw-flow doctor
```

从源码安装时，在仓库根目录执行 `python3 skills/caw-flow/scripts/caw.py install`。只想查看环境和目标位置时，在安装命令末尾加 `--dry-run`。

安装器会检查 Python、PATH、写入权限、同名文件和 Skill 包，并报告能找到的 Git 与 Agent 命令。没有安装某个客户端也可以提前准备好它的入口。安装成功后新开会话，说「使用 caw-flow 帮我接入这个项目」。

| 入口 | 默认位置 |
| --- | --- |
| 个人命令 | `~/.local/bin/caw-flow` |
| [Codex](https://developers.openai.com/codex/skills/) 和 [OpenCode](https://opencode.ai/docs/skills/) 共用的 Skill | `~/.agents/skills/caw-flow/` |
| [Claude Code](https://code.claude.com/docs/en/skills) 入口 | `~/.claude/skills/caw-flow`，链接到同一份 Skill。已设置 `CLAUDE_CONFIG_DIR` 时使用该目录下的 `skills/` |

如果找不到命令，可用 `~/.local/bin/caw-flow doctor` 查看提示，或在当前终端执行 `export PATH="$HOME/.local/bin:$PATH"`。安装器不改 shell 启动文件。重复安装同一版本会补缺失的链接，遇到不同的同名文件或已有 Skill 会停下，保留原内容。

**只试一次**也可以直接让 Agent 阅读 [SKILL.md](skills/caw-flow/SKILL.md)，或在源码仓库中用 `python3 skills/caw-flow/scripts/caw.py` 代替下文的 `caw-flow`。项目文档可独立使用，无需运行服务、配置数据库或安装旧版程序。

## 从一个任务开始

**新项目**

> 使用 caw-flow 初始化这个目录。我想做一个能离线记录路线的小工具。先确定第一版怎么验收，暂时不写业务代码。

**已有项目**

> 用 caw-flow 盘点这个仓库的需求、历史决定和正在做的工作。先给我看哪些资料可以沿用、哪些冲突。保留原文和现有指引。

**准备离开时**

> 今天先停在这里。把这次的决定、改过的文件、实际跑过的检查、没解决的问题和下一步留给下一个会话。

**换会话后**

> 继续离线记录任务。先核对上次交接后有什么变化，告诉我可以从哪一步接着做。

## 暂停、换会话与恢复

一次任务可以从阶段保存直接接续，也可以先正式交接再换 Agent。三个动作共用项目内的 Markdown。平时只需告诉 Agent 你的意图。

| 时机 | 可以怎么说 | 留下或读到什么 |
| --- | --- | --- |
| 关键步骤完成、重要决定落定或卡住 | 「先记下进度，继续下一步。」 | 阶段保存记录做到哪里、下一步和已知验证结果 |
| 换任务、换 Agent 或暂停 | 「暂停这个任务，给下一位留好交接。」 | 正式交接补齐目标与边界、未决事项、检查结果与缺口、现场 |
| 新会话或意外中断后 | 「接手离线记录，先核对上次保存后的变化。」 | 接手时复述目标、变化、验证缺口和下一步。权限明确、没有冲突时可以继续 |

要自己操作时，在已接入的项目里使用以下命令。示例假定已有 `offline` 任务，写入前请换成真实信息。保存和交接默认仅预览，确认后在原命令末尾加 `--apply`。接手始终只读。

```sh
caw-flow checkpoint --change offline --done "已实现缓存读取" --next "复测断网重启"

caw-flow handoff --change offline \
  --scope "只处理缓存读取，暂缓导出" --done "cache.py 已支持本地读取" \
  --verify "读取单测通过，未测真机" --pending "缓存有效期待定" \
  --next "在断网时重启并核对缓存内容"

caw-flow resume --change offline
```

没有独立任务时直接使用 STATE。只有一个在途任务时自动选中它，有多个时用 `--change` 指定。用 `--project` 可明确选择项目本身。独立任务写入对应变更页，多页任务优先使用已有 `handoff.md`，否则用 `proposal.md`。STATE 保留入口和简短的下一步。

保存时只替换有标记的摘要，长期证据请留在正文。接手时会对比分支、提交和未提交文件状态，列出相关路径。工作区比较依赖 Git 状态、文件大小与修改时间等信息，跳过当前写入页、STATE、项目模板和旧版归档。它可能漏掉元数据未变的修改，仍要核实内容和检查结果。

**保存由 Agent 或你主动执行。** 没有后台进程监听会话，意外中断前未写入的讨论无法自动恢复。工具不可用时可直接按[交接约定](docs/WORKFLOW.md#阶段保存交接与接手)读写文档。

## 你会看到什么

随时可以对 Agent 说「显示当前项目看板，有哪些任务没做完、哪些讨论还没定？」Agent 会调用 `caw-flow status`，结合项目原文，在当前对话里用表格给出目标与里程碑、在途任务、待决定事项、阻塞、验证缺口和下一步，并附原文链接和查询时的 Git 现场。

看板每次查询重新读取项目。当前对话里尚未写回的进展由 Agent 标明，其他会话中未写回的内容无法恢复。查询本身只读。也可以在终端运行 `caw-flow status .`，获取结构化记录和 Git 现场的 Markdown 表格。

| 想知道的事 | 去哪里看 |
| --- | --- |
| 项目要解决什么问题，当前有哪些要求与里程碑 | [项目背景](docs/PROJECT.md) |
| 上次停在哪里，还有什么没验证 | [当前状态](docs/STATE.md) |
| 如何接手、建档、验证和交接 | [协作与交接](docs/WORKFLOW.md) |
| 当时为什么这么选，什么情况下值得重谈 | [决策记录](docs/DECISIONS.md) |
| 一项变更涉及哪些工作、怎么验收 | 需要单独跟进时的[变更模板](.caw/templates/CHANGE.md) |

这些链接指向 CAW 自身的记录和模板。空项目初始化后有五份入口与核心文档，外加一个隐藏的模板库。

```text
项目根目录/
├── AGENTS.md
├── CLAUDE.md                # 引用 AGENTS.md
├── docs/
│   ├── PROJECT.md
│   ├── STATE.md
│   └── WORKFLOW.md
└── .caw/
    └── templates/           # 22 份 Markdown 模板，随项目保存
```

README 留给项目读者和使用者。请将 `.caw/templates/` 和项目记录一同纳入版本控制，尤其留意旧项目中可能忽略 `.caw/` 的规则。

## 项目变大时

小修复直接做和验证。需要跨会话跟进的工作先用一页变更记录。等到需求稳定、开始系统设计或准备交付时，Agent 会根据项目指引说明阶段判断、建议建立的文件、沿用哪些原文，再请你一起确认。你可以只接受一部分，也可以说「等有第二个版本再拆路线图」，让它把这个条件留给下个会话。

这套提醒依靠 Agent 读取并遵循项目指引，没有后台进程。项目内的 [WORKFLOW 建档表](docs/WORKFLOW.md#按需建档)列出各类文件的路径、创建条件、记录内容、上级入口和对应模板。即使换到没有 Skill 的环境，Agent 也能从项目模板库取用所需文件，填写内容并补上链接。你可以按项目需要修改模板，重复接入只补缺失文件。

## 命令速查

在已接入的项目根目录，可直接查看当前状态和检查文档。

```sh
caw-flow status .
caw-flow context .
caw-flow check .
```

以下命令默认只预览。将目标目录换成自己的项目路径。

```sh
caw-flow init "/新项目目录" --goal "离线记录路线"
caw-flow adopt "/已有项目目录"
caw-flow adopt "/已有项目目录" --merge
caw-flow expand "/已接入目录" spec:offline change:offline
```

确认预览后，在选定的命令末尾加 `--apply`。

- `init` 和 `adopt` 只补缺少的文件。旧项目的候选资料可从 PROJECT 找到，清单较长或已有 PROJECT 时会另存到 `docs/SOURCES.md`。需要逐项核实现行要求和历史记录。
- **升级已接入项目**时先看 `adopt --merge` 的预览。它会列出拟补充的入口、WORKFLOW 和链接。旧版 PROJECT 中的协作约定会保留，先核对项目特有规则，再让 Agent 合并到 WORKFLOW 并清理重复正文。脚本不改写 README。
- `expand` 优先使用项目模板，只为指定主题建立草稿、必要的上级页面和导航。请让 Agent 据实填写。更多选项见[按需建档](skills/caw-flow/references/documents.md#按需建档)。
- `context "/项目目录" --change offline` 可额外展开指定任务。`check` 核对模板是否齐全、入口与常用 Markdown 相对链接。执行成功后仍要核实资料是否有效、测试是否适用，以及本次允许做什么。

换机器或工作副本前，请把需要的记录和相关改动一起带过去。未写回的聊天内容和未同步的本地文件不会自动出现在新会话。

# CAW · 换个会话，接着做

CAW 帮你把项目目标、关键决定和手上做到一半的工作留在仓库里。今天用 Codex 讨论一个需求，下周换 OpenCode，可以从上次没决定的问题继续。

**接入后，换会话只需打开同一项目。** 新 Agent 可以按仓库里的 Markdown 核对现场、继续工作并写回进度。即使没有安装 Skill，也可以告诉它「从 AGENTS.md 进入，接着做离线记录」。

## 第一次使用

**先试一次**　把 [caw-flow](skills/caw-flow/SKILL.md) 的路径发给能读取本仓库的 Agent，告诉它目标项目在哪。

**需要重复使用时**　取源码中的 `skills/caw-flow` 文件夹或解压 Skill 包，选择一个位置放入整个 `caw-flow` 目录，再新开会话。已有同名目录时先核对内容。

| 希望在哪使用 | 放置目录 |
| --- | --- |
| Codex 和 OpenCode 的个人项目 | `~/.agents/skills/caw-flow/` |
| 仅在一个项目中共享 | `<项目根目录>/.agents/skills/caw-flow/` |
| Claude Code 的个人项目 | `~/.claude/skills/caw-flow/` |

不需要安装 CAW 程序、启动服务或配置数据库。旧版 `caw` 命令与新版 Skill 相互独立。

## 从一个任务开始

**新项目**

> 使用 caw-flow 初始化这个目录。我想做一个能离线记录路线的小工具。先确定第一版怎么验收，暂时不写业务代码。

**已有项目**

> 用 caw-flow 盘点这个仓库的需求、历史决定和正在做的工作。先给我看哪些资料可以沿用、哪些冲突。保留原文和现有指引。

**准备离开时**

> 今天先停在这里。把这次的决定、改过的文件、实际跑过的检查、没解决的问题和下一步留给下一个会话。

**换会话后**

> 继续离线记录任务。先核对上次交接后有什么变化，告诉我可以从哪一步接着做。

## 你会看到什么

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

## 可选的本地助手

只想查看效果时，在本仓库根目录运行以下命令。需要 Python 3.9 或更高版本，无第三方依赖。

```sh
python3 skills/caw-flow/scripts/memory.py context .
python3 skills/caw-flow/scripts/memory.py check .
```

目标目录换成自己的项目即可。以下是几种独立操作，默认仅预览。

```sh
python3 skills/caw-flow/scripts/memory.py init "/新项目目录" --goal "离线记录路线"
python3 skills/caw-flow/scripts/memory.py adopt "/已有项目目录"
python3 skills/caw-flow/scripts/memory.py adopt "/已有项目目录" --merge
python3 skills/caw-flow/scripts/memory.py expand "/已接入目录" spec:offline change:offline
```

确认预览后，在选定的命令末尾加 `--apply`。

- `init` 和 `adopt` 只补缺少的文件。旧项目的候选资料可从 PROJECT 找到，清单较长或已有 PROJECT 时会另存到 `docs/SOURCES.md`。需要逐项核实现行要求和历史记录。
- **升级已接入项目**时先看 `adopt --merge` 的预览。它会列出拟补充的入口、WORKFLOW 和链接。旧版 PROJECT 中的协作约定会保留，先核对项目特有规则，再让 Agent 合并到 WORKFLOW 并清理重复正文。脚本不改写 README。
- `expand` 优先使用项目模板，只为指定主题建立草稿、必要的上级页面和导航。请让 Agent 据实填写。更多选项见[按需建档](skills/caw-flow/references/documents.md#按需建档)。
- `context "/项目目录" --change offline` 可额外展开指定任务。`check` 核对模板是否齐全、入口与常用 Markdown 相对链接。执行成功后仍要核实资料是否有效、测试是否适用，以及本次允许做什么。

换机器或工作副本前，请把需要的记录和相关改动一起带过去。未写回的聊天内容和未同步的本地文件不会自动出现在新会话。

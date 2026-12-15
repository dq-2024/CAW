# CAW · 换个会话，接着做

CAW 帮你把项目目标、关键决定和手上做到一半的工作留在仓库里。今天用 Codex 讨论一个需求，下周换 OpenCode，可以从上次没决定的问题继续。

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
| 当时为什么这么选，什么情况下值得重谈 | [决策记录](docs/DECISIONS.md) |
| 一项变更涉及哪些工作、怎么验收 | 需要单独跟进时的 [变更模板](skills/caw-flow/templates/CHANGE.md) |

这里的链接指向 CAW 自身的实际记录。你的项目只需维护必要内容。简单修复可以直接完成和验证，只有需要独立暂停、交接或追溯的任务才单独建档。

## 可选的本地助手

只想查看效果时，在本仓库根目录运行以下命令。需要 Python 3.9 或更高版本，无第三方依赖。

```sh
python3 skills/caw-flow/scripts/memory.py context .
python3 skills/caw-flow/scripts/memory.py check .
```

目标目录换成自己的项目即可。以下命令默认仅预览。

```sh
python3 skills/caw-flow/scripts/memory.py init "/新项目目录" --goal "离线记录路线"
python3 skills/caw-flow/scripts/memory.py adopt "/已有项目目录"
```

核对后在相同命令末尾加 `--apply`，只补缺少的文件。已有文档需由你或 Agent 依据原文确认用途。脚本不会替你解决需求冲突、改写 README 或授权实施。想单独查看一项工作，可用 `context "/项目目录" --change offline` 读取 `docs/changes/offline.md`。

换机器或工作副本前，请把需要的记录和相关改动一起带过去。未写回的聊天内容和未同步的本地文件不会自动出现在新会话。

# 文档何时增长

只有在建立项目、发生实质转折或核对遗漏时才查本页。路径相对项目根目录，同类原文存在时优先沿用。所有项目遵循同一套约定，以下是可选位置，不能据此一次建满目录。

## 阶段判断与询问

- 日常讨论、小修复和试验直接处理。用户明确确认产品范围、开始整体设计、批准开发、准备整体验收或转入维护时，对照 STATE 的**已确认项目阶段**判断是否发生项目级变化。功能状态、单次试验和试探性提问不足以改变整个项目的阶段。阶段可跳过、回退、暂停。
- 只有信息会独立演进、会被多次引用或一项工作需要独立接手，才提出拆分。先看现有文档和上次选择。首次建立一类长期资料、调整阶段或重要拆分时，列出当前与建议阶段、触发依据、具体新增路径、保留与迁移的来源、将更新的索引和授权边界。把同一节点的建议合成一次询问。用户已经指定的结果直接执行。
- 一次可选择全部接受、只改阶段、只建部分文档或暂缓。只对选中的内容动手。未确认时继续可独立推进的原任务，不擅自改变阶段、执行权限或正式规格。在允许写入时将阶段、暂缓项和重提条件写入 STATE。跨会话先读记录，条件未满足不再询问。
- 例子　用户确认首版离线范围并要求讨论架构时，可以问「首版范围已定，建议从产品定义进入方案设计。沿用原 PRD，新增 docs/architecture/overview.md 记录备选方案，在 PROJECT 补链接，STATE 更新阶段。仅整理资料。是否接受，还是只改阶段或暂缓？」若只要求比较两个数据库，直接比较。

## 文件契约与模板

表中链接指向随 Skill 分发的原始模板。接入时将整套模板按相同目录结构复制到项目的 `.caw/templates/`。建档只读项目中的对应模板，定制内容优先。模板内的相对链接按目标文档位置编写。先填真实内容，再更新入口。保留来源和未决项，删掉填写提示与无关段落。跨目录复制时重新计算链接。没有新内容就不建空页。

| 路径与模板 | 首次创建或拆分 | 更新、入口与退出 |
| --- | --- | --- |
| [AGENTS.md](../templates/AGENTS.md) 和 [CLAUDE.md](../templates/CLAUDE.md) | 接入并核对原有指引后 | 保留最小导航与判断原则。入口移动时复查所有有效入口和导入，不覆盖原规则 |
| [docs/PROJECT.md](../templates/PROJECT.md) | 项目建立或接入 | 维护长期目标、范围、现行要求和工程边界。分拆后用摘要和链接替换重复正文 |
| [docs/STATE.md](../templates/STATE.md) | 项目建立或接入 | 实质进展、切换、暂停或交付时更新。只保留当前结论、在途任务入口、近期验证和下一步。结束的事项移入历史 |
| [docs/WORKFLOW.md](../templates/WORKFLOW.md) | 初始化或接入时单独建立 | 由 AGENTS 和 PROJECT 链接。项目内保留协作方法、建档条件、路径、最少内容、入口与各类项目模板的链接。约定改变时同步调整本页对应内容 |
| [docs/SOURCES.md](../templates/SOURCES.md) | 存量工程的候选资料较多或需增量盘点 | 从 PROJECT 链接。注明读者说明、有效、历史、存疑或冲突。核实后从对应业务入口链接原文，候选清单不能代替可用索引 |
| [docs/PRINCIPLES.md](../templates/PRINCIPLES.md) | 用户确认跨功能、跨版本的独立约束 | 从 PROJECT 链接。改变原则前明确确认，注明例外、来源和替代关系 |
| [docs/ROADMAP.md](../templates/ROADMAP.md) | 多个版本、目标或依赖需要独立排序 | 从 PROJECT 链接。范围或承诺改变时更新。结束后链接交付去向及遗留项 |
| [docs/DECISIONS.md](../templates/DECISIONS.md) 与[追加条目](../templates/DECISION.md) | 首次重要取舍落定，后续追加。已有 ADR 沿用原路径 | 从 PROJECT 链接，相关变更引用。保留历史与原因，用户确认新决定后注明相互替代关系 |
| [docs/specs/overview.md](../templates/specs/overview.md) | 正式范围开始稳定且需要独立说明 | 从 PROJECT 链接。同步已确认的期望和实现差距，候选需求留在变更里 |
| [docs/specs/功能.md](../templates/specs/feature.md) | 一个能力有独立规则和验收场景 | 由规格概览列出。行为变化时核对测试和兼容范围，退出时保留替代去向 |
| [docs/architecture/overview.md](../templates/architecture/overview.md) | 开始系统级设计或现有系统边界需要长期维护 | 从 PROJECT 链接。标明提案和事实，实施后核对真实模块、数据流与验证入口 |
| [docs/architecture/模块.md](../templates/architecture/module.md) | 接口、数据或故障处理需要独立维护 | 由架构概览列出。接口迁移后注明兼容期、旧版去向和核实依据 |
| [docs/changes/主题.md](../templates/CHANGE.md) | 任务跨会话、可独立暂停或需要单独追溯 | 从 STATE 列出目标、状态与下一步。更新验收结果，结束后保留归档入口 |
| [changes/主题/proposal.md](../templates/changes/proposal.md) | 单页不足以表达多步变更时，确认后拆分 | 位于 docs 下。替代单页作为 STATE 指向的唯一任务入口，列出真实存在的子页。迁移前保留原文并核对所有入链 |
| [design.md](../templates/changes/design.md) | 涉及多种方案、数据迁移或技术风险 | 与 proposal 同目录，记录本次差异和取舍。实施后将现状同步到架构原文 |
| [tasks.md](../templates/changes/tasks.md) | 多个步骤分别验证或有先后依赖 | 由 proposal 链接，逐项保留真实证据和未验证内容。结束后随变更归档 |
| [handoff.md](../templates/changes/handoff.md) | 恢复现场需要额外的分支、试验、阻塞和验证说明 | 由 proposal 链接。更新当前接手位置，过时信息标明日期，收尾时注明结果 |
| [docs/changes/archive/index.md](../templates/changes/archive/index.md) | 第一项变更结束并需要归档时 | 从 PROJECT 或对应交付记录链接。移动前确认范围，修复内外链接并保留来源，取消也记录原因 |
| [docs/releases/版本.md](../templates/releases/version.md) | 有真实的版本验收或交付计划 | 从 PROJECT 或路线图链接。核实实际结果、体验入口、遗留和回退，不把验收等同于发布 |
| [docs/references/主题.md](../templates/references/source.md) | 调研证据或外部材料值得长期引用时 | 从采用该材料的记录链接，注明日期与局限，失效后标记来源变化 |

## 按需建档

例如，用户确认离线功能的验收条件，愿意为它保留独立变更记录。先查有没有现成规格或任务。已有原文就补链接。需要新文件时，可直接用上表的模板读写 Markdown，或从 Skill 目录预览下列操作。

```sh
python3 scripts/memory.py expand "/项目目录" spec:offline change:offline
```

首次会列出 `docs/specs/overview.md`、`docs/specs/offline.md`、`docs/changes/offline.md` 和需要追加的导航。确认后在命令末尾加 `--apply`。若只同意建变更页，去掉 `spec:offline`。填写已确认的内容、来源与验收场景，替换「待整理」，最后从入口复查。阶段和授权始终由人和 Agent 核实。

| 参数 | 创建的草稿或补充的链接 |
| --- | --- |
| `principles`、`roadmap`、`decisions` | 长期原则、路线图、决策记录。已有决定集追加条目时直接编辑原文 |
| `specs`、`architecture` | 规格和架构概览 |
| `spec:主题`、`module:主题` | 详情页，缺少对应概览时一并列出 |
| `change:主题` | 单页变更 |
| `proposal:主题`、`design:主题`、`tasks:主题`、`handoff:主题` | 多页变更的入口与所选子页。缺少入口时一并列出 |
| `reference:主题`、`release:v1.0`、`archive` | 参考资料、版本交付记录、归档索引 |

变更主题使用文字、数字、短横线或下划线，不含目录和文件后缀。单页和同名目录只能保留一个有效入口。脚本不自动移动或合并正文。拆页时先确认迁移范围，保留原文，将各项事实移入对应页面，修正入链，核对完整性后再按授权处理原文件。归档时同样核对入链和出链。

## 交付检查

沿项目入口走到 STATE、PROJECT、WORKFLOW，再走到当前变更、相关规格和决定。移除 Skill 后，确认下一位协作者仍能从 WORKFLOW 找到需要新增的文件、创建条件、内容和上级索引，能核对现场、验证成果和更新同一处原文。只测试链接不能证明事实正确，尤其要核对授权边界和失效结论。

# 协作与交接

接手从[当前状态](STATE.md)找到用户指定的任务，按需核对[项目背景](PROJECT.md)和相关原文。以下约定适用于本项目。普通问答和局部修复无需逐项判断阶段。

## 如何推进

1. **接手**　核对目标、验收条件、相关决定、分支、基准提交和未提交修改。无版本记录时对照文件说明缺口。区分已确认要求、提议与实际实现。以用户本次允许的范围为准，旧记录不授权。
2. **工作**　保留他人改动，修复先复现，完成后按验收条件验证。小改动就地完成。跨会话任务在 STATE 逐项列出状态、链接和下一步，只展开当前任务。重要取舍保留理由、备选和重评条件。
3. **保存与交接**　按下节规则在关键节点留下进展。切换任务或暂停时完成交接，核对 STATE 的入口和下一步。
4. **收尾**　分别标明已实现、已验证、用户验收和实际发布。更新生效的规格与里程碑，给结束的任务留下历史入口。提交、发布、迁移或删除原文需要相应授权。

本仓库的验收条件见[项目背景](PROJECT.md)，重要取舍追加到[决定记录](DECISIONS.md)。核对验收时按[接手说明](../AGENTS.md)执行回归检查。

## 阶段保存、交接与接手

**写在哪里**　无独立任务时在 STATE 留一段接手记录。单页任务写在对应变更页。多页任务优先更新已有 handoff.md，没有时写在 proposal.md。STATE 只保留各任务状态、入口和下一步。不要为一次保存额外拆页。写前重读原文，保留他人修改。

**阶段保存**　重要决定落定、一个可验证步骤完成、验证失败影响后续，或出现阻塞时，趁现场清楚记录进展。写下「已做与位置」和「下一步」，验证过就附上结果。重复保存只更新最新进度。先前交接中仍适用的边界、风险及证据要保留，旧检查不得自动视为覆盖新改动。普通聊天和无实质变化的尝试不触发保存。

**正式交接**　暂停、切换任务或更换协作者前，核对并补齐下列信息。未跑的检查说明原因，无待决项写明「无」。有长期价值的决定和验证证据先写回对应原文。不要存放密钥、私人路径或聊天全文。

- 目标与边界　继续哪项任务，验收依据、暂停原因和暂不处理的范围。
- 已做与位置　做到哪一步，涉及哪些路径，有什么修改要保留。
- 验证与缺口　实际运行的检查、结果、失败和未验证项。
- 未决事项　阻塞、需要用户决定的事和暂缓条件。
- 下一步　从哪个文件、命令或待复现问题开始，什么结果算完成。
- 现场　记录时间、分支、基准提交和未提交情况。无 Git 时写明能核对的文件依据。

**接手**　先读 STATE，按当前请求选择一个任务。多项工作无法区分时先列选项。核对任务原文、关联规格与决定，对比分支、基准提交、暂存区和工作区。中断后仅有阶段记录时，从最后一项可靠证据恢复，核实后续修改，重跑受影响的检查。先简述「目标和范围、已完成与变化、缺口、下一步」。已明确授权且无冲突就继续，只在目标不明、记录冲突或超出授权时澄清。只读请求不写回，旧记录不授予权限。

标有 `caw:progress` 的区域保存最新摘要，`caw:last-handoff` 是上一份交接的历史参考，`caw:task-主题` 是任务索引。直接编辑时保留已有标记和字段名，重要正文放在标记外。没有标记时可直接按上面的字段写 Markdown。切换机器前同步记录及相应代码，并核对未提交的工作是否随行。

## 何时调整

用户确认产品范围、准备整体设计、开发、验收或转入维护等实质转折时，先查看 STATE 的阶段、暂缓项和重提条件。单个功能的进展不自动改变项目阶段。

涉及阶段变化、首次建立长期资料或重要拆分时，一次说明当前与建议阶段、理由、新增或调整的文件、沿用的来源和要补的链接。确认后只执行选中的部分。阶段和建档可分开选择。将确定的阶段、暂缓内容和重提条件写入 STATE。已明确的事项和条件未变的暂缓项不重复询问，继续可独立推进的工作。

## 按需建档

目标文件和入口均相对 `docs/`。先找同类原文，已有就沿用。确需新建时只取下表对应模板，替换尖括号中的名称，填入状态、依据和实际内容，删去提示。未知项标明待核实。入口不存在时先补齐，再用相对链接指向新文件。只建有内容的文件。

| 文件 | 何时建立 | 记录内容 | 入口 | 项目模板 |
| --- | --- | --- | --- | --- |
| `PRINCIPLES.md` | 跨功能原则已确认 | 原则名称、适用范围、执行方式、例外、来源与重评条件 | `PROJECT.md` | [PRINCIPLES.md](../.caw/templates/PRINCIPLES.md) |
| `ROADMAP.md` | 多个版本需要排序 | 里程碑、目标与边界、验收、依赖与风险、状态、交付和遗留 | `PROJECT.md` | [ROADMAP.md](../.caw/templates/ROADMAP.md) |
| `DECISIONS.md` | 首次重要取舍 | 按日期与标题追加决定，写明状态、来源、选择与理由、放弃的备选、影响和重评条件。替代时互链并保留历史 | `PROJECT.md` | [DECISIONS.md](../.caw/templates/DECISIONS.md) |
| `SOURCES.md` | 接入存量项目需盘点 | 原路径、用途、现行或历史、冲突与待核实问题。核实后由相应业务入口链接原文 | `PROJECT.md` | [SOURCES.md](../.caw/templates/SOURCES.md) |
| `specs/overview.md` | 现行需求需要独立维护 | 适用版本、用户与核心路径、边界、共用要求、功能索引、验收与实现差距 | `PROJECT.md` | [specs/overview.md](../.caw/templates/specs/overview.md) |
| `specs/<功能>.md` | 单项能力有独立规则 | 触发、输入、结果、异常、非目标、验收场景与测试、已知差距 | `specs/overview.md` | [specs/feature.md](../.caw/templates/specs/feature.md) |
| `architecture/overview.md` | 开始系统设计或梳理现状 | 系统边界、模块、关键路径、数据流、运行与验证。区分提案与现状 | `PROJECT.md` | [architecture/overview.md](../.caw/templates/architecture/overview.md) |
| `architecture/<模块>.md` | 接口或数据需独立维护 | 职责与接口、调用关系、数据与不变量、失败处理、兼容与验证 | `architecture/overview.md` | [architecture/module.md](../.caw/templates/architecture/module.md) |
| `changes/<主题>.md` | 工作可独立暂停或追溯 | 问题、目标与范围、关联要求、验收、进展与证据、接手位置和下一步 | `STATE.md` | [CHANGE.md](../.caw/templates/CHANGE.md) |
| `changes/<主题>/proposal.md` | 复杂变更需要拆页 | 目标、现行要求、边界、拟议变化与验收、风险、已建子页、进展与交接、完成记录 | `STATE.md` | [changes/proposal.md](../.caw/templates/changes/proposal.md) |
| `changes/<主题>/design.md` | 需要比较方案或控制迁移风险 | 方案与依据、实施边界、兼容、迁移、回退及验证 | `changes/<主题>/proposal.md` | [changes/design.md](../.caw/templates/changes/design.md) |
| `changes/<主题>/tasks.md` | 多步工作需分别验证 | 逐项列依赖、文件、完成条件、实际检查、结果与缺口 | `changes/<主题>/proposal.md` | [changes/tasks.md](../.caw/templates/changes/tasks.md) |
| `changes/<主题>/handoff.md` | 现场较复杂，需单独交接 | 时间、基准、未提交改动、已做与验证、未决问题、范围和下一步 | `changes/<主题>/proposal.md` | [changes/handoff.md](../.caw/templates/changes/handoff.md) |
| `references/<主题>.md` | 材料值得后续引用 | 来源与日期、用途、观察、局限、影响、有效性和采用处 | `PROJECT.md` | [references/source.md](../.caw/templates/references/source.md) |
| `releases/<版本>.md` | 准备验收或实际交付 | 交付范围、版本与入口、实际验证、用户验收、未交付项、变更与恢复 | `PROJECT.md` | [releases/version.md](../.caw/templates/releases/version.md) |
| `changes/archive/index.md` | 首次归档 | 日期、已结束变更链接、完成或取消原因、版本、验收与遗留 | `PROJECT.md` | [changes/archive/index.md](../.caw/templates/changes/archive/index.md) |

同一变更只选单页或多页入口。拆页时先核对原文，再转移内容并更新入链。归档时在授权范围内将已结束的记录移到 `changes/archive/`，更新索引并从 STATE 移出。移动后复核双向引用。README 留给读者和使用者。

例如为离线能力建规格时，在 `PROJECT.md` 链接 `specs/overview.md`，再从概览用 `[离线记录](offline.md)` 指向同目录详情。回到项目入口，复查能否找到对应任务、依据和下一步。

## 项目模板

[项目模板库](../.caw/templates/)随仓库保存。只读取当前所需的模板，复制到目标位置后填写正文、替换双花括号字段并核对相对链接。模板中的提示和样例不作为现行要求或授权。保留项目定制的模板。库不完整时可先按建档表继续，注明缺口。

五份入口和核心文档使用库根目录下的同名文件。追加决定取[决策条目](../.caw/templates/DECISION.md)。单页变更取 `CHANGE.md`，多页变更取 `changes/` 下同名文件。功能、模块、参考资料和交付分别取 `specs/feature.md`、`architecture/module.md`、`references/source.md`、`releases/version.md`，其余沿用目标文档在 `docs/` 下的相对路径。

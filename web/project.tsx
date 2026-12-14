import { useRemember } from './navigation.js'
import { Prompt } from './lifecycle.js'
import { useState, type ReactNode } from 'react'
import {
  ArrowUpRight,
  CheckCircle2,
  CircleDot,
  Circle,
  Pencil,
  Plus,
  Flag,
  Clock3,
  TriangleAlert,
  ChevronRight,
  FileText,
} from 'lucide-react'
import {
  blocked as isBlocked,
  nextAction,
  labels,
  priority,
  needs,
  state,
  states,
  time,
  type Project,
  type Line,
} from './data.js'
import { Metadata, type Save } from './metadata.js'
import { Status } from './details.js'

type Entry = {
  at: string
  type: string
  title: string
  reason?: string
  source: string
  ref?: string
  warning?: string
  line?: Line
}
export function historyOf(p: Project) {
  const events = p.metadata?.events ?? []
  const byId = new Map(events.map((e) => [e.id, e]))
  const replacements = new Map(events.map((e) => [e.supersedes, e]))
  const result: Entry[] = events.map((e) => {
    const replaced = replacements.get(e.id)
    return {
      ...e,
      warning: [
        replaced && '已被「' + replaced.title + '」替代',
        e.supersedes && '替代「' + byId.get(e.supersedes)?.title + '」',
        e.reference === 'changed' && '依据已变化',
        e.reference === 'missing' && '依据不可用',
      ]
        .filter(Boolean)
        .join(' · '),
    }
  })
  for (const line of p.lines) {
    const w = line.work,
      f = w.workflow
    for (const review of w.reviews ?? [])
      result.push({
        line,
        type: '复核',
        title: w.goal + ' · 已核对交付后变化',
        at: review.at,
        source: review.source,
        reason: review.reason,
      })
    for (const rev of f?.revisions ?? [])
      result.push({
        line,
        type: '需求变更',
        title: '重新核对方案 · ' + w.goal,
        reason: rev.reason,
        source: rev.source,
        ref: rev.previous.plan,
        at: rev.at,
      })
    for (const d of w.decisions) {
      const match = line.review.decisions.find((r) => r.path === d.ref && r.previous === d.digest)
      result.push({
        line,
        type: '决策',
        title: d.summary,
        at: d.source.at,
        source: d.source.agent,
        ref: d.ref,
        warning: d.ref && match?.state !== 'same' ? '原文缺失、已变化或未核实' : '',
      })
    }
    for (const a of f?.history ?? [])
      result.push({
        line,
        type: '审批',
        title:
          labels[a.kind] + ' · ' + { approve: '通过', reject: '驳回', revoke: '撤销' }[a.outcome],
        reason: (a.reconsider ? '明确改判 · ' : '') + a.reason,
        source: a.source + ' · r' + a.revision,
        at: a.at,
        ref:
          a.kind === 'accept'
            ? f?.snapshot.artifact
            : (f?.revisions?.find((rev) => rev.revision > a.revision)?.previous.plan ??
              f?.snapshot.plan),
        warning: a.binding !== line.gates?.bindings[a.kind] ? '当前依据与当时绑定不一致' : '',
      })
    for (const t of w.transitions ?? []) {
      result.push({
        line,
        type: t.status === 'completed' ? '交付' : '工作线变化',
        at: t.at,
        title:
          w.goal +
          ' · ' +
          (t.status === 'completed'
            ? f?.receipt
              ? '模拟发布已回执'
              : '本地交付完成'
            : states[t.status] + (t.stage ? ' / ' + labels[t.stage] : '')),
        source: '工作线记录 · r' + t.revision,
        ref: t.status === 'completed' ? f?.snapshot.artifact : undefined,
        warning:
          t.status === 'completed' && state(line) === 'recheck' ? '当前交付依据需要复核' : '',
      })
    }
    if (w.lastReport)
      result.push({
        line,
        type: '最近反馈',
        at: w.lastReport.at,
        title: w.progress || w.goal,
        reason: w.next,
        source: w.lastReport.agent,
      })
  }
  const verification = p.adoption?.verification
  if (verification)
    result.push({
      at: verification.at,
      type: '接管',
      title: '接管已验证',
      reason: verification.evidence,
      source: verification.line + ' · r' + verification.revision,
      line: p.lines.find((l) => l.work.id === verification.line),
    })
  return result.sort(
    (a, b) =>
      Date.parse(b.at) - Date.parse(a.at) || Number(b.type === '交付') - Number(a.type === '交付'),
  )
}
export function recent(p: Project) {
  return historyOf(p)[0]?.at ?? ''
}
const missing = '未记录'
const marked = (l: Line) => needs(l) || isBlocked(l)
export function Overview({
  project: p,
  history,
  doc,
  open,
  save,
  more,
  navigate,
}: {
  project: Project
  history: boolean
  doc: (path: string) => void
  open: (l: Line) => void
  save: Save
  more: () => void
  navigate: (tab: string) => void
}) {
  const [edit, setEdit] = useState<'brief' | 'event'>()
  const [filter, setFilter] = useRemember('history:' + p.key, '关键记录')
  const b = p.metadata?.project.brief
  const ms = b?.milestones ?? []
  const events = historyOf(p)
  const list = history
    ? events.filter(
        (e) =>
          !filter ||
          (filter === '关键记录'
            ? !['最近反馈', '工作线变化'].includes(e.type)
            : e.type === filter),
      )
    : events
        .filter((e) => e.type === '决策' || e.type === '交付' || e.type === '需求变更')
        .slice(0, 3)
  function ref(path: string) {
    return /\.md$/i.test(path) ? (
      <button className="text" onClick={() => doc(path)}>
        <FileText />
        {path}
      </button>
    ) : (
      <small>{path}</small>
    )
  }
  const timeline = (
    <section className="surface timeline">
      <div className="flex">
        <h2>
          <Clock3 />
          {history ? '决策与关键历史' : '近期决策与交付'}
        </h2>
        {history ? (
          <select
            className="filter"
            aria-label="筛选历史类型"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            <option value="关键记录">关键记录</option>
            <option value="">全部记录</option>
            {[...new Set(events.map((e) => e.type))].map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        ) : (
          <button className="text" onClick={more}>
            查看历史
            <ChevronRight />
          </button>
        )}
      </div>
      {history && (
        <p className="muted">
          按本地时间排列。工作线反馈只保留最新摘要，原文链接打开当前文件。历史审批不代表当前授权。
        </p>
      )}
      {list.map((e, i) => (
        <div className="event" key={i}>
          <small>
            <b>{e.type}</b>
            {new Date(e.at).toLocaleString('zh-CN', { hour12: false })} · {e.source}
          </small>
          <strong>{e.title}</strong>
          {e.reason && <p>{e.reason}</p>}
          {e.warning && <div className="amber">{e.warning}</div>}
          <div className="links">
            {e.line && (
              <button className="text" onClick={() => open(e.line!)}>
                {e.line.work.goal}
                <ArrowUpRight />
              </button>
            )}
            {e.ref && ref(e.ref)}
          </div>
        </div>
      ))}
      {!list.length && <p className="muted">暂无相关记录</p>}
    </section>
  )
  const done = p.lines.filter((l) => l.work.status === 'completed')
  const pending = p.lines.filter(marked)
  const latest = p.metadata?.events.at(-1)
  return (
    <>
      {edit && <Metadata project={p} save={save} edit={edit} close={() => setEdit(undefined)} />}
      {history ? (
        <>
          <div className="flex">
            <small>项目记录与各工作线的关键节点</small>
            <button className="button" onClick={() => setEdit('event')}>
              <Plus />
              新增记录
            </button>
          </div>
          {timeline}
        </>
      ) : (
        <div className="overview">
          <section className="surface focus">
            <div className="flex">
              <div className="links">
                <span className="phase">{b?.phase ?? '阶段未记录'}</span>
                <strong>{b?.version ?? '版本未记录'}</strong>
                <small>优先级 · {b?.priority ? priority[b.priority] : missing}</small>
              </div>
              <button className="button" onClick={() => setEdit('brief')}>
                <Pencil />
                编辑概览
              </button>
            </div>
            <h2>{b?.goal ?? p.origin?.summary ?? '项目目标未记录'}</h2>
            {!p.lines.length && (
              <div className="starter">
                <strong>{p.adoption ? '继续接管' : '从产品定义开始'}</strong>
                <Prompt project={p} intent="梳理产品定义" />
                <Prompt project={p} intent="准备首条工作线" />
              </div>
            )}
            <div className="focus-pair">
              <div>
                <small>当前重点</small>
                {b?.focus ?? missing}
              </div>
              <div>
                <small>下一步</small>
                {b?.next ?? missing}
              </div>
            </div>
            <div className="links summary-jump">
              <button className="text" onClick={() => navigate('动态摘要')}>
                交接与变化 <ArrowUpRight />
              </button>
              <button className="text" onClick={() => navigate('版本与里程碑')}>
                查看版本范围 <ArrowUpRight />
              </button>
            </div>
            <small>
              {!b?.goal && p.origin ? '目标取自立项摘要 · ' : ''}
              {latest
                ? '项目记录 · ' + latest.source + ' · ' + time(latest.at)
                : '项目资料由用户或 Agent 维护'}{' '}
              · 工作线变化独立记录
            </small>
          </section>
          <section className="surface milestones">
            <div className="flex">
              <h2>
                <Flag />
                里程碑
              </h2>
              <small>
                已完成 {ms.filter((m) => m.status === '已完成').length} / {ms.length}
              </small>
            </div>
            {ms.slice(0, 4).map((m) => (
              <div
                className={
                  'milestone ' +
                  (m.status === '已完成' ? 'finished' : m.status === '进行中' ? 'underway' : '')
                }
                key={m.name}
              >
                {m.status === '已完成' ? (
                  <CheckCircle2 />
                ) : m.status === '进行中' ? (
                  <CircleDot />
                ) : (
                  <Circle />
                )}
                <div className="spacer">
                  {m.name}
                  {m.ref && <div>{ref(m.ref)}</div>}
                </div>
                <small>{m.status}</small>
              </div>
            ))}
            {ms.length > 4 && (
              <button className="text" onClick={() => navigate('版本与里程碑')}>
                查看全部 {ms.length} 项
              </button>
            )}
            {!ms.length && <p className="muted">尚未登记里程碑</p>}
          </section>
          <section className="surface progress">
            <div className="flex">
              <h2>工作进展</h2>
              <small>
                已完成 {done.length} / {p.lines.length} 条工作线
              </small>
            </div>
            {p.lines.length > 0 && (
              <div className="progress-track">
                {[
                  ...done,
                  ...pending.filter((l) => !done.includes(l)),
                  ...p.lines.filter((l) => !done.includes(l) && !marked(l)),
                ].map((l) => (
                  <span
                    key={l.work.id}
                    title={l.work.goal + ' · ' + states[state(l)]}
                    className={marked(l) ? 'attention' : state(l)}
                  />
                ))}
              </div>
            )}
            {[...p.lines]
              .sort(
                (a, b) =>
                  Number(marked(b)) - Number(marked(a)) ||
                  Number(done.includes(a)) - Number(done.includes(b)),
              )
              .slice(0, 4)
              .map((l) => (
                <div className="line-summary" key={l.work.id}>
                  <button onClick={() => open(l)}>
                    <div className="spacer">
                      <strong>{l.work.goal}</strong>
                      <small>{l.work.progress || l.work.next}</small>
                    </div>
                    <Status line={l} />
                    <ChevronRight />
                  </button>
                  {l.work.workflow &&
                    (done.includes(l) || state(l) === 'accept') &&
                    ref(l.work.workflow.snapshot.artifact)}
                  {state(l) === 'recheck' && (
                    <small className="amber">交付后依据有变化，请查看工作线复核</small>
                  )}
                </div>
              ))}
            {p.lines.length > 4 && (
              <button className="text" onClick={() => navigate('工作线')}>
                查看全部 {p.lines.length} 条工作线
              </button>
            )}
            {!p.lines.length && <p className="muted">尚未创建工作线</p>}
          </section>
          <section className="surface risks">
            <h2>
              <TriangleAlert />
              风险与待办
            </h2>
            {b?.risks?.map((r, i) => (
              <p key={i} className="amber">
                {r}
              </p>
            ))}
            {!b?.risks?.length && <p className="muted">未记录项目风险</p>}
            {p.lines
              .filter((l) => marked(l) || state(l) === 'agent')
              .map((l) => (
                <button className="todo" key={l.work.id} onClick={() => open(l)}>
                  <small>
                    {states[state(l)]} · {l.work.goal}
                  </small>
                  {nextAction(l)}
                </button>
              ))}
          </section>
          {timeline}
        </div>
      )}
    </>
  )
}
export function Portfolio({
  projects,
  open,
  actions,
  drill,
}: {
  projects: Project[]
  open: (p: Project) => void
  actions: (p: Project) => ReactNode
  drill: (p: Project, f: string) => void
}) {
  const [filter, change] = useRemember('portfolio-filter')
  const [query, find] = useRemember('portfolio-search')
  const [sort, order] = useRemember('portfolio-order')
  const rows = projects.map((p) => ({
    p,
    b: p.metadata?.project.brief,
    event: historyOf(p)[0],
    pending: p.lines.filter(needs).length,
    blocked: p.lines.filter(isBlocked).length,
    agent: p.lines.filter((l) => state(l) === 'agent').length,
  }))
  const shown = rows.filter(
    ({ p, b, pending, blocked, agent }) =>
      (!filter ||
        (filter === 'attention' &&
          (pending ||
            blocked ||
            agent ||
            b?.risks?.length ||
            p.summary?.attention.length ||
            p.errors.length)) ||
        (filter === 'pinned' && p.pinned) ||
        (filter === 'available' && !p.archived && !p.offline) ||
        (filter === 'offline' && p.offline) ||
        (filter === 'archived' && p.archived)) &&
      [p.name, p.root, b?.phase, b?.version, b?.focus]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  )
  const rank = { high: 3, normal: 2, low: 1 }
  if (sort === 'priority')
    shown.sort(
      (a, b) => (b.b?.priority ? rank[b.b.priority] : 0) - (a.b?.priority ? rank[a.b.priority] : 0),
    )
  if (sort === 'recent') shown.sort((a, b) => (b.event?.at ?? '').localeCompare(a.event?.at ?? ''))
  return (
    <>
      <div className="links">
        <input
          className="filter"
          type="search"
          placeholder="搜索项目、阶段或重点"
          aria-label="搜索项目库"
          value={query}
          onChange={(e) => find(e.target.value)}
        />
        <select
          className="filter"
          aria-label="筛选项目"
          value={filter}
          onChange={(e) => change(e.target.value)}
        >
          <option value="">全部项目</option>
          <option value="pinned">已关注</option>
          <option value="attention">需关注</option>
          <option value="available">可访问</option>
          <option value="offline">失联</option>
          <option value="archived">已归档</option>
        </select>
        <select
          className="filter"
          aria-label="排序项目"
          value={sort}
          onChange={(e) => order(e.target.value)}
        >
          <option value="">登记顺序</option>
          <option value="priority">优先级</option>
          <option value="recent">最近动态</option>
        </select>
        {projects.some((p) => p.archived) && filter !== 'archived' && (
          <button
            className="text"
            onClick={() => {
              change('archived')
              find('')
            }}
          >
            查看已归档
          </button>
        )}
        {(filter || query || sort) && (
          <button
            className="text"
            onClick={() => {
              change('')
              find('')
              order('')
            }}
          >
            清除项目筛选
          </button>
        )}
        <small>
          {shown.length} / {projects.length} 个工作副本
        </small>
      </div>
      <div className="portfolio">
        <div className="column-names">
          <span>项目与目录</span>
          <span>阶段与版本</span>
          <span>优先级与当前重点</span>
          <span>风险与待办</span>
          <span>最近动态</span>
        </div>
        {Array.from(new Set(shown.map((r) => r.p.projectId)))
          .flatMap((id) => shown.filter((r) => r.p.projectId === id))
          .map(({ p, b, pending, blocked, agent, event }) => {
            const unavailable = p.offline || p.archived
            return (
              <div className="manage-row" key={p.key}>
                <div>
                  <button disabled={unavailable} onClick={() => open(p)}>
                    <strong>{p.name}</strong>
                    {p.pinned && <span className="amber">★</span>}
                    {!unavailable && <ArrowUpRight />}
                  </button>
                  {projects.filter((x) => x.projectId === p.projectId).length > 1 && (
                    <small>
                      同项目 · {projects.filter((x) => x.projectId === p.projectId).length} 个副本 ·{' '}
                      {p.head?.slice(0, 7)}
                    </small>
                  )}
                  <small>{p.archived ? '已归档' : p.offline ? '失联' : (p.branch ?? '本地')}</small>
                  <small title={p.root} className="truncate">
                    {p.root}
                  </small>
                  {p.errors.map((e) => (
                    <p className="amber" key={e}>
                      {e}
                    </p>
                  ))}
                </div>
                {unavailable ? (
                  <div className="spacer">项目资料不可用</div>
                ) : (
                  <>
                    <div>
                      <span className="phase">{b?.phase ?? missing}</span>
                      <small>{b?.version ?? '版本未记录'}</small>
                    </div>
                    <div>
                      <small>优先级 · {b?.priority ? priority[b.priority] : missing}</small>
                      {b?.focus ?? missing}
                    </div>
                    <div>
                      <span className={pending || blocked ? 'amber' : ''}>
                        <button disabled={!pending} onClick={() => drill(p, 'pending')}>
                          {pending} 待我处理
                        </button>{' '}
                        ·{' '}
                        <button disabled={!blocked} onClick={() => drill(p, 'blocked')}>
                          {blocked} 阻塞与复核
                        </button>
                      </span>
                      {agent > 0 && (
                        <small>
                          <button onClick={() => drill(p, 'agent')}>{agent} 待 Agent 处理</button>
                        </small>
                      )}
                      <small>{b?.risks?.join('、') || '未记录风险'}</small>
                    </div>
                    <div>
                      <small>{event ? time(event.at) + ' · ' + event.type : '暂无动态'}</small>
                      <button onClick={() => drill(p, 'history')}>{event?.title}</button>
                      {!!p.summary?.attention.length && (
                        <button className="amber" onClick={() => drill(p, 'summary')}>
                          核对 {p.summary.attention.length} 项
                        </button>
                      )}
                    </div>
                  </>
                )}
                <div className="links">{actions(p)}</div>
              </div>
            )
          })}
        {!shown.length && (
          <div className="empty">
            {projects.length ? '没有匹配的项目' : '先在项目目录运行 caw init，再登记项目。'}
          </div>
        )}
      </div>
    </>
  )
}

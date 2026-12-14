import { useState } from 'react'
import {
  Copy,
  ArrowUpRight,
  Flag,
  FileText,
  Clock3,
  CheckCircle2,
  ClipboardList,
} from 'lucide-react'
import { type Project, type Line, state, time } from './data.js'
import { type Save, type Form, Metadata } from './metadata.js'
import { Dialog, type Modal } from './details.js'

export function Prompt({ project: p, intent }: { project: Project; intent: string }) {
  const [show, set] = useState(false)
  const [ok, mark] = useState(false)
  const [rigor, choose] = useState('standard')
  const prompt =
    '请在 ' +
    JSON.stringify(p.root) +
    ' 核对项目 ID ' +
    p.projectId +
    '，运行 caw summary --json 和 caw project --json。' +
    (intent === '梳理产品定义'
      ? '根据已确认的立项摘要和现有资料，梳理目标用户、使用场景、范围内外、首个可体验成果、成功条件、未决问题与里程碑。区分事实和建议，先展示拟写入的概览与文档。'
      : intent === '准备接管核对'
        ? '核对现行规格、指引、在途任务、外部依赖、运行回归方式和切换条件。列出冲突与证据，准备接管清单草稿。'
        : '核对目标、现状与验收标准，用 caw ' +
          (p.adoption || p.lines.length ? 'change' : 'build') +
          ' <id> --stdin 准备预览，rigor 为 ' +
          rigor +
          '，列出必需依据 required、参考资料 references、保留及省略的验证项和关联里程碑。暂不填写 authorization。') +
    ' 只讨论。先等待确认，不改业务代码，不代替批准或发布。'
  return (
    <div className="prep">
      <button className="text" onClick={() => set(!show)}>
        {intent}
        <ArrowUpRight />
      </button>
      {show && (
        <div className="prep-body">
          {intent.includes('工作线') && (
            <select
              className="filter"
              value={rigor}
              aria-label="流程严谨度"
              onChange={(e) => {
                choose(e.target.value)
                mark(false)
              }}
            >
              <option value="light">轻量 · 本地试验与冒烟测试</option>
              <option value="standard">常规 · 核心场景或回归</option>
              <option value="strict">严格 · 加验恢复与边界</option>
            </select>
          )}
          <p>{prompt}</p>
          <button
            className="button"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(prompt)
                mark(true)
              } catch {
                mark(false)
              }
            }}
          >
            <Copy />
            {ok ? '已复制' : '复制给 Agent'}
          </button>
        </div>
      )}
    </div>
  )
}

export function Lifecycle({
  project: p,
  tab,
  open,
  doc,
  save,
}: {
  project: Project
  tab: string
  open: (l: Line) => void
  doc: (path: string) => void
  save: Save
}) {
  const [edit, form] = useState<Form>()
  const [modal, ask] = useState<Modal>()
  const summary = p.summary!
  const b = p.metadata!.project.brief
  const [copied, set] = useState('')
  const a = p.adoption
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      set('已复制当前摘要')
    } catch {
      set('复制失败，请从下方展开摘要后手动复制')
    }
  }
  const ref = (path: string) =>
    /\.md$/i.test(path) ? (
      <button className="text" onClick={() => doc(path)}>
        <FileText />
        {path}
      </button>
    ) : (
      <code>{path}</code>
    )
  const lines = (ids: string[]) =>
    ids.map((id) => {
      const line = p.lines.find((l) => l.work.id === id)
      const w = summary.work.find((i) => i.id === id)
      if (!w || !line)
        return (
          <p className="amber" key={id}>
            {id} · 工作线不可用
          </p>
        )
      return (
        <div className="summary-line" key={id}>
          <div className="flex">
            <button className="text" onClick={() => open(line)}>
              {w.goal}
              <ArrowUpRight />
            </button>
            <small>{w.status}</small>
          </div>
          <p>{w.progress || '暂无执行报告'}</p>
          {w.predecessor && (
            <small>
              接续自 {w.predecessor.id} · r{w.predecessor.revision}
            </small>
          )}
          {w.successor && <small>后续工作 · {w.successor}</small>}
          {w.latest && <small>最近决定 · {w.latest.reason}</small>}
          {w.review && <small>已核对预期变化 · {w.review}</small>}
          <small>
            {w.next} · {w.authority}
          </small>
          {!!w.verification.length && <small>验证 · {w.verification.join('，')}</small>}
          {!!w.change.length && <small className="amber">输入变化 · {w.change.join('、')}</small>}
          <div className="links">
            {w.artifact && ref(w.artifact)}
            {line.gates?.basis.map((x) => (
              <span key={x.path}>
                {ref(x.path)}
                {x.blocked && <small className="amber">{x.status}</small>}
              </span>
            ))}
          </div>
        </div>
      )
    })
  return (
    <>
      {edit && <Metadata project={p} edit={edit} save={save} close={() => form(undefined)} />}
      {modal && <Dialog modal={modal} close={() => ask(undefined)} refresh={async () => {}} />}
      {tab === '版本与里程碑' ? (
        <>
          <div className="flex">
            <h2>版本范围与交付</h2>
            <button className="button" onClick={() => form('brief')}>
              维护里程碑
            </button>
          </div>
          <div className="release-list">
            {b?.milestones?.map((m) => {
              const assigned = p.lines.filter((l) => m.lines?.includes(l.work.id))
              const complete = assigned.filter((l) => l.work.status === 'completed')
              return (
                <section className="surface" key={m.name}>
                  <div className="flex">
                    <h2>
                      <Flag />
                      {m.name}
                    </h2>
                    <span className="phase">
                      {m.version ?? '未指定版本'} · {m.status}
                    </span>
                  </div>
                  <p>验收场景 · {m.criteria ?? '未记录'}</p>
                  {m.ref && ref(m.ref)}
                  <small>
                    关联工作线 · 已交付 {complete.length} / {m.lines?.length ?? 0} · 需复核{' '}
                    {assigned.filter((l) => state(l) === 'recheck').length}
                  </small>
                  {lines(m.lines ?? [])}
                  <div className="closing">
                    <strong>体验入口</strong> {m.entry ?? '未记录'}
                    <br />
                    <strong>遗留事项</strong> {m.remaining ?? '未记录'}
                  </div>
                </section>
              )
            })}
            <section className="surface">
              <h2>未分配里程碑</h2>
              {!b?.milestones?.length && (
                <p>
                  先确定首个可体验成果。可在「维护里程碑」里关联工作线、填写验收场景和体验入口。
                </p>
              )}
              {lines(
                p.lines
                  .filter((l) => !b?.milestones?.some((m) => m.lines?.includes(l.work.id)))
                  .map((l) => l.work.id),
              )}
              <Prompt project={p} intent="准备新工作线" />
            </section>
          </div>
        </>
      ) : tab === '接管清单' && a ? (
        <>
          <section className="surface">
            <div className="flex">
              <h2>
                <ClipboardList />
                {a.state === 'verified' ? '已通过独立接管验证' : '部分接管'}
              </h2>
              <button className="button" onClick={() => form('checklist')}>
                核对接管清单
              </button>
            </div>
            <p>来源 · {a.source}</p>
            <div className="links">
              {a.refs.map((path) => (
                <span key={path}>{ref(path)}</span>
              ))}
            </div>
            {a.resolution && <p>指引冲突处理 · {a.resolution}</p>}
            {a.gaps.map((g) => (
              <p key={g}>初始缺口 · {g}</p>
            ))}
            {a.verification && (
              <p>
                验证依据 · {a.verification.evidence} · {a.verification.resolved}
              </p>
            )}
            {summary.attention.map((q, i) => (
              <div className="amber" key={i}>
                {q}
              </div>
            ))}
            {a.checklist?.map((i) => (
              <div className="summary-line" key={i.area}>
                <div className="flex">
                  <strong>{i.area}</strong>
                  <span className="phase">{i.status}</span>
                </div>
                <small>依据 · {i.source}</small>
                {i.note}
              </div>
            ))}
            {!a.checklist?.length && (
              <p>
                尚未逐项核对。先盘点产品、工程、任务、外部依赖与交付。缺少证据的事项保留待核实。
              </p>
            )}
            <Prompt project={p} intent="准备接管核对" />
          </section>
          <section className="surface">
            <h2>原工作与接续记录</h2>
            {lines(p.lines.map((l) => l.work.id))}
          </section>
        </>
      ) : (
        <>
          <div className="flex summary-head">
            <h2>项目交接</h2>
            <div className="links">
              <button className="button" onClick={() => copy(summary.text)}>
                <Copy />
                复制动态摘要
              </button>
              <button
                className="button primary"
                disabled={!!p.errors.length}
                onClick={() =>
                  ask({
                    title: '记录交接基线',
                    detail:
                      '此操作会更新项目共享的比较起点，保留工作线和历史记录。请先确认当前副本、文件和未决事项。',
                    confirm: '确认记录',
                    run: () => save({ action: 'anchor', stamp: summary.stamp }),
                  })
                }
              >
                <CheckCircle2 />
                记录交接基线
              </button>
            </div>
          </div>
          {copied && <small role="status">{copied}</small>}
          <div className="overview digest">
            <section className="surface focus">
              <span className="phase">
                {b?.phase ?? '阶段未记录'} · {b?.version ?? '版本未记录'}
              </span>
              <h2>{b?.goal ?? p.origin?.summary ?? '目标未记录'}</h2>
              <p>当前重点 · {b?.focus ?? '未记录'}</p>
              <p>下一步 · {b?.next ?? '未记录'}</p>
              {b?.audience && (
                <p>
                  用户与场景 · {b.audience} {b.scenario}
                </p>
              )}
              {b?.success && <p>成功条件 · {b.success}</p>}
              {b?.excluded && <p>范围外 · {b.excluded}</p>}
              <Prompt project={p} intent="梳理产品定义" />
            </section>
            <section className="surface">
              <h2>
                <Clock3 />
                自上次交接以来
              </h2>
              {summary.since ? (
                <>
                  <small>
                    {new Date(summary.since).toLocaleString('zh-CN')} · {time(summary.since)}
                  </small>
                  {summary.changed.length ? (
                    summary.changed.map((x, i) => <p key={i}>{x}</p>)
                  ) : (
                    <p>已登记内容无变化</p>
                  )}
                </>
              ) : (
                <p>尚未记录交接基线。核对当前项目后即可开始比较。</p>
              )}
              <small>
                {p.branch ?? '本地目录'} · {p.head?.slice(0, 9) ?? '无 Git 提交'} · {p.dirty}{' '}
                个未提交文件
              </small>
            </section>
            <section className="surface">
              <h2>决定与关键原文</h2>
              {summary.decisions.map((d, i) => (
                <div className="summary-line" key={i}>
                  <strong>{d.title}</strong>
                  <p>{d.reason}</p>
                  {d.warning && <small className="amber">{d.warning}</small>}
                  {d.ref && ref(d.ref)}
                </div>
              ))}
              {summary.docs.map((d) => (
                <div className="summary-line" key={d.path}>
                  {ref(d.path)}
                  <small>
                    {d.purpose} · {d.status}
                  </small>
                </div>
              ))}
              {!summary.decisions.length && !summary.docs.length && <p>尚未登记关键决定或文档。</p>}
            </section>
            <section className="surface">
              <h2>未决问题与风险</h2>
              {[...summary.questions, ...(b?.risks ?? []), ...summary.attention].map((q, i) => (
                <p className="amber" key={i}>
                  {q}
                </p>
              ))}
              {!summary.questions.length && !b?.risks?.length && !summary.attention.length && (
                <p>暂无已记录事项</p>
              )}
            </section>
            <section className="surface timeline">
              <h2>当前工作、验证与授权</h2>
              {lines(summary.work.map((w) => w.id))}
              <details className="definition">
                <summary>完整交接文本</summary>
                <pre>{summary.text}</pre>
              </details>
            </section>
          </div>
        </>
      )}
    </>
  )
}

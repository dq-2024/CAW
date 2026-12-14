import { useEffect, useState } from 'react'
import { BookOpen, Lightbulb, Plus, ArrowUpRight, Copy, Layers3 } from 'lucide-react'
import type { catalog, templates } from '../src/lifecycle.js'
import type { Modal } from './details.js'
import { api, time, type Project, type Line, type Space } from './data.js'

type Collection = ReturnType<typeof catalog>
type LibraryData = { ideas: Collection; assets: Collection; templates: typeof templates }
export function Library({
  ideas,
  doc,
  line,
  space,
  open,
  ask,
}: {
  ideas: boolean
  doc: (path: string, p: Project) => void
  line: (p: Project, l: Line) => void
  space: Space
  open: (key: string) => void
  ask: (modal: Modal) => void
}) {
  const [expanded, expand] = useState('')
  const [data, setData] = useState<LibraryData>()
  const [error, fail] = useState('')
  useEffect(() => {
    let live = true
    api<LibraryData>('library')
      .then((d) => {
        if (live) {
          setData(d)
          fail('')
        }
      })
      .catch((e) => {
        if (live) fail(e.message)
      })
    return () => {
      live = false
    }
  }, [space.at])
  const title = ideas ? '创意库' : '模板与资产'
  const record = (key: string, action: string, label: string, expected?: string) =>
    ask({
      title: label,
      detail:
        action === 'capture'
          ? '先记下一句话，暂时不需要仓库。'
          : '保留这次选择和依据，后续可在 Agent 会话中继续。',
      field: action === 'capture' ? '创意描述' : '依据或探索进展',
      textarea: true,
      confirm: label,
      run: async (value) => {
        await api('ideas/' + key, {
          source: '工作台用户',
          action,
          expected,
          title: action === 'capture' ? value : undefined,
          reason: action === 'capture' ? '记录新创意' : value,
        })
      },
    })
  return (
    <div className="content library">
      <div className="flex hero">
        <div>
          <h1>{title}</h1>
          <small>
            {ideas ? '从一句话开始，立项前可随时暂停或重启。' : '工作流模板与已确认的个人资产'}
          </small>
        </div>
        {ideas && (
          <button
            className="button primary"
            onClick={() =>
              record('idea-' + crypto.randomUUID().slice(0, 12), 'capture', '记录创意')
            }
          >
            <Plus />
            记录创意
          </button>
        )}
      </div>
      {error && <p className="notice">{error}</p>}
      {!data ? null : ideas ? (
        <div className="tiles">
          {!data.ideas.length && (
            <div className="empty">
              <Lightbulb />
              还没有创意
            </div>
          )}
          {data.ideas.map(({ item, version }) => {
            if (!('state' in item)) return null
            const project = space.projects.find(
              (p) => p.projectId === item.projectId && !p.archived && !p.offline,
            )
            return (
              <section key={item.id}>
                <div className="flex">
                  <code>{item.id}</code>
                  <small>
                    {
                      {
                        exploring: '探索中',
                        paused: '暂缓',
                        dropped: '已放弃',
                        promoted: '已立项',
                      }[item.state]
                    }
                  </small>
                </div>
                <h2>{item.title}</h2>
                {item.history.map((event, i) => (
                  <div className="entry" key={i}>
                    <small>
                      {event.source} · {time(event.at)}
                    </small>
                    <p>{event.reason}</p>
                    {event.summary && <p>{event.summary}</p>}
                    {event.hypotheses.map((v, j) => (
                      <p key={j}>假设 · {v}</p>
                    ))}
                    {event.evidence.map((v, j) => (
                      <p key={j}>依据 · {v}</p>
                    ))}
                    {event.unknowns.map((v, j) => (
                      <p key={j}>未决 · {v}</p>
                    ))}
                  </div>
                ))}
                {item.state === 'exploring' ? (
                  <>
                    <div className="actions">
                      <button
                        className="button"
                        onClick={() => record(item.id, 'note', '补充进展', version)}
                      >
                        补充进展
                      </button>
                      <button
                        className="button"
                        onClick={() => record(item.id, 'pause', '暂缓', version)}
                      >
                        暂缓
                      </button>
                      <button
                        className="button"
                        onClick={() => record(item.id, 'drop', '放弃', version)}
                      >
                        放弃
                      </button>
                    </div>
                    <button
                      className="text"
                      onClick={() =>
                        ask({
                          title: '交给 Agent 探索',
                          detail: '复制后在目标 Agent 中粘贴，立项前仍需确认范围与目录。',
                          confirm: '复制指令',
                          run: () =>
                            navigator.clipboard.writeText(
                              '使用 caw idea ' +
                                item.id +
                                ' 读取创意，核对工作空间与版本 ' +
                                version +
                                '，列出关键假设和依据。只有在用户确认目标目录和公开摘要后才可立项，立项不授权实施。',
                            ),
                        })
                      }
                    >
                      <Copy />
                      准备探索与立项指令
                    </button>
                  </>
                ) : item.state === 'promoted' ? (
                  project ? (
                    <button className="text" onClick={() => open(project.key)}>
                      打开项目
                      <ArrowUpRight />
                    </button>
                  ) : (
                    <small>项目未连接</small>
                  )
                ) : (
                  <button
                    className="button"
                    onClick={() => record(item.id, 'restart', '重启探索', version)}
                  >
                    重启探索
                  </button>
                )}
              </section>
            )
          })}
        </div>
      ) : (
        <>
          <div className="tiles templates">
            {Object.entries(data.templates).map(([name, t]) => (
              <section key={name}>
                <h2>
                  <Layers3 /> {name[0]!.toUpperCase() + name.slice(1)}
                </h2>
                <strong>{t.purpose}</strong>
                <p>{t.steps.join(' → ')}</p>
                <code>caw {'command' in t ? t.command : name}</code>
                <button
                  className="text"
                  aria-expanded={expanded === name}
                  onClick={() => expand(expanded === name ? '' : name)}
                >
                  {expanded === name ? '收起节点要求' : '查看节点要求'}
                </button>
              </section>
            ))}
          </div>
          {Object.entries(data.templates)
            .filter(([name]) => name === expanded)
            .map(([name, t]) => (
              <section className="surface inspect" key={name}>
                <div className="flex">
                  <h2>{name[0]!.toUpperCase() + name.slice(1)} · 节点要求</h2>
                  <code>caw {'command' in t ? t.command : name}</code>
                </div>
                <div className="node-grid">
                  {t.nodes.map((n, i) => (
                    <div key={n.name} className="node">
                      <strong>
                        {i + 1} · {n.name}
                      </strong>
                      <p>{n.goal}</p>
                      <dl>
                        {[
                          ['输入', n.input],
                          ['产出', n.output],
                          ['人工判断', n.human],
                          ['程序检查', n.check],
                          ['未通过', n.failure],
                        ].map(([label, text]) => (
                          <div key={label}>
                            <dt>{label}</dt>
                            <dd>{text}</dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                  ))}
                </div>
              </section>
            ))}
          <h2>个人资产</h2>
          {!data.assets.length ? (
            <p className="muted">通过 Agent 提炼原则、检查项与 Skill 引用，经确认后保存在这里。</p>
          ) : (
            <div className="tiles">
              {data.assets.map(
                ({ item, version }) =>
                  'content' in item && (
                    <section key={item.id}>
                      <div className="flex">
                        <h2>
                          <BookOpen /> {item.id}
                        </h2>
                        <code>{version.slice(0, 10)}</code>
                      </div>
                      <p>{item.content.principle}</p>
                      <p>检查项 · {item.content.checks.join('、')}</p>
                      <p>Skill · {item.content.skill}</p>
                      <small>
                        来源 · {item.origin.workId} v{item.origin.revision}
                      </small>
                      <details className="inspect">
                        <summary>查看资产详情</summary>
                        <p>适用条件 · {item.applicability ?? '未记录，请在复用前确认适用范围。'}</p>
                        <small>
                          复用时只引用原则、检查项和 Skill 名称。授权须在目标项目重新确认。
                        </small>
                        <details>
                          <summary>资产原文 · JSON</summary>
                          <pre>{JSON.stringify(item, null, 2)}</pre>
                        </details>
                        <strong>来源项目与原文</strong>
                        {!space.projects.some((p) => p.projectId === item.origin.projectId) && (
                          <p>来源未登记 · {item.origin.projectId}</p>
                        )}
                        {space.projects
                          .filter((p) => p.projectId === item.origin.projectId)
                          .map((p) => {
                            const l = p.lines.find((l) => l.work.id === item.origin.workId)
                            const path = l?.work.workflow?.snapshot.plan
                            const current = l?.gates?.plan
                            return (
                              <div key={p.key} className="node">
                                <strong>{p.name}</strong>
                                <small>{p.root}</small>
                                {!l ? (
                                  <p>
                                    {p.archived
                                      ? '来源已归档'
                                      : p.offline
                                        ? '来源已失联'
                                        : '来源工作线不存在或无法读取'}
                                  </p>
                                ) : (
                                  <>
                                    <button className="text" onClick={() => line(p, l)}>
                                      {l.work.goal} · r{l.work.revision}
                                      <ArrowUpRight />
                                    </button>
                                    {l.work.revision !== item.origin.revision && (
                                      <p className="amber">工作线版本与提炼时不同</p>
                                    )}
                                    {path &&
                                    /\.md$/i.test(path) &&
                                    !path.split('/').some((s) => s.startsWith('.')) ? (
                                      <>
                                        <p>
                                          {!item.origin.planDigest
                                            ? '提炼时未记录原文指纹'
                                            : !current
                                              ? '原文缺失或无法核实'
                                              : current === item.origin.planDigest
                                                ? '原文与提炼时一致'
                                                : '原文已变化'}
                                        </p>
                                        <button className="text" onClick={() => doc(path, p)}>
                                          查看当前方案原文
                                          <ArrowUpRight />
                                        </button>
                                      </>
                                    ) : (
                                      <p>没有可在工作台阅读的方案原文</p>
                                    )}
                                  </>
                                )}
                              </div>
                            )
                          })}
                      </details>
                    </section>
                  ),
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}

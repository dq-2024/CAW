import { useEffect, useState } from 'react'
import { BookOpen, Lightbulb, Plus, ArrowUpRight, Copy, Layers3 } from 'lucide-react'
import type { catalog, templates } from '../src/lifecycle.js'
import type { Modal } from './details.js'
import { api, time, type Space } from './data.js'

type Collection = ReturnType<typeof catalog>
type LibraryData = { ideas: Collection; assets: Collection; templates: typeof templates }
export function Library({
  ideas,
  space,
  open,
  ask,
}: {
  ideas: boolean
  space: Space
  open: (key: string) => void
  ask: (modal: Modal) => void
}) {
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
          <div className="tiles">
            {Object.entries(data.templates).map(([name, t]) => (
              <section key={name}>
                <h2>
                  <Layers3 /> {name[0]!.toUpperCase() + name.slice(1)}
                </h2>
                <p>{t.steps.join(' → ')}</p>
                <code>caw {'command' in t ? t.command : name}</code>
              </section>
            ))}
          </div>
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

import { Revision } from './revision.js'
import { useRemember } from './navigation.js'
import { useState, useEffect, useRef } from 'react'
import {
  GitBranch,
  FileText,
  ArrowUpRight,
  Pause,
  Play,
  Copy,
  Check,
  X,
  ShieldCheck,
  Activity,
  Flag,
  BookOpen,
  Clock3,
  ArrowLeft,
  ArrowRight,
  ChevronDown,
} from 'lucide-react'
import {
  time,
  state,
  states,
  kindOf,
  nextAction,
  allowed,
  labels,
  priority,
  issueText,
  followUp,
  type Line,
  type Item,
  type Kind,
} from './data.js'
export type Modal = {
  title: string
  detail: string
  confirm: string
  field?: string
  textarea?: boolean
  initial?: string
  option?: 'remedy' | 'scope'
  run?: (s: string, extra: string) => Promise<void>
}
const actions = { plan: '确认方案', implement: '授权实施', accept: '验收成果' }
export function Status({ line }: { line: Line }) {
  const s = state(line)
  return (
    <span className={'status ' + s}>
      <i />
      {states[s]}
    </span>
  )
}
export function Dialog({
  modal,
  close,
  refresh,
}: {
  modal: Modal
  close: () => void
  refresh: () => Promise<void>
}) {
  const [extra, setExtra] = useState(modal.option === 'remedy' ? 'evidence' : '')
  const [s, set] = useState(modal.initial ?? '')
  const [error, fail] = useState('')
  const [busy, wait] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  return (
    <dialog ref={dialog} onCancel={close} aria-label={modal.title}>
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          wait(true)
          fail('')
          try {
            await modal.run?.(s.trim(), extra.trim())
            close()
            await refresh()
          } catch (err) {
            fail((err as Error).message)
            wait(false)
          }
        }}
      >
        <div className="flex">
          <h2>{modal.title}</h2>
          <button type="button" className="icon" aria-label="关闭" onClick={close}>
            <X />
          </button>
        </div>
        <p>{modal.detail}</p>
        {modal.option === 'scope' && (
          <label>
            本次允许的实施范围
            <input
              required
              value={extra}
              onChange={(e) => setExtra(e.target.value)}
              placeholder="仅限已核对的本地文件与验证"
            />
          </label>
        )}
        {modal.option === 'remedy' && (
          <label>
            后续处理
            <select
              className="filter correction"
              value={extra}
              onChange={(e) => setExtra(e.target.value)}
            >
              <option value="evidence">补证 · 沿用有效授权，退回验证</option>
              <option value="rework">返工 · 撤销实施批准，重新授权</option>
              <option value="scope">范围调整 · 回到方案，重新审批</option>
            </select>
          </label>
        )}
        {modal.field && (
          <label>
            {modal.field}
            {modal.textarea ? (
              <textarea
                rows={4}
                required
                autoFocus
                value={s}
                onChange={(e) => set(e.target.value)}
              />
            ) : (
              <input required autoFocus value={s} onChange={(e) => set(e.target.value)} />
            )}
          </label>
        )}
        {error && (
          <div role="alert" className="notice">
            {error}
          </div>
        )}
        <div className="actions">
          <button type="button" className="button" onClick={close}>
            取消
          </button>
          <button
            type="submit"
            className="button primary"
            disabled={busy || !!(modal.option && !extra.trim()) || !!(modal.field && !s.trim())}
          >
            {modal.confirm}
          </button>
        </div>
      </form>
    </dialog>
  )
}

export function Details({
  item,
  version,
  doc,
  act,
  ask,
  back,
}: {
  item: Item
  version: string
  doc: (s: string) => void
  act: (v: object) => Promise<void>
  ask: (m: Modal) => void
  back: () => void
}) {
  const { line: l, project: p } = item
  const w = l.work,
    f = w.workflow,
    g = l.gates,
    k = kindOf(l)
  const [tab, setTab] = useRemember('lineTab:' + p.key + ':' + w.id, '概况')
  const [revising, revise] = useState(false)
  const [copy, setCopy] = useState(false)
  const [showChanges, toggleChanges] = useState(false)
  const [copiedTask, markCopied] = useState(false)
  const category = state(l)
  const task = followUp(item)
  const humanReview = category === 'review'
  const follow = ['recheck', 'agent', 'blocked', 'review'].includes(category)
  const affected = g?.issues.find((i) => /^(plan|implement|accept)\./.test(i))?.split('.')[0] as
    Kind | undefined
  const refs = [
    ...new Set(
      [
        f?.snapshot.plan,
        ...(f?.snapshot.required ?? []),
        g?.artifact ? f?.snapshot.artifact : undefined,
        ...w.decisions.map((d) => d.ref),
        ...w.baseline.inputs.map((i) => i.path),
      ].filter((s): s is string => !!s && /\.md$/i.test(s)),
    ),
  ]
  const handle = (action: string, title: string, detail: string) =>
    ask({
      title,
      detail: p.name + ' / ' + w.goal + '\n' + detail,
      confirm: title,
      run: () => act({ action }),
    })
  const decision = (kind: Kind, outcome: string) => {
    const reconsider =
      (kind === 'accept' && outcome === 'approve' && !!g?.canReconsider) ||
      (outcome === 'approve' &&
        f?.history.findLast((h) => h.kind === kind)?.outcome === 'reject' &&
        f.history.findLast((h) => h.kind === kind)?.binding === g?.bindings[kind])
    const grant = kind === 'implement' && outcome === 'approve' && w.scope.mode === 'discuss'
    const correction = outcome === 'reject' && kind === 'accept'
    const title = reconsider
      ? '改判并' + actions[kind]
      : outcome === 'approve'
        ? actions[kind]
        : outcome === 'reject'
          ? '驳回' + labels[kind]
          : '撤销' + labels[kind] + '决定'
    ask({
      title,
      detail: [
        p.name + ' / ' + w.goal,
        '工作线 ' + w.id + ' · v' + w.revision,
        '副本 ' + p.root + ' · ' + (p.branch ?? '本地目录'),
        ...(kind === 'accept'
          ? [
              '送验产物 ' + f?.snapshot.artifact + ' · ' + g?.artifact?.slice(0, 12),
              ...(g?.canReconsider
                ? ['撤回补证要求。按上次送验的产物与证据改判，不代表新执行了验证。']
                : [
                    '必要检查 ' +
                      g?.checks.map((c) => c.check + (c.issue ? ' 未通过' : ' 通过')).join('、'),
                  ]),
              '仅覆盖已列出的验证项。',
            ]
          : []),
        '方案 ' + f?.snapshot.plan,
        ...(f?.snapshot.required ?? []).map((path) => '必需依据 ' + path),
        kind === 'accept'
          ? '验收不授予发布权限。'
          : outcome === 'approve' && kind === 'implement'
            ? grant
              ? '必须明确本次允许的范围，仅限本地。'
              : '实施范围限于 ' + w.scope.authorization
            : '此操作将保留决定记录，不会自动启动 Agent。',
      ].join('\n'),
      field: '决定依据',
      option: grant ? 'scope' : correction ? 'remedy' : undefined,
      textarea: true,
      confirm: title,
      run: (reason, extra) =>
        act({
          authorization: grant ? extra : undefined,
          remedy: correction ? extra : undefined,
          reconsider,
          action: 'decision',
          kind,
          outcome,
          source: '工作台用户',
          reason,
          binding: reconsider && g?.canReconsider ? f?.history.at(-1)?.binding : g?.bindings[kind],
        }),
    })
  }
  const active = w.status !== 'completed' && w.status !== 'closed'
  const latest = f?.history.at(-1)
  const rejected = category === 'rejected'
  const discuss = w.scope.mode === 'discuss'
  const changePrompt =
    '在 ' +
    JSON.stringify(p.root) +
    ' 运行 caw summary --json 和 caw context ' +
    w.id +
    ' --json，核对来源、目标、原有讨论和最新范围。使用 caw change <新ID> --stdin，from 填 ' +
    w.id +
    '，准备独立变更预览。未确认前不写入，不继承原授权。'
  const prepare = (title: string, detail: string) =>
    ask({ title, detail, confirm: '复制指令', run: () => navigator.clipboard.writeText(detail) })
  const related = p.lines.filter((line) => line.work.predecessor?.id === w.id)
  const handoff =
    '请在 ' +
    p.root +
    ' 中先运行 caw summary，再运行 caw context ' +
    w.id +
    ' --json，确认项目 ID 为 ' +
    p.projectId +
    '。核对版本、授权、暂停状态和输入变化后，从本条工作线的下一步继续。'
  return (
    <aside className="details">
      {revising && <Revision item={item} version={version} act={act} close={() => revise(false)} />}
      <div className="detail-scroll">
        <div className="flex">
          <button className="icon mobile" aria-label="返回列表" onClick={back}>
            <ArrowLeft />
          </button>
          <code className="mono">
            <GitBranch />
            {w.id}
          </code>
          <Status line={l} />
        </div>
        <h2>{w.goal}</h2>
        <div className="meta" title={p.root}>
          <span>{p.name}</span>
          <b>·</b>
          <span>v{w.revision}</span>
          {p.branch && <span className="truncate">{p.branch}</span>}
        </div>
        <div className="tabbar">
          {['概况', '决策', '验证'].map((t) => (
            <button key={t} className={tab === t ? 'selected' : ''} onClick={() => setTab(t)}>
              {t}
            </button>
          ))}
        </div>
        {tab === '概况' ? (
          <>
            <section className="decision-focus">
              <strong>{nextAction(l)}</strong>
              <p>{w.progress || '暂无执行报告'}</p>
              {latest && (
                <small>
                  最近决定 · {labels[latest.kind]} ·{' '}
                  {{ approve: '通过', reject: '驳回', revoke: '撤销' }[latest.outcome]} ·{' '}
                  {latest.reason}
                </small>
              )}
              {k && (
                <small>
                  {k === 'accept'
                    ? '送验产物 · ' +
                      f?.snapshot.artifact +
                      ' · ' +
                      g?.checks.length +
                      ' 项检查通过，验收不授权发布'
                    : k === 'plan'
                      ? '批准后仍需独立授权实施'
                      : '仅限授权范围内的本地修改，不自动启动 Agent'}
                </small>
              )}
              {g?.basis.map((x) => (
                <div key={x.path} className={x.blocked ? 'amber' : 'basis-item'}>
                  {/\.md$/i.test(x.path) ? (
                    <button className="text" onClick={() => doc(x.path)}>
                      {x.path}
                    </button>
                  ) : (
                    x.path
                  )}{' '}
                  · {x.status}
                </div>
              ))}
              {w.predecessor && (
                <small>
                  接续自 {w.predecessor.id} · r{w.predecessor.revision}
                </small>
              )}
              {w.closure && <p>{w.closure.reason}</p>}
              {g?.acknowledged && (
                <small>
                  已核对交付后变化 · {w.reviews?.at(-1)?.reason} · 历史验收不适用于新版本
                </small>
              )}
              {category === 'recheck' && g && (
                <button
                  className="text"
                  onClick={() =>
                    ask({
                      title: '标记为预期变化',
                      detail:
                        p.name +
                        ' · ' +
                        w.goal +
                        ' · ' +
                        f?.snapshot.artifact +
                        '。保留原交付与当前失效提示，仅移出复核队列。不会生成新验收或开放实施。',
                      field: '核对理由',
                      confirm: '确认预期变化',
                      run: (reason) =>
                        act({
                          action: 'ack-change',
                          fingerprint: g.reviewFingerprint,
                          source: '工作台用户',
                          reason,
                        }),
                    })
                  }
                >
                  标记为预期变化
                </button>
              )}
              {g?.canReconsider && (
                <button className="text" onClick={() => decision('accept', 'approve')}>
                  依据未变，改判验收
                </button>
              )}
              {rejected && (
                <button
                  className="text"
                  onClick={() =>
                    prepare(
                      '准备修订',
                      '核对 caw context ' +
                        w.id +
                        ' --json 中的驳回原因，提出修订方案，等待用户确认。不得擅自修改业务代码。',
                    )
                  }
                >
                  准备修订指令
                </button>
              )}
              {active && f && (
                <button
                  className="text"
                  disabled={['paused', 'pauseRequested'].includes(w.status)}
                  onClick={() => revise(true)}
                >
                  核对或替换依据
                </button>
              )}
              {(discuss || !active) && (
                <button className="text" onClick={() => prepare('准备后续变更', changePrompt)}>
                  准备后续 Change
                </button>
              )}
              {related.map((line) => (
                <small key={line.work.id}>
                  后续工作 · {line.work.id} · {line.work.goal}
                </small>
              ))}
              {active && ['ready', 'paused'].includes(w.status) && (
                <>
                  {related.map((line) => (
                    <button
                      key={line.work.id}
                      className="text"
                      onClick={() =>
                        ask({
                          title: '转交并关闭',
                          detail: '后续工作 ' + line.work.id + ' 需独立授权。关闭后保留历史。',
                          field: '转交依据',
                          confirm: '确认转交',
                          run: (reason) =>
                            act({
                              action: 'close',
                              successor: line.work.id,
                              reason,
                              source: '工作台用户',
                            }),
                        })
                      }
                    >
                      转交给 {line.work.id} 并关闭
                    </button>
                  ))}
                  <button
                    className="text"
                    onClick={() =>
                      ask({
                        title: '关闭工作线',
                        detail: '仅用于取消或不再推进的工作。保留历史，不计为交付。',
                        field: '关闭原因',
                        confirm: '确认关闭',
                        run: (reason) => act({ action: 'close', reason, source: '工作台用户' }),
                      })
                    }
                  >
                    关闭工作线
                  </button>
                </>
              )}
            </section>
            {follow && (
              <section className="follow">
                <strong>
                  {category === 'recheck'
                    ? '交付后依据变化，原交付记录保留'
                    : humanReview
                      ? '需重新确认范围或授权'
                      : category === 'agent'
                        ? task.action
                        : '需先排查阻塞原因'}
                </strong>
                <p>{g?.issues.map(issueText).join(' · ') || '验证输入发生变化'}</p>
                <small>
                  {category === 'agent'
                    ? '复制指令后，粘贴到项目中的 Agent 会话。不会自动执行。'
                    : humanReview
                      ? '撤销原决定并返回相应阶段，重新核对后再批准。'
                      : '先核对缺失资料或权限条件。分析指令只允许调查。'}
                </small>
                <button className="docrow" onClick={() => toggleChanges(!showChanges)}>
                  <FileText />
                  {showChanges ? '收起变化' : '查看变化'}
                  <ChevronDown />
                </button>
                {showChanges && (
                  <div className="change-list">
                    {task.files.map((file) => (
                      <div key={file.path}>
                        {/\.md$/i.test(file.path) && file.current ? (
                          <button className="text" onClick={() => doc(file.path)}>
                            {file.path}
                            <ArrowUpRight />
                          </button>
                        ) : (
                          <code>{file.path}</code>
                        )}
                        <code>
                          {file.previous?.slice(0, 10) ?? '无基线'} →{' '}
                          {file.current?.slice(0, 10) ?? '文件缺失'}
                        </code>
                      </div>
                    ))}
                    {!task.files.length && <p>没有可比对的文件变化，详情见决策与验证记录。</p>}
                    <button className="text" onClick={() => setTab('验证')}>
                      查看验证记录
                    </button>
                  </div>
                )}
              </section>
            )}
            {k && f && (
              <button
                className="docrow basis"
                onClick={() =>
                  doc(
                    k === 'accept' && /\.md$/i.test(f.snapshot.artifact)
                      ? f.snapshot.artifact
                      : f.snapshot.plan,
                  )
                }
              >
                <FileText />
                查看{labels[k]}依据
                <ArrowUpRight />
              </button>
            )}
            <div className="kv">
              <span>
                <Flag />
                优先级
              </span>
              <label className="select">
                <span className={'bars ' + w.priority}>
                  <i />
                  <i />
                  <i />
                </span>
                {priority[w.priority]}
                <ChevronDown />
                <select
                  aria-label="优先级"
                  disabled={!active}
                  value={w.priority}
                  onChange={(e) =>
                    void act({ action: 'priority', priority: e.target.value }).catch(() => {})
                  }
                >
                  {Object.entries(priority).map(([v, t]) => (
                    <option key={v} value={v}>
                      {t}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="kv">
              <span>
                <Activity />
                当前阶段
              </span>
              {g ? labels[g.stage] : w.scope.mode === 'discuss' ? '方案讨论' : '本地实施'}
            </div>
            <div className="kv">
              <span>
                <Clock3 />
                最近反馈
              </span>
              <span title={w.lastReport?.at}>
                {w.lastReport?.agent} {time(w.lastReport?.at)}
              </span>
            </div>
            <div className="kv">
              <span>
                <ShieldCheck />
                实施权限
              </span>
              {allowed(l) ? '仅限本地' : '未开放'}
            </div>
            {state(l) !== w.status && (
              <div className="kv">
                <span>
                  <GitBranch />
                  工作线状态
                </span>
                {states[w.status]}
              </div>
            )}
            {w.scope.authorization && <div className="muted">{w.scope.authorization}</div>}
            {w.source && <small>来源 · {w.source}</small>}
            {w.reuse && (
              <div className="next">
                <strong>复用 · {w.reuse.asset}</strong>
                <p>{w.reuse.principle}</p>
                <small>Skill · {w.reuse.skill}</small>
              </div>
            )}

            <div className="next">
              <strong>
                <ArrowRight />
                下一步
              </strong>
              <p>{active ? w.next : nextAction(l)}</p>
            </div>
            {g?.issues.length && !k && !follow ? (
              <div className="notice">{g.issues.map(issueText).join(' · ')}</div>
            ) : null}
            {l.review.inputs
              .filter((i) => !follow && i.state !== 'same')
              .map((i) => (
                <div className="notice" key={i.path}>
                  核对输入 · {i.path} ({i.state})
                </div>
              ))}
            <div className="section">关联文档</div>
            {refs.map((path) => (
              <button className="docrow" key={path} onClick={() => doc(path)}>
                <FileText />
                <span>{path}</span>
                <ArrowUpRight />
              </button>
            ))}
            {!refs.length && (
              <button className="docrow" onClick={() => doc('')}>
                <BookOpen />
                浏览项目文档
              </button>
            )}
          </>
        ) : tab === '决策' ? (
          <>
            {f?.history
              .slice()
              .reverse()
              .map((d) => (
                <section key={d.revision + d.kind}>
                  <strong>
                    {labels[d.kind]} ·{' '}
                    {{ approve: '批准', reject: '驳回', revoke: '撤销' }[d.outcome]}
                  </strong>
                  <p>
                    {d.reconsider ? '明确改判 · ' : ''}
                    {d.reason}
                  </p>
                  <small>
                    {d.source} · {time(d.at)} · v{d.revision}
                  </small>
                  {active &&
                    d.outcome === 'approve' &&
                    f.history.findLast((h) => h.kind === d.kind) === d && (
                      <button className="text" onClick={() => decision(d.kind, 'revoke')}>
                        撤销决定
                      </button>
                    )}
                </section>
              ))}
            {w.decisions.map((d, i) => (
              <section key={i}>
                <p>{d.summary}</p>
                <small>
                  {d.source.agent} · {time(d.source.at)}
                </small>
                {d.ref && (
                  <button className="docrow" onClick={() => doc(d.ref!)}>
                    <FileText />
                    {d.ref}
                  </button>
                )}
              </section>
            ))}
            {!w.decisions.length && !f?.history.length && <div className="empty">尚无决定</div>}
          </>
        ) : (
          <>
            {w.evidence.map((e, i) => (
              <section key={i}>
                <strong>{e.summary}</strong>
                <p>
                  {{ passed: '通过', failed: '失败', unverified: '未验证' }[e.result]} ·{' '}
                  {l.review.checks[i]?.state === 'current' ? '输入一致' : '需复核'}
                </p>
                <small>
                  {e.source.agent} · {time(e.source.at)}
                </small>
                {e.inputs.map((input) => (
                  <code key={input.path}>
                    {input.path} · {input.digest?.slice(0, 8)}
                  </code>
                ))}
              </section>
            ))}
            {!w.evidence.length && <div className="empty">暂无验证记录</div>}
          </>
        )}
      </div>
      <div className="foot">
        {humanReview && affected ? (
          <button className="button primary" onClick={() => decision(affected, 'revoke')}>
            返回{labels[affected]}复核
          </button>
        ) : (
          follow && (
            <button
              className="button primary"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(task.instruction)
                  markCopied(true)
                  setTimeout(() => markCopied(false), 2400)
                } catch {
                  ask({ title: '交给 Agent', detail: task.instruction, confirm: '关闭' })
                }
              }}
            >
              {copiedTask ? <Check /> : <Copy />}
              {copiedTask ? '已复制，请粘贴给 Agent' : '复制' + task.action + '指令'}
            </button>
          )
        )}
        {k && (
          <div className="actions">
            {!rejected && (
              <button className="button" onClick={() => decision(k, 'reject')}>
                驳回
              </button>
            )}
            <button className="button primary" onClick={() => decision(k, 'approve')}>
              <Check />
              {rejected ? '改判并' + actions[k] : actions[k]}
            </button>
          </div>
        )}
        {active && g && !g.issues.length && g.next && g.stage !== 'release' && (
          <button
            className="button primary"
            onClick={() =>
              handle('advance', '推进阶段', '重新校验并进入「' + labels[g.next!] + '」阶段。')
            }
          >
            <ArrowRight />
            推进至{labels[g.next]}
          </button>
        )}
        <div className="actions">
          {active &&
            (w.status === 'paused' ? (
              <button
                className="button"
                onClick={() =>
                  handle('resume', '恢复工作', '恢复后状态为待接手，不会自动启动 Agent。')
                }
              >
                <Play />
                恢复工作
              </button>
            ) : (
              <button
                className="button"
                disabled={w.status === 'pauseRequested'}
                onClick={() =>
                  handle('pause', '暂停工作', '记录暂停请求，仍需执行中的 Agent 确认。')
                }
              >
                <Pause />
                {w.status === 'pauseRequested' ? '等待确认' : '暂停'}
              </button>
            ))}
          <button
            className="button"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(handoff)
                setCopy(true)
                setTimeout(() => setCopy(false), 2200)
              } catch {
                ask({ title: '准备交接', detail: handoff, confirm: '关闭' })
              }
            }}
          >
            {copy ? <Check /> : <Copy />}
            {copy ? '已复制' : '复制交接指引'}
          </button>
        </div>
      </div>
    </aside>
  )
}

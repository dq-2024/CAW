import { useEffect, useRef, useState } from 'react'
import { Plus, X } from 'lucide-react'
import { phases, purposes, validity } from '../src/vocabulary.js'
import { priority, type DocumentFile, type Project } from './data.js'

export type Save = (change: object) => Promise<void>
export type Form =
  | 'brief'
  | 'event'
  | (DocumentFile & {
      purpose: string
      status: string
      lines: string[]
      version?: string
      milestone?: string
    })

export function Metadata(props: { project: Project; edit: Form; close: () => void; save: Save }) {
  // Freeze the token, branch and form defaults together while background refreshes continue.
  const [{ project, edit, save, close }] = useState(props)
  const [error, fail] = useState('')
  const [busy, setBusy] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const p = project.metadata!.project
  const b = p.brief ?? {}
  const [ms, update] = useState((b.milestones ?? []).map((m, id) => ({ ...m, id })))
  const [kind, setKind] = useState('决策')
  const events = p.events ?? []
  const doc = typeof edit === 'object' ? edit : null
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  const options = (values: readonly string[]) => values.map((v) => <option key={v}>{v}</option>)
  async function submit(form: HTMLFormElement) {
    const data = new FormData(form)
    const value = (name: string) => data.get(name)?.toString().trim() || undefined
    const basis = { source: '工作台用户', reason: value('reason'), ref: value('ref') }
    setBusy(true)
    try {
      if (doc) {
        await save({
          action: 'classify',
          path: doc.path,
          content: doc.digest,
          metadata: {
            purpose: value('purpose'),
            status: value('status'),
            lines: data.getAll('lines'),
            milestone: value('milestone'),
            version: value('version'),
          },
        })
      } else if (edit === 'event') {
        await save({
          action: edit,
          ...basis,
          type: kind,
          title: value('title'),
          supersedes: value('supersedes'),
        })
      } else {
        const milestones = ms.map((m) => ({
          name: value('name' + m.id),
          status: value('status' + m.id),
          ref: value('ref' + m.id),
        }))
        if (new Set(milestones.map((m) => m.name)).size !== ms.length)
          throw new Error('里程碑名称不能重复')
        const risks = value('risks')
          ?.split(/\n/)
          .map((r) => r.trim())
          .filter(Boolean)
        await save({
          action: edit,
          ...basis,
          replace: true,
          brief: {
            phase: value('phase'),
            priority: value('priority'),
            version: value('version'),
            goal: value('goal'),
            focus: value('focus'),
            next: value('next'),
            risks: risks ?? (b.risks ? [] : undefined),
            milestones: ms.length || b.milestones ? milestones : undefined,
          },
        })
      }
      close()
    } catch (e) {
      fail((e as Error).message)
      setBusy(false)
    }
  }
  return (
    <dialog className="metadata" ref={dialog} onCancel={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void submit(e.currentTarget)
        }}
      >
        <div className="flex">
          <h2>{doc ? '编辑分类' : edit === 'brief' ? '编辑项目概览' : '记录项目历史'}</h2>
          <button type="button" className="icon" aria-label="关闭" onClick={close}>
            <X />
          </button>
        </div>
        <p>
          {project.name} · {doc ? doc.path : '保存至项目记录，不改变任何工作线授权。'}
        </p>
        {doc ? (
          <>
            <div className="fields">
              <label>
                文档用途
                <select name="purpose" defaultValue={doc.purpose}>
                  {options(purposes)}
                </select>
              </label>
              <label>
                有效状态
                <select name="status" defaultValue={doc.status}>
                  {options(validity)}
                </select>
              </label>
              <label>
                所属版本
                <input name="version" defaultValue={doc.version} placeholder={b.version} />
              </label>
              <label>
                所属里程碑
                <select name="milestone" defaultValue={doc.milestone}>
                  <option value="">不限</option>
                  {options([
                    ...new Set([
                      ...(b.milestones ?? []).map((m) => m.name),
                      ...(doc.milestone ? [doc.milestone] : []),
                    ]),
                  ])}
                </select>
              </label>
            </div>
            <small>关联工作线 · 可多选，均留空表示项目级</small>
            {project.lines.map(({ work: w }) => (
              <label className="checkline" key={w.id}>
                <input
                  type="checkbox"
                  name="lines"
                  value={w.id}
                  defaultChecked={doc.lines.includes(w.id)}
                />
                {w.goal} · {w.id}
              </label>
            ))}
          </>
        ) : (
          <>
            {edit === 'brief' ? (
              <>
                <div className="fields">
                  <label>
                    项目阶段
                    <select name="phase" defaultValue={b.phase}>
                      <option value="">未记录</option>
                      {options(phases)}
                    </select>
                  </label>
                  <label>
                    当前版本
                    <input name="version" defaultValue={b.version} />
                  </label>
                  <label>
                    项目优先级
                    <select name="priority" defaultValue={b.priority}>
                      <option value="">未记录</option>
                      {Object.entries(priority).map(([k, v]) => (
                        <option value={k} key={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <label>
                  项目目标
                  <input name="goal" defaultValue={b.goal} />
                </label>
                <label>
                  当前重点
                  <input name="focus" defaultValue={b.focus} />
                </label>
                <label>
                  下一步
                  <input name="next" defaultValue={b.next} />
                </label>
                <label>
                  已知风险 · 每行一项
                  <textarea name="risks" defaultValue={b.risks?.join('\n')} />
                </label>
                <div className="flex">
                  <strong>里程碑</strong>
                  <button
                    className="text"
                    type="button"
                    onClick={() =>
                      update([...ms, { id: (ms.at(-1)?.id ?? 0) + 1, name: '', status: '计划中' }])
                    }
                  >
                    <Plus />
                    添加里程碑
                  </button>
                </div>
                {ms.map((m) => (
                  <div key={m.id} className="fields milestone-edit">
                    <input
                      name={'name' + m.id}
                      aria-label="里程碑名称"
                      required
                      placeholder="名称"
                      defaultValue={m.name}
                    />
                    <select name={'status' + m.id} aria-label="里程碑状态" defaultValue={m.status}>
                      {options(['计划中', '进行中', '已完成', '暂缓'])}
                    </select>
                    <input
                      name={'ref' + m.id}
                      aria-label="里程碑依据"
                      placeholder="依据路径（可选）"
                      defaultValue={m.ref}
                    />
                    <button
                      className="icon"
                      type="button"
                      aria-label="移除里程碑"
                      onClick={() => update(ms.filter((x) => x !== m))}
                    >
                      <X />
                    </button>
                  </div>
                ))}
              </>
            ) : (
              <>
                <label>
                  记录类型
                  <select value={kind} onChange={(e) => setKind(e.target.value)}>
                    {options(['决策', '需求变更', '交付', '项目更新'])}
                  </select>
                </label>
                {kind === '决策' && (
                  <label>
                    替代先前决策
                    <select name="supersedes">
                      <option value="">独立决策</option>
                      {events
                        .filter(
                          (e) => e.type === '决策' && !events.some((x) => x.supersedes === e.id),
                        )
                        .map((e) => (
                          <option value={e.id} key={e.id}>
                            {e.title}
                          </option>
                        ))}
                    </select>
                  </label>
                )}
                <label>
                  记录标题
                  <input name="title" required />
                </label>
              </>
            )}
            <label>
              变更依据
              <textarea required name="reason" placeholder="当时有哪些信息，为什么这样决定？" />
            </label>
            <label>
              关联原文（可选）
              <input name="ref" placeholder="docs/plan.md" />
            </label>
          </>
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
          <button className="button primary" disabled={busy}>
            保存记录
          </button>
        </div>
      </form>
    </dialog>
  )
}

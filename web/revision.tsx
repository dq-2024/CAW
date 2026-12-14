import { useEffect, useRef, useState } from 'react'
import { type Item, api } from './data.js'
import type { previewRevision } from '../src/workflow.js'

export function Revision(props: {
  item: Item
  version: string
  act: (change: object) => Promise<void>
  close: () => void
}) {
  const [
    {
      item: { project: p, line: l },
      version,
      act,
      close,
    },
  ] = useState(props)
  const current = l.work.workflow!.snapshot
  const [plan, setPlan] = useState(current.plan)
  const [required, setRequired] = useState(current.required?.join('\n') ?? '')
  const [reason, setReason] = useState('')
  const [preview, setPreview] = useState<ReturnType<typeof previewRevision>>()
  const [busy, setBusy] = useState(false)
  const [error, fail] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  async function run() {
    const change = {
      action: 'revise',
      plan: plan.trim(),
      required: required
        .split(/\n/)
        .map((i) => i.trim())
        .filter(Boolean),
      reason: reason.trim(),
      source: '工作台用户',
    }
    setBusy(true)
    fail('')
    try {
      if (!preview) {
        setPreview(
          await api<ReturnType<typeof previewRevision>>(
            'projects/' + p.key + '/work/' + l.work.id,
            { version, branch: p.branch, head: p.head, change: { ...change, expected: l.token } },
          ),
        )
      } else {
        await act({ ...change, binding: preview.binding })
        close()
      }
    } catch (e) {
      fail((e as Error).message)
      setPreview(undefined)
    } finally {
      setBusy(false)
    }
  }
  return (
    <dialog ref={dialog} className="metadata" onCancel={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void run()
        }}
      >
        <h2>核对或替换依据</h2>
        <p>
          {p.name} · {l.work.goal} · r{l.work.revision}
          <br />
          {p.root}
        </p>
        <small>原方案 · {current.plan}</small>
        <small>原必需依据 · {current.required?.join('、') || '无'}</small>
        {!preview ? (
          <>
            <label>
              新方案路径
              <input value={plan} onChange={(e) => setPlan(e.target.value)} required />
            </label>
            <label>
              新必需依据 · 每行一个项目相对路径
              <textarea rows={3} value={required} onChange={(e) => setRequired(e.target.value)} />
            </label>
            <label>
              变更原因
              <input value={reason} onChange={(e) => setReason(e.target.value)} required />
            </label>
          </>
        ) : (
          <>
            <p>变更原因 · {preview.reason}</p>
            {preview.basis.map((b, i) => (
              <div key={b.path} className="summary-line">
                <strong>
                  {i ? '必需依据' : '新方案'} · {b.path}
                </strong>
                <small>
                  {b.status} · {b.digest?.slice(0, 12)}
                </small>
              </div>
            ))}
            <p className="notice">
              返回方案阶段并重新核对{preview.invalidates.join('、')}。旧记录保留，不沿用先前批准。
            </p>
          </>
        )}
        {error && (
          <p role="alert" className="notice">
            {error}
          </p>
        )}
        <div className="actions">
          <button type="button" className="button" disabled={busy} onClick={close}>
            取消
          </button>
          {preview && (
            <button type="button" className="button" onClick={() => setPreview(undefined)}>
              返回编辑
            </button>
          )}
          <button
            className="button primary"
            type="submit"
            disabled={busy || !plan.trim() || !reason.trim()}
          >
            {preview ? '确认替换并重新评审' : '预览影响'}
          </button>
        </div>
      </form>
    </dialog>
  )
}

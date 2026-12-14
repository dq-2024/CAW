import { useEffect, useRef, useState } from 'react'
import {
  ArrowUpRight,
  ArrowRight,
  FolderOpen,
  FolderPlus,
  Lightbulb,
  MonitorPlay,
  BookOpenText,
  Check,
  X,
  ShieldCheck,
} from 'lucide-react'
import { api } from './data.js'
import type { setup } from '../src/setup.js'
import './onboarding.css'

type Result = ReturnType<typeof setup>
export function Welcome({
  connect,
  ideas,
  help,
}: {
  connect: (kind: string) => void
  ideas: () => void
  help: () => void
}) {
  const [error, fail] = useState('')
  const [busy, wait] = useState(false)
  async function demo() {
    wait(true)
    try {
      const result = await api<{ url: string }>('demo', {})
      location.assign(result.url)
    } catch (e) {
      fail((e as Error).message)
      wait(false)
    }
  }
  const paths = [
    {
      name: '记录一个想法',
      text: '先写一句话，随时补充假设和证据。无需创建目录。',
      icon: Lightbulb,
      action: ideas,
    },
    {
      name: '创建新项目',
      text: '选择空目录，写下首个目标，开始一条仅讨论的工作线。',
      icon: FolderPlus,
      action: () => connect('new'),
    },
    {
      name: '接入已有项目',
      text: '先盘点文件与指引，核对接管范围。已接入的项目可直接登记。',
      icon: FolderOpen,
      action: () => connect('adopt'),
    },
    {
      name: '体验示例项目',
      text: '在独立的演示空间中试用审批、交接和项目复核。',
      icon: MonitorPlay,
      action: demo,
    },
  ]
  return (
    <div className="welcome">
      <div className="welcome-title">
        <small>CAW　/　快速开始</small>
        <h1>今天从哪里开始？</h1>
        <p>把想法带进项目，或接着已有的工作继续。资料保存在本机。</p>
      </div>
      <div className="entry-tiles">
        {paths.map(({ name, text, icon: Icon, action }) => (
          <button key={name} disabled={busy} onClick={action}>
            <span className="welcome-icon">
              <Icon />
            </span>
            <span>
              <strong>{name}</strong>
              <small>{text}</small>
            </span>
            <ArrowUpRight />
          </button>
        ))}
      </div>
      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}
      <div className="welcome-hint">
        <ShieldCheck />
        接入只建立管理记录。实施和发布需要另外授权。
        <button className="text" onClick={help}>
          <BookOpenText />
          安装与使用
        </button>
      </div>
    </div>
  )
}
export function Connect({
  initial,
  close,
  finish,
}: {
  initial: string
  close: () => void
  finish: (key: string) => Promise<void>
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [root, path] = useState(''),
    [name, title] = useState(''),
    [goal, task] = useState(''),
    [skipGuides, skip] = useState(false)
  const [plan, show] = useState<Result>(),
    [error, fail] = useState(''),
    [busy, wait] = useState(false)
  const description = { new: '初始化新项目', adopt: '接管已有项目', managed: '登记已有 CAW 项目' }
  const view = plan?.preview
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  async function select() {
    wait(true)
    fail('')
    try {
      const d = await api<{ root: string }>('picker', {})
      if (d.root) path(d.root)
    } catch (e) {
      fail((e as Error).message)
    } finally {
      wait(false)
    }
  }
  async function submit() {
    wait(true)
    fail('')
    try {
      const result = await api<Result>('setup', {
        root,
        name: name.trim() || undefined,
        goal: goal.trim() || undefined,
        skipGuides,
        confirm: plan?.confirmation,
      })
      if (result.entry) await finish(result.entry.key)
      else show(result)
    } catch (e) {
      show(undefined)
      fail((e as Error).message)
    } finally {
      wait(false)
    }
  }
  return (
    <dialog className="connect metadata" ref={dialog} aria-label="项目接入" onCancel={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <div className="flex">
          <h2>{view ? description[view.kind] : initial === 'new' ? '创建新项目' : '接入项目'}</h2>
          <button type="button" className="icon" aria-label="关闭" onClick={close}>
            <X />
          </button>
        </div>
        {view ? (
          <>
            <p>
              <strong>{view.name}</strong>
              <small>{view.root}</small>
            </p>
            {initial === 'new' && view.kind !== 'new' && (
              <p className="notice">
                检测到现有资料，已切换为{description[view.kind]}。请核对目录。
              </p>
            )}
            {view.goal && <p>首个讨论目标 · {view.goal}</p>}
            {view.notes.map((note) => (
              <p key={note}>{note}</p>
            ))}
            {view.refs.length > 0 && <p>接管参考 · {view.refs.join('、')}</p>}
            {view.changes.map((c) => (
              <div key={c} className="setup-row">
                <span>新增</span>
                {c}
              </div>
            ))}
            {view.preserved.map((c) => (
              <div key={c} className="setup-row">
                <span>保留</span>
                {c}
              </div>
            ))}
            {!view.changes.length && (
              <div className="setup-row">
                <Check />
                该副本已就绪，无需重复接入
              </div>
            )}
            {view.warnings.map((w) => (
              <p className="notice" key={w}>
                {w}
              </p>
            ))}
            <small>仅保存上方管理资料，不授权实施、提交或发布。</small>
          </>
        ) : (
          <>
            <p>
              {initial === 'new'
                ? '在系统选择器中可新建空文件夹。'
                : '选择本机工程目录，CAW 将识别当前副本、已存在的记录和指引。'}
              预览阶段不会修改项目。
            </p>
            <label htmlFor="connect-root">项目目录</label>
            <div className="select-root">
              <input
                id="connect-root"
                required
                value={root}
                onChange={(e) => path(e.target.value)}
                placeholder="选择文件夹或粘贴绝对路径"
              />
              <button type="button" className="button" disabled={busy} onClick={select}>
                <FolderOpen />
                选择目录
              </button>
            </div>
            <label>
              项目名称（可选）
              <input
                value={name}
                onChange={(e) => title(e.target.value)}
                placeholder="默认使用目录名，保留已有项目名称"
              />
            </label>
            <label>
              首个讨论目标（可选）
              <input
                value={goal}
                onChange={(e) => task(e.target.value)}
                placeholder="例如，确认第一版离线记录的范围"
              />
            </label>
            <label className="checkline">
              <input
                type="checkbox"
                checked={skipGuides}
                onChange={(e) => skip(e.target.checked)}
              />
              跳过项目指引，只建立管理记录
            </label>
          </>
        )}
        {error && (
          <p role="alert" className="notice">
            {error}
          </p>
        )}
        <div className="actions">
          <button
            type="button"
            className="button"
            disabled={busy}
            onClick={() => (view ? show(undefined) : close())}
          >
            {view ? '返回修改' : '取消'}
          </button>
          <button className="button primary" disabled={busy}>
            {busy
              ? '正在核对…'
              : view
                ? view.changes.length
                  ? '确认接入'
                  : '打开项目'
                : '预览接入'}
            <ArrowRight />
          </button>
        </div>
      </form>
    </dialog>
  )
}

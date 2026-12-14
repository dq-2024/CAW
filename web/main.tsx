import { Connect, Welcome } from './onboarding.js'
import { readRoute, writeRoute, useScroll } from './navigation.js'
import { Lifecycle } from './lifecycle.js'
import { useState, useEffect, useRef, lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowLeft,
  Layers3,
  LayoutDashboard,
  Inbox,
  Bot,
  Lightbulb,
  LibraryBig,
  TriangleAlert,
  FolderKanban,
  Archive,
  Plus,
  Search,
  RefreshCw,
  ChevronRight,
  GitBranch,
  Folder,
  Command,
  Pause,
  CheckCircle2,
  CircleDot,
  PanelLeft,
  BookOpen,
  BookOpenText,
  Monitor,
  Compass,
  Waves,
  Boxes,
  Undo2,
  Unplug,
  FolderOpen,
} from 'lucide-react'
import {
  api,
  time,
  state,
  states,
  values,
  needs,
  blocked as isBlocked,
  priority,
  type Space,
  type Project,
  type Item,
} from './data.js'
import { Reader } from './reader.js'
const Guide = lazy(() => import('./guide.js').then((m) => ({ default: m.Guide })))
import { Library } from './library.js'
import { Dialog, Details, Status, type Modal } from './details.js'
import { Overview, Portfolio, recent } from './project.js'
import type { Line } from './data.js'
import './style.css'
import './project.css'
type Page =
  'home' | 'inbox' | 'agent' | 'blocked' | 'manage' | 'project' | 'docs' | 'ideas' | 'library'
const icons = [Compass, Waves, Boxes, Folder]
const nav = {
  home: '工作概览',
  inbox: '待我处理',
  agent: '待 Agent 处理',
  blocked: '异常与阻塞',
  ideas: '创意库',
  library: '模板与资产',
  manage: '项目库',
  project: '工作线',
  docs: '项目文档',
}
function ProjectIcon({ i }: { i: number }) {
  const Icon = icons[i % icons.length] ?? Folder
  return (
    <span className={'project-icon p' + (i % 4)}>
      <Icon />
    </span>
  )
}
function App() {
  const [guide, setGuide] = useState(location.hash === '#guide')
  const [data, setData] = useState<Space>()
  const [route] = useState(readRoute)
  const [tab, setTab] = useState(route.tab)
  const [page, setPage] = useState<Page>(
    Object.hasOwn(nav, route.page) ? (route.page as Page) : 'home',
  )
  const [projectKey, choose] = useState(route.projectKey)
  const [selected, pick] = useState(route.selected)
  const [filter, filterBy] = useState(route.filter)
  const [query, search] = useState(route.query)
  const [path, setPath] = useState(route.path)
  const [returnPage, origin] = useState<Page>(
    Object.hasOwn(nav, route.returnPage) ? (route.returnPage as Page) : 'project',
  )
  const [onboarding, connect] = useState('')
  const [dialog, ask] = useState<Modal>()
  const [error, fail] = useState('')
  const [toast, notify] = useState('')
  const [mobile, show] = useState(route.mobile)
  const [menu, toggle] = useState(false)
  const [busy, wait] = useState(false)
  const [processed, retain] = useState('')
  useEffect(() => {
    const restore = () => {
      const r = readRoute()
      setPage(Object.hasOwn(nav, r.page) ? (r.page as Page) : 'home')
      setTab(r.tab)
      choose(r.projectKey)
      pick(r.selected)
      search(r.query)
      filterBy(r.filter)
      show(r.mobile)
      setPath(r.path)
      origin(r.returnPage as Page)
      retain('')
    }
    window.addEventListener('popstate', restore)
    return () => window.removeEventListener('popstate', restore)
  }, [])
  useEffect(() => {
    writeRoute({
      page,
      tab,
      projectKey,
      selected,
      filter,
      query,
      path: page === 'docs' ? path : '',
      returnPage,
      mobile,
    })
  }, [page, tab, projectKey, selected, filter, query, path, returnPage, mobile])
  useScroll([page, projectKey, tab, selected].join('/'), !!data)
  const input = useRef<HTMLInputElement>(null)
  const seq = useRef(0)
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => notify(''), 3000)
    return () => clearTimeout(t)
  }, [toast])
  async function refresh() {
    const n = ++seq.current
    try {
      const d = await api<Space>('workspace')
      if (n === seq.current) {
        setData(d)
        fail('')
      }
    } catch (e) {
      if (n === seq.current) fail((e as Error).message)
    }
  }
  useEffect(() => {
    void refresh()
    const focus = () => {
      if (!document.hidden) void refresh()
    }
    const hot = (e: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault()
        input.current?.focus()
      }
    }
    const interval = setInterval(focus, 30000)
    const syncGuide = () => setGuide(location.hash === '#guide')
    window.addEventListener('hashchange', syncGuide)
    window.addEventListener('focus', focus)
    window.addEventListener('keydown', hot)
    return () => {
      clearInterval(interval)
      window.removeEventListener('hashchange', syncGuide)
      window.removeEventListener('focus', focus)
      window.removeEventListener('keydown', hot)
    }
  }, [])
  const openGuide = () => {
    toggle(false)
    history.replaceState(history.state, '', '#guide')
    setGuide(true)
  }
  const help = guide && (
    <Suspense fallback={<div className="toast">正在打开指南…</div>}>
      <Guide
        close={() => {
          history.replaceState(history.state, '', location.pathname + location.search)
          setGuide(false)
        }}
      />
    </Suspense>
  )
  if (!data)
    return (
      <div className="empty">
        {error || '正在打开工作空间…'}
        {error && (
          <button className="text" onClick={refresh}>
            重新连接
          </button>
        )}
        <button className="button" onClick={openGuide}>
          <BookOpenText />
          安装与使用
        </button>
        {help}
      </div>
    )
  const projects = data.projects
  const available = projects.filter((p) => !p.archived && !p.offline)
  const project = available.find((p) => p.key === projectKey)
  const all = available.flatMap(values)
  const queue = all.filter((i) => needs(i.line))
  const delegated = all.filter((i) => state(i.line) === 'agent')
  const blocked = all.filter((i) => isBlocked(i.line))
  const rank = { high: 2, normal: 1, low: 0 }
  const importance = (i: Item) =>
    rank[i.project.metadata?.project.brief?.priority ?? 'normal'] + rank[i.line.work.priority]
  const entered = (i: Item) =>
    Date.parse(i.line.work.transitions?.at(-1)?.at ?? i.line.work.lastReport?.at ?? '') || 0
  const base =
    page === 'project' || page === 'docs'
      ? project
        ? values(project)
        : []
      : page === 'inbox'
        ? queue
        : page === 'agent'
          ? delegated
          : page === 'blocked'
            ? blocked
            : all
  const visible = base
    .filter(({ project: p, line: l }) => {
      const match =
        filter === 'all' ||
        (filter === 'pending' && needs(l)) ||
        (filter === 'agent' && state(l) === 'agent') ||
        (filter === 'blocked' && isBlocked(l)) ||
        (filter === 'active' && state(l) === 'active') ||
        (filter === 'paused' && state(l) === 'paused') ||
        (filter === 'done' && state(l) === 'completed') ||
        (filter === 'closed' && state(l) === 'closed') ||
        (filter === 'ready' && state(l) === 'ready') ||
        (filter === 'pauseRequested' && state(l) === 'pauseRequested')
      return (
        match &&
        (l.work.goal + ' ' + l.work.id + ' ' + p.name)
          .toLowerCase()
          .includes(query.trim().toLowerCase())
      )
    })
    .sort(
      (a, b) =>
        Number(needs(b.line) || isBlocked(b.line)) - Number(needs(a.line) || isBlocked(a.line)) ||
        importance(b) - importance(a) ||
        entered(a) - entered(b),
    )
  const keyOf = (i: Item) => i.project.key + ':' + i.line.work.id
  const held =
    processed === selected &&
    selected &&
    ['inbox', 'agent', 'blocked', 'home', 'project'].includes(page)
      ? all.find((i) => keyOf(i) === selected)
      : undefined
  const current = held ?? (selected ? visible.find((i) => keyOf(i) === selected) : visible[0])
  const advanceSelection = () => {
    const next = visible.find((i) => keyOf(i) !== processed)
    retain('')
    pick(next ? keyOf(next) : '')
    if (next) choose(next.project.key)
    show(!!next)
  }
  const unseen = projects.filter(
    (p) => !p.archived && (p.offline || p.errors.length || p.summary?.attention.length),
  )
  const groupCount = new Set(available.map((p) => p.projectId)).size
  const duplicates = (p: Project) => available.filter((o) => o.projectId === p.projectId).length > 1
  const select = (i: Item) => {
    retain('')
    pick(keyOf(i))
    choose(i.project.key)
    show(true)
  }
  const go = (next: Page, p?: Project) => {
    retain('')
    setPage(next)
    setTab('项目概览')
    choose(p?.key ?? '')
    filterBy('all')
    search('')
    pick('')
    show(false)
    toggle(false)
  }
  const doc = (path: string, p: Project) => {
    if (current && (!['project', 'library'].includes(page) || tab === '工作线'))
      pick(keyOf(current))
    origin(page)
    setPath(path)
    choose(p.key)
    setPage('docs')
  }
  const openLine = (p: Project, line: Line) => {
    go('project', p)
    setTab('工作线')
    select({ project: p, line })
  }
  const saveProject = async (change: object) => {
    if (!project?.metadata) throw new Error('项目不可用')
    await api('projects/' + project.key + '/metadata', {
      version: data.version,
      head: project.head,
      branch: project.branch,
      change: { ...change, expected: project.metadata.token },
    })
    await refresh()
    notify('已更新项目资料')
  }
  const act = async (change: object) => {
    if (!current) return
    const { project: p, line: l } = current
    try {
      await api('projects/' + p.key + '/work/' + l.work.id, {
        version: data.version,
        head: p.head,
        branch: p.branch,
        change: { ...change, expected: l.token },
      })
      pick(keyOf(current))
      retain(keyOf(current))
      notify(l.work.goal + ' · 已保存至工作线')
      await refresh()
    } catch (e) {
      fail((e as Error).message)
      throw e
    }
  }
  const manage = async (change: object) => {
    await api('projects', { version: data.version, ...change })
  }
  const register = (p?: Project) =>
    ask({
      title: p ? '重新定位' : '登记项目',
      detail: '输入已通过 caw init 初始化的本地项目绝对路径。每个工作副本单独登记。',
      field: '项目目录',
      initial: p?.root,
      confirm: p ? '核对并保存' : '登记项目',
      run: (root) =>
        manage(p ? { action: 'relocate', key: p.key, root } : { action: 'register', root }),
    })
  const first = available[0]
  const title = page === 'project' || page === 'docs' ? (project?.name ?? '项目不可用') : nav[page]
  const metrics = [
    { id: 'pending', label: '待我处理', icon: Inbox, n: queue.length },
    { id: 'agent', label: '待 Agent 处理', icon: Bot, n: delegated.length },
    { id: 'blocked', label: '阻塞与复核', icon: TriangleAlert, n: blocked.length },
    {
      id: 'pauseRequested',
      label: '待暂停确认',
      icon: Pause,
      n: all.filter((i) => state(i.line) === 'pauseRequested').length,
    },
  ]
  const secondary = [
    { id: 'ready', label: '待接手' },
    { id: 'active', label: '进行中' },
    { id: 'paused', label: '已暂停' },
    { id: 'done', label: '已完成' },
    { id: 'closed', label: '已关闭' },
  ]
  const navbtn = (name: Page, Icon: typeof Inbox, n?: number) => (
    <button className={'nav ' + (page === name ? 'chosen' : '')} onClick={() => go(name)}>
      <Icon />
      {nav[name]}
      {n !== undefined && <em>{n}</em>}
    </button>
  )
  return (
    <div className={'app ' + (menu ? 'menu ' : '') + (mobile && current ? 'mobile-details' : '')}>
      {menu && <button className="shade" aria-label="收起导航" onClick={() => toggle(false)} />}
      <nav>
        <div className="brand">
          <div>
            <Layers3 />
          </div>
          CAW <small>WORKSPACE</small>
        </div>
        {navbtn('home', LayoutDashboard)}
        {navbtn('inbox', Inbox, queue.length)}
        {navbtn('agent', Bot, delegated.length)}
        {navbtn('blocked', TriangleAlert, blocked.length)}
        {navbtn('ideas', Lightbulb)}
        {navbtn('library', LibraryBig)}
        <div className="section flex">
          关注与最近动态
          <button title="查看全部项目" className="icon" onClick={() => go('manage')}>
            <FolderKanban />
          </button>
        </div>
        <div className="project-list">
          {projects
            .filter((p) => !p.archived)
            .map((p) => ({ p, at: recent(p) }))
            .sort((a, b) => Number(!!b.p.pinned) - Number(!!a.p.pinned) || b.at.localeCompare(a.at))
            .filter((x, i) => i < 5 || x.p.pinned)
            .map((x) => x.p)
            .map((p) => (
              <button
                title={p.root}
                key={p.key}
                className={
                  'nav ' +
                  (p.key === projectKey && ['project', 'docs'].includes(page) ? 'chosen' : '')
                }
                onClick={() => go(p.offline ? 'manage' : 'project', p)}
              >
                <ProjectIcon i={projects.indexOf(p)} />
                <span className="truncate">
                  {p.name}
                  {projects.filter((t) => t.projectId === p.projectId).length > 1 && (
                    <small>{p.branch ?? p.root}</small>
                  )}
                </span>
                {p.offline ? <Unplug /> : <small>{p.lines.length}</small>}
              </button>
            ))}
        </div>
        {!data.demo && (
          <button
            className="nav add"
            onClick={() => {
              toggle(false)
              connect('auto')
            }}
          >
            <Plus />
            接入项目
          </button>
        )}
        <div className="navbottom">
          {navbtn('manage', FolderKanban)}
          <button className="nav" onClick={openGuide}>
            <BookOpenText />
            安装与使用
          </button>
          <div className="device">
            <Monitor />
            <span>
              本机工作空间<small>{data.demo ? '临时演示数据' : '127.0.0.1'}</small>
            </span>
            <i />
          </div>
        </div>
      </nav>
      <main>
        <header>
          <button aria-label="展开导航" className="mobile icon" onClick={() => toggle(true)}>
            <PanelLeft />
          </button>
          <span className="crumb">
            工作空间 <ChevronRight />
          </span>
          <strong>{title}</strong>
          {page === 'docs' && (
            <>
              <ChevronRight />
              文档
            </>
          )}
          {data.demo && <small className="demo">演示</small>}
          <div className="spacer" />
          <span className="synced">
            刷新于 {new Date(data.at).toLocaleTimeString('zh-CN', { hour12: false })}
          </span>
          <button
            className="icon"
            aria-label="刷新工作空间"
            onClick={async () => {
              wait(true)
              await refresh()
              wait(false)
            }}
          >
            <RefreshCw className={busy ? 'spin' : ''} />
          </button>
        </header>
        {error && (
          <div className="notice" role="alert">
            {error}{' '}
            <button className="text" onClick={refresh}>
              刷新
            </button>
          </div>
        )}
        {!first && !data.demo && page === 'home' ? (
          <div className="content">
            {projects.length > 0 && (
              <div className="notice">
                没有可用的工作副本。
                <button className="text" onClick={() => go('manage')}>
                  查看失联或已归档项目
                </button>
              </div>
            )}
            <Welcome connect={connect} ideas={() => go('ideas')} help={openGuide} />
          </div>
        ) : page === 'ideas' || page === 'library' ? (
          <Library
            doc={doc}
            line={openLine}
            ideas={page === 'ideas'}
            space={data}
            ask={ask}
            open={(key) =>
              go(
                'project',
                available.find((p) => p.key === key),
              )
            }
          />
        ) : (page === 'project' || page === 'docs') && !project ? (
          <div className="empty">
            当前工作副本已失联或归档。
            <button className="button" onClick={() => go('manage')}>
              管理项目
            </button>
          </div>
        ) : page === 'docs' && project ? (
          <Reader
            key={project.key}
            project={project}
            path={path}
            save={saveProject}
            backLabel={
              returnPage === 'library'
                ? '返回模板与资产'
                : returnPage === 'project'
                  ? '返回' + tab
                  : '返回工作线'
            }
            onPath={setPath}
            back={() => setPage(returnPage)}
            tick={data.at}
          />
        ) : (
          <div className="content" key={page + (page === 'project' ? projectKey + tab : '')}>
            <div className="flex hero">
              <div>
                <h1>{title}</h1>
                {project && page === 'project' ? (
                  <small title={project.root}>
                    <GitBranch />
                    {project.branch ?? project.head?.slice(0, 8) ?? '本地目录'} · {project.root}
                  </small>
                ) : (
                  <small>
                    {page === 'manage'
                      ? '比较各项目的阶段、当前重点与风险，管理本地工作副本'
                      : groupCount +
                        ' 个项目 · ' +
                        available.length +
                        ' 个副本 · ' +
                        all.length +
                        ' 条工作线'}
                  </small>
                )}
              </div>
              {page === 'manage' ? (
                !data.demo && (
                  <button
                    className="button primary"
                    onClick={() => {
                      toggle(false)
                      connect('auto')
                    }}
                  >
                    <Plus />
                    接入项目
                  </button>
                )
              ) : page === 'project' && project ? (
                <button className="button" onClick={() => doc('', project)}>
                  <BookOpen />
                  项目文档
                </button>
              ) : (
                <label className="search">
                  <Search />
                  <input
                    ref={input}
                    aria-label="搜索工作线"
                    value={query}
                    onChange={(e) => {
                      retain('')
                      pick('')
                      search(e.target.value)
                    }}
                    placeholder="搜索项目或工作线"
                  />
                  <kbd>
                    <Command />K
                  </kbd>
                </label>
              )}
            </div>
            {page === 'project' && project && (
              <div className="tabs">
                {[
                  '项目概览',
                  '版本与里程碑',
                  '工作线',
                  '决策与历史',
                  '动态摘要',
                  ...(project.adoption ? ['接管清单'] : []),
                ].map((t) => (
                  <button
                    key={t}
                    aria-pressed={tab === t}
                    onClick={() => {
                      setTab(t)
                      show(false)
                    }}
                  >
                    {t}
                  </button>
                ))}
              </div>
            )}
            {page === 'project' &&
              project?.errors.map((e) => (
                <div key={e} className="notice">
                  {e}
                </div>
              ))}
            {page === 'project' && tab === '项目概览' && project?.origin && (
              <div className="origin">
                <strong>立项依据</strong> {project.origin.summary} · {project.origin.reason}
                <small>
                  {project.origin.source} {project.origin.unknowns.join('、')}
                </small>
              </div>
            )}
            {page === 'project' && tab === '项目概览' && project?.adoption && (
              <div className="origin">
                <strong>{project.adoption.state === 'verified' ? '接管已验证' : '部分接管'}</strong>{' '}
                {project.adoption.source}
                <small>
                  {project.adoption.verification?.evidence ?? project.adoption.gaps.join('、')}
                </small>
              </div>
            )}
            {page === 'manage' ? (
              <Portfolio
                projects={projects}
                open={(p) => go('project', p)}
                drill={(p, f) => {
                  go('project', p)
                  if (f === 'history' || f === 'summary')
                    setTab(f === 'history' ? '决策与历史' : '动态摘要')
                  else {
                    setTab('工作线')
                    filterBy(f)
                  }
                }}
                actions={(p) => (
                  <>
                    {!p.archived && (
                      <button
                        className="text"
                        onClick={async () => {
                          try {
                            await manage({ action: 'pin', key: p.key, pinned: !p.pinned })
                            await refresh()
                          } catch (e) {
                            fail((e as Error).message)
                          }
                        }}
                      >
                        {p.pinned ? '取消关注' : '固定关注'}
                      </button>
                    )}
                    {!data.demo && (
                      <button className="button" onClick={() => register(p)}>
                        <FolderOpen />
                        重新定位
                      </button>
                    )}
                    <button
                      className="button"
                      onClick={() =>
                        ask({
                          title: p.archived ? '恢复项目' : '归档项目',
                          detail: p.name + ' · 只调整个人清单，项目文件保持原样。',
                          confirm: '确认',
                          run: () =>
                            manage({ action: 'archive', key: p.key, archived: !p.archived }).then(
                              () =>
                                notify(
                                  p.name +
                                    (p.archived ? ' · 已恢复' : ' · 已归档，可在「已归档」中恢复'),
                                ),
                            ),
                        })
                      }
                    >
                      {p.archived ? <Undo2 /> : <Archive />}
                      {p.archived ? '恢复' : '归档'}
                    </button>
                  </>
                )}
              />
            ) : page === 'project' &&
              project &&
              ['动态摘要', '接管清单', '版本与里程碑'].includes(tab) ? (
              <Lifecycle
                key={project.key + tab}
                project={project}
                tab={tab}
                save={saveProject}
                open={(l) => openLine(project, l)}
                doc={(path) => doc(path, project)}
              />
            ) : page === 'project' && project && tab !== '工作线' ? (
              <Overview
                key={project.key}
                project={project}
                history={tab === '决策与历史'}
                navigate={setTab}
                more={() => setTab('决策与历史')}
                doc={(path) => doc(path, project)}
                open={(l) => openLine(project, l)}
                save={saveProject}
              />
            ) : (
              <>
                {page === 'home' && (
                  <div className="metrics">
                    {metrics.map(({ id, label, n, icon: Icon }) => (
                      <button
                        key={id}
                        className={id + ' ' + (filter === id ? 'on' : '')}
                        onClick={() => {
                          retain('')
                          filterBy(filter === id ? 'all' : id)
                          pick('')
                          show(false)
                        }}
                      >
                        <span className="metric-icon">
                          <Icon />
                        </span>
                        <span>{label}</span>
                        <b>{n}</b>
                      </button>
                    ))}
                  </div>
                )}
                {page === 'home' && unseen.length > 0 && (
                  <div className="notice">
                    项目待核对 ·{' '}
                    {unseen.map((p) => (
                      <button
                        className="text"
                        key={p.key}
                        onClick={() => {
                          go(p.offline ? 'manage' : 'project', p)
                          if (!p.offline) setTab('动态摘要')
                        }}
                      >
                        {p.name} ·{' '}
                        {p.offline ? '无法检查' : (p.summary?.attention.length ?? 0) + ' 项'}
                      </button>
                    ))}
                  </div>
                )}
                {held && (
                  <div className="outcome">
                    <span>
                      已保存 · {held.line.work.goal} · {states[state(held.line)]}
                    </span>
                    <button className="text" onClick={advanceSelection}>
                      {visible.some((i) => keyOf(i) !== processed) ? '处理下一项' : '返回清单'}
                    </button>
                  </div>
                )}
                {!first ? (
                  <div className="empty init">
                    <Layers3 />
                    <h2>从本地项目开始</h2>
                    <p>接入项目后即可在这里查看工作线。</p>
                    <button
                      className="button primary"
                      onClick={() => (data.demo ? go('manage') : connect('auto'))}
                    >
                      {data.demo ? '管理项目' : '接入项目'}
                    </button>
                    <button className="text" onClick={openGuide}>
                      查看安装与使用指南
                    </button>
                  </div>
                ) : (
                  <div className="grid">
                    <div className="panel">
                      <div className="listbar">
                        <h2>
                          {['inbox', 'agent', 'blocked'].includes(page) ? nav[page] : '工作线'}
                          <em>{visible.length}</em>
                        </h2>
                        <div className="spacer" />
                        {!['inbox', 'agent', 'blocked'].includes(page) && (
                          <select
                            className="filter"
                            aria-label="筛选状态"
                            value={filter}
                            onChange={(e) => {
                              retain('')
                              filterBy(e.target.value)
                              pick('')
                            }}
                          >
                            <option value="all">全部状态</option>

                            {[...metrics, ...secondary].map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.label}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                      <div className="rows">
                        {visible.map((i) => {
                          const { line: l, project: p } = i,
                            w = l.work
                          return (
                            <button
                              key={keyOf(i)}
                              className={
                                'row ' + (current && keyOf(i) === keyOf(current) ? 'picked' : '')
                              }
                              onClick={() => select(i)}
                            >
                              <ProjectIcon i={projects.indexOf(p)} />
                              <span className="rowbody">
                                <strong>{w.goal}</strong>
                                <small>
                                  {p.name}
                                  {duplicates(p) && ' / ' + (p.branch ?? p.root.split('/').pop())}
                                  <b>·</b>
                                  {w.lastReport?.agent ?? '暂无反馈'}
                                </small>
                              </span>
                              <span
                                className={'bars ' + w.priority}
                                title={priority[w.priority] + '优先级'}
                              >
                                <i />
                                <i />
                                <i />
                              </span>
                              <Status line={l} />
                              <small className="when">{time(w.lastReport?.at)}</small>
                            </button>
                          )
                        })}
                        {!visible.length && (
                          <div className="empty">
                            {query
                              ? '没有匹配的工作线'
                              : page === 'inbox'
                                ? '当前没有待处理事项'
                                : '当前没有匹配的工作线'}
                          </div>
                        )}
                      </div>
                    </div>
                    {current ? (
                      <Details
                        key={keyOf(current)}
                        item={current}
                        version={data.version}
                        doc={(path) => doc(path, current.project)}
                        act={act}
                        ask={ask}
                        back={() => show(false)}
                      />
                    ) : (
                      <aside className="details empty">
                        <button
                          className="icon mobile"
                          aria-label="返回工作线列表"
                          onClick={() => show(false)}
                        >
                          <ArrowLeft />
                        </button>
                        <CircleDot />
                        选择工作线以查看详情
                      </aside>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </main>
      {toast && (
        <div role="status" className="toast">
          <CheckCircle2 />
          {toast}
        </div>
      )}
      {onboarding && (
        <Connect
          initial={onboarding}
          close={() => connect('')}
          finish={async (key) => {
            const updated = await api<Space>('workspace')
            const p = updated.projects.find((item) => item.key === key)
            if (!p) throw new Error('已写入，但副本暂不可用，请刷新项目库。')
            seq.current++
            setData(updated)
            connect('')
            go('project', p)
            notify('已接入 · ' + p.name)
          }}
        />
      )}
      {dialog && <Dialog modal={dialog} close={() => ask(undefined)} refresh={refresh} />}
      {help}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)

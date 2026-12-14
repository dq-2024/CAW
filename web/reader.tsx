import { useState, useEffect, useLayoutEffect, useRef } from 'react'
import Markdown from 'react-markdown'
import gfm from 'remark-gfm'
import { ArrowLeft, FileText, Search, BookOpen, ChevronRight } from 'lucide-react'
import { Metadata, type Save, type Form } from './metadata.js'
import { api, type Documents, type Project } from './data.js'

export function Reader({
  project,
  save,
  backLabel,
  path,
  onPath,
  back,
  tick,
}: {
  project: Project
  save: Save
  backLabel: string
  path: string
  onPath: (path: string) => void
  back: () => void
  tick: string
}) {
  const [folded, fold] = useState(false)
  const cacheKey = 'read-filters:' + project.key
  const [saved] = useState(() => JSON.parse(sessionStorage.getItem(cacheKey) ?? '{}'))
  const [purpose, category] = useState<string>(saved.purpose ?? '')
  const [status, valid] = useState<string>(saved.status ?? '')
  const [scope, range] = useState<string>(saved.scope ?? '')
  const [edit, setEdit] = useState<Form>()
  const [docs, setDocs] = useState<Documents>()
  const [err, setErr] = useState('')
  const [query, setQuery] = useState<string>(saved.query ?? '')
  useEffect(() => {
    sessionStorage.setItem(cacheKey, JSON.stringify({ purpose, status, scope, query }))
  }, [purpose, status, scope, query, cacheKey])
  const article = useRef<HTMLDivElement>(null)
  const [anchor, setAnchor] = useState('')
  const [match, locate] = useState('')
  const safeDecode = (v: string) => {
    try {
      return decodeURIComponent(v)
    } catch {
      return v
    }
  }
  useEffect(() => {
    let live = true
    api<Documents>('projects/' + project.key + '/docs')
      .then((d) => {
        if (live) {
          setDocs(d)
          setErr('')
        }
      })
      .catch((e) => {
        if (live) setErr(e.message)
      })
    return () => {
      live = false
    }
  }, [project.key, tick])
  const files = docs?.files ?? []
  const scopes = (f: Documents['files'][number]) => [
    ...(f.lines.length
      ? f.lines.map(
          (id) =>
            '工作线 · ' +
            (project.lines.find((l) => l.work.id === id)?.work.goal ?? '') +
            ' / ' +
            id,
        )
      : ['项目级']),
    ...(f.version ? ['版本 · ' + f.version] : []),
    ...(f.milestone ? ['里程碑 · ' + f.milestone] : []),
  ]
  const q = query.trim().toLowerCase()
  const results = files.filter(
    (f) =>
      (!purpose || purpose === f.purpose) &&
      (!status || status === f.status) &&
      (!scope || scopes(f).includes(scope)) &&
      (f.path + ' ' + f.body).toLowerCase().includes(q),
  )
  const selected = path ? files.find((f) => f.path === path) : results[0]
  const full = selected?.path ?? path
  const key = 'read:' + project.key + ':' + full
  const options = (items: string[], current: string) =>
    [...new Set(current ? [...items, current] : items)].map((k) => <option key={k}>{k}</option>)
  function clear() {
    category('')
    valid('')
    range('')
    setQuery('')
  }
  const [headings, setHeadings] = useState<string[]>([])
  useLayoutEffect(() => {
    const a = article.current
    if (!a) return
    const h = Array.from(a.querySelectorAll('h1,h2,h3'))
    setHeadings(h.map((heading) => heading.textContent ?? ''))
    const target =
      anchor &&
      h.find((heading) => heading.textContent?.toLowerCase().replace(/\s+/g, '-') === anchor)
    const hit =
      match &&
      Array.from(a.querySelectorAll('article p,article li,article td,article pre,h1,h2,h3')).find(
        (node) => node.textContent?.toLowerCase().includes(match),
      )
    if (hit) hit.scrollIntoView({ block: 'center' })
    else if (target) target.scrollIntoView()
    else a.scrollTop = Number(sessionStorage.getItem(key) ?? 0)
  }, [key, selected?.body, anchor, match])
  const go = (name: string, hash = '', term = '') => {
    setAnchor(hash)
    locate(term)
    onPath(name)
  }
  return (
    <div className={'reader ' + (folded ? 'compact-reader' : '')}>
      <button className="toggle-reader text" onClick={() => fold(!folded)}>
        {folded ? '展开目录与筛选' : '收起目录与筛选'}
      </button>
      <div className="docnav">
        <button className="back" onClick={back}>
          <ArrowLeft />
          {backLabel}
        </button>
        <label className="search">
          <Search />
          <input
            aria-label="搜索项目文档"
            placeholder="搜索标题和正文"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              go('', '', e.target.value.trim().toLowerCase())
            }}
          />
        </label>
        <div className="facets">
          <select
            aria-label="按用途筛选"
            value={purpose}
            onChange={(e) => {
              category(e.target.value)
              go('')
            }}
          >
            <option value="">全部用途</option>
            {options(
              files.map((f) => f.purpose),
              purpose,
            )}
          </select>
          <select
            aria-label="按状态筛选"
            value={status}
            onChange={(e) => {
              valid(e.target.value)
              go('')
            }}
          >
            <option value="">全部状态</option>
            {options(
              files.map((f) => f.status),
              status,
            )}
          </select>
          <select
            aria-label="按范围筛选"
            value={scope}
            onChange={(e) => {
              range(e.target.value)
              go('')
            }}
          >
            <option value="">全部工作范围</option>
            {options(files.flatMap(scopes), scope)}
          </select>
        </div>
        {!!(scope || purpose || status || q) && (
          <button
            className="text"
            onClick={() => {
              clear()
              go('')
            }}
          >
            重置筛选
          </button>
        )}
        <div className="section">项目文档 · {results.length}</div>
        {results.map((f) => (
          <button
            title={f.path}
            key={f.path}
            className={'doclink ' + (full === f.path ? 'chosen' : '')}
            onClick={() => {
              go(f.path, '', q)
              if (window.innerWidth <= 740) fold(true)
            }}
          >
            <FileText />
            <span>
              {f.title}
              <small>
                {f.purpose}
                {f.classification === '推测' && '（推测）'} · {f.status}
              </small>
              <small>
                {q
                  ? (f.body.split('\n').find((s) => s.toLowerCase().includes(q)) ?? f.path)
                  : f.path}
              </small>
            </span>
          </button>
        ))}
        {!results.length && <p className="muted">{docs ? '未找到匹配文档' : '读取中…'}</p>}
        {!!docs?.warnings.length && (
          <p className="notice">无法读取或超过 2 MB：{docs.warnings.join('、')}</p>
        )}
      </div>
      <div className="paper">
        <div className="paperbar">
          <BookOpen />
          <span>{full}</span>
          {selected && (
            <button className="text" onClick={() => setEdit(selected)}>
              编辑分类
            </button>
          )}
        </div>
        {edit && (
          <Metadata
            edit={edit}
            project={project}
            save={async (change) => {
              await save(change)
              clear()
              go(full)
            }}
            close={() => setEdit(undefined)}
          />
        )}
        <div className="docmeta">
          {selected && !results.includes(selected) && (
            <div className="amber">当前原文在筛选范围外</div>
          )}
          {selected && (
            <>
              {[
                selected.purpose,
                selected.status,
                selected.classification,
                ...scopes(selected),
              ].join(' · ')}
              {project.lines
                .filter((l) => l.gates?.basis.some((x) => x.path === selected.path))
                .map((l) => (
                  <div key={l.work.id}>
                    审批依据 · {l.work.goal} · {l.work.id}
                  </div>
                ))}
            </>
          )}
        </div>
        <div
          key={key}
          ref={article}
          className="reader-scroll"
          onScroll={(e) => sessionStorage.setItem(key, String(e.currentTarget.scrollTop))}
        >
          {err ? (
            <p className="notice">{err}</p>
          ) : selected ? (
            <article>
              <Markdown
                skipHtml
                remarkPlugins={[gfm]}
                components={{
                  img: ({ alt }) => <span className="muted">图像 · {alt ?? '已停用外部加载'}</span>,
                  a: ({ href, children }) => {
                    if (href && /^https?:\/\//i.test(href))
                      return (
                        <a href={href} target="_blank" rel="noopener noreferrer">
                          {children}
                        </a>
                      )
                    if (!href || href.startsWith('/') || href.includes(':') || href.includes('\\'))
                      return <span>{children}</span>
                    const url = new URL(href, 'http://local/' + full)
                    const to = safeDecode(url.pathname.slice(1))
                    if (!files.some((f) => f.path === to))
                      return <span title="关联文档未登记">{children}</span>
                    return (
                      <button
                        className="intext"
                        onClick={() => {
                          clear()
                          go(to, safeDecode(url.hash.slice(1)))
                        }}
                      >
                        {children}
                      </button>
                    )
                  },
                }}
              >
                {selected.body}
              </Markdown>
            </article>
          ) : (
            <div className="empty">
              {!docs
                ? '加载中…'
                : scope || purpose || status || q
                  ? '请调整筛选条件'
                  : path
                    ? '文档已移动、删除或不可读取'
                    : '当前项目尚无 Markdown 文档'}
            </div>
          )}
        </div>
      </div>
      <div className="toc">
        <div className="section">本文目录</div>
        {headings.map((s, i) => (
          <button
            key={i}
            onClick={() => article.current?.querySelectorAll('h1,h2,h3')[i]?.scrollIntoView()}
          >
            <ChevronRight />
            {s}
          </button>
        ))}
      </div>
    </div>
  )
}

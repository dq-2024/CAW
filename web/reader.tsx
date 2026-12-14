import { useState, useEffect, useLayoutEffect, useRef } from 'react'
import Markdown from 'react-markdown'
import gfm from 'remark-gfm'
import { ArrowLeft, FileText, Search, BookOpen, ChevronRight } from 'lucide-react'
import { api, group, type Documents, type Project } from './data.js'

export function Reader({
  project,
  path,
  onPath,
  back,
  tick,
}: {
  project: Project
  path: string
  onPath: (path: string) => void
  back: () => void
  tick: string
}) {
  const [docs, setDocs] = useState<Documents>()
  const [err, setErr] = useState('')
  const [query, setQuery] = useState('')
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
  const selected = path ? files.find((f) => f.path === path) : files[0]
  const full = selected?.path ?? path
  const key = 'read:' + project.key + ':' + full
  const q = query.trim().toLowerCase()
  const results = files.filter((f) => (f.path + ' ' + f.body).toLowerCase().includes(q))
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
    <div className="reader">
      <div className="docnav">
        <button className="back" onClick={back}>
          <ArrowLeft />
          返回工作线
        </button>
        <label className="search">
          <Search />
          <input
            aria-label="搜索项目文档"
            placeholder="搜索标题和正文"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <div className="section">项目文档 · {results.length}</div>
        {results.map((f) => (
          <button
            title={f.path}
            key={f.path}
            className={'doclink ' + (full === f.path ? 'chosen' : '')}
            onClick={() => go(f.path, '', q)}
          >
            <FileText />
            <span>
              {f.title}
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
          <small>{group(full)}</small>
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
                        onClick={() => go(to, safeDecode(url.hash.slice(1)))}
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

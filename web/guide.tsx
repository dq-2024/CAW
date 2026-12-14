/// <reference types="vite/client" />
import { useEffect, useRef, useState, useLayoutEffect } from 'react'
import Markdown from 'react-markdown'
import gfm from 'remark-gfm'
import { BookOpenText, Check, ChevronLeft, ChevronRight, Copy, Search, X } from 'lucide-react'
import guide from '../docs/guide.md?raw'
import examples from '../skills/caw-handoff/lifecycle.md?raw'
import manifest from '../package.json' with { type: 'json' }
import './guide.css'

// Build the offline manual from the same files distributed with the CLI.
const chapters = guide
  .split(/^## /m)
  .slice(1)
  .map((section) => {
    const [title, ...lines] = section.trim().split('\n')
    return { title: title!.trim(), body: lines.join('\n').trim() }
  })
chapters.push({ title: 'CLI 操作示例', body: examples.replace(/^# .+\n/, '').trim() })
const sectionNames = new Map([
  ['快速开始', '开始使用'],
  ['配置与交接 Agent', '工作流程'],
  ['更新、备份与卸载', '查阅与维护'],
])

function Snippet({ children }: { children: React.ReactNode }) {
  const pre = useRef<HTMLPreElement>(null)
  const [status, notify] = useState('')
  useEffect(() => {
    if (!status) return
    const timer = setTimeout(() => notify(''), 2400)
    return () => clearTimeout(timer)
  }, [status])
  async function copy() {
    const content = pre.current?.textContent?.trimEnd()
    if (!content) return
    try {
      await navigator.clipboard.writeText(content)
      notify('已复制')
    } catch {
      const range = document.createRange()
      range.selectNodeContents(pre.current!)
      const selection = window.getSelection()
      selection?.removeAllRanges()
      selection?.addRange(range)
      notify('请手动复制')
    }
  }
  return (
    <div className="example">
      <button type="button" onClick={copy} aria-live="polite">
        {status === '已复制' ? <Check /> : <Copy />}
        {status || '复制'}
      </button>
      <pre ref={pre}>{children}</pre>
    </div>
  )
}

export function Guide({ close }: { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [{ page, matchTerm }, setPage] = useState({ page: 0, matchTerm: '' })
  const term = query.trim().toLowerCase()
  const chapter = chapters[page]!
  const results = chapters.flatMap((c, i) => {
    const line = term ? c.body.split('\n').find((s) => s.toLowerCase().includes(term)) : undefined
    if (term && !c.title.toLowerCase().includes(term) && !line) return []
    const start = Math.max(0, (line?.toLowerCase().indexOf(term) ?? 0) - 8)
    return [{ title: c.title, i, match: line?.slice(start, start + 48) }]
  })
  useEffect(() => {
    const d = dialog.current!
    d.showModal()
    return () => d.close()
  }, [])
  useLayoutEffect(() => {
    const area = body.current
    if (!area) return
    area.scrollTop = 0
    if (!matchTerm) return
    const hit = Array.from(area.querySelectorAll('h1,h2,h3,p,li,td,pre')).find((el) =>
      el.textContent?.toLowerCase().includes(matchTerm),
    )
    hit?.scrollIntoView({ block: 'center' })
  }, [page, matchTerm])
  function open(index: number, matchTerm = '') {
    setPage({ page: index, matchTerm })
    setQuery('')
    body.current?.focus({ preventScroll: true })
  }
  return (
    <dialog
      className="manual"
      ref={dialog}
      onCancel={close}
      aria-labelledby="guide-title"
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
          e.preventDefault()
          search.current?.focus()
        }
      }}
    >
      <div className="guide-head">
        <BookOpenText />
        <h2 id="guide-title">CAW 安装与使用指南</h2>
        <code>v{manifest.version}</code>
        <button className="icon" aria-label="关闭指南" onClick={close}>
          <X />
        </button>
      </div>
      <div className="guide-columns">
        <div className="guide-menu">
          <label className="search">
            <Search />
            <input
              ref={search}
              type="search"
              aria-label="搜索指南"
              placeholder="搜索指南或命令"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && results.length) open(results[0]!.i, term)
              }}
            />
          </label>
          <div className="guide-index" aria-label="章节目录">
            {term && <small role="status">匹配 {results.length} 章</small>}
            {results.map(({ title, i, match }) => (
              <div key={i}>
                {!term && sectionNames.has(title) && <small>{sectionNames.get(title)}</small>}
                <button
                  className="nav"
                  aria-current={page === i ? 'page' : undefined}
                  onClick={() => open(i, term)}
                >
                  <span>
                    {title}
                    {match && <small>{match}</small>}
                  </span>
                </button>
              </div>
            ))}
            {!results.length && <p>没有匹配内容。试试「交接」或「端口」。</p>}
          </div>
        </div>
        <div className="guide-body" ref={body} tabIndex={-1} aria-label="指南正文">
          <article key={page}>
            <div className="guide-position">
              使用指南 <ChevronRight />
              {chapter.title}
            </div>
            <h1>{chapter.title}</h1>
            <Markdown
              skipHtml
              remarkPlugins={[gfm]}
              components={{ pre: ({ children }) => <Snippet>{children}</Snippet> }}
            >
              {chapter.body}
            </Markdown>
            <div className="guide-pager">
              {page > 0 && (
                <button onClick={() => open(page - 1)}>
                  <ChevronLeft />
                  {chapters[page - 1]!.title}
                </button>
              )}
              {page + 1 < chapters.length && (
                <button onClick={() => open(page + 1)}>
                  {chapters[page + 1]!.title}
                  <ChevronRight />
                </button>
              )}
            </div>
          </article>
        </div>
      </div>
    </dialog>
  )
}

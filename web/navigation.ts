import { useEffect, useState, useLayoutEffect } from 'react'

export function useRemember(key: string, initial = '') {
  const [value, set] = useState(() => sessionStorage.getItem(key) ?? initial)
  useEffect(() => {
    sessionStorage.setItem(key, value)
  }, [key, value])
  return [value, set] as const
}
export function useScroll(id: string, ready: boolean) {
  useLayoutEffect(() => {
    if (!ready) return
    const roots = ['.content', '.rows', '.detail-scroll', '.docnav']
    const cleanups = roots.map((selector) => {
      const el = document.querySelector(selector)
      if (!el) return
      const key = 'pos:' + id + selector
      el.scrollTop = Number(sessionStorage.getItem(key) ?? 0)
      const remember = () => sessionStorage.setItem(key, String(el.scrollTop))
      el.addEventListener('scroll', remember)
      return () => el.removeEventListener('scroll', remember)
    })
    return () => cleanups.forEach((fn) => fn?.())
  }, [id, ready])
}
export function readRoute() {
  const q = new URLSearchParams(location.search)
  return {
    page: q.get('view') || 'home',
    projectKey: q.get('copy') || '',
    selected: q.get('work') || '',
    tab: q.get('tab') || '项目概览',
    path: q.get('doc') || '',
    returnPage: q.get('back') || 'project',
    filter: history.state?.filter ?? 'all',
    query: history.state?.query ?? '',
    mobile: !!history.state?.mobile,
  }
}
export function writeRoute(r: ReturnType<typeof readRoute>) {
  const q = new URLSearchParams()
  if (r.page !== 'home') q.set('view', r.page)
  if (r.projectKey) q.set('copy', r.projectKey)
  if (r.selected) q.set('work', r.selected)
  if (r.tab !== '项目概览') q.set('tab', r.tab)
  if (r.page === 'docs') {
    if (r.path) q.set('doc', r.path)
    q.set('back', r.returnPage)
  }
  const url = location.pathname + (q.size ? '?' + q : '') + location.hash
  const before = readRoute()
  const push =
    before.page !== r.page ||
    before.tab !== r.tab ||
    before.projectKey !== r.projectKey ||
    before.selected !== r.selected ||
    before.path !== r.path
  const state = { filter: r.filter, query: r.query, mobile: r.mobile }
  if (push) history.pushState(state, '', url)
  else history.replaceState(state, '', url)
}

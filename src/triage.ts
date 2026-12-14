import type { lineData } from './workspace.js'
type Line = ReturnType<typeof lineData>
export const labels = {
  plan: '方案',
  implement: '实施',
  verify: '验证',
  accept: '验收',
  release: '模拟发布',
  done: '完成',
}
export const priority = { high: '高', normal: '普通', low: '低' }
export type Kind = 'plan' | 'implement' | 'accept'
export function kindOf({ work: w, gates: g }: Line): Kind | undefined {
  if (
    w.status === 'closed' ||
    w.status === 'completed' ||
    w.status === 'paused' ||
    w.status === 'pauseRequested' ||
    !g
  )
    return
  const k = g.stage
  if (k !== 'plan' && k !== 'implement' && k !== 'accept') return
  if (
    k === 'implement' &&
    g.issues.includes('implement.outOfScope') &&
    g.issues.every((i) => i.startsWith('implement.'))
  )
    return k
  if (!g.issues.some((i) => i.startsWith(k + '.'))) return
  if (
    g.issues.every((i) =>
      ['missing', 'reject', 'revoke', 'expired', 'changed'].some((s) => i === k + '.' + s),
    )
  )
    return k
}
export function state(l: Line) {
  const k = kindOf(l)
  if (l.work.status === 'closed') return 'closed'
  if (l.work.status === 'completed')
    return l.gates?.issues.length && !l.gates.acknowledged ? 'recheck' : 'completed'
  if (l.work.status === 'paused' || l.work.status === 'pauseRequested') return l.work.status
  if (k) {
    const last = l.work.workflow?.history.findLast((d) => d.kind === k)
    return last?.outcome === 'reject' && last.binding === l.gates?.bindings[k] ? 'rejected' : k
  }
  const issues = l.gates?.issues ?? []
  if (issues.includes('plan.invalidBasis')) return 'blocked'
  if (
    l.gates?.canImplement &&
    issues.length &&
    issues.every((i) =>
      /^check\.[^.]+\.(missing|stale|failed|unverified|artifactNotTested)$/.test(i),
    )
  )
    return 'agent'
  if (
    issues.some((i) => /^(plan|implement|accept)\.(expired|changed|revoke|reject)$/.test(i)) &&
    !issues.includes('plan.missingFile')
  )
    return 'review'
  if (
    l.gates?.issues.some((i) => !i.startsWith('check.') || !i.endsWith('.missing')) ||
    (!l.gates && l.review.checks.some((c) => c.state !== 'current'))
  )
    return 'blocked'
  return l.work.status
}
export const states = {
  plan: '待决策',
  implement: '待授权',
  accept: '待验收',
  agent: '待 Agent 处理',
  review: '待重新确认',
  blocked: '异常与阻塞',
  ready: '待接手',
  active: '进行中',
  paused: '已暂停',
  pauseRequested: '待暂停确认',
  completed: '已完成',
  recheck: '已交付 · 需复核',
  closed: '已关闭',
  rejected: '已驳回 · 待处理',
}
export const needs = (l: Line) => !!kindOf(l) || state(l) === 'review'
export function issueText(issue: string) {
  const [prefix, ...rest] = issue.split('.')
  const key = rest.pop() ?? prefix!
  const map: Record<string, string> = {
    missing: '等待确认',
    missingFile: '文件缺失',
    invalidBasis: '依据失效或待确认',
    closed: '工作线已关闭',
    outOfScope: '超出授权范围',
    changed: '内容有变化',
    stale: '依据已过期',
    failed: '验证失败',
    scopeChanged: '范围已变化',
    artifactNotTested: '未覆盖产物',
    expired: '已过期',
    revoke: '已撤销',
    reject: '已驳回',
    paused: '已暂停',
    unverified: '尚未验证',
  }
  return (
    (prefix === 'check'
      ? rest.join('.') + ' · '
      : prefix === 'artifact'
        ? '产物'
        : (labels[prefix as keyof typeof labels] ?? '')) +
    (prefix === 'check' && key === 'missing' ? '等待验证' : (map[key] ?? issue))
  )
}

export function blocked(l: Line) {
  return ['blocked', 'recheck'].includes(state(l))
}
export function allowed(l: Line) {
  const w = l.work
  return (
    (w.status === 'ready' || w.status === 'active') &&
    w.scope.mode === 'implement' &&
    l.gates?.canImplement !== false
  )
}
export function nextAction(l: Line) {
  const w = l.work,
    s = state(l),
    f = w.workflow
  if (s === 'closed') return w.closure?.successor ? '已转交 ' + w.closure.successor : '工作已关闭'
  if (s === 'recheck') return '核对交付后的变化，必要时创建后续 Change'
  if (s === 'completed' && l.gates?.acknowledged) return '已核对预期变化，仅保留历史交付结论'
  if (s === 'completed') return '交付完成，复核里程碑与遗留问题'
  if (s === 'paused' || s === 'pauseRequested')
    return s === 'paused' ? '等待恢复，再核对权限' : '等待执行端确认暂停'
  if (s === 'rejected') return '核对驳回原因，修订后重新提交'
  if (s === 'review') return '重新核对范围和授权'
  if (s === 'blocked')
    return l.gates?.issues.includes('plan.invalidBasis') ? '核对或替换失效的依据' : '先排查阻塞原因'
  if (s === 'agent') return '请 Agent 补齐或重新执行验证'
  if (s === 'plan') return '核对方案并决定是否批准'
  if (s === 'implement') return '确认本次实施范围与授权'
  if (s === 'accept') return '核对实际产物和验证证据'
  if (l.gates?.next && !l.gates.issues.length && f?.stage !== 'release')
    return '可推进至' + labels[l.gates.next]
  return w.next
}

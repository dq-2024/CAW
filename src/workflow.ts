import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import {
  approvalKind,
  CawError,
  digest,
  expected,
  id,
  parse,
  template,
  type Work,
  type Workflow,
} from './model.js'
import { sha, Store } from './store.js'
import { track } from './changes.js'

const text = z.string().trim().min(1)
const command = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('configure'),
    expected,
    template,
    checks: z.array(id).optional(),
  }),
  z.strictObject({
    action: z.literal('decision'),
    expected,
    kind: approvalKind,
    outcome: z.enum(['approve', 'reject', 'revoke']),
    source: text,
    reason: text,
    binding: digest.optional(),
    expires: z.iso.datetime().optional(),
  }),
  z.strictObject({ action: z.literal('advance'), expected }),
  z.strictObject({ action: z.literal('request-release'), expected }),
])

export function scopeDigest(root: string, w: Work) {
  const plan = w.workflow?.snapshot.plan
  return sha(
    JSON.stringify([
      w.projectId,
      w.id,
      w.goal,
      w.scope,
      w.workflow?.snapshot,
      plan && track(root, [plan])[0]?.digest,
    ]),
  )
}

function flow(w: Work) {
  if (!w.workflow) throw new CawError('NO_WORKFLOW', '尚未配置工作流')
  return w.workflow
}

function fingerprint(root: string, w: Work) {
  const { snapshot, history } = flow(w)
  const scope = scopeDigest(root, w)
  const [plan, artifact] = track(root, [snapshot.plan, snapshot.artifact])
  const bindings = { plan: scope, implement: scope, accept: '' }
  const checks = snapshot.checks.map((check) => {
    const entry = w.evidence.findLast((e) => e.check === check)
    if (!entry) return { check, issue: 'missing' }
    if (entry.scopeDigest !== scope) return { check, issue: 'scopeChanged' }
    if (entry.result !== 'passed') return { check, issue: entry.result }
    if (!entry.inputs.some((input) => input.path === snapshot.artifact))
      return { check, issue: 'artifactNotTested' }
    const current = track(
      root,
      entry.inputs.map((i) => i.path),
    )
    if (entry.inputs.some((input, i) => !input.digest || input.digest !== current[i]?.digest))
      return { check, issue: 'stale' }
    return { check, entry }
  })
  const last = (kind: Workflow['history'][number]['kind']) =>
    history.findLast((h) => h.kind === kind)
  bindings.implement = sha(JSON.stringify([scope, last('plan')?.revision]))
  bindings.accept = sha(
    JSON.stringify([bindings.implement, last('implement')?.revision, artifact, checks]),
  )
  const release = sha(JSON.stringify([bindings.accept, last('accept')?.revision]))
  return { plan, artifact, bindings, checks, release, last }
}

export function gates(root: string, w: Work, now = Date.now()) {
  const f = flow(w)
  const { plan, artifact, bindings, checks, release, last } = fingerprint(root, w)
  const issues: string[] = []
  if (w.status === 'paused' || w.status === 'pauseRequested') issues.push('paused')
  if (!plan?.digest) issues.push('plan.missingFile')
  for (const kind of approvalKind.options) {
    if (kind === 'implement' && w.scope.mode !== 'implement') issues.push('implement.outOfScope')
    if (kind === 'accept') {
      if (!artifact?.digest) issues.push('artifact.missingFile')
      for (const c of checks) if (c.issue) issues.push('check.' + c.check + '.' + c.issue)
    }
    if (f.stage === 'verify' && kind === 'accept') break
    const d = last(kind)
    if (!d) issues.push(kind + '.missing')
    else if (d.outcome !== 'approve') issues.push(kind + '.' + d.outcome)
    else if (d.expires && Date.parse(d.expires) <= now) issues.push(kind + '.expired')
    else if (d.binding !== bindings[kind]) issues.push(kind + '.changed')
    if (kind === f.stage) break
  }
  const next = {
    plan: 'implement',
    implement: 'verify',
    verify: 'accept',
    accept: f.snapshot.delivery === 'local' ? 'done' : 'release',
    release: 'done',
    done: null,
  } as const
  const pending = f.request
  if (f.stage === 'release' && pending) {
    if (pending.binding !== release || pending.artifact !== artifact?.digest)
      issues.push('release.changed')
    if (Date.parse(pending.expires) <= now) issues.push('release.expired')
  }
  return {
    stage: f.stage,
    next: next[f.stage],
    issues,
    canImplement:
      (f.stage === 'implement' || f.stage === 'verify') &&
      !issues.some(
        (issue) =>
          issue === 'paused' || issue.startsWith('plan.') || issue.startsWith('implement.'),
      ),
    bindings,
    plan: plan?.digest,
    artifact: artifact?.digest,
    release,
  }
}

export function workflowUpdate(store: Store, key: string, data: unknown) {
  const cmd = parse(command, data)
  return store.save(key, cmd.expected, (original) => {
    if (!original) throw new CawError('NOT_FOUND', '没有工作线')
    const w = structuredClone(original)
    if (cmd.action === 'configure') {
      if (w.workflow) throw new CawError('ALREADY_CONFIGURED', '已有模板快照，不能覆盖')
      const selected = cmd.checks ?? cmd.template.checks
      if (selected.some((c) => !cmd.template.checks.includes(c)))
        throw new CawError('UNKNOWN_CHECK', '只能选择模板内的验收项')
      const snapshot = parse(template, { ...cmd.template, checks: selected })
      if (snapshot.plan === snapshot.artifact)
        throw new CawError('INVALID_DATA', '方案和产物必须分开')
      w.workflow = { snapshot, stage: 'plan', history: [] }
      return w
    }
    const f = flow(w)
    if (f.stage === 'done') throw new CawError('FINISHED', '流程已结束')
    const state = gates(store.root, w)
    if (cmd.action === 'decision') {
      if (cmd.expires && Date.parse(cmd.expires) <= Date.now())
        throw new CawError('EXPIRED', '有效期已过')
      if (cmd.outcome === 'approve') {
        if (cmd.binding !== state.bindings[cmd.kind])
          throw new CawError('STALE_DECISION', '请先核对 context 返回的当前审批摘要')
        const replaceable = ['missing', 'reject', 'revoke', 'expired', 'changed'].map(
          (reason) => cmd.kind + '.' + reason,
        )
        const prior = state.issues.filter((issue) => !replaceable.includes(issue))
        if (f.stage !== cmd.kind || prior.length)
          throw new CawError('BLOCKED', '当前不能批准该动作', { stage: f.stage, issues: prior })
      }
      f.history.push({
        kind: cmd.kind,
        outcome: cmd.outcome,
        source: cmd.source,
        reason: cmd.reason,
        at: new Date().toISOString(),
        expires: cmd.expires,
        binding: state.bindings[cmd.kind],
        revision: w.revision + 1,
      })
      if (cmd.outcome !== 'approve') {
        const order = ['plan', 'implement', 'verify', 'accept', 'release']
        if (order.indexOf(f.stage) >= order.indexOf(cmd.kind)) f.stage = cmd.kind
        delete f.request
      }
      return w
    }
    if (state.issues.length) throw new CawError('BLOCKED', '请先处理阻塞项', state.issues)
    if (cmd.action === 'request-release') {
      if (f.stage !== 'release' || !state.artifact)
        throw new CawError('INVALID_STATE', '尚未进入模拟发布阶段')
      if (f.request) throw new CawError('EXISTS', '请求已创建，请先查询原请求')
      const now = Date.now()
      const expiry = Math.min(
        now + 15 * 60_000,
        ...approvalKind.options.map((kind) => {
          const last = f.history.findLast((h) => h.kind === kind)
          return last?.expires ? Date.parse(last.expires) : Infinity
        }),
      )
      f.request = {
        requestId: randomUUID(),
        artifact: state.artifact,
        binding: state.release,
        expires: new Date(expiry).toISOString(),
      }
      return w
    }
    if (f.stage === 'release')
      throw new CawError('RECEIPT_REQUIRED', '需由独立执行端返回模拟发布回执')
    f.stage = state.next!
    if (f.stage === 'done') w.status = 'completed'
    return w
  })
}

import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import {
  approvalKind,
  remedy,
  basisList,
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
    remedy: remedy.optional(),
    authorization: text.optional(),
    reconsider: z.boolean().optional(),
    expires: z.iso.datetime().optional(),
  }),
  z.strictObject({
    action: z.literal('revise'),
    expected,
    plan: template.shape.plan,
    required: basisList,
    reason: text,
    source: text,
    binding: digest.optional(),
  }),
  z.strictObject({
    action: z.literal('close'),
    expected,
    successor: id.optional(),
    reason: text,
    source: text,
  }),
  z.strictObject({
    action: z.literal('ack-change'),
    expected,
    fingerprint: digest,
    reason: text,
    source: text,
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
      w.workflow?.originalScope ?? w.scope,
      w.workflow?.snapshot,
      plan && track(root, [plan])[0]?.digest,
      ...(w.workflow?.snapshot.required?.length ? [track(root, w.workflow.snapshot.required)] : []),
      ...(w.workflow?.revisions?.length ? [w.workflow.revisions.at(-1)!.revision] : []),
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
    const entry = w.evidence.slice(w.workflow?.retestFrom ?? 0).findLast((e) => e.check === check)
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
  bindings.implement = sha(
    JSON.stringify([
      scope,
      last('plan')?.revision,
      ...(w.workflow?.originalScope ? [w.scope] : []),
    ]),
  )
  bindings.accept = sha(
    JSON.stringify([bindings.implement, last('implement')?.revision, artifact, checks]),
  )
  const release = sha(JSON.stringify([bindings.accept, last('accept')?.revision]))
  return { plan, artifact, bindings, checks, release, last }
}

function inspectBasis(root: string, plan: string, required: string[]) {
  const docs = new Store(root).project.documents ?? []
  return track(root, [plan, ...required]).map((file) => {
    const meta = docs.find((d) => d.path === file.path)
    const status = !file.digest
      ? '缺失'
      : !meta
        ? '未标注'
        : meta.digest !== file.digest
          ? '原文已变化'
          : meta.status
    return { ...file, status, blocked: !file.digest || (!!meta && status !== '当前有效') }
  })
}
export function gates(root: string, w: Work, now = Date.now()) {
  const f = flow(w)
  const { plan, artifact, bindings, checks, release, last } = fingerprint(root, w)
  const issues: string[] = []
  const basis = inspectBasis(root, f.snapshot.plan, f.snapshot.required ?? [])
  if (w.status === 'closed') issues.push('closed')
  if (basis.some((x) => x.blocked && (x.path !== f.snapshot.plan || !!x.digest)))
    issues.push('plan.invalidBasis')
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
  const reviewFingerprint =
    w.status === 'completed'
      ? sha(
          JSON.stringify([
            artifact,
            bindings,
            basis,
            issues,
            track(
              root,
              w.evidence.flatMap((e) => e.inputs.map((i) => i.path)),
            ),
          ]),
        )
      : undefined
  const acknowledged = !!reviewFingerprint && w.reviews?.at(-1)?.fingerprint === reviewFingerprint
  const rejection = f.history.at(-1)
  const canReconsider = !!(
    f.stage === 'verify' &&
    rejection?.kind === 'accept' &&
    rejection.remedy === 'evidence' &&
    rejection.outcome === 'reject' &&
    w.evidence.length === f.retestFrom &&
    fingerprint(root, { ...w, workflow: { ...f, retestFrom: rejection.previousRetest } }).bindings
      .accept === rejection.binding &&
    !issues.some((i) => !i.startsWith('check.'))
  )
  return {
    basis,
    canReconsider,
    reviewFingerprint,
    acknowledged,
    checks: checks.map((c) => ({ check: c.check, issue: c.issue })),
    stage: f.stage,
    next: next[f.stage],
    issues,
    canImplement:
      (f.stage === 'implement' || f.stage === 'verify') &&
      !issues.some(
        (issue) =>
          issue === 'paused' ||
          issue === 'closed' ||
          issue.startsWith('plan.') ||
          issue.startsWith('implement.'),
      ),
    bindings,
    plan: plan?.digest,
    artifact: artifact?.digest,
    release,
  }
}

function revisionPreview(
  store: Store,
  w: Work,
  cmd: Extract<z.infer<typeof command>, { action: 'revise' }>,
) {
  const f = flow(w)
  if (['paused', 'pauseRequested', 'closed', 'completed'].includes(w.status))
    throw new CawError('BLOCKED', '仅能调整未暂停的在途工作')
  const next = parse(template, { ...f.snapshot, plan: cmd.plan, required: cmd.required })
  if ([cmd.plan, ...cmd.required].includes(next.artifact) || cmd.required.includes(cmd.plan))
    throw new CawError('INVALID_DATA', '方案、必需依据和产物应互不重复')
  const basis = inspectBasis(store.root, cmd.plan, cmd.required)
  if (basis.some((x) => x.blocked)) throw new CawError('BLOCKED', '新依据不可用，请核对状态', basis)
  const preview = {
    previous: f.snapshot,
    next,
    basis,
    reason: cmd.reason,
    source: cmd.source,
    invalidates: ['方案批准', '实施授权', '验证', '验收'],
  }
  return { ...preview, binding: sha(JSON.stringify([cmd.expected, preview])) }
}
export function previewRevision(store: Store, key: string, data: unknown) {
  const cmd = parse(command, data)
  if (cmd.action !== 'revise') throw new CawError('USAGE', '需要 revise')
  const { token, work } = store.get(key)
  if (cmd.expected !== token) throw new CawError('CONFLICT', '工作线已变化，请重新核对')
  return revisionPreview(store, work, cmd)
}
export function workflowUpdate(store: Store, key: string, data: unknown) {
  const cmd = parse(command, data)
  return store.save(key, cmd.expected, (original) => {
    if (!original) throw new CawError('NOT_FOUND', '没有工作线')
    const w = structuredClone(original)
    if (cmd.action === 'ack-change') {
      if (w.status !== 'completed' || !w.workflow)
        throw new CawError('INVALID_STATE', '只允许核对已交付工作')
      const review = gates(store.root, w)
      if (
        !review.issues.length ||
        review.acknowledged ||
        cmd.fingerprint !== review.reviewFingerprint
      )
        throw new CawError('CONFLICT', '复核对象变化，请重新核对')
      ;(w.reviews ??= []).push({
        at: new Date().toISOString(),
        reason: cmd.reason,
        source: cmd.source,
        fingerprint: cmd.fingerprint,
      })
      return w
    }
    if (w.status === 'closed' || w.status === 'completed')
      throw new CawError('FINISHED', '工作线已结束')
    if (cmd.action === 'close') {
      if (w.status === 'active' || w.status === 'pauseRequested')
        throw new CawError('INVALID_STATE', '请先确认暂停')
      if (cmd.successor && store.get(cmd.successor).work.status === 'closed')
        throw new CawError('INVALID_STATE', '后续工作已关闭')
      if (cmd.successor && store.get(cmd.successor).work.predecessor?.id !== key)
        throw new CawError('MISMATCH', '接续工作线来源不匹配')
      w.status = 'closed'
      w.closure = {
        at: new Date().toISOString(),
        source: cmd.source,
        reason: cmd.reason,
        successor: cmd.successor,
      }
      if (w.workflow) delete w.workflow.request
      return w
    }
    if (cmd.action === 'configure') {
      if (w.workflow) throw new CawError('ALREADY_CONFIGURED', '已有模板快照，不能覆盖')
      const selected = cmd.checks ?? cmd.template.checks
      if (selected.some((c) => !cmd.template.checks.includes(c)))
        throw new CawError('UNKNOWN_CHECK', '只能选择模板内的验收项')
      const snapshot = parse(template, { ...cmd.template, checks: selected })
      if (
        snapshot.plan === snapshot.artifact ||
        snapshot.required?.some((path) => path === snapshot.plan || path === snapshot.artifact)
      )
        throw new CawError('INVALID_DATA', '方案和产物必须分开')
      w.workflow = { snapshot, stage: 'plan', history: [] }
      return w
    }
    const f = flow(w)
    if (f.stage === 'done') throw new CawError('FINISHED', '流程已结束')
    if (cmd.action === 'revise') {
      const { binding, next } = revisionPreview(store, w, cmd)
      if (binding !== cmd.binding)
        throw new CawError('STALE_DECISION', '新依据已变化，请重新预览并确认')
      ;(f.revisions ??= []).push({
        previous: f.snapshot,
        revision: w.revision + 1,
        source: cmd.source,
        reason: cmd.reason,
        at: new Date().toISOString(),
      })
      const keep = w.baseline.inputs.filter(
        (i) => i.path !== f.snapshot.plan && !f.snapshot.required?.includes(i.path),
      )
      const fresh = track(store.root, [cmd.plan, ...cmd.required])
      w.baseline.inputs = [...keep.filter((i) => !fresh.some((x) => x.path === i.path)), ...fresh]
      f.snapshot = next
      f.stage = 'plan'
      delete f.request
      w.next = '重新确认方案及必需依据'
      return w
    }
    let state = gates(store.root, w)
    if (cmd.action === 'decision') {
      if (
        cmd.reconsider &&
        cmd.kind === 'accept' &&
        state.canReconsider &&
        cmd.outcome === 'approve'
      ) {
        f.retestFrom = f.history.at(-1)!.previousRetest
        f.stage = 'accept'
        state = gates(store.root, w)
      }
      const last = f.history.findLast((h) => h.kind === cmd.kind)
      if (cmd.binding && cmd.binding !== state.bindings[cmd.kind])
        throw new CawError('STALE_DECISION', '请核对当前审批摘要，依据发生变化')
      if (cmd.kind === 'accept' && cmd.outcome === 'reject' && !cmd.remedy)
        throw new CawError('INVALID_DATA', '驳回验收需指定补证、返工或范围变化')
      if (cmd.outcome === 'reject' && ['paused', 'pauseRequested'].includes(w.status))
        throw new CawError('BLOCKED', '请先恢复工作线')
      if (cmd.remedy && (cmd.outcome !== 'reject' || cmd.kind !== 'accept'))
        throw new CawError('INVALID_DATA', '仅驳回验收可选择处理方式')
      if (cmd.outcome === 'reject' && cmd.kind !== f.stage)
        throw new CawError('BLOCKED', '只能驳回当前阶段')
      if (
        cmd.authorization &&
        (cmd.kind !== 'implement' || cmd.outcome !== 'approve' || w.scope.mode !== 'discuss')
      )
        throw new CawError('INVALID_DATA', '仅讨论线的实施批准可补充授权范围')
      if (cmd.reconsider) {
        if (
          cmd.outcome !== 'approve' ||
          last?.outcome !== 'reject' ||
          last.binding !== state.bindings[cmd.kind]
        )
          throw new CawError('INVALID_STATE', '改判仅适用于原依据未变的驳回')
      }
      if (cmd.expires && Date.parse(cmd.expires) <= Date.now())
        throw new CawError('EXPIRED', '有效期已过')
      if (cmd.outcome === 'approve') {
        if (cmd.binding !== state.bindings[cmd.kind])
          throw new CawError('STALE_DECISION', '请先核对 context 返回的当前审批摘要')
        const replaceable = ['missing', 'reject', 'revoke', 'expired', 'changed'].map(
          (reason) => cmd.kind + '.' + reason,
        )
        if (
          last?.outcome === 'reject' &&
          !cmd.reconsider &&
          last.binding === state.bindings[cmd.kind]
        )
          throw new CawError('BLOCKED', '请先补证或明确改判')
        const prior = state.issues.filter(
          (issue) =>
            !replaceable.includes(issue) &&
            !(cmd.authorization && issue === 'implement.outOfScope'),
        )
        if (f.stage !== cmd.kind || prior.length)
          throw new CawError('BLOCKED', '当前不能批准该动作', { stage: f.stage, issues: prior })
      }
      if (cmd.outcome === 'approve' && cmd.kind === 'implement' && w.scope.mode === 'discuss')
        f.retestFrom = w.evidence.length
      if (cmd.authorization) {
        if (w.scope.mode !== 'discuss') throw new CawError('INVALID_STATE', '已有授权范围')
        f.originalScope = w.scope
        w.scope = { mode: 'implement', authorization: cmd.authorization }
        state.bindings.implement = gates(store.root, w).bindings.implement
      }
      f.history.push({
        remedy: cmd.remedy,
        reconsider: cmd.reconsider || undefined,
        previousRetest: cmd.remedy ? f.retestFrom : undefined,
        authorization: cmd.authorization,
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
        if (cmd.outcome === 'reject') {
          w.next = '已驳回 · ' + cmd.reason
          if (cmd.kind === 'accept' && cmd.remedy) {
            f.retestFrom = w.evidence.length
            if (cmd.remedy === 'scope') {
              f.stage = 'plan'
              ;(f.revisions ??= []).push({
                previous: f.snapshot,
                revision: w.revision + 1,
                source: cmd.source,
                reason: cmd.reason,
                at: new Date().toISOString(),
              })
            } else if (cmd.remedy === 'rework') {
              f.stage = 'implement'
              f.history.push({
                kind: 'implement',
                outcome: 'revoke',
                reason: '返工需重新授权 · ' + cmd.reason,
                source: cmd.source,
                at: new Date().toISOString(),
                binding: state.bindings.implement,
                revision: w.revision + 1,
              })
            } else f.stage = 'verify'
          }
        }
      } else if (w.next.startsWith('已驳回') || w.next === '重新确认方案及必需依据')
        w.next = '核对后推进到下一阶段'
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

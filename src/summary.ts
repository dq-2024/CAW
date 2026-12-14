import { z } from 'zod'
import { type Work, type Project, CawError, parse, json, projectSchema, digest } from './model.js'
import { Store, sha, local, commit } from './store.js'
import { track, repository } from './changes.js'
import { projectToken } from './project.js'
import { states, state, nextAction, allowed, issueText } from './triage.js'
import type { lineData } from './workspace.js'

type Line = ReturnType<typeof lineData>
function filesFor(p: Project, work: Work[]) {
  return [
    ...new Set(
      [
        ...(p.documents?.map((d) => d.path) ?? []),
        ...(p.adoption?.refs ?? []),
        ...(p.adoption?.baseline?.map((f) => f.path) ?? []),
        ...(p.brief?.milestones?.map((m) => m.ref) ?? []),
        ...(p.events?.map((e) => e.ref) ?? []),
        ...work.flatMap((w) => [
          w.workflow?.snapshot.plan,
          w.workflow?.snapshot.artifact,
          ...(w.workflow?.snapshot.required ?? []),
          ...w.baseline.inputs.map((i) => i.path),
          ...w.decisions.map((d) => d.ref),
        ]),
      ].filter((p): p is string => !!p),
    ),
  ].sort()
}
function measure(store: Store, work: Work[], git: ReturnType<typeof repository>) {
  const p = store.project
  const files = filesFor(p, work).map((path) => {
    try {
      return track(store.root, [path])[0]!
    } catch {
      return { path, digest: null }
    }
  })
  const baseline = {
    head: git.head,
    events: p.events?.length ?? 0,
    branch: git.branch,
    dirty: sha(JSON.stringify(git.dirty)),
    files,
    lines: Object.fromEntries(work.map((w) => [w.id, w.revision])),
  }
  return { baseline, stamp: sha(JSON.stringify([projectToken(p), baseline])) }
}
export function anchorProject(store: Store, data: unknown) {
  const cmd = parse(
    z.strictObject({ action: z.literal('anchor'), expected: digest, stamp: digest }),
    data,
  )
  const file = local(store.root, '.caw/project.json')
  return commit(file, (raw) => {
    const p = parse(projectSchema, json(raw ?? '', file))
    const { stamp, baseline } = measure(
      store,
      store.keys().map((k) => store.get(k).work),
      repository(store.root),
    )
    if (cmd.expected !== projectToken(p) || stamp !== cmd.stamp)
      throw new CawError('CONFLICT', '摘要或文件已变化，请重新核对')
    p.anchor = { ...baseline, at: new Date().toISOString() }
    return p
  }).value.anchor
}
export function summarize(
  store: Store,
  lines: Line[],
  git: ReturnType<typeof repository>,
  errors: string[],
) {
  const p = store.project,
    b = p.brief,
    a = p.anchor
  const { baseline, stamp } = measure(
    store,
    lines.map((l) => l.work),
    git,
  )
  const current = new Map(baseline.files.map((i) => [i.path, i.digest]))
  const changed: string[] = []
  if (a) {
    if (a.head !== git.head || a.branch !== git.branch) changed.push('Git 分支或提交变化')
    if (a.dirty !== baseline.dirty) changed.push('未提交文件清单变化')
    for (const old of a.files)
      if (current.get(old.path) !== old.digest) changed.push('文件变化 · ' + old.path)
    const before = new Set(a.files.map((i) => i.path))
    for (const file of baseline.files)
      if (!before.has(file.path)) changed.push('新增引用 · ' + file.path)
    for (const id of new Set([...Object.keys(a.lines), ...lines.map((l) => l.work.id)])) {
      const w = lines.find((l) => l.work.id === id)?.work
      if (w?.revision !== a.lines[id])
        changed.push(
          id +
            ' · ' +
            (a.lines[id] ? 'r' + a.lines[id] : '新增') +
            ' → ' +
            (w ? 'r' + w.revision : '不可用'),
        )
    }
    for (const e of (p.events ?? []).slice(a.events ?? 0))
      if (a.events !== undefined || e.at > a.at) changed.push(e.title)
  }
  const attention = [...errors]
  const docs = (p.documents ?? []).map((d) => {
    const status =
      current.get(d.path) === d.digest ? d.status : current.get(d.path) ? '待确认' : '缺失'
    if (status === '待确认' || status === '缺失') attention.push(status + ' · ' + d.path)
    return { path: d.path, purpose: d.purpose, status }
  })
  for (const f of p.adoption?.baseline ?? [])
    if (current.get(f.path) !== f.digest) attention.push('接管依据变化 · ' + f.path)
  if (p.adoption?.state === 'partial')
    attention.push(...p.adoption.gaps.map((g) => '接管缺口 · ' + g))
  for (const i of p.adoption?.checklist ?? [])
    if (['有冲突', '待核实'].includes(i.status)) attention.push(i.area + ' · ' + i.note)
  for (const m of b?.milestones ?? []) {
    if (m.ref && !current.get(m.ref)) attention.push(m.name + ' · 里程碑原文不可用')
    for (const id of m.lines ?? [])
      if (!lines.some((l) => l.work.id === id)) attention.push(m.name + ' · 工作线不可用 ' + id)
  }
  const decisions = (p.events ?? [])
    .filter((e) => e.type === '决策' && !p.events?.some((d) => d.supersedes === e.id))
    .reverse()
    .map((e) => {
      const warning = e.ref && current.get(e.ref) !== e.digest ? '决策依据变化' : ''
      if (warning) attention.push(warning + ' · ' + e.ref)
      return { title: e.title, reason: e.reason, ref: e.ref, warning }
    })
  const work = lines.map((l) => {
    const w = l.work,
      f = w.workflow,
      g = l.gates
    const issues = g?.issues.map(issueText) ?? []
    const latest = f?.history.at(-1)
    const refs = [
      ...new Set([...(g?.basis.map((i) => i.path) ?? []), ...w.baseline.inputs.map((i) => i.path)]),
    ]
    return {
      id: w.id,
      goal: w.goal,
      status: states[state(l)],
      progress: w.progress,
      next: nextAction(l),
      recordedNext: w.next,
      milestones: b?.milestones?.filter((m) => m.lines?.includes(w.id)).map((m) => m.name) ?? [],
      stage: g?.stage,
      predecessor: w.predecessor,
      successor: w.closure?.successor,
      review: g?.acknowledged ? w.reviews?.at(-1)?.reason : undefined,
      issues,
      verification:
        g?.checks.map((c) =>
          c.issue ? issueText('check.' + c.check + '.' + c.issue) : c.check + ' · 通过',
        ) ??
        w.evidence.map((e, i) => e.summary + ' · ' + e.result + ' / ' + l.review.checks[i]?.state),
      authority: allowed(l) ? '仅限本地 · ' + w.scope.authorization : '不可实施',
      docs: refs,
      artifact: g?.artifact ? f?.snapshot.artifact : undefined,
      change: l.review.inputs.filter((i) => i.state !== 'same').map((i) => i.path),
      latest: latest && { kind: latest.kind, outcome: latest.outcome, reason: latest.reason },
      decisions: w.decisions.slice(-2).map((d) => d.summary),
      report: w.lastReport,
    }
  })
  const questions = b?.questions ?? p.origin?.unknowns ?? []
  const items = [
    p.name + ' · ' + [b?.version, b?.phase].filter(Boolean).join(' · '),
    '项目 ID　' + p.id + ' · ' + (git.branch ?? '本地目录') + ' · ' + (git.head ?? '无 Git 提交'),
    '目标　' + (b?.goal ?? p.origin?.summary ?? '未记录'),
    '重点　' + (b?.focus ?? '未记录') + '　下一步　' + (b?.next ?? '未记录'),
    ...[
      b?.audience,
      b?.scenario,
      b?.excluded && '范围外 · ' + b.excluded,
      b?.success && '成功条件 · ' + b.success,
    ].filter(Boolean),
    ...(b?.milestones?.map((m) =>
      [m.version, m.name, m.status, m.criteria, m.remaining, m.entry, m.lines?.join('、')]
        .filter(Boolean)
        .join(' · '),
    ) ?? []),
    ...questions.map((q) => '未决　' + q),
    ...(b?.risks?.map((r) => '风险　' + r) ?? []),
    ...attention.map((q) => '核对　' + q),
    ...decisions
      .slice(0, 5)
      .map((d) => '决定　' + [d.title, d.reason, d.ref, d.warning].filter(Boolean).join(' · ')),
    ...work.map((w) =>
      [
        w.id,
        w.goal,
        w.status,
        w.authority,
        w.progress,
        w.next,
        !['已交付 · 需复核', '已完成', '已关闭'].includes(w.status) &&
          w.next !== w.recordedNext &&
          '原记录 · ' + w.recordedNext,
        w.review && '已核对 · ' + w.review,
        w.predecessor && '接续自 ' + w.predecessor.id,
        w.latest?.reason,
        ...w.verification,
        ...w.issues,
        ...w.change,
        ...w.decisions,
        ...w.docs,
        w.artifact,
      ]
        .filter(Boolean)
        .join(' · '),
    ),
    ...docs.filter((d) => d.status === '当前有效').map((d) => d.purpose + ' · ' + d.path),
    a ? '自 ' + a.at + ' 以来　' + (changed.join('，') || '已登记内容无变化') : '尚无交接基线',
    '以各工作线最新 context 为准。无发布授权。',
  ]
  return {
    stamp,
    since: a?.at,
    changed,
    attention,
    docs,
    decisions,
    questions,
    work,
    brief: b,
    text: items.join('\n'),
  }
}

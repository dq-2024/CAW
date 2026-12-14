import { CawError, createSchema, id, parse, updateSchema, type Work } from './model.js'
import { inspect, snapshot, track } from './changes.js'
import { Store } from './store.js'
import { gates, scopeDigest } from './workflow.js'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'

function refs(items: { ref?: string }[]) {
  return items.flatMap((d) => (d.ref ? [d.ref] : []))
}

function recordDecisions(
  root: string,
  items: { summary: string; ref?: string }[],
  source: { agent: string; at: string },
) {
  return items.map((d) => ({
    ...d,
    source,
    digest: d.ref ? track(root, [d.ref])[0]!.digest : undefined,
  }))
}

export function create(
  store: Store,
  data: unknown,
  agent: string,
  setup: Pick<Work, 'workflow' | 'reuse' | 'source' | 'predecessor'> = {},
) {
  const d = parse(createSchema, data)
  const source = { agent, at: new Date().toISOString() }
  return store.save(d.id, null, () => ({
    ...setup,
    schemaVersion: 1,
    projectId: store.project.id,
    id: d.id,
    revision: 1,
    goal: d.goal,
    next: d.next,
    progress: '',
    status: 'ready',
    priority: 'normal',
    scope:
      d.mode === 'implement'
        ? { mode: d.mode, authorization: d.authorization! }
        : { mode: d.mode, authorization: d.authorization },
    lastReport: null,
    decisions: recordDecisions(store.root, d.decisions, source),
    evidence: [],
    baseline: snapshot(store.root, [...d.inputs, ...refs(d.decisions)]),
  }))
}

export function context(store: Store, query?: string) {
  let key = query
  if (!query || !id.safeParse(query).success || !store.has(query)) {
    const matches = store
      .list()
      .filter((w) => !query || w.goal.includes(query) || w.id.includes(query))
    if (matches.length === 0) throw new CawError('NOT_FOUND', '没有匹配的工作线')
    if (matches.length > 1) throw new CawError('AMBIGUOUS', '请指定工作线 ID', matches)
    key = matches[0]!.id
  }
  const record = store.get(key!)
  const { work } = record
  const review = inspect(store.root, work)
  const handoff =
    '请在项目 ' +
    store.project.id +
    ' 运行 caw summary，再运行 caw context ' +
    work.id +
    ' --json，核对项目、授权、状态和输入变化后再继续。'
  return {
    project: store.project,
    ...record,
    review,
    handoff,
    skill: work.reuse
      ? [store.root, homedir()].some((base) =>
          existsSync(join(base, '.agents', 'skills', work.reuse!.skill, 'SKILL.md')),
        )
        ? '已发现，加载前请核对'
        : '未发现，请核对宿主配置或采用显式指引'
      : undefined,
    gates: work.workflow ? gates(store.root, work) : undefined,
  }
}

function transition(work: Work, target: Work['status'], allowed: Work['status'][]) {
  if (!allowed.includes(work.status))
    throw new CawError('INVALID_STATE', '当前状态不允许此操作', { status: work.status, target })
  work.status = target
}

export function update(store: Store, key: string, data: unknown) {
  const change = parse(updateSchema, data)
  return store.save(key, change.expected, (original) => {
    if (!original) throw new CawError('NOT_FOUND', '工作线不存在')
    const work = structuredClone(original)
    if (work.status === 'closed' || work.status === 'completed' || work.workflow?.stage === 'done')
      throw new CawError('FINISHED', '流程已结束')
    switch (change.action) {
      case 'priority':
        work.priority = change.priority
        break
      case 'pause':
        transition(work, work.status === 'active' ? 'pauseRequested' : 'paused', [
          'ready',
          'active',
        ])
        break
      case 'ack-pause':
        transition(work, 'paused', ['pauseRequested'])
        work.lastReport = { agent: change.agent, at: new Date().toISOString() }
        break
      case 'resume':
        transition(work, 'ready', ['paused'])
        break
      case 'checkpoint': {
        transition(work, 'active', ['ready', 'active'])
        const source = { agent: change.agent, at: new Date().toISOString() }
        work.progress = change.progress
        work.next = change.next
        work.lastReport = source
        work.decisions.push(...recordDecisions(store.root, change.decisions, source))
        for (const item of change.evidence) {
          const inputs = track(store.root, item.inputs)
          if (item.result === 'passed' && inputs.some((i) => i.digest === null))
            throw new CawError('MISSING_INPUT', '不能对缺失的输入记录验证通过')
          work.evidence.push({
            ...item,
            inputs,
            source,
            scopeDigest: work.workflow ? scopeDigest(store.root, work) : undefined,
          })
        }
        work.baseline = snapshot(store.root, [
          ...work.baseline.inputs.map((i) => i.path),
          ...change.inputs,
          ...refs(change.decisions),
          ...change.evidence.flatMap((e) => e.inputs),
        ])
        break
      }
    }
    return work
  })
}

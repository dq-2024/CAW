import { beforeEach, afterEach, expect, it } from 'vitest'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { init, Store, sha } from '../src/store.js'
import { gates, previewRevision, workflowUpdate } from '../src/workflow.js'
import { projectView, Workspace } from '../src/workspace.js'
import { adopt } from '../src/adopt.js'
import { startWork, explore } from '../src/lifecycle.js'
import { update } from '../src/core.js'
import { editProject, projectToken } from '../src/project.js'
import { anchorProject } from '../src/summary.js'
import { state, blocked, allowed } from '../src/triage.js'
import { makeDemo } from '../src/demo.js'

let home: string, root: string
const s = () => new Store(root)
const read = () => s().get('feature')
const status = () => gates(root, read().work)
const card = () => projectView(s())
const basis = { reason: '在临时样本中验证', source: 'fixture' }
const put = (file: string, body = 'a') => writeFileSync(join(root, file), body)
const edit = (change: object) =>
  editProject(s(), { expected: projectToken(s().project), ...change })
const act = (action: string, options = {}) =>
  workflowUpdate(s(), 'feature', { action, expected: read().token, ...options })
const decide = (kind: 'plan' | 'implement' | 'accept', options = {}) =>
  act('decision', {
    ...basis,
    kind,
    outcome: 'approve',
    binding: status().bindings[kind],
    ...options,
  })
const next = () => act('advance')
const setup = (options = {}) => {
  init(root, '样本')
  const values = {
    source: '测试',
    goal: '离线',
    next: '确认',
    plan: 'plan.md',
    artifact: 'result.md',
    required: ['spec.md'],
    references: ['readme.md'],
    ...options,
  }
  const preview = startWork(home, root, 'feature', 'build', values)
  if (!('confirmation' in preview)) throw Error()
  startWork(home, root, 'feature', 'build', { ...values, confirm: preview.confirmation })
  return preview
}
const evidence = () =>
  update(s(), 'feature', {
    action: 'checkpoint',
    agent: 'sample',
    expected: read().token,
    progress: '完成回归',
    next: '验收',
    evidence: [{ check: 'scenario', inputs: ['result.md'], result: 'passed', summary: '通过' }],
  })
function toAccept() {
  setup()
  decide('plan')
  next()
  decide('implement', { authorization: '仅本地验证' })
  next()
  evidence()
  next()
}
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'caw-flow-'))
  root = join(home, 'sample')
  mkdirSync(root)
  for (const file of ['plan.md', 'spec.md', 'result.md', 'readme.md']) put(file)
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

it('promotes only explicitly reviewed open questions, keeping private evidence in the idea', () => {
  const a = explore(home, root, 'sample', {
    ...basis,
    action: 'capture',
    title: '项目',
    unknowns: ['可用性', '私有想法', '旧问题'],
  })
  const launch = { ...basis, action: 'promote', summary: '范围', expected: a.version }
  expect(() => explore(home, root, 'sample', launch)).toThrow(/未决问题/)
  explore(home, root, 'sample', {
    ...launch,
    unknowns: ['可用性'],
    privateQuestions: ['私有想法'],
    resolvedQuestions: ['旧问题'],
  })
  expect(card().summary.questions).toEqual(['可用性'])
  expect(JSON.stringify(s().project)).not.toContain('私有想法')
  expect(s().project.brief?.phase).toBe('产品定义')
})

it('locks only required inputs, blocks a superseded plan and previews rebinding without granting implementation', () => {
  const pre = setup({ rigor: 'strict' })
  expect(pre.preview.snapshot.checks).toEqual(['scenario', 'recovery', 'boundary'])
  expect(read().work.scope.mode).toBe('discuss')
  const old = status().bindings.plan
  put('readme.md', 'changed')
  expect(status().bindings.plan).toBe(old)
  decide('plan')
  next()
  expect(() => decide('implement')).toThrow()
  decide('implement', { authorization: '仅本地' })
  expect(status().canImplement).toBe(true)
  put('spec.md', 'new')
  expect(status().canImplement).toBe(false)
  expect(status().issues).toContain('plan.changed')
  edit({
    action: 'classify',
    path: 'plan.md',
    content: sha('a'),
    metadata: { lines: ['feature'], status: '已替代', purpose: '设计' },
  })
  expect(status().issues).toContain('plan.invalidBasis')
  expect(state(card().lines[0]!)).toBe('blocked')
  expect(() => decide('implement')).toThrow()
  put('other.md')
  const input = {
    action: 'revise',
    expected: read().token,
    plan: 'other.md',
    required: ['spec.md'],
    ...basis,
  }
  const preview = previewRevision(s(), 'feature', input)
  put('other.md', 'new')
  expect(() => act('revise', { ...input, binding: preview.binding })).toThrow(/预览/)
  act('revise', { ...input, binding: previewRevision(s(), 'feature', input).binding })
  expect(status().stage).toBe('plan')
  expect(status().canImplement).toBe(false)
  expect(read().work.workflow!.revisions?.[0]?.previous.plan).toBe('plan.md')
  decide('plan')
  next()
  expect(status().issues).toContain('implement.changed')
})
it('rejects approval when just the plan classification changes, without requiring a fresh Store', () => {
  setup()
  const store = s()
  const binding = status().bindings.plan
  edit({
    action: 'classify',
    path: 'plan.md',
    content: sha('a'),
    metadata: { lines: ['feature'], status: '归档', purpose: '设计' },
  })
  expect(() =>
    workflowUpdate(store, 'feature', {
      ...basis,
      kind: 'plan',
      action: 'decision',
      outcome: 'approve',
      binding,
      expected: read().token,
    }),
  ).toThrow(/批准/)
  expect(read().work.workflow!.history).toHaveLength(0)
})
it.each(['evidence', 'rework', 'scope'])(
  'routes a rejected acceptance to %s and requires fresh evidence',
  (remedy) => {
    toAccept()
    decide('accept', { outcome: 'reject', remedy })
    expect(status().stage).toBe(
      remedy === 'scope' ? 'plan' : remedy === 'rework' ? 'implement' : 'verify',
    )
    expect(status().canImplement).toBe(remedy === 'evidence')
    if (remedy === 'scope') {
      decide('plan')
      next()
    }
    if (remedy !== 'evidence') {
      decide('implement')
      next()
    }
    expect(() => next()).toThrow()
    evidence()
    next()
    decide('accept')
    next()
    expect(read().work.status).toBe('completed')
    expect(status().issues).toEqual([])
  },
)
it('keeps delivery history but flags stale evidence across workbench, CLI and summary', () => {
  toAccept()
  decide('accept')
  next()
  const m = { name: 'M1', status: '已完成', version: 'v1', lines: ['feature'], entry: 'result.md' }
  edit({ action: 'brief', brief: { milestones: [m] }, ...basis })
  put('result.md', 'v2')
  const l = card().lines[0]!
  expect(blocked(l)).toBe(true)
  expect(allowed(l)).toBe(false)
  expect(l.work.status).toBe('completed')
  expect(card().summary.text).toContain('已交付 · 需复核')
  const fingerprint = status().reviewFingerprint
  act('ack-change', { ...basis, fingerprint })
  expect(blocked(card().lines[0]!)).toBe(false)
  expect(status().issues).toContain('accept.changed')
  put('result.md', 'v3')
  expect(blocked(card().lines[0]!)).toBe(true)
  expect(() => act('ack-change', { ...basis, fingerprint })).toThrow(/变化/)
  expect(() =>
    edit({ action: 'brief', brief: { milestones: [{ ...m, name: 'M2' }] }, ...basis }),
  ).toThrow(/复核/)
})
it('rejects premature milestone completion and guards shared handoff anchors against changed inputs', () => {
  setup({ rigor: 'light' })
  expect(() =>
    edit({
      action: 'brief',
      brief: { milestones: [{ name: 'M1', status: '已完成', lines: ['feature'] }] },
      ...basis,
    }),
  ).toThrow()
  const cli = (input?: object) =>
    JSON.parse(
      execFileSync(
        process.execPath,
        [
          resolve('dist/cli.js'),
          'summary',
          '--root',
          root,
          '--json',
          ...(input ? ['--stdin'] : []),
        ],
        { encoding: 'utf8', input: input ? JSON.stringify(input) : undefined },
      ),
    )
  const before = cli()
  expect(before.work).toEqual(JSON.parse(JSON.stringify(card().summary.work)))
  const old = { action: 'anchor', expected: before.token, stamp: before.stamp }
  put('spec.md', 'v2')
  expect(() => anchorProject(s(), old)).toThrow(/核对/)
  const current = cli()
  cli({ ...old, stamp: current.stamp })
  expect(card().summary.changed).toEqual([])
  put('plan.md', 'changed')
  decide('plan')
  edit({ action: 'brief', brief: { focus: '当前重点' }, ...basis })
  const diff = cli().changed.join(' ')
  expect(diff).toContain('文件变化 · plan.md')
  expect(diff).toContain('feature · r')
  expect(diff).toContain('当前重点')
})
it('carries imported work into a separately authorized Change, closes its source and retains adoption gaps', () => {
  const migration = {
    name: '待接管',
    source: '样本',
    refs: ['plan.md'],
    gaps: ['需确认'],
    work: [{ id: 'old', goal: '旧目标', next: '讨论', source: '历史' }],
  }
  const draft = adopt(root, migration)
  if (!('confirmation' in draft)) throw Error()
  adopt(root, { ...migration, confirm: draft.confirmation })
  edit({
    action: 'checklist',
    items: [{ area: '发布', source: '旧资料', status: '有冲突', note: '核对旧方式' }],
    ...basis,
  })
  const opts = {
    from: 'old',
    source: '试验',
    goal: '续接',
    impact: '兼容',
    plan: 'plan.md',
    artifact: 'result.md',
    next: '验收',
  }
  const pre = startWork(home, root, 'feature', 'change', opts)
  if (!('confirmation' in pre)) throw Error()
  startWork(home, root, 'feature', 'change', { ...opts, confirm: pre.confirmation })
  expect(read().work.predecessor?.id).toBe('old')
  expect(read().work.scope.mode).toBe('discuss')
  workflowUpdate(s(), 'old', {
    ...basis,
    expected: s().get('old').token,
    action: 'close',
    successor: 'feature',
  })
  expect(s().get('old').work.status).toBe('closed')
  expect(() => update(s(), 'old', { action: 'resume', expected: s().get('old').token })).toThrow()
  put('plan.md', 'change')
  expect(card().summary.attention.join(' ')).toMatch(/接管依据变化/)
})
it('starts a clean demo with one legitimate completed delivery and one stale in-progress example', () => {
  const dir = makeDemo()
  try {
    const ps = new Workspace(dir).snapshot().projects
    const l = ps[0]!.lines.find((x) => x.work.status === 'completed')!
    expect(l.gates?.issues).toEqual([])
    expect(state(l)).toBe('completed')
    expect(ps[1]!.lines.find((x) => x.work.id === 'csv-export')!.gates?.issues).toContain(
      'check.regression.stale',
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

it('requires an explicit decision before reversing a request for evidence on the original artifact', () => {
  toAccept()
  const original = status().bindings.accept
  decide('accept', { outcome: 'reject', remedy: 'evidence' })
  expect(status().canReconsider).toBe(true)
  expect(() => decide('accept')).toThrow()
  put('result.md', 'b')
  expect(status().canReconsider).toBe(false)
  put('result.md', 'a')
  decide('accept', { binding: original, reconsider: true })
  expect(read().work.workflow?.history.at(-1)?.reconsider).toBe(true)
  expect(read().work.evidence).toHaveLength(1)
  next()
  expect(status().issues).toEqual([])
})

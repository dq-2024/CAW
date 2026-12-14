import { it, expect, beforeEach, afterEach } from 'vitest'
import { execFileSync } from 'node:child_process'
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { create, update } from '../src/core.js'
import { editProject, readProject } from '../src/project.js'
import { init, sha, Store } from '../src/store.js'
import { Workspace } from '../src/workspace.js'
import { server } from '../src/server.js'
import { templates } from '../src/templates.js'

let root: string, home: string, space: Workspace, key: string
const store = () => new Store(root)
const read = () => readProject(store())
const save = (data: object) => editProject(store(), { expected: read().token, ...data })
const cli = (input?: object) =>
  JSON.parse(
    execFileSync(
      process.execPath,
      [resolve('dist/cli.js'), 'project', '--root', root, '--json', ...(input ? ['--stdin'] : [])],
      { input: input ? JSON.stringify(input) : undefined, encoding: 'utf8' },
    ),
  )
const basis = { source: '用户评审', reason: '先验证本地场景' }
const decision = {
  ...basis,
  action: 'event',
  type: '决策',
  title: '仅本地',
  ref: 'legacy/notes.md',
}
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'caw-project-'))
  root = join(home, 'project')
  mkdirSync(join(root, 'legacy'), { recursive: true })
  writeFileSync(join(root, 'legacy/notes.md'), '旧规格')
  init(root, 'A')
  space = new Workspace(home)
  key = space.manage({ action: 'register', root, version: space.read().version }).projects[0]!.key
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

it('shares metadata across CLI and workspace, retaining omitted fields and independent line grants', () => {
  const line = create(store(), { id: 'build', goal: '设计', next: '讨论' }, 'test')
  const old = cli()
  expect(old.project.brief).toBeUndefined()
  expect(old.events).toEqual([])
  const { token } = cli({
    ...basis,
    expected: old.token,
    action: 'brief',
    brief: {
      phase: '产品定义',
      goal: '验证想法',
      milestones: [{ name: 'M1', status: '进行中', ref: 'legacy/notes.md' }],
    },
  })
  const { version, projects } = space.snapshot()
  expect(projects[0]?.metadata?.token).toBe(token)
  const input = {
    branch: null,
    head: null,
    version,
    change: { ...basis, action: 'brief', expected: token, brief: { phase: '原型验证' } },
  }
  space.edit(key, input)
  expect(() => space.edit(key, input)).toThrow(/已变化/)
  expect(() => space.edit(key, { ...input, branch: 'another' })).toThrow(/分支/)
  expect(() => space.edit(key, { ...input, version: 'older' })).toThrow(/副本/)
  expect(cli().project.brief).toMatchObject({ goal: '验证想法', phase: '原型验证' })
  expect(read().events.at(-1)).toMatchObject({
    ...basis,
    type: '阶段',
    title: '阶段 · 产品定义 → 原型验证',
  })
  expect(store().get('build')).toEqual(line)
  expect(() => save({ ...basis, action: 'brief', brief: { authorization: 'approve' } })).toThrow()
  expect(() => save({ ...basis, action: 'brief', brief: { phase: '原型验证' } })).toThrow(/无变化/)
})

it('links decisions to current references and only allows replacing active project decisions once', () => {
  const current = save(decision)
  const supersedes = current.project.events![0]!.id
  expect(read().events[0]?.reference).toBe('current')
  writeFileSync(join(root, decision.ref), '新版')
  save({ ...decision, title: '调整范围', supersedes })
  expect(read().events.map((e) => e.reference)).toEqual(['changed', 'current'])
  expect(() => save({ ...decision, supersedes })).toThrow(/替代/)
  expect(() => save({ ...decision, supersedes: read().events[1]!.id, type: '交付' })).toThrow(
    /替代/,
  )
  renameSync(join(root, decision.ref), join(root, 'legacy/moved.md'))
  expect(read().events.every((e) => e.reference === 'missing')).toBe(true)
  expect(space.docs(key).warnings).toContain(decision.ref)
  expect(() => save(decision)).toThrow(/不存在/)
})

it('keeps legacy paths, marks inferred or changed docs pending and rejects stale classifications', () => {
  writeFileSync(join(root, 'requirements.md'), '未标注')
  expect(space.docs(key).files[0]).toMatchObject({
    purpose: '产品需求',
    classification: '推测',
    status: '待确认',
  })
  const path = decision.ref
  const change = {
    action: 'classify',
    path,
    content: sha('旧规格'),
    metadata: { lines: [], purpose: '产品需求', status: '当前有效', version: 'v1' },
  }
  expect(() => save({ ...change, metadata: { ...change.metadata, lines: ['absent'] } })).toThrow(
    /工作线/,
  )
  expect(() => save({ ...change, metadata: { ...change.metadata, milestone: 'M1' } })).toThrow(
    /里程碑/,
  )
  save(change)
  const doc = () => space.docs(key).files.find((f) => f.path === path)
  expect(doc()).toMatchObject({ ...change.metadata, body: '旧规格', digest: change.content })
  writeFileSync(join(root, path), 'v2')
  expect(doc()).toMatchObject({ status: '待确认', classification: '原文已变化' })
  expect(() => save(change)).toThrow(/文档已变更/)
  expect(readFileSync(join(root, path), 'utf8')).toBe('v2')
})

it('refuses unsafe references, unreadable paths and untrusted web writes', async () => {
  symlinkSync(join(root, decision.ref), join(root, 'alias.md'))
  for (const ref of [
    '../notes.md',
    '.caw/private.md',
    '/tmp/source.md',
    'a.txt',
    'alias.md',
    'a/.local/note.md',
  ])
    expect(() => save({ ...decision, ref })).toThrow()
  const app = server(space)
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/api/projects/' + key + '/metadata',
      payload: { change: decision },
      headers: { host: '127.0.0.1:4173', origin: 'http://127.0.0.1:4173' },
    })
    expect(res.statusCode).toBe(403)
    expect(read().events).toEqual([])
  } finally {
    await app.close()
  }
})

it('records only new transitions for legacy work, never reconstructing old dates', () => {
  const { work } = create(store(), { id: 'a', goal: 'A', next: 'B' }, 'test')
  delete work.transitions
  writeFileSync(join(root, '.caw/work/a.json'), JSON.stringify(work))
  const old = store().get('a')
  expect(old.work.transitions).toBeUndefined()
  const pause = update(store(), 'a', { expected: old.token, action: 'pause' })
  const result = update(store(), 'a', {
    expected: pause.token,
    action: 'priority',
    priority: 'high',
  })
  expect(result.work.transitions).toHaveLength(1)
  expect(result.work.transitions![0]).toMatchObject({ revision: 2, status: 'paused' })
  expect(read().project.brief).toBeUndefined()
})

it('keeps template node explanations aligned with the executable defaults', () => {
  for (const t of Object.values(templates)) {
    expect(t.steps).toEqual(t.nodes.map((n) => n.name))
    for (const n of t.nodes) expect(Object.values(n).every((v) => v.length > 0)).toBe(true)
    if ('checks' in t) expect(t.nodes[2]!.input).toContain(t.checks[0]!)
  }
})

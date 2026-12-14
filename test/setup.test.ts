import { beforeEach, afterEach, it, expect } from 'vitest'
import {
  mkdtempSync,
  rmSync,
  writeFileSync,
  readFileSync,
  mkdirSync,
  existsSync,
  symlinkSync,
  realpathSync,
  unlinkSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { setup, doctor } from '../src/setup.js'
import { discover, init, Store } from '../src/store.js'
import { Workspace } from '../src/workspace.js'
import { server } from '../src/server.js'
let base: string, home: string, root: string
beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'caw-onboarding-')))
  home = join(base, 'personal')
  root = join(base, '项目 1')
  mkdirSync(root)
})
afterEach(() => rmSync(base, { recursive: true, force: true }))
const path = (file: string) => join(root, file)
const put = (f: string, body = 'sample') => writeFileSync(path(f), body)
it('previews without writes, creates one discuss line and resumes without duplicate entries', () => {
  const input = { root, goal: '先核实产品方向' }
  const initial = setup(home, input)
  expect(initial.preview.kind).toBe('new')
  expect(existsSync(home)).toBe(false)
  expect(existsSync(path('.caw'))).toBe(false)
  const first = setup(home, { ...input, confirm: initial.confirmation }, true)
  const store = new Store(root)
  expect(store.project.brief?.goal).toBe(input.goal)
  expect(store.get('start').work.scope.mode).toBe('discuss')
  expect(readFileSync(path('CLAUDE.md'), 'utf8')).toBe('@AGENTS.md\n')
  const second = setup(home, input, true)
  expect(second.preview.changes).toEqual([])
  expect(second.entry).toEqual(first.entry)
  expect(new Workspace(home).read().projects).toHaveLength(1)
  expect(() => setup(home, { root, goal: '其他目标' }, true)).toThrow(/目标/)
})
it('binds the adoption preview and preserves existing instructions', () => {
  put('README.md')
  put('CLAUDE.md', 'custom')
  const old = setup(home, { root }, true)
  expect(old.needsConfirmation).toBe(true)
  expect(old.preview.warnings.length).toBeGreaterThan(0)
  expect(existsSync(path('.caw'))).toBe(false)
  put('README.md', 'changed')
  expect(() => setup(home, { root, confirm: old.confirmation }, true)).toThrow(/变化/)
  const preview = setup(home, { root })
  const result = setup(home, { root, confirm: preview.confirmation }, true)
  expect(result.entry?.name).toBe('项目 1')
  expect(new Store(root).project.adoption?.state).toBe('partial')
  expect(readFileSync(path('CLAUDE.md'), 'utf8')).toBe('custom')
  expect(existsSync(path('AGENTS.md'))).toBe(false)
})
it('treats an unrecognized source tree as an old project with gaps, never as a blank repo', () => {
  mkdirSync(path('src'))
  put('src/code.ts')
  const plan = setup(home, { root })
  expect(plan.preview.kind).toBe('adopt')
  setup(home, { root, confirm: plan.confirmation }, true)
  expect(new Store(root).project.adoption?.gaps.length).toBeGreaterThan(0)
})
it('resolves subfolders but respects nested git boundaries and partial records', () => {
  setup(home, { root }, true)
  mkdirSync(path('src'))
  expect(discover(path('src'), home)).toBe(root)
  const result = JSON.parse(
    execFileSync(process.execPath, [resolve('dist/cli.js'), 'summary', '--json'], {
      cwd: path('src'),
      env: { ...process.env, CAW_HOME: home },
      encoding: 'utf8',
    }),
  )
  expect(result.projectId).toBe(new Store(root).project.id)
  mkdirSync(path('src/.git'))
  expect(discover(path('src'), home)).toBe(path('src'))
  mkdirSync(path('src/.caw'))
  expect(() => setup(home, { root: path('src') }, true)).toThrow()
})
it('refuses a symlinked management folder and the personal workspace', () => {
  mkdirSync(home)
  symlinkSync(home, path('.caw'))
  expect(() => setup(home, { root }, true)).toThrow()
  expect(() => setup(home, { root: home }, true)).toThrow()
  expect(existsSync(join(home, 'project.json'))).toBe(false)
})
it('recovers after an interrupted registration, preserves edits and does not unarchive', () => {
  const space = new Workspace(home)
  writeFileSync(join(home, 'workspace.json.lock'), 'busy')
  expect(() => setup(home, { root }, true)).toThrow(/锁定/)
  const id = new Store(root).project.id
  unlinkSync(join(home, 'workspace.json.lock'))
  const entry = setup(home, { root }, true).entry!
  expect(entry.projectId).toBe(id)
  put('AGENTS.md', 'custom')
  doctor(home, root, true)
  expect(readFileSync(path('AGENTS.md'), 'utf8')).toBe('custom')
  space.manage({ action: 'archive', key: entry.key, version: space.read().version, archived: true })
  expect(() => setup(home, { root }, true)).toThrow(/归档/)
  expect(space.read().projects[0]?.archived).toBe(true)
})
it('keeps doctor read-only by default and fixes missing records only on request', () => {
  init(root, 'existing')
  doctor(home, root)
  expect(existsSync(home)).toBe(false)
  expect(existsSync(path('AGENTS.md'))).toBe(false)
  doctor(home, root, true)
  expect(new Workspace(home).read().projects).toHaveLength(1)
  expect(existsSync(path('AGENTS.md'))).toBe(true)
})
it('protects onboarding from cross-origin writes and rejects personal setup in demo mode', async () => {
  for (const demo of [true, false]) {
    const app = server(new Workspace(home), demo)
    try {
      const host = '127.0.0.1:4173'
      const html = await app.inject({ url: '/', headers: { host } })
      const headers = {
        host,
        origin: 'http://' + host,
        'x-caw-token': /name="caw-session" content="(\w+)"/.exec(html.body)![1]!,
      }
      const req = { method: 'POST' as const, url: '/api/setup', headers, payload: { root } }
      expect(
        (await app.inject({ ...req, headers: { ...headers, origin: 'https://foreign.invalid' } }))
          .statusCode,
      ).toBe(403)
      const res = await app.inject(req)
      expect(res.statusCode).toBe(demo ? 403 : 200)
      expect(existsSync(path('.caw'))).toBe(false)
      if (!demo)
        expect(
          (await app.inject({ ...req, payload: { root, confirm: res.json().confirmation } })).json()
            .entry.root,
        ).toBe(root)
    } finally {
      await app.close()
    }
  }
})

it('registers legacy CLI init, adoption and promotion paths in the chosen workspace', () => {
  const cli = (dir: string, args: string[], body?: object) =>
    JSON.parse(
      execFileSync(
        process.execPath,
        [
          resolve('dist/cli.js'),
          '--workspace',
          home,
          ...args,
          '--json',
          ...(body ? ['--stdin'] : []),
        ],
        {
          cwd: dir,
          env: { ...process.env, HOME: base },
          encoding: 'utf8',
          input: body ? JSON.stringify(body) : undefined,
        },
      ),
    )
  cli(root, ['init', '新项目'])
  expect(existsSync(path('CLAUDE.md'))).toBe(true)
  const old = join(base, 'old'),
    newDir = join(base, 'new')
  mkdirSync(old)
  mkdirSync(newDir)
  writeFileSync(join(old, 'README.md'), '# Existing')
  const info = { name: '旧项目', source: 'fixture', refs: ['README.md'], gaps: [], work: [] }
  const draft = cli(old, ['adopt'], info)
  expect(new Workspace(home).read().projects).toHaveLength(1)
  cli(old, ['adopt'], { ...info, confirm: draft.confirmation })
  const idea = cli(newDir, ['idea', 'test'], {
    title: '创意',
    source: '测试',
    reason: '记录',
    action: 'capture',
  })
  cli(newDir, ['idea', 'test'], {
    action: 'promote',
    source: '测试',
    reason: '确认',
    summary: '试验',
    expected: idea.version,
  })
  expect(existsSync(join(newDir, 'AGENTS.md'))).toBe(true)
  expect(new Workspace(home).read().projects.map((p) => p.name)).toEqual([
    '新项目',
    '旧项目',
    '创意',
  ])
})

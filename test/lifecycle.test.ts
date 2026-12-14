import { afterEach, beforeEach, it, expect } from 'vitest'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  rmSync,
  symlinkSync,
  renameSync,
} from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { catalog, collect, explore, startWork } from '../src/lifecycle.js'
import { adopt, adoptionUpdate } from '../src/adopt.js'
import { Store, init } from '../src/store.js'
import { Workspace } from '../src/workspace.js'
import { guides } from '../src/guides.js'
import { context } from '../src/core.js'

let base: string, root: string, home: string
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'caw-life-'))
  home = join(base, 'home')
  root = join(base, 'project')
  mkdirSync(root)
  writeFileSync(join(root, 'plan.md'), 'sample')
})
afterEach(() => rmSync(base, { recursive: true, force: true }))
const source = 'sample'
const reason = 'fixture'
const idea = (action: string, other = {}) =>
  explore(home, root, 'first', { action, reason, source, ...other })
const preview = {
  name: 'Existing',
  source,
  refs: ['plan.md'],
  gaps: ['旧计划未核对'],
  work: [{ id: 'imported', source, goal: '未完成', next: '梳理' }],
}
const options = {
  source,
  goal: 'build',
  next: 'review',
  authorization: 'private approval',
  plan: 'plan.md',
  artifact: 'out.txt',
}
it('only removes unchanged managed instructions, retaining local edits and original files', () => {
  init(root, 'demo')
  const original = join(root, 'AGENTS.md')
  writeFileSync(original, 'Keep this')
  const preview = guides(root, { action: 'install' })
  expect(preview.preserved).toContain('AGENTS.md')
  guides(root, { action: 'install', confirm: preview.confirmation })
  const claude = join(root, 'CLAUDE.md')
  expect(readFileSync(claude, 'utf8')).toBe('@AGENTS.md\n')
  const old = guides(root, { action: 'uninstall' })
  writeFileSync(claude, '@AGENTS.md\nUser edits')
  expect(() => guides(root, { action: 'uninstall', confirm: old.confirmation })).toThrow(/变化/)
  const remove = guides(root, { action: 'uninstall' })
  guides(root, { action: 'uninstall', confirm: remove.confirmation })
  expect(readFileSync(original, 'utf8')).toBe('Keep this')
  expect(readFileSync(claude, 'utf8')).toContain('User edits')
  expect(existsSync(join(root, '.agents/skills/caw-handoff/SKILL.md'))).toBe(false)
})
it('keeps a private exploration history with optimistic version checks and no inherited grants', () => {
  const first = idea('capture', { title: '探索', evidence: ['private example'] })
  expect(existsSync(join(root, '.caw'))).toBe(false)
  const hold = idea('pause', { expected: first.version })
  expect(() => idea('restart', { expected: first.version })).toThrow(/变化/)
  expect(() => idea('promote', { expected: hold.version, summary: 'new' })).toThrow(/状态/)
  const again = idea('restart', { expected: hold.version })
  const dropped = idea('drop', { expected: again.version })
  const resumed = idea('restart', { expected: dropped.version })
  const launched = idea('promote', {
    expected: resumed.version,
    summary: 'new',
    unknowns: ['cost'],
  })
  const store = new Store(root)
  expect(store.project.id).toBe(launched.item.projectId)
  expect(store.project.origin?.unknowns).toEqual(['cost'])
  expect(JSON.stringify(store.project)).not.toContain('private example')
  expect(store.keys()).toHaveLength(0)
  expect(new Workspace(home).read().projects[0]?.projectId).toBe(store.project.id)
  expect(catalog(home, 'ideas')).toHaveLength(1)
})
it('recovers a project link after interruption between promotion and registration', () => {
  const first = idea('capture', { title: 'new' })
  const args = { expected: first.version, summary: 'scope' }
  const w = new Workspace(home)
  writeFileSync(join(home, 'workspace.json.lock'), 'busy')
  expect(() => idea('promote', args)).toThrow(/锁定/)
  const original = new Store(root).project
  rmSync(join(home, 'workspace.json.lock'))
  expect(idea('promote', args).item.projectId).toBe(original.id)
  expect(w.read().projects).toHaveLength(1)
})
it('previews instruction conflicts, checks file changes and supports safe retry and rollback', () => {
  writeFileSync(join(root, 'CLAUDE.md'), 'retain')
  const dry = adopt(root, preview)
  expect(dry).toHaveProperty('preview.scan.conflicts.0')
  expect(existsSync(join(root, '.caw'))).toBe(false)
  if (!('confirmation' in dry)) throw Error()
  expect(() => adopt(root, { ...preview, confirm: dry.confirmation })).toThrow(/冲突/)
  const cmd = { ...preview, resolution: 'preserve' }
  const old = adopt(root, cmd)
  if (!('confirmation' in old)) throw Error()
  writeFileSync(join(root, 'plan.md'), 'changed')
  expect(() => adopt(root, { ...cmd, confirm: old.confirmation })).toThrow(/变化/)
  const valid = adopt(root, cmd)
  if (!('confirmation' in valid)) throw Error()
  const data = { ...cmd, confirm: valid.confirmation }
  expect(adopt(root, data)).toHaveProperty('reused', false)
  expect(adopt(root, data)).toHaveProperty('reused', true)
  const s = new Store(root)
  expect(s.get('imported').work.scope.mode).toBe('discuss')
  const verify = {
    action: 'verify',
    line: 'imported',
    expected: s.get('imported').token,
    evidence: 'report',
    independent: true,
  }
  expect(() => adoptionUpdate(root, verify)).toThrow(/缺口/)
  expect(() => adoptionUpdate(root, { ...verify, resolved: 'done' })).toThrow(/Change/)
  const restoring = adoptionUpdate(root, { action: 'restore' })
  if (!('confirmation' in restoring)) throw Error()
  adoptionUpdate(root, { action: 'restore', confirm: restoring.confirmation })
  expect(existsSync(join(root, '.caw'))).toBe(false)
  expect(readFileSync(join(root, 'CLAUDE.md'), 'utf8')).toBe('retain')
  renameSync(join(root, restoring.destination!), join(root, '.caw'))
  expect(new Store(root).project.id).toBe(s.project.id)
})
it('prevents symlink imports and overwrites of independently managed projects', () => {
  symlinkSync(join(root, 'plan.md'), join(root, 'redirect'))
  expect(() => adopt(root, { ...preview, refs: ['redirect'] })).toThrow(/符号链接/)
  init(root, 'existing')
  expect(() => adopt(root, preview)).toThrow(/覆盖/)
})
it('keeps checks and a confirmed principle but drops private data and grants', () => {
  init(root, 'first')
  const input = { ...options, checks: ['local-test'] }
  const build = (confirm?: string) => startWork(home, root, 'new', 'build', { ...input, confirm })
  const draft = build()
  if (!('confirmation' in draft)) throw Error()
  expect(draft.preview.omitted).toEqual(['scenario'])
  build(draft.confirmation)
  const item = { work: 'new', skill: 'my-method', principle: '保持依赖最少' }
  const save = (opts = {}) => collect(home, root, 'lean', { ...item, ...opts })
  const pre = save()
  if (!('confirmation' in pre)) throw Error()
  expect(catalog(home, 'library')).toHaveLength(0)
  expect(() => save({ principle: '/Users/person/data' })).toThrow()
  expect(() => save({ principle: 'changed', confirm: pre.confirmation })).toThrow(/变化/)
  expect(() => save({ authorization: 'yes' })).toThrow()
  save({ confirm: pre.confirmation })
  const assets = catalog(home, 'library')
  expect(JSON.stringify(assets)).not.toContain('private approval')
  const target = join(base, 'other')
  mkdirSync(target)
  init(target, 'other')
  writeFileSync(join(target, 'plan.md'), 'different')
  const change = {
    ...options,
    asset: 'lean',
    assetVersion: assets[0]!.version,
    authorization: 'new scope',
    impact: 'review',
  }
  const next = startWork(home, target, 'next', 'change', change)
  if (!('confirmation' in next)) throw Error()
  startWork(home, target, 'next', 'change', { ...change, confirm: next.confirmation })
  const ctx = context(new Store(target), 'next')
  expect(ctx.work.workflow!.snapshot.checks).toEqual(['local-test'])
  expect(ctx.work.workflow!.history).toHaveLength(0)
  expect(ctx.work.scope.authorization).toBe('new scope')
  expect(ctx.gates?.canImplement).toBe(false)
  expect(ctx.work.reuse?.principle).toBe(item.principle)
  const path = join(home, 'library/lean.json')
  writeFileSync(path, readFileSync(path, 'utf8').replace('保持依赖最少', '新原则'))
  expect(() => startWork(home, target, 'more', 'change', change)).toThrow(/版本|核对/)
  writeFileSync(path, '{}')
  expect(() => catalog(home, 'library')).toThrow(/校验/)
})

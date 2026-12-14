import { afterEach, beforeEach, it, expect, vi } from 'vitest'
import { join } from 'node:path'
import { mkdtempSync, writeFileSync, rmSync, unlinkSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { create, context, update } from '../src/core.js'
import { init, Store } from '../src/store.js'
import { workflowUpdate } from '../src/workflow.js'
import { envelope, attachReceipt, registration } from '../src/release.js'
import { initRegistry, Registry } from '../src/registry.js'

let root: string
let store: Store
let registry: Registry
let pub: string
const put = (name: string, value: string) => writeFileSync(join(store.root, name), value)
const info = () => context(store, 'a')
const token = () => store.get('a').token
const template = {
  name: 'demo',
  version: 1,
  plan: 'plan.md',
  artifact: 'build.txt',
  checks: ['test', 'optional'],
  delivery: 'simulation',
}
const apply = (action: string, opts = {}) =>
  workflowUpdate(store, 'a', { action, expected: token(), ...opts })
const decide = (kind: 'plan' | 'implement' | 'accept', outcome = 'approve', expires?: string) =>
  apply('decision', {
    kind,
    outcome,
    expires,
    reason: '测试选择',
    source: 'fixture',
    binding: info().gates!.bindings[kind],
  })
const next = () => apply('advance')
const report = (result = 'passed', inputs = ['build.txt', 'test.txt']) =>
  update(store, 'a', {
    action: 'checkpoint',
    expected: token(),
    agent: 'fixture',
    progress: 'ok',
    next: 'check',
    evidence: [{ check: 'test', summary: 'fixture', result, inputs }],
  })
function configure(delivery = 'simulation', mode = 'implement') {
  create(
    store,
    { id: 'a', goal: 'demo', next: 'confirm', mode, authorization: 'local only' },
    'fixture',
  )
  return apply('configure', { template: { ...template, delivery }, checks: ['test'] })
}
function start(delivery = 'simulation') {
  configure(delivery)
  decide('plan')
  next()
  decide('implement')
  next()
}
function release() {
  start()
  report()
  next()
  decide('accept')
  next()
  apply('request-release')
  return envelope(store, 'a')
}
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'caw-m2-'))
  init(root, 'fixture')
  store = new Store(root)
  pub = initRegistry(join(root, 'private'))
  registry = new Registry(join(root, 'private'))
  put('plan.md', '范围 A')
  put('build.txt', 'artifact')
  put('test.txt', 'suite')
})
afterEach(() => {
  vi.useRealTimers()
  rmSync(root, { recursive: true, force: true })
})

it('freezes a trimmed template, guards the sequence, and supports local delivery', () => {
  const result = configure('local')
  expect(result.work.workflow!.snapshot.checks).toEqual(['test'])
  expect(() => apply('configure', { template })).toThrow(/快照/)
  expect(() => decide('implement')).toThrow(/批准/)
  expect(() => next()).toThrow(/阻塞/)
  decide('plan', 'reject')
  expect(info().gates!.issues).toContain('plan.reject')
  expect(() => decide('plan')).toThrow(/改判/)
  apply('decision', {
    kind: 'plan',
    outcome: 'approve',
    source: 'fixture',
    reason: '明确改判',
    binding: info().gates!.bindings.plan,
    reconsider: true,
  })
  next()
  expect(info().gates!.issues).toContain('implement.missing')
  decide('implement')
  next()
  expect(info().gates!.issues).toContain('check.test.missing')
  expect(() => next()).toThrow(/阻塞/)
  report()
  next()
  expect(() => next()).toThrow(/阻塞/)
  decide('accept')
  const end = next().work.workflow!
  expect(end.stage).toBe('done')
  expect(end.history.map((d) => d.outcome)).toEqual(['reject', 'approve', 'approve', 'approve'])
  expect(() => apply('request-release')).toThrow(/结束/)
  expect(() => report()).toThrow(/结束/)
})
it('does not upgrade discuss scope and cannot trim all checks', () => {
  create(store, { id: 'a', goal: 'demo', next: 'plan' }, 'fixture')
  expect(() => apply('configure', { template, checks: [] })).toThrow()
  expect(() => apply('configure', { template, checks: ['invented'] })).toThrow()
  apply('configure', { template })
  decide('plan')
  next()
  expect(() => decide('implement')).toThrow(/批准/)
  expect(info().gates!.issues).toContain('implement.outOfScope')
})
it('invalidates earlier choices on a scope change and keeps their history', () => {
  start()
  report()
  put('plan.md', '范围 A+B')
  expect(info().gates!.issues).toEqual(
    expect.arrayContaining(['plan.changed', 'check.test.scopeChanged']),
  )
  expect(() => next()).toThrow(/阻塞/)
  decide('plan', 'revoke')
  expect(info().gates!.stage).toBe('plan')
  decide('plan')
  next()
  expect(info().gates!.issues).toContain('implement.changed')
  expect(info().work.workflow!.history).toHaveLength(4)
})
it('refuses a stale review even if only the plan file changed', () => {
  configure()
  const { token: expected, gates } = info()
  put('plan.md', 'expanded')
  expect(() =>
    workflowUpdate(store, 'a', {
      action: 'decision',
      kind: 'plan',
      expected,
      binding: gates!.bindings.plan,
      source: 'fixture',
      reason: 'review',
      outcome: 'approve',
    }),
  ).toThrow(/摘要/)
  expect(token()).toBe(expected)
})
it('goes from configuration to a verified receipt through both CLI entrypoints', () => {
  const dir = join(root, 'executor')
  const path = join(root, 'pub.pem')
  const sim = (cmd: string, input?: unknown, arg?: string) =>
    execFileSync(process.execPath, ['dist/simulator.js', dir, cmd, ...(arg ? [arg] : [])], {
      input: JSON.stringify(input),
      encoding: 'utf8',
    })
  writeFileSync(path, sim('init'))
  const caw = (args: string[], input?: unknown) =>
    JSON.parse(
      execFileSync(process.execPath, ['dist/cli.js', '--root', root, ...args], {
        input: JSON.stringify(input),
        encoding: 'utf8',
        env: { ...process.env, CAW_TEST_PUBLIC_KEY: path },
      }),
    )
  caw([
    'create',
    'a',
    '--goal',
    'sample',
    '--next',
    'confirm',
    '--mode',
    'implement',
    '--authorization',
    'local',
  ])
  caw(['configure', 'a', '--stdin'], { expected: token(), template, checks: ['test'] })
  for (const kind of ['plan', 'implement', 'verify', 'accept']) {
    const ctx = caw(['context', 'a', '--json'])
    if (kind === 'verify')
      caw(['checkpoint', 'a', '--stdin'], {
        expected: ctx.token,
        agent: 'fixture',
        progress: 'ok',
        next: 'test',
        evidence: [{ summary: 'ok', check: 'test', inputs: ['build.txt'], result: 'passed' }],
      })
    else
      caw(['decision', 'a', '--stdin'], {
        expected: ctx.token,
        kind,
        source: 'fixture',
        reason: 'verify',
        outcome: 'approve',
        binding: ctx.gates.bindings[kind],
      })
    caw(['advance', 'a', '--expected', token()])
  }
  caw(['request-release', 'a', '--expected', token()])
  const packet = caw(['release-envelope', 'a'])
  const review = JSON.parse(sim('review', packet.request))
  sim('approve', packet.request, review.confirmation)
  const receipt = JSON.parse(sim('execute', packet))
  const result = caw(['attach-receipt', 'a', '--expected', token(), '--stdin'], receipt)
  expect(result.work.status).toBe('completed')
  expect(result.work.workflow.receipt.registration).toBe(review.confirmation)
}, 15000)
it('blocks expired decisions and respects pause without losing the report', () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  configure()
  const now = Date.now()
  expect(() => decide('plan', 'approve', new Date(now - 1).toISOString())).toThrow(/有效期/)
  decide('plan', 'approve', new Date(now + 1000).toISOString())
  update(store, 'a', { action: 'pause', expected: token() })
  expect(() => next()).toThrow(/阻塞/)
  update(store, 'a', { action: 'resume', expected: token() })
  vi.setSystemTime(now + 1000)
  expect(info().gates!.issues).toContain('plan.expired')
})
it('requires the latest check to cover the artifact and current inputs', () => {
  start()
  report('passed', ['test.txt'])
  expect(info().gates!.issues).toContain('check.test.artifactNotTested')
  report()
  report('failed')
  expect(info().gates!.issues).toContain('check.test.failed')
  report()
  next()
  decide('accept')
  put('test.txt', 'changed')
  expect(info().gates!.issues).toContain('check.test.stale')
  expect(() => next()).toThrow(/阻塞/)
  unlinkSync(join(root, 'build.txt'))
  expect(info().gates!.issues).toContain('artifact.missingFile')
})
it('does not let an ordinary decision or a forged signature publish', () => {
  const p = release()
  expect(() => next()).toThrow(/回执/)
  expect(() => registry.execute(p)).toThrow(/没有批准/)
  expect(() => registry.approve(p.request, 'bad')).toThrow(/不匹配/)
  expect(() =>
    attachReceipt(
      store,
      'a',
      token(),
      { request: p.request, at: new Date().toISOString(), signature: 'AAAA' },
      pub,
    ),
  ).toThrow(/签名/)
  const w = info().work
  w.workflow!.receipt = {
    requestId: p.request.requestId,
    artifact: p.request.artifact,
    at: new Date().toISOString(),
    registration: registration(p.request),
  }
  put('.caw/work/a.json', JSON.stringify(w))
  expect(() => registry.execute(envelope(store, 'a'))).toThrow(/没有批准/)
})
it('binds approval to the exact operation, workline, project, bytes and expiry', () => {
  const p = release()
  registry.approve(p.request, registration(p.request))
  for (const delta of [
    { action: 'deploy' },
    { target: 'other' },
    { projectId: crypto.randomUUID() },
    { workId: 'b' },
    { binding: '0'.repeat(64) },
    { expires: new Date().toISOString() },
  ]) {
    expect(() => registry.execute({ ...p, request: { ...p.request, ...delta } })).toThrow()
  }
  put('build.txt', 'different')
  expect(() => envelope(store, 'a')).toThrow(/核对/)
  expect(() =>
    registry.execute({ ...p, content: Buffer.from('changed').toString('base64') }),
  ).toThrow(/不符/)
  expect(registry.lookup(p.request.requestId).receipt).toBeUndefined()
})
it('rejects revoked requests permanently and never overwrites approval', () => {
  const p = release()
  registry.approve(p.request, registration(p.request))
  registry.revoke(p.request.requestId)
  expect(() => registry.execute(p)).toThrow(/撤销/)
  expect(() => registry.approve(p.request, registration(p.request))).toThrow(/覆盖/)
  expect(registry.lookup(p.request.requestId).receipt).toBeUndefined()
})
it('enforces expiry on the executor clock', () => {
  const p = release()
  registry.approve(p.request, registration(p.request))
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(Date.parse(p.request.expires))
  expect(() => registry.execute(p)).toThrow(/过期/)
  expect(registry.lookup(p.request.requestId).receipt).toBeUndefined()
})
it('recovers a lost response by id and consumes approval exactly once', () => {
  const p = release()
  registry.approve(p.request, registration(p.request))
  const receipt = registry.execute(p)
  const file = join(root, 'private', p.request.requestId + '.json')
  const inode = statSync(file).ino
  const restarted = new Registry(join(root, 'private'))
  expect(restarted.lookup(p.request.requestId).receipt).toEqual(receipt)
  expect(restarted.execute(p)).toEqual(receipt)
  expect(statSync(file).ino).toEqual(inode)
  expect(() => restarted.revoke(p.request.requestId)).toThrow(/已完成/)
  expect(() =>
    attachReceipt(store, 'a', token(), receipt, initRegistry(join(root, 'other'))),
  ).toThrow(/签名/)
  const end = attachReceipt(store, 'a', token(), receipt, pub)
  expect(end.work.workflow!.stage).toBe('done')
  expect(end.work.workflow!.receipt?.registration).toBe(registration(p.request))
})
it('restricts implementation until approved and recovers a delayed valid receipt after expiry', () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  configure()
  expect(info().gates?.canImplement).toBe(false)
  decide('plan')
  next()
  expect(info().gates?.canImplement).toBe(false)
  decide('implement')
  expect(info().gates?.canImplement).toBe(true)
  next()
  report()
  next()
  decide('accept')
  next()
  apply('request-release')
  const p = envelope(store, 'a')
  registry.approve(p.request, registration(p.request))
  const receipt = registry.execute(p)
  vi.setSystemTime(Date.parse(p.request.expires) + 1)
  expect(info().gates?.issues).toContain('release.expired')
  expect(() => envelope(store, 'a')).toThrow(/核对/)
  expect(attachReceipt(store, 'a', token(), receipt, pub).work.status).toBe('completed')
})

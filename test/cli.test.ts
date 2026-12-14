import { afterEach, beforeEach, it, expect } from 'vitest'
import { spawn, spawnSync, execFileSync } from 'node:child_process'
import {
  mkdtempSync,
  readFileSync,
  writeFileSync,
  rmSync,
  symlinkSync,
  mkdirSync,
  unlinkSync,
  readdirSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'

const cli = resolve('dist/cli.js')
let root: string
const file = (path: string) => join(root, path)
const workPath = () => file('.caw/work/sync.json')
function run(args: string[], data?: unknown, error?: string) {
  const result = spawnSync(process.execPath, [cli, ...args, '--json'], {
    cwd: root,
    encoding: 'utf8',
    input: JSON.stringify(data),
    timeout: 6000,
  })
  expect(result.status, result.stderr + result.stdout).toBe(error ? 1 : 0)
  const output = JSON.parse(error ? result.stderr : result.stdout)
  if (error) expect(output.code).toBe(error)
  return output
}

function git(...args: string[]) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()
}
const line = ['create', 'sync', '--goal', '讨论云同步', '--next', '确认冲突策略']
const checkpoint = ['checkpoint', 'sync', '--stdin']
const ctx = ['context', 'sync']
it('does not display an implementation grant while a work line is paused', () => {
  const { token } = run([...line, '--mode', 'implement', '--authorization', '仅本地测试'])
  run(['pause', 'sync', '--expected', token])
  const result = execFileSync(process.execPath, [cli, ...ctx], { cwd: root, encoding: 'utf8' })
  expect(result).toContain('暂停期间不可实施')
  expect(result).not.toContain('仅授权范围内的本地实施')
})
function report(expected: string) {
  return { expected, agent: 'test-session', progress: '已讨论', next: '确认方案' }
}
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'caw-m1-'))
  run(['init', '临时项目', '--local-only'])
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

it('keeps independent scopes across fresh processes and asks on ambiguity', () => {
  const first = run(line)
  run([
    'create',
    'export',
    '--goal',
    '修复导出',
    '--next',
    '回归验证',
    '--mode',
    'implement',
    '--authorization',
    '仅修复与本地测试',
  ])
  const result = run(checkpoint, {
    ...report(first.token),
    decisions: [{ summary: '只做手动同步' }],
  })
  expect(result.work.revision).toBe(2)
  expect(run(['context', '同步']).work.decisions[0].summary).toBe('只做手动同步')
  expect(run(['context', 'export']).work.scope.mode).toBe('implement')
  expect(run(ctx).work.scope.mode).toBe('discuss')
  expect(run(['context'], undefined, 'AMBIGUOUS').details).toHaveLength(2)
  expect(run(['list'])).toHaveLength(2)
  run(line, undefined, 'EXISTS')
  run(['init'], undefined, 'EXISTS')
  expect(run(ctx).token).toBe(result.token)
})
it('rejects scope escalation, unsupported actions and path escapes', () => {
  run([...line, '--mode', 'implement'], undefined, 'INVALID_DATA')
  const { token } = run(line)
  for (const patch of [
    { scope: { mode: 'implement' } },
    { action: 'resume' },
    { status: 'active' },
    { inputs: ['../private'] },
    { inputs: ['/etc/hosts'] },
    { inputs: ['.caw/work/sync.json'] },
  ]) {
    run(checkpoint, { ...report(token), ...patch }, 'INVALID_DATA')
  }
  run(['create', '../new', ...line.slice(2)], undefined, 'INVALID_DATA')
  symlinkSync(tmpdir(), file('external'))
  run(checkpoint, { ...report(token), inputs: ['external/example.md'] }, 'UNSAFE_PATH')
  expect(run(ctx).token).toBe(token)
})
it('protects against edits without a revision bump and retains invalid files', () => {
  const { token } = run(line)
  const raw = readFileSync(workPath(), 'utf8')
  writeFileSync(workPath(), raw.replace('讨论云同步', '其他修改'))
  run(checkpoint, report(token), 'CONFLICT')
  expect(run(ctx).work.goal).toBe('其他修改')
  for (const [bad, code] of [
    ['<<<< conflict', 'INVALID_JSON'],
    ['{"schemaVersion":5}', 'UNSUPPORTED_VERSION'],
    ['{"schemaVersion":1}', 'INVALID_DATA'],
  ] as const) {
    writeFileSync(workPath(), bad)
    run(checkpoint, report(token), code)
    expect(readFileSync(workPath(), 'utf8')).toBe(bad)
    expect(readdirSync(file('.caw/work'))).toEqual(['sync.json'])
  }
})
it('never clears pause with a late checkpoint and preserves separation of states', () => {
  const created = run(line)
  const active = run(checkpoint, report(created.token))
  const pause = run(['pause', 'sync', '--expected', active.token])
  expect(pause.work.status).toBe('pauseRequested')
  run(checkpoint, report(active.token), 'CONFLICT')
  run(checkpoint, report(pause.token), 'INVALID_STATE')
  run(['resume', 'sync', '--expected', pause.token], undefined, 'INVALID_STATE')
  const ack = run(['ack-pause', 'sync', '--expected', pause.token, '--agent', 'test'])
  const resumed = run(['resume', 'sync', '--expected', ack.token])
  expect(resumed.work.status).toBe('ready')
  expect(resumed.work.progress).toBe('已讨论')
  expect(run(['pause', 'sync', '--expected', resumed.token]).work.status).toBe('paused')
})
it('serializes two racing writers with the same token', async () => {
  const { token } = run(line)
  function save(progress: string) {
    return new Promise<number | null>((done, reject) => {
      const child = spawn(process.execPath, [cli, ...checkpoint], { cwd: root })
      child.on('error', reject)
      child.on('close', done)
      child.stdin.end(JSON.stringify({ ...report(token), progress }))
    })
  }
  expect((await Promise.all([save('one'), save('two')])).sort()).toEqual([0, 1])
  const current = run(ctx)
  expect(current.work.revision).toBe(2)
  expect(['one', 'two']).toContain(current.work.progress)
  expect(readdirSync(file('.caw/work'))).toEqual(['sync.json'])
})
it('handles non-Git, missing and changed inputs without treating priority as evidence', () => {
  writeFileSync(file('check.txt'), 'original')
  const first = run([...line, '--input', 'new.txt'])
  const evidence = [{ summary: '场景验证', result: 'passed', inputs: ['check.txt'] }]
  const active = run(checkpoint, { ...report(first.token), evidence })
  run(['priority', 'sync', 'high', '--expected', active.token])
  const { work, review } = run(ctx)
  expect(work.priority).toBe('high')
  expect(review.git.available).toBe(false)
  expect(review.checks[0].state).toBe('current')
  writeFileSync(file('check.txt'), 'changed')
  writeFileSync(file('new.txt'), 'added')
  expect(run(ctx).review.checks[0].state).toBe('stale')
  expect(run(ctx).review.inputs[0].state).toBe('unknown')
  unlinkSync(file('check.txt'))
  const missing = run(ctx)
  expect(missing.review.checks[0].state).toBe('unknown')
  run(checkpoint, { ...report(missing.token), evidence }, 'MISSING_INPUT')
})
it('reports staged, unstaged, untracked and committed inputs in Git', () => {
  git('init', '-q')
  mkdirSync(file('src'))
  writeFileSync(file('src/文件 a.ts'), 'v1')
  git('add', 'src')
  const first = run([...line, '--input', 'src/文件 a.ts'])
  expect(first.work.baseline.head).toBeNull()
  writeFileSync(file('src/文件 a.ts'), 'v2')
  writeFileSync(file('other.txt'), 'more')
  const { review } = run(ctx)
  expect(review.git.dirty).toEqual(
    expect.arrayContaining([
      { path: 'src/文件 a.ts', status: 'AM' },
      { path: 'other.txt', status: '??' },
    ]),
  )
  expect(review.git.dirty).toHaveLength(2)
  expect(review.inputs[0].state).toBe('changed')
  git('add', 'src')
  git(
    '-c',
    'user.name=CAW Test',
    '-c',
    'user.email=test@example.invalid',
    '-c',
    'commit.gpgsign=false',
    'commit',
    '-qm',
    'fixture',
  )
  const after = run(ctx)
  expect(after.review.git.head).toBe(git('rev-parse', 'HEAD'))
  expect(after.review.inputs[0].state).toBe('changed')
})
it('keeps decision references pinned after subsequent progress updates', () => {
  writeFileSync(file('plan.md'), '手动同步')
  const first = run(line)
  const recorded = run(checkpoint, {
    ...report(first.token),
    decisions: [{ summary: '手动同步', ref: 'plan.md' }],
  })
  writeFileSync(file('plan.md'), '自动同步')
  run(checkpoint, report(recorded.token))
  const { review } = run(ctx)
  expect(review.inputs[0].state).toBe('same')
  expect(review.decisions[0].state).toBe('changed')
})
it('refuses a busy or mismatched workline and leaves existing data intact', () => {
  const token = run(line).token
  const lock = workPath() + '.lock'
  writeFileSync(lock, 'another session')
  run(checkpoint, report(token), 'BUSY')
  expect(readFileSync(lock, 'utf8')).toBe('another session')
  unlinkSync(lock)
  const raw = readFileSync(workPath(), 'utf8')
  const wrong = JSON.stringify({ ...JSON.parse(raw), id: 'different' })
  writeFileSync(workPath(), wrong)
  run(checkpoint, report(token), 'MISMATCH')
  expect(readFileSync(workPath(), 'utf8')).toBe(wrong)
})

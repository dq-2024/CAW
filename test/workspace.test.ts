import { it, afterEach, beforeEach, expect } from 'vitest'
import {
  mkdtempSync,
  mkdirSync,
  rmSync,
  renameSync,
  writeFileSync,
  symlinkSync,
  cpSync,
  unlinkSync,
} from 'node:fs'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { Workspace } from '../src/workspace.js'
import { init, Store } from '../src/store.js'
import { create } from '../src/core.js'
import { server } from '../src/server.js'

let base: string,
  home: string,
  root: string,
  space: Workspace,
  key: string,
  app: ReturnType<typeof server>
const host = '127.0.0.1:4173'
const headers = { host, origin: 'http://' + host }
const manage = (args: object) => space.manage({ ...args, version: space.read().version })
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'caw-web-'))
  home = join(base, 'home')
  root = join(base, 'a')
  mkdirSync(join(root, 'docs'), { recursive: true })
  init(root, 'A')
  create(new Store(root), { id: 'work', goal: '讨论', next: '继续' }, 'fixture')
  space = new Workspace(home)
  key = manage({ action: 'register', root }).projects[0]!.key
  app = server(space)
})
afterEach(async () => {
  await app.close()
  rmSync(base, { force: true, recursive: true })
})

it('tracks separate checkouts, archive, disappearance, relocation and replacement', () => {
  const copy = join(base, 'copy')
  cpSync(root, copy, { recursive: true })
  const old = space.read()
  const saved = manage({ action: 'register', root: copy })
  expect(saved.projects[1]!.key).not.toBe(key)
  expect(saved.projects[1]!.projectId).toBe(saved.projects[0]!.projectId)
  expect(() =>
    space.manage({ action: 'archive', version: old.version, key, archived: true }),
  ).toThrow(/清单/)
  expect(() => manage({ action: 'register', root })).toThrow(/登记/)
  const moved = join(base, 'new')
  renameSync(root, moved)
  expect(space.snapshot().projects[0]!.offline).toBe(true)
  mkdirSync(root)
  init(root, 'B')
  expect(() => manage({ action: 'relocate', key, root })).toThrow(/匹配/)
  expect(() => space.docs(key)).toThrow(/变化/)
  manage({ action: 'relocate', key, root: moved })
  manage({ action: 'archive', key, archived: true })
  expect(() => space.docs(key)).toThrow(/归档/)
  expect(new Workspace(home).snapshot().projects[0]!.archived).toBe(true)
  manage({ action: 'archive', key, archived: false })
  expect(space.snapshot().projects[0]!.lines).toHaveLength(1)
})
it('rejects foreign hosts, missing session or origin, and out-of-scope actions', async () => {
  const url = '/api/projects/' + key + '/work/work'
  const index = await app.inject({ url: '/', headers })
  expect(index.statusCode).toBe(200)
  const token = /name="caw-session" content="(\w+)"/.exec(index.body)![1]!
  const h = { ...headers, 'x-caw-token': token }
  const { version, projects } = space.snapshot()
  const { head, branch, lines } = projects[0]!
  const payload = { version, head, branch, change: { action: 'pause', expected: lines[0]!.token } }
  for (const bad of [
    headers,
    { host, 'x-caw-token': token },
    { ...h, origin: 'http://localhost:3000' },
    { ...h, host: 'other.invalid' },
    { ...h, 'sec-fetch-site': 'cross-site' },
  ]) {
    const r = await app.inject({ method: 'POST', url, headers: bad, payload })
    expect(r.statusCode).toBe(403)
  }
  for (const action of ['checkpoint', 'request-release', 'attach-receipt', 'ack-pause']) {
    expect(
      (
        await app.inject({
          method: 'POST',
          url,
          headers: h,
          payload: { ...payload, change: { action } },
        })
      ).statusCode,
    ).toBe(403)
  }
  expect((await app.inject({ url: '/api/projects/unknown/docs', headers })).statusCode).toBe(404)
  expect((await app.inject({ method: 'POST', url, headers: h, payload })).statusCode).toBe(200)
  expect((await app.inject({ method: 'POST', url, headers: h, payload })).statusCode).toBe(409)
})
it('does not follow symlinked Markdown or replacement roots and updates cached documents', () => {
  const file = join(root, 'docs', 'scope.md')
  const outside = join(base, 'outside.md')
  writeFileSync(outside, 'private')
  writeFileSync(file, '# 初稿')
  expect(space.docs(key).files[0]?.title).toBe('初稿')
  writeFileSync(file, '# 最终方案')
  expect(space.docs(key).files[0]?.title).toBe('最终方案')
  unlinkSync(file)
  symlinkSync(outside, file)
  symlinkSync(base, join(root, 'docs', 'outside'))
  writeFileSync(join(root, 'docs', 'note.txt'), 'not markdown')
  expect(space.docs(key).files).toEqual([])
  const moved = join(base, 'moved')
  renameSync(root, moved)
  symlinkSync(moved, root)
  expect(() => space.docs(key)).toThrow(/失联/)
})
it('refuses stale branch snapshots and isolates malformed work files', () => {
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root })
  git('init', '-q', '-b', 'one')
  writeFileSync(join(root, '.caw', 'work', 'bad.json'), '{bad')
  const old = space.snapshot()
  const { lines, branch, head, errors } = old.projects[0]!
  expect(errors).toHaveLength(1)
  expect(lines).toHaveLength(1)
  git('symbolic-ref', 'HEAD', 'refs/heads/two')
  expect(space.snapshot().projects[0]?.branch).toBe('two')
  expect(() =>
    space.act(key, 'work', {
      version: old.version,
      head,
      branch,
      change: { action: 'pause', expected: lines[0]?.token },
    }),
  ).toThrow(/分支/)
})

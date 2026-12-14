import { spawn, spawnSync } from 'node:child_process'
import { existsSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { randomBytes } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { CawError } from './model.js'
import { local, sha, Store } from './store.js'
import { Workspace } from './workspace.js'

function file(home: string, demo: boolean) {
  return local(realpathSync(home), demo ? 'demo-service.json' : 'service.json')
}
function record(home: string, demo: boolean) {
  if (!existsSync(home)) return
  const path = file(home, demo)
  if (!existsSync(path)) return
  const r = JSON.parse(readFileSync(path, 'utf8')) as { url: string; secret: string; pid: number }
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(r.url) || !/^\w{64}$/.test(r.secret))
    throw new CawError('INVALID_DATA', '本机服务记录异常')
  return r
}
export async function running(home: string, demo = false) {
  const r = record(home, demo)
  if (!r) return
  try {
    const response = await fetch(r.url + '/api/instance', {
      redirect: 'error',
      signal: AbortSignal.timeout(1800),
    })
    if (response.ok && (await response.text()) === sha(r.secret)) return r
  } catch {
    /* stale record */
  }
}
export async function stop(home: string, demo = false) {
  const live = await running(home, demo)
  if (!live) return '工作台未运行'
  const res = await fetch(live.url + '/api/shutdown', {
    method: 'POST',
    redirect: 'error',
    headers: { 'x-caw-stop': live.secret },
    signal: AbortSignal.timeout(3500),
  })
  if (!res.ok) throw new CawError('BUSY', '无法停止此实例')
  for (let n = 0; n < 40 && record(home, demo)?.secret === live.secret; n++) await delay(50)
  if (record(home, demo)?.secret === live.secret) throw new CawError('BUSY', '工作台尚未退出')
  return '工作台已停止'
}
export function publish(home: string, demo: boolean, url: string, secret: string) {
  const path = file(home, demo)
  writeFileSync(path, JSON.stringify({ url, secret, pid: process.pid }), {
    mode: 0o600,
    flag: 'wx',
  })
  return () => {
    if (record(home, demo)?.secret === secret) unlinkSync(path)
  }
}
export async function claim(home: string, demo: boolean) {
  const path = file(home, demo)
  const existing = record(home, demo)
  if (existing) {
    if (await running(home, demo)) throw new CawError('BUSY', '工作台已运行')
    if (record(home, demo)?.secret === existing.secret) unlinkSync(path)
  }
  return randomBytes(32).toString('hex')
}
export async function launch(
  home: string,
  root: string,
  demo: boolean,
  open: boolean,
  port?: string,
) {
  const space = new Workspace(home)
  let live = await running(home, demo)
  const reused = !!live
  if (!live) {
    const child = spawn(
      process.execPath,
      [
        fileURLToPath(new URL('./cli.js', import.meta.url)),
        'ui',
        '--workspace',
        space.directory,
        '--port',
        port ?? '0',
        ...(demo ? ['--demo'] : []),
      ],
      {
        stdio: 'ignore',
        detached: true,
        cwd: space.directory,
        env: {
          HOME: process.env.HOME,
          PATH: process.env.PATH,
          TMPDIR: process.env.TMPDIR,
          LANG: process.env.LANG,
        },
      },
    )
    child.unref()
    for (let i = 0; i < 100 && !live; i++) {
      await delay(100)
      live = await running(home, demo)
      if (child.exitCode !== null && !live) break
    }
    if (!live) throw new CawError('START_FAILED', '启动失败，请用 caw ui --port 0 查看原因')
  }
  const matched = demo
    ? undefined
    : space.read().projects.find((p) => !p.archived && p.root === realpathSync(root))
  const item = matched && new Store(root).project.id === matched.projectId ? matched : undefined
  const url = live.url + (item ? '/?view=project&copy=' + item.key : '/')
  const result = open
    ? spawnSync(process.platform === 'darwin' ? '/usr/bin/open' : 'xdg-open', [url], {
        stdio: 'ignore',
        timeout: 5000,
      })
    : undefined
  return { url, reused, warning: result && result.status !== 0 ? '请手动打开本机地址' : undefined }
}

import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { setup } from './setup.js'
import { publish, claim, running, launch } from './launcher.js'
import { sha } from './store.js'
import { randomBytes } from 'node:crypto'
import { readFileSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { resolve } from 'node:path'
import Fastify from 'fastify'
import { CawError } from './model.js'
import { Workspace } from './workspace.js'
import { catalog, explore, templates } from './lifecycle.js'

const assets = new URL('../dist/web/', import.meta.url)
export function server(space: Workspace, demo = false, secret = randomBytes(32).toString('hex')) {
  const app = Fastify({ bodyLimit: 64 * 1024 })
  const token = randomBytes(32).toString('hex')
  app.addHook('onRequest', async (req, reply) => {
    reply
      .header('Cache-Control', 'no-store')
      .header('X-Content-Type-Options', 'nosniff')
      .header('Referrer-Policy', 'no-referrer')
      .header(
        'Content-Security-Policy',
        "default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; form-action 'none'",
      )
    const address = app.server.address()
    const host = '127.0.0.1:' + (address && typeof address !== 'string' ? address.port : 4173)
    const origin = 'http://' + host
    if (
      req.headers.host !== host ||
      (req.headers.origin !== undefined && req.headers.origin !== origin) ||
      (req.method === 'POST' &&
        !(req.url === '/api/shutdown' && req.headers['x-caw-stop'] === secret) &&
        (req.headers.origin !== origin ||
          req.headers['x-caw-token'] !== token ||
          req.headers['content-type'] !== 'application/json')) ||
      (req.headers['sec-fetch-site'] === 'cross-site' &&
        !(
          req.method === 'GET' &&
          req.url.split('?')[0] === '/' &&
          req.headers['sec-fetch-mode'] === 'navigate'
        ))
    )
      throw new CawError('FORBIDDEN', '仅允许本机工作台访问')
  })
  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof CawError) {
      const status = ['CONFLICT', 'STALE_DECISION', 'BUSY'].includes(err.code)
        ? 409
        : err.code === 'FORBIDDEN'
          ? 403
          : err.code === 'NOT_FOUND'
            ? 404
            : 400
      return reply
        .status(status)
        .send({ code: err.code, message: err.message, details: err.details })
    }
    const status = (err as { statusCode?: number }).statusCode ?? 500
    return reply
      .status(status)
      .send({ code: 'ERROR', message: '请求失败，请检查目录、文件格式和访问权限' })
  })
  app.get('/', async (_req, reply) =>
    reply
      .type('text/html; charset=utf-8')
      .send(readFileSync(new URL('index.html', assets), 'utf8').replace('CAW_TOKEN', token)),
  )
  app.get<{ Params: { name: string } }>('/assets/:name', async (req, reply) => {
    const { name } = req.params
    if (!/^[a-zA-Z0-9_-]+\.(js|css)$/.test(name)) throw new CawError('NOT_FOUND', '未知资源')
    return reply
      .type(name.endsWith('.css') ? 'text/css' : 'text/javascript')
      .send(readFileSync(new URL('assets/' + name, assets)))
  })
  app.get('/api/instance', async () => sha(secret))
  app.post('/api/shutdown', async (req) => {
    if (req.headers['x-caw-stop'] !== secret)
      throw new CawError('FORBIDDEN', '只允许本机命令停止工作台')
    setImmediate(() => void app.close())
    return { ok: true }
  })
  app.post('/api/setup', async (req) => {
    if (demo) throw new CawError('FORBIDDEN', '演示空间禁止接入项目')
    const confirmed = !!(req.body as { confirm?: string })?.confirm
    return setup(space.directory, req.body, confirmed)
  })
  app.post('/api/picker', async () => {
    if (demo || process.platform !== 'darwin') throw new CawError('FORBIDDEN', '请粘贴项目目录')
    try {
      const { stdout } = await promisify(execFile)(
        '/usr/bin/osascript',
        ['-e', 'POSIX path of (choose folder with prompt "选择要接入 CAW 的项目目录")'],
        { timeout: 120000 },
      )
      return { root: stdout.trimEnd() }
    } catch (e) {
      if (!String(e).includes('-128'))
        throw new CawError('PICKER', '无法打开系统选择器，请粘贴项目目录')
      return { root: '' }
    }
  })
  app.post('/api/demo', async () => {
    if (demo) throw new CawError('FORBIDDEN', '已在演示空间')
    return launch(space.directory, space.directory, true, false)
  })
  app.get('/api/workspace', async () => ({ ...space.snapshot(), demo }))
  app.get('/api/library', async () => ({
    ideas: catalog(space.directory, 'ideas'),
    assets: catalog(space.directory, 'library'),
    templates,
  }))
  app.post<{ Params: { id: string } }>('/api/ideas/:id', async (req) => {
    if (
      !['capture', 'note', 'pause', 'drop', 'restart'].includes(
        (req.body as { action: string })?.action,
      )
    )
      throw new CawError('FORBIDDEN', '立项需要在目标目录通过 CLI 确认')
    return explore(space.directory, '', req.params.id, req.body)
  })
  app.post('/api/projects', async (req) => {
    if (demo && !['archive', 'pin'].includes((req.body as { action?: string })?.action ?? ''))
      throw new CawError('FORBIDDEN', '演示空间不能接入个人项目')
    return space.manage(req.body)
  })
  app.get<{ Params: { key: string } }>('/api/projects/:key/docs', async (req) =>
    space.docs(req.params.key),
  )
  app.post<{ Params: { key: string } }>('/api/projects/:key/metadata', async (req) =>
    space.edit(req.params.key, req.body),
  )
  app.post<{ Params: { key: string; line: string } }>(
    '/api/projects/:key/work/:line',
    async (req) => space.act(req.params.key, req.params.line, req.body),
  )
  return app
}

export async function start(options: { workspace?: string; port?: string; demo?: boolean }) {
  const port = Number(options.port ?? 4173)
  if (!Number.isInteger(port) || port < 0 || port > 65535)
    throw new CawError('USAGE', '端口需在 0 到 65535 之间')
  const home = new Workspace(
    resolve(options.workspace ?? process.env.CAW_HOME ?? resolve(homedir(), '.caw')),
  ).directory
  const demo = !!options.demo
  const active = await running(home, demo)
  if (active) {
    console.log('CAW 已运行 · ' + active.url)
    return
  }
  const secret = await claim(home, demo)
  const demoDir = demo ? (await import('./demo.js')).makeDemo() : undefined
  const space = new Workspace(demoDir ?? home)
  const app = server(space, demo, secret)
  let cleanup: (() => void) | undefined
  app.addHook('onClose', async () => cleanup?.())
  if (demoDir) app.addHook('onClose', async () => rmSync(demoDir, { recursive: true, force: true }))
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => void app.close())
  try {
    const url = await app.listen({ port, host: '127.0.0.1' }).catch((e: NodeJS.ErrnoException) => {
      if (e.code !== 'EADDRINUSE' || options.port !== undefined) throw e
      return app.listen({ port: 0, host: '127.0.0.1' })
    })
    cleanup = publish(home, demo, url, secret)
    console.log((demoDir ? 'CAW 临时演示 · ' : 'CAW 工作台 · ') + url)
  } catch (e) {
    await app.close()
    throw e
  }
}

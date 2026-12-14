import { execFileSync } from 'node:child_process'
import {
  chmodSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join, resolve, basename } from 'node:path'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'

const runtime = 'node-v24.22.3-darwin-arm64'
const checksum = 'ff6e17d4874b76d272212b908cc020d6e815fba5a6c7eaaa06add725840307fd'
const hash = (file) => createHash('sha256').update(readFileSync(file)).digest('hex')
const out = resolve('releases')
mkdirSync(out, { recursive: true })
const stage = mkdtempSync(join(tmpdir(), 'caw-build-'))
const folder = join(stage, 'CAW')
const app = join(folder, 'app')
const archive = resolve(process.env.CAW_NODE_ARCHIVE ?? join(out, runtime + '.tar.gz'))
const run = (bin, args, opts = {}) =>
  execFileSync(bin, args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, ...opts })
try {
  if (!existsSync(archive)) {
    const dest = join(stage, 'download')
    run('curl', ['-fsSL', 'https://nodejs.org/dist/v24.22.3/' + runtime + '.tar.gz', '-o', dest])
    if (hash(dest) !== checksum) throw Error('Node 运行时校验失败')
    copyFileSync(dest, archive)
  }
  if (hash(archive) !== checksum) throw Error('Node 运行时校验失败')
  mkdirSync(app, { recursive: true })
  run('tar', ['-xzf', archive, '-C', stage, runtime + '/bin/node', runtime + '/LICENSE'])
  copyFileSync(join(stage, runtime, 'bin/node'), join(app, 'node'))
  copyFileSync(join(stage, runtime, 'LICENSE'), join(app, 'NODE-LICENSE'))
  for (const f of [
    'package.json',
    'README.md',
    'docs/guide.md',
    'docs/images/workbench.png',
    'skills/caw',
    'skills/caw-handoff',
    'dist/web',
  ])
    cpSync(f, join(app, f), { recursive: true })
  for (const f of readdirSync('src').filter((n) => n.endsWith('.ts'))) {
    const path = 'dist/' + f.slice(0, -3) + '.js'
    copyFileSync(path, join(app, path))
  }
  copyFileSync('scripts/install.mjs', join(app, 'install.mjs'))
  // Pack the installed production dependency graph. Keep incompatible versions nested.
  const tree = JSON.parse(run('pnpm', ['list', '--prod', '--depth', 'Infinity', '--json']))[0]
  const versions = new Map()
  function dependencies(pkg, dest) {
    for (const [name, d] of Object.entries(pkg.dependencies ?? {})) {
      if (versions.get(name) === d.version) {
        dependencies(d, join(app, 'node_modules', name))
        continue
      }
      const folder = join(versions.has(name) ? dest : app, 'node_modules', name)
      if (!versions.has(name)) versions.set(name, d.version)
      if (!existsSync(folder))
        cpSync(d.path, folder, {
          recursive: true,
          filter: (src) => src === d.path || !['node_modules', '.git'].includes(basename(src)),
        })
      dependencies(d, folder)
    }
  }
  dependencies(tree, app)
  const notices = [
    'react',
    'react-dom',
    'scheduler',
    'lucide-react',
    'react-markdown',
    'remark-gfm',
  ]
  const licenses = new Set()
  for (const dir of readdirSync('node_modules/.pnpm')) {
    const name = dir.slice(0, dir.lastIndexOf('@')).replace('+', '/')
    if (!name || name.includes('(')) continue
    const root = join('node_modules/.pnpm', dir, 'node_modules', name)
    if (!existsSync(root)) continue
    for (const file of readdirSync(root).filter((f) => /^licen[cs]e(\.md|\.txt)?$/i.test(f))) {
      const body = readFileSync(join(root, file), 'utf8')
      if (!licenses.has(body)) {
        notices.push(name + '\n' + body)
        licenses.add(body)
      }
    }
  }
  writeFileSync(join(app, 'THIRD-PARTY.txt'), notices.join('\n\n'))
  if (process.platform === 'darwin' && process.arch === 'arm64')
    run(
      join(app, 'node'),
      [
        '--input-type=module',
        '-e',
        "import {server} from './dist/server.js'; const app=server({}); await app.ready(); await app.close()",
      ],
      { cwd: app },
    )
  const payload = join(folder, 'CAW.tar.gz')
  run('tar', ['-czf', payload, '-C', folder, 'app'], {
    env: { ...process.env, COPYFILE_DISABLE: '1' },
  })
  const installer = join(folder, 'Install.command')
  writeFileSync(
    installer,
    readFileSync('scripts/Install.command', 'utf8').replace('PAYLOAD_SHA256', hash(payload)),
  )
  chmodSync(installer, 0o755)
  const name = 'CAW-macOS-arm64.zip'
  const zip = join(out, '.building-' + process.pid + '.zip')
  run('/usr/bin/zip', ['-q', '-0', zip, 'CAW/Install.command', 'CAW/CAW.tar.gz'], { cwd: stage })
  renameSync(zip, join(out, name))
  const digest = hash(join(out, name))
  writeFileSync(join(out, name + '.sha256'), digest + '  ' + name + '\n')
  console.log('releases/' + name, digest)
} finally {
  rmSync(stage, { recursive: true, force: true })
}

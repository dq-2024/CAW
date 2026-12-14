import {
  cpSync,
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
  unlinkSync,
  rmdirSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { homedir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { createInterface } from 'node:readline/promises'
import { createHash, randomUUID } from 'node:crypto'
import { stop } from './dist/launcher.js'
import { Workspace } from './dist/workspace.js'
import { local } from './dist/store.js'

const home = realpathSync(homedir())
const tool = local(home, '.local/share/caw-tool')
const source = dirname(fileURLToPath(import.meta.url))
const file = local(tool, 'install.json')
const bin = local(home, '.local/bin/caw')
const [action, ...args] = process.argv.slice(2)
const silent = args.includes('--yes')
const skip = args.includes('--no-skills')
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')
const read = (path) => (existsSync(path) ? readFileSync(path, 'utf8') : '')
const rc = process.env.SHELL?.endsWith('/bash') ? '.bash_profile' : '.zshrc'
const pathBlock =
  '\n# >>> CAW managed >>>\nexport PATH="$HOME/.local/bin:$PATH"\n# <<< CAW managed <<<\n'
const launcher = [
  '#!/bin/sh',
  'set -eu',
  'base="$HOME/.local/share/caw-tool"',
  'app="$base/$(/bin/cat "$base/current")"',
  'case "${1-}" in',
  '  rollback|uninstall) exec "$app/node" "$app/install.mjs" "$@" ;;',
  '  *) exec "$app/node" "$app/dist/cli.js" "$@" ;;',
  'esac',
  '',
].join('\n')
const paths = ['.agents/skills/caw', '.claude/skills/caw']
const skills = paths.flatMap((d) => ['SKILL.md', 'lifecycle.md'].map((f) => d + '/' + f))
async function agree(question, yes = true) {
  if (silent) return true
  if (!process.stdin.isTTY) throw Error('非交互式安装请显式传 --yes，可加 --no-skills 或 --no-path')
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  try {
    const a = (await rl.question(question + (yes ? ' [Y/n] ' : ' [y/N] '))).trim().toLowerCase()
    return a ? a === 'y' || a === 'yes' : yes
  } finally {
    rl.close()
  }
}
function save(path, body, mode = 0o600) {
  const pending = path + '.' + randomUUID()
  writeFileSync(pending, body, { flag: 'wx', mode })
  renameSync(pending, path)
}
function stored(dir) {
  if (!/^v-[a-f0-9-]{36}$/.test(dir)) throw Error('安装记录无效，请核对 ' + file)
  return local(tool, dir)
}
function syncSkills(app, manifest, remove) {
  for (const d of paths) {
    const group = skills.filter((k) => k.startsWith(d + '/'))
    if (remove && !group.some((k) => manifest.owned[k])) continue
    try {
      for (const k of group) local(home, k)
    } catch {
      console.log('保留符号链接 · ' + d)
      continue
    }
    if (
      !remove &&
      group.some((k) => {
        const dest = local(home, k)
        return existsSync(dest) && manifest.owned[k] !== hash(read(dest))
      })
    ) {
      console.log('保留已有或改过的 Skill · ' + d)
      continue
    }
    for (const k of group) {
      const dest = local(home, k)
      if (remove) {
        if (manifest.owned[k] && existsSync(dest) && hash(read(dest)) === manifest.owned[k])
          unlinkSync(dest)
        continue
      }
      const text = readFileSync(join(app, 'skills', basenameFor(k)), 'utf8').replace(
        '](../caw-handoff/lifecycle.md)',
        '](lifecycle.md)',
      )
      mkdirSync(dirname(dest), { recursive: true })
      save(dest, text)
      manifest.owned[k] = hash(text)
    }
    if (remove) {
      try {
        rmdirSync(local(home, d))
      } catch {
        /* keep other files */
      }
    }
  }
}
function basenameFor(k) {
  return k.endsWith('/SKILL.md') ? 'caw/SKILL.md' : 'caw-handoff/lifecycle.md'
}
function shell(manifest, remove) {
  const name = manifest.rc ?? rc
  if (!['.zshrc', '.bash_profile'].includes(name)) throw Error('未知 Shell 配置')
  const path = join(home, name)
  if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) {
    console.log('保留符号链接 ' + path + '，命令入口为 ' + bin)
    return
  }
  const before = read(path)
  if (remove) {
    if (manifest.rc && before.includes(pathBlock)) {
      const left = before.replace(pathBlock, '')
      if (!left && manifest.createdRc) unlinkSync(path)
      else save(path, left, lstatSync(path).mode & 0o777)
    }
  } else if (!before.includes(pathBlock)) {
    manifest.createdRc = !existsSync(path)
    save(path, before + pathBlock, existsSync(path) ? lstatSync(path).mode & 0o777 : 0o600)
    manifest.rc = name
  }
}
async function manage() {
  if (
    !['install', 'rollback', 'uninstall'].includes(action) ||
    args.some((a) => !['--yes', '--no-open', '--no-path', '--no-skills'].includes(a))
  )
    throw Error('未知操作或安装选项')
  const manifest = existsSync(file) ? JSON.parse(read(file)) : { owned: {} }
  if (manifest.current) stored(manifest.current)
  if (manifest.previous) stored(manifest.previous)
  if (action !== 'install' && !manifest.current) throw Error('找不到离线安装记录')
  if (action === 'rollback' && !manifest.previous) throw Error('暂无可回退版本')
  if (action === 'install' && !existsSync(file) && existsSync(local(tool, 'current')))
    throw Error('缺少安装记录，保留原有版本，请核对 ' + tool)
  if (action === 'install' && existsSync(bin) && hash(read(bin)) !== manifest.command)
    throw Error('已有其他命令，保留 ' + bin)
  const installing = action === 'install'
  const remove = action === 'uninstall'
  const ws = resolve(process.env.CAW_HOME ?? join(home, '.caw'))
  console.log('个人空间 · ' + ws + '\n命令入口 · ' + bin)
  if (
    !(await agree(
      installing
        ? '安装或更新 CAW 到当前用户目录？'
        : remove
          ? '卸载 CAW，保留项目和个人资料？'
          : '回退到上一安装版本？',
      installing,
    ))
  )
    return
  const installSkills =
    installing &&
    !skip &&
    (await agree('为 Codex、OpenCode 和 Claude Code 安装或更新用户级 CAW Skill？'))
  const addPath =
    installing &&
    !args.includes('--no-path') &&
    !manifest.rc &&
    !process.env.PATH?.split(':').includes(dirname(bin)) &&
    (await agree('在 ' + rc + ' 加入可撤销的 CAW 路径，供新终端使用？'))
  if (manifest.current) {
    await stop(ws)
    await stop(ws, true)
  }
  if (remove) {
    syncSkills(null, manifest, true)
    shell(manifest, true)
    if (existsSync(bin) && hash(read(bin)) === manifest.command) unlinkSync(bin)
    for (const dir of manifest.versions ?? []) rmSync(stored(dir), { recursive: true, force: true })
    unlinkSync(file)
    if (existsSync(local(tool, 'current'))) unlinkSync(local(tool, 'current'))
    console.log('已卸载程序，保留已修改文件、个人空间和所有项目。')
    return
  }
  const id = installing ? 'v-' + randomUUID() : manifest.previous
  const app = stored(id)
  mkdirSync(tool, { recursive: true })
  if (installing) {
    cpSync(source, app, { recursive: true, errorOnExist: true, force: false })
    chmodSync(join(app, 'node'), 0o755)
  }
  execFileSync(join(app, 'node'), [join(app, 'dist/cli.js'), 'templates'], { stdio: 'ignore' })
  execFileSync(
    join(app, 'node'),
    [
      '--input-type=module',
      '-e',
      "import {server} from './dist/server.js'; const app=server({}); await app.ready(); await app.close()",
    ],
    { cwd: app },
  )
  new Workspace(ws).read()
  mkdirSync(dirname(bin), { recursive: true })
  if (installSkills || (!installing && manifest.skills)) syncSkills(app, manifest, false)
  if (addPath) shell(manifest, false)
  if (installing) manifest.skills = installSkills || !!manifest.skills
  manifest.previous = manifest.current
  manifest.current = id
  manifest.versions = [...new Set([...(manifest.versions ?? []), id])]
  if (!existsSync(bin) || manifest.command === hash(read(bin))) {
    save(bin, launcher, 0o755)
    manifest.command = hash(launcher)
  }
  save(file, JSON.stringify(manifest, null, 2))
  save(local(tool, 'current'), id + '\n')
  console.log('CAW 已就绪。命令入口 · ' + bin)
  if (!args.includes('--no-open')) execFileSync(bin, [], { cwd: home, stdio: 'inherit' })
}
try {
  await manage()
} catch (e) {
  console.error('CAW · ' + e.message)
  process.exitCode = 1
}

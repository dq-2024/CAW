import {
  mkdirSync,
  readFileSync,
  existsSync,
  realpathSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { dirname } from 'node:path'
import { z } from 'zod'
import { CawError, digest, parse } from './model.js'
import { local, sha } from './store.js'

export const guideFiles = {
  'AGENTS.md':
    '# CAW\n\n在本项目使用 CAW。先运行 `caw summary --json`，再运行 `caw context <工作线 ID> --json` 核对授权与证据。若找不到命令，可用 `$HOME/.local/bin/caw`。接入仅允许讨论，不授权实施或发布。\n',
  'CLAUDE.md': '@AGENTS.md\n',
  '.agents/skills/caw-handoff/SKILL.md': readFileSync(
    new URL('../skills/caw-handoff/SKILL.md', import.meta.url),
    'utf8',
  ),
  '.agents/skills/caw-handoff/lifecycle.md': readFileSync(
    new URL('../skills/caw-handoff/lifecycle.md', import.meta.url),
    'utf8',
  ),
}
const paths = Object.keys(guideFiles) as (keyof typeof guideFiles)[]
const command = z.strictObject({
  action: z.enum(['install', 'uninstall']),
  confirm: digest.optional(),
  entriesOnly: z.boolean().optional(),
})
const manifest = z.strictObject({
  schemaVersion: z.literal(1),
  owned: z.record(z.string(), digest),
})
export function guides(directory: string, input: unknown, previewBeforeInit = false) {
  const root = realpathSync(directory)
  const { action, confirm, entriesOnly } = parse(command, input)
  const file = local(root, '.caw/guides.json')
  if ((!previewBeforeInit || confirm) && !existsSync(local(root, '.caw/project.json')))
    throw new CawError('NO_PROJECT', '请先初始化或接管项目')
  const owned: Record<string, string> = existsSync(file)
    ? parse(manifest, JSON.parse(readFileSync(file, 'utf8'))).owned
    : {}
  const adding = action === 'install'
  const changes: typeof paths = []
  const preserved: typeof paths = []
  const files = (entriesOnly ? paths.slice(0, 2) : paths).map((path) => {
    const target = local(root, path)
    const before = existsSync(target) ? sha(readFileSync(target)) : null
    const after = sha(guideFiles[path])
    if (adding ? !before : before && owned[path] === before) changes.push(path)
    else if (before) preserved.push(path)
    return { path, before, after: adding ? after : null }
  })
  if (
    adding &&
    changes.includes('AGENTS.md') &&
    preserved.includes('CLAUDE.md') &&
    owned['CLAUDE.md'] !== sha(readFileSync(local(root, 'CLAUDE.md')))
  )
    throw new CawError('CONFLICT', '添加 AGENTS.md 会改变现有 CLAUDE.md 回退行为，请先人工合并入口')
  if (
    adding &&
    paths.slice(2).some((p) => preserved.includes(p) && !owned[p]) &&
    paths.slice(2).some((p) => changes.includes(p))
  )
    throw new CawError('CONFLICT', '同名 Skill 已存在，请保留原目录并人工核对')
  const confirmation = sha(JSON.stringify([root, action, files, owned]))
  if (!confirm) return { action, changes, preserved, confirmation }
  if (confirm !== confirmation) throw new CawError('CONFLICT', '指引预览已变化')
  for (const path of changes) {
    const target = local(root, path)
    if (adding) {
      mkdirSync(dirname(target), { recursive: true })
      writeFileSync(target, guideFiles[path], { flag: 'wx' })
      owned[path] = sha(guideFiles[path])
    } else {
      if (owned[path] !== sha(readFileSync(target))) throw new CawError('CONFLICT', '文件已被编辑')
      unlinkSync(target)
      delete owned[path]
    }
  }
  if (changes.length) {
    if (Object.keys(owned).length)
      writeFileSync(file, JSON.stringify({ schemaVersion: 1, owned }, null, 2) + '\n')
    else if (existsSync(file)) unlinkSync(file)
  }
  return { action, changes, preserved }
}

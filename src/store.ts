import { createHash, randomUUID } from 'node:crypto'
import {
  closeSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { join, dirname } from 'node:path'
import {
  CawError,
  id,
  json,
  parse,
  projectSchema,
  workSchema,
  type Work,
  type Project,
} from './model.js'

export const sha = (data: string | Buffer) => createHash('sha256').update(data).digest('hex')

// All paths passed here are validated relative paths. Do not follow symlinks
// in the managed directory or any of the files we fingerprint.
export function local(root: string, path: string) {
  let file = root
  for (const part of path.split('/')) {
    file = join(file, part)
    if (lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink())
      throw new CawError('UNSAFE_PATH', '不跟随符号链接', { path })
  }
  return file
}

function contents(file: string) {
  const stat = lstatSync(file, { throwIfNoEntry: false })
  if (!stat) return undefined
  if (!stat.isFile()) throw new CawError('INVALID_FILE', '需要普通文件', { file })
  return readFileSync(file, 'utf8')
}

function record(raw: string, file: string) {
  const data = json(raw, file)
  if (data && typeof data === 'object' && 'schemaVersion' in data && data.schemaVersion !== 1)
    throw new CawError('UNSUPPORTED_VERSION', '格式版本不兼容，保留原文件', {
      file,
      version: data.schemaVersion,
    })
  return data
}

// Cooperating writers share this lock. External changes trigger a second
// comparison immediately before the rename.
export function commit<T>(file: string, update: (raw?: string) => T) {
  const lock = file + '.lock'
  const tmp = file + '.' + randomUUID() + '.tmp'
  try {
    closeSync(openSync(lock, 'wx', 0o600))
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'EEXIST')
      throw new CawError('BUSY', '记录被锁定，请重新读取后再试', { lock })
    throw e
  }
  try {
    const original = contents(file)
    const value = update(original)
    const raw = JSON.stringify(value, null, 2) + '\n'
    writeFileSync(tmp, raw, { flag: 'wx', mode: 0o600, flush: true })
    if (contents(file) !== original)
      throw new CawError('CONFLICT', '文件已被其他编辑器修改，请核对后重试')
    renameSync(tmp, file)
    return { value, raw }
  } finally {
    try {
      if (lstatSync(tmp, { throwIfNoEntry: false })) unlinkSync(tmp)
    } finally {
      unlinkSync(lock)
    }
  }
}

export function init(directory: string, name: string, origin?: Project['origin']) {
  const root = realpathSync(directory)
  const project = parse(projectSchema, {
    schemaVersion: 1,
    id: randomUUID(),
    name,
    origin,
    brief: origin
      ? { goal: origin.summary, phase: '产品定义', questions: origin.unknowns }
      : undefined,
  })
  const dir = local(root, '.caw/work')
  mkdirSync(dir, { recursive: true })
  return commit(local(root, '.caw/project.json'), (existing) => {
    if (existing !== undefined) throw new CawError('EXISTS', '项目已经初始化')
    return project
  }).value
}

function version(work: Work, raw: string) {
  return { work, token: work.revision + ':' + sha(raw) }
}

export class Store {
  readonly root: string
  readonly project
  constructor(directory: string) {
    this.root = realpathSync(directory)
    const file = local(this.root, '.caw/project.json')
    const raw = contents(file)
    if (!raw) throw new CawError('NO_PROJECT', '请在项目根目录运行或使用 --root')
    this.project = parse(projectSchema, record(raw, file), file)
  }

  private file(key: string) {
    return local(this.root, '.caw/work/' + parse(id, key) + '.json')
  }

  private decode(key: string, raw?: string) {
    if (raw === undefined) throw new CawError('NOT_FOUND', '工作线不存在', { id: key })
    const work = parse(workSchema, record(raw, key), key)
    if (work.id !== key || work.projectId !== this.project.id)
      throw new CawError('MISMATCH', '记录与项目或工作线不匹配', { id: key })
    return version(work, raw)
  }

  get(key: string) {
    return this.decode(key, contents(this.file(key)))
  }

  has(key: string) {
    return !!lstatSync(this.file(key), { throwIfNoEntry: false })
  }

  keys() {
    const dir = local(this.root, '.caw/work')
    if (!lstatSync(dir, { throwIfNoEntry: false })) return []
    return readdirSync(dir)
      .filter((f) => f.endsWith('.json'))
      .sort()
      .map((f) => f.slice(0, -5))
  }

  list() {
    return this.keys().map((key) => {
      const { id, goal, status, priority } = this.get(key).work
      return { id, goal, status, priority }
    })
  }

  save(key: string, expected: string | null, change: (work?: Work) => Work) {
    const file = this.file(key)
    // An empty work directory is not present in a fresh Git clone.
    mkdirSync(local(this.root, '.caw/work'), { recursive: true })
    const { value, raw } = commit(file, (original) => {
      if (expected === null && original !== undefined)
        throw new CawError('EXISTS', '工作线已存在', { id: key })
      const old = expected === null ? undefined : this.decode(key, original)
      if (old && old.token !== expected)
        throw new CawError('CONFLICT', '工作线已变化，请重新读取并核对差异', {
          expected,
          current: old.token,
          status: old.work.status,
          progress: old.work.progress,
        })
      const before = old?.work.workflow?.stage
      const status = old?.work.status
      const work = change(old?.work)
      const stage = work.workflow?.stage
      const revision = (old?.work.revision ?? 0) + 1
      if (before !== stage || status !== work.status)
        (work.transitions ??= []).push({
          at: new Date().toISOString(),
          revision,
          stage,
          status: work.status,
        })
      return parse(workSchema, {
        ...work,
        id: key,
        projectId: this.project.id,
        revision,
      })
    })
    return version(value, raw)
  }
}

// Never cross a nested repository, the personal workspace or an incomplete CAW directory.
export function discover(directory: string, workspace: string) {
  if (!existsSync(directory)) throw new CawError('NOT_FOUND', '项目目录不存在，请核对 --root')
  const start = realpathSync(directory)
  const home = realpathSyncIfPresent(workspace)
  for (let dir = start; ; dir = dirname(dir)) {
    if (dir === home) break
    if (join(dir, '.caw') !== home && lstatSync(join(dir, '.caw'), { throwIfNoEntry: false })) {
      local(dir, '.caw/project.json')
      return dir
    }
    if (existsSync(join(dir, '.git')) || dirname(dir) === dir) break
  }
  return start
}
function realpathSyncIfPresent(path: string) {
  return existsSync(path) ? realpathSync(path) : path
}

import { randomUUID } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, readdirSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { z } from 'zod'
import { CawError, id, json, parse, relativeFile } from './model.js'
import { commit, local, sha, Store } from './store.js'
import { inspect, repository } from './changes.js'
import { gates, workflowUpdate } from './workflow.js'
import { update } from './core.js'

const entry = z.strictObject({
  key: z.uuid(),
  projectId: z.uuid(),
  name: z.string(),
  root: z.string().refine(isAbsolute),
  archived: z.boolean(),
})
type Entry = z.infer<typeof entry>
const index = z.strictObject({ schemaVersion: z.literal(1), projects: z.array(entry) })
const manageSchema = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('register'),
    root: z.string().refine(isAbsolute),
    version: z.string(),
  }),
  z.strictObject({
    action: z.literal('relocate'),
    key: z.uuid(),
    root: z.string().refine(isAbsolute),
    version: z.string(),
  }),
  z.strictObject({
    action: z.literal('archive'),
    key: z.uuid(),
    archived: z.boolean(),
    version: z.string(),
  }),
])
function decode(raw?: string) {
  const value =
    raw === undefined
      ? { schemaVersion: 1 as const, projects: [] as Entry[] }
      : parse(index, json(raw, 'workspace.json'))
  return { ...value, version: sha(JSON.stringify(value)) }
}

function connected(p: Entry) {
  if (p.archived) throw new CawError('ARCHIVED', '项目已归档')
  if (!existsSync(p.root) || realpathSync(p.root) !== p.root)
    throw new CawError('OFFLINE', '目录已移动或失联')
  const store = new Store(p.root)
  if (store.project.id !== p.projectId) throw new CawError('MISMATCH', '目录中的项目 ID 已变化')
  return store
}

export function lineData(store: Store, key: string, git: ReturnType<typeof repository>) {
  const { work, token } = store.get(key)
  const { inputs, checks, decisions } = inspect(store.root, work, git)
  return {
    work,
    token,
    review: { inputs, checks, decisions },
    gates: work.workflow ? gates(store.root, work) : undefined,
  }
}
type Line = ReturnType<typeof lineData>
export type Card = Entry & {
  origin?: Store['project']['origin']
  adoption?: Store['project']['adoption']
  lines: Line[]
  branch: string | null
  head: string | null
  errors: string[]
  offline: boolean
  dirty: number
}

function card(p: Entry): Card {
  const result: Card = {
    ...p,
    lines: [],
    branch: null,
    head: null,
    errors: [],
    offline: false,
    dirty: 0,
  }
  if (p.archived) return result
  try {
    const store = connected(p)
    result.name = store.project.name
    result.origin = store.project.origin
    result.adoption = store.project.adoption
    const git = repository(store.root)
    result.branch = git.branch
    result.head = git.head
    result.dirty = git.dirty.length
    for (const key of store.keys()) {
      try {
        result.lines.push(lineData(store, key, git))
      } catch (e) {
        result.errors.push(key + ' · ' + (e as Error).message)
      }
    }
  } catch (e) {
    result.offline = true
    result.errors.push(e instanceof CawError ? e.message : '项目目录不可访问')
  }
  return result
}

function documents(store: Store) {
  const names = new Set<string>()
  const walk = (dir: string) => {
    for (const d of readdirSync(dir ? local(store.root, dir) : store.root, {
      withFileTypes: true,
    })) {
      if (d.name.startsWith('.') || d.isSymbolicLink()) continue
      const name = dir ? dir + '/' + d.name : d.name
      if (d.isFile() && /\.md$/i.test(name)) names.add(name)
      if (d.isDirectory() && (name === 'docs' || dir)) walk(name)
    }
  }
  walk('')
  for (const ref of store.project.adoption?.refs ?? []) if (/\.md$/i.test(ref)) names.add(ref)
  for (const key of store.keys()) {
    try {
      const { work } = store.get(key)
      const artifact = work.workflow?.snapshot.artifact
      const refs = [
        work.workflow?.snapshot.plan,
        artifact && existsSync(local(store.root, artifact)) ? artifact : undefined,
        ...work.decisions.map((d) => d.ref),
        ...work.baseline.inputs.map((i) => i.path),
      ]
      for (const ref of refs) if (ref && /\.md$/i.test(ref)) names.add(ref)
    } catch {
      /* malformed records are reported on the project card */
    }
  }
  return [...names]
    .filter(
      (path) =>
        relativeFile.safeParse(path).success && !path.split('/').some((p) => p.startsWith('.')),
    )
    .sort()
}

export class Workspace {
  readonly directory: string
  private readonly cache = new Map<string, { stamp: string; body: string }>()
  constructor(directory: string) {
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    this.directory = realpathSync(directory)
  }
  private get file() {
    return local(this.directory, 'workspace.json')
  }
  read() {
    const path = this.file
    return decode(existsSync(path) ? readFileSync(path, 'utf8') : undefined)
  }
  manage(input: unknown) {
    const cmd = parse(manageSchema, input)
    const saved = commit(this.file, (raw) => {
      const current = decode(raw)
      if (cmd.version !== current.version) throw new CawError('CONFLICT', '项目清单已变化，请刷新')
      const projects = current.projects
      const item = cmd.action === 'register' ? undefined : projects.find((p) => p.key === cmd.key)
      if (cmd.action !== 'register' && !item) throw new CawError('NOT_FOUND', '未知工作副本')
      if (cmd.action === 'archive') item!.archived = cmd.archived
      else {
        if (!existsSync(cmd.root)) throw new CawError('OFFLINE', '找不到项目目录')
        const s = new Store(cmd.root)
        if (item && s.project.id !== item.projectId)
          throw new CawError('MISMATCH', '重新定位必须匹配原项目 ID')
        if (projects.some((p) => p !== item && p.root === s.root))
          throw new CawError('EXISTS', '此工作副本已登记')
        if (item) Object.assign(item, { root: s.root, name: s.project.name })
        else
          projects.push({
            key: randomUUID(),
            projectId: s.project.id,
            root: s.root,
            name: s.project.name,
            archived: false,
          })
      }
      return { schemaVersion: 1, projects }
    })
    this.cache.clear()
    return decode(saved.raw)
  }
  snapshot() {
    const { version, projects } = this.read()
    return { version, projects: projects.map(card), at: new Date().toISOString() }
  }
  private open(key: string, version?: string) {
    const current = this.read()
    if (version !== undefined && current.version !== version)
      throw new CawError('CONFLICT', '工作副本已变化，请重新核对')
    const p = current.projects.find((item) => item.key === key)
    if (!p) throw new CawError('NOT_FOUND', '未知工作副本')
    return connected(p)
  }
  docs(key: string) {
    const store = this.open(key)
    const result: { path: string; title: string; body: string; modified: number }[] = []
    const warnings: string[] = []
    for (const path of documents(store)) {
      try {
        const absolute = local(store.root, path)
        const stat = lstatSync(absolute)
        if (!stat.isFile() || realpathSync(absolute) !== absolute || stat.size > 2 * 1024 * 1024)
          throw new Error()
        const stamp = [stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs].join(':')
        let cached = this.cache.get(absolute)
        if (!cached || cached.stamp !== stamp) {
          cached = { stamp, body: readFileSync(absolute, 'utf8') }
          if (this.cache.size >= 256) this.cache.delete(this.cache.keys().next().value!)
          this.cache.set(absolute, cached)
        }
        const body = cached.body
        result.push({
          path,
          title: /^#\s+(.+)$/m.exec(body)?.[1] ?? path.split('/').pop()!,
          body,
          modified: stat.mtimeMs,
        })
      } catch {
        warnings.push(path)
      }
    }
    return { files: result, warnings }
  }
  act(key: string, line: string, input: unknown) {
    const cmd = parse(
      z.strictObject({
        version: z.string(),
        branch: z.string().nullable(),
        head: z.string().nullable(),
        change: z.record(z.string(), z.unknown()),
      }),
      input,
    )
    const store = this.open(key, cmd.version)
    const git = repository(store.root)
    if (git.head !== cmd.head || git.branch !== cmd.branch)
      throw new CawError('CONFLICT', 'Git 版本或分支已切换，请重新核对')
    const action = cmd.change.action
    const target = parse(id, line)
    if (action === 'decision' || action === 'advance')
      return workflowUpdate(store, target, cmd.change)
    if (action === 'pause' || action === 'resume' || action === 'priority')
      return update(store, target, cmd.change)
    throw new CawError('FORBIDDEN', '工作台不支持此操作')
  }
}

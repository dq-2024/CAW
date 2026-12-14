import { summarize, anchorProject } from './summary.js'
import { editProject, readProject } from './project.js'
import { randomUUID } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, readdirSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { z } from 'zod'
import { CawError, id, json, parse, relativeFile, type Work } from './model.js'
import { commit, local, sha, Store } from './store.js'
import { inspect, repository } from './changes.js'
import { gates, workflowUpdate, previewRevision } from './workflow.js'
import { update } from './core.js'

const entry = z.strictObject({
  key: z.uuid(),
  projectId: z.uuid(),
  name: z.string(),
  root: z.string().refine(isAbsolute),
  archived: z.boolean(),
  pinned: z.boolean().optional(),
})
type Entry = z.infer<typeof entry>
const index = z.strictObject({ schemaVersion: z.literal(1), projects: z.array(entry) })
const manageSchema = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('pin'),
    key: z.uuid(),
    pinned: z.boolean(),
    version: z.string(),
  }),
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
  summary?: ReturnType<typeof summarize>
  metadata?: ReturnType<typeof readProject>
  origin?: Store['project']['origin']
  adoption?: Store['project']['adoption']
  lines: Line[]
  branch: string | null
  head: string | null
  errors: string[]
  offline: boolean
  dirty: number
}

export function projectView(store: Store) {
  const git = repository(store.root)
  const lines: Line[] = [],
    errors: string[] = []
  for (const key of store.keys()) {
    try {
      lines.push(lineData(store, key, git))
    } catch (e) {
      errors.push(key + ' · ' + (e as Error).message)
    }
  }
  return {
    metadata: readProject(store),
    name: store.project.name,
    origin: store.project.origin,
    adoption: store.project.adoption,
    branch: git.branch,
    head: git.head,
    dirty: git.dirty.length,
    lines,
    errors,
    summary: summarize(store, lines, git, errors),
  }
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
    Object.assign(result, projectView(store))
  } catch (e) {
    result.offline = true
    result.errors.push(e instanceof CawError ? e.message : '项目目录不可访问')
  }
  return result
}

function documents(store: Store) {
  const names = new Set<string>()
  const lines: Work[] = []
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
  for (const d of store.project.documents ?? []) names.add(d.path)
  for (const event of [...(store.project.events ?? []), ...(store.project.brief?.milestones ?? [])])
    if (event.ref) names.add(event.ref)
  for (const ref of store.project.adoption?.refs ?? []) if (/\.md$/i.test(ref)) names.add(ref)
  for (const key of store.keys()) {
    try {
      const { work } = store.get(key)
      lines.push(work)
      const artifact = work.workflow?.snapshot.artifact
      const refs = [
        work.workflow?.snapshot.plan,
        ...(work.workflow?.revisions?.map((r) => r.previous.plan) ?? []),
        ...(work.workflow?.snapshot.required ?? []),
        artifact && existsSync(local(store.root, artifact)) ? artifact : undefined,
        ...work.decisions.map((d) => d.ref),
        ...work.baseline.inputs.map((i) => i.path),
      ]
      for (const ref of refs) if (ref && /\.md$/i.test(ref)) names.add(ref)
    } catch {
      /* malformed records are reported on the project card */
    }
  }
  const paths = [...names]
    .filter(
      (path) =>
        relativeFile.safeParse(path).success && !path.split('/').some((p) => p.startsWith('.')),
    )
    .sort()
  return { paths, lines }
}

function describe(store: Store, lines: Work[], path: string, digest: string) {
  const d = store.project.documents?.find((i) => i.path === path)
  const related = lines.filter(
    (w) =>
      w.workflow?.snapshot.plan === path ||
      w.workflow?.snapshot.artifact === path ||
      w.workflow?.snapshot.required?.includes(path) ||
      w.decisions.some((x) => x.ref === path) ||
      w.baseline.inputs.some((x) => x.path === path),
  )
  const hints = [
    [/prd|requirements|需求/i, '产品需求'],
    [/explor|research|调研|探索/i, '探索调研'],
    [/architect|工程|架构/i, '工程架构'],
    [/design|设计/i, '设计'],
    [/adr|decision|决策/i, '决策'],
    [/test|report|verif|测试|验收/i, '测试交付'],
    [/review|复盘/i, '复盘经验'],
    [/plan|计划/i, '计划执行'],
  ] as const
  const hint = related.some((w) => w.workflow?.snapshot.artifact === path)
    ? '测试交付'
    : (hints.find(([re]) => re.test(path))?.[1] ??
      (related.some((w) => w.workflow?.snapshot.plan === path) ? '计划执行' : '其他'))
  const changed = d && d.digest !== digest
  return {
    purpose: d?.purpose ?? hint,
    status: !d || changed ? '待确认' : d.status,
    classification: !d ? '推测' : changed ? '原文已变化' : '已标注',
    version: d?.version,
    milestone: d?.milestone,
    lines: d?.lines ?? related.map((w) => w.id),
  }
}

export class Workspace {
  readonly directory: string
  private readonly cache = new Map<string, { stamp: string; body: string; digest: string }>()
  constructor(directory: string, readOnly = false) {
    if (!readOnly) mkdirSync(directory, { recursive: true, mode: 0o700 })
    this.directory = existsSync(directory) ? realpathSync(directory) : directory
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
      if (cmd.action === 'pin') item!.pinned = cmd.pinned
      else if (cmd.action === 'archive') item!.archived = cmd.archived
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
    const result: ({
      path: string
      title: string
      body: string
      digest: string
      modified: number
    } & ReturnType<typeof describe>)[] = []
    const warnings: string[] = []
    const { paths, lines } = documents(store)
    for (const path of paths) {
      try {
        const absolute = local(store.root, path)
        const stat = lstatSync(absolute)
        if (!stat.isFile() || realpathSync(absolute) !== absolute || stat.size > 2 * 1024 * 1024)
          throw new Error()
        const stamp = [stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs].join(':')
        let cached = this.cache.get(absolute)
        if (!cached || cached.stamp !== stamp) {
          const bytes = readFileSync(absolute)
          cached = { stamp, body: bytes.toString('utf8'), digest: sha(bytes) }
          if (this.cache.size >= 256) this.cache.delete(this.cache.keys().next().value!)
          this.cache.set(absolute, cached)
        }
        const { body, digest } = cached
        result.push({
          path,
          title: /^#\s+(.+)$/m.exec(body)?.[1] ?? path.split('/').pop()!,
          body,
          digest,
          ...describe(store, lines, path, digest),
          modified: stat.mtimeMs,
        })
      } catch {
        warnings.push(path)
      }
    }
    return { files: result, warnings }
  }
  private writable(key: string, input: unknown) {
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
    return { store, cmd }
  }
  edit(key: string, input: unknown) {
    const { store, cmd } = this.writable(key, input)
    return cmd.change.action === 'anchor'
      ? anchorProject(store, cmd.change)
      : editProject(store, cmd.change)
  }
  act(key: string, line: string, input: unknown) {
    const { store, cmd } = this.writable(key, input)
    const action = cmd.change.action
    const target = parse(id, line)
    if (action === 'revise' && !('binding' in cmd.change))
      return previewRevision(store, target, cmd.change)
    if (
      action === 'decision' ||
      action === 'advance' ||
      action === 'close' ||
      action === 'ack-change' ||
      action === 'revise'
    )
      return workflowUpdate(store, target, cmd.change)
    if (action === 'pause' || action === 'resume' || action === 'priority')
      return update(store, target, cmd.change)
    throw new CawError('FORBIDDEN', '工作台不支持此操作')
  }
}

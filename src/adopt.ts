import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import {
  CawError,
  digest,
  id,
  json,
  parse,
  projectSchema,
  relativeFile,
  auditItem,
} from './model.js'
import { commit, init, local, sha, Store } from './store.js'
import { create } from './core.js'
import { repository, track } from './changes.js'
import { gates } from './workflow.js'

const text = z.string().trim().min(1)
const migration = z.strictObject({
  name: text,
  source: text,
  refs: z.array(relativeFile),
  gaps: z.array(text),
  checklist: z.array(auditItem).optional(),
  work: z
    .array(z.strictObject({ id, goal: text, next: text, source: text }))
    .refine((rows) => new Set(rows.map((r) => r.id)).size === rows.length),
  resolution: text.optional(),
  confirm: digest.optional(),
})
const adoptionAction = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('verify'),
    line: id,
    expected: text,
    evidence: text,
    independent: z.literal(true),
    resolved: text.optional(),
  }),
  z.strictObject({ action: z.literal('restore'), confirm: digest.optional() }),
])
const guides = ['AGENTS.md', 'CLAUDE.md', 'AGENTS.override.md', '.claude/CLAUDE.md']
function inventory(root: string) {
  const contents = readdirSync(root, { withFileTypes: true })
  const files = contents
    .filter((d) => d.isFile())
    .map((d) => d.name)
    .sort()
  const documents: string[] = []
  const walk = (dir: string) => {
    for (const d of readdirSync(local(root, dir), { withFileTypes: true })) {
      if (d.name.startsWith('.')) continue
      const ref = dir + '/' + d.name
      if (d.isDirectory()) walk(ref)
      else if (d.isFile() && /\.md$/i.test(ref)) documents.push(ref)
    }
  }
  if (contents.some((d) => d.name === 'docs' && d.isDirectory())) walk('docs')
  const instructions = guides.filter((p) => existsSync(local(root, p)))
  const conflicts: string[] = []
  if (instructions.includes('AGENTS.override.md'))
    conflicts.push('检查 AGENTS.override.md 的覆盖关系')
  if (instructions.includes('.claude/CLAUDE.md')) conflicts.push('检查 .claude 目录内的独立指引')
  if (
    instructions.includes('CLAUDE.md') &&
    (!instructions.includes('AGENTS.md') ||
      readFileSync(local(root, 'CLAUDE.md'), 'utf8').trim() !== '@AGENTS.md')
  )
    conflicts.push('保留原 CLAUDE.md，核对共享指引与回退行为')
  const git = repository(root)
  return {
    files,
    documents: documents.sort(),
    instructions: track(root, instructions),
    conflicts,
    git: { ...git, dirty: git.dirty.filter((f) => !f.path.startsWith('.caw-')) },
    managed: existsSync(local(root, '.caw')),
  }
}
export function adopt(directory: string, data?: unknown) {
  const root = realpathSync(directory)
  const scan = inventory(root)
  if (!data) return scan
  const { confirm, ...definition } = parse(migration, data)
  const target = local(root, '.caw')
  if (scan.managed) {
    if (confirm && existsSync(local(root, '.caw/project.json'))) {
      const store = new Store(root)
      if (
        store.project.adoption?.migration === confirm &&
        sha(JSON.stringify(definition)) === readFileSync(local(root, '.caw/import.sha256'), 'utf8')
      )
        return { project: store.project, reused: true }
    }
    throw new CawError('EXISTS', '已有 .caw，请先核对原项目，不自动覆盖')
  }
  if (!definition.refs.length && !definition.gaps.length)
    throw new CawError('MISSING_INPUT', '无依据时必须记录接管缺口')
  const references = track(root, definition.refs)
  if (references.some((r) => !r.digest))
    throw new CawError('MISSING_INPUT', '引用必须是现有普通文件', references)
  const preview = {
    scan,
    definition,
    references,
    changes: [
      '.caw/project.json',
      '.caw/import.sha256',
      ...definition.work.map((w) => '.caw/work/' + w.id + '.json'),
    ],
  }
  const confirmation = sha(JSON.stringify([root, preview]))
  if (!confirm) return { preview, confirmation }
  if (confirm !== confirmation) throw new CawError('CONFLICT', '预览已变化，请再次核对')
  if (scan.conflicts.length && !definition.resolution)
    throw new CawError('CONFLICT', '请说明指引冲突的处理方式后重新预览')
  // Stage only newly created files. Existing instructions and documents are never overwritten.
  const temp = mkdtempSync(join(root, '.caw-staging-'))
  try {
    init(temp, definition.name)
    const store = new Store(temp)
    for (const item of definition.work) {
      const result = create(store, { id: item.id, goal: item.goal, next: item.next }, 'Adopt', {
        source: item.source,
      })
      store.save(item.id, result.token, (w) => ({
        ...w!,
        baseline: { head: scan.git.head, dirty: scan.git.dirty, inputs: references },
      }))
    }
    const project = commit(local(temp, '.caw/project.json'), () =>
      parse(projectSchema, {
        ...store.project,
        adoption: {
          source: definition.source,
          refs: definition.refs,
          gaps: definition.gaps,
          migration: confirmation,
          checklist: definition.checklist,
          baseline: track(root, [...definition.refs, ...scan.instructions.map((i) => i.path)]),
          state: 'partial',
          resolution: definition.resolution,
        },
      }),
    ).value
    writeFileSync(local(temp, '.caw/import.sha256'), sha(JSON.stringify(definition)), {
      flag: 'wx',
    })
    if (existsSync(target)) throw new CawError('EXISTS', '目录已变化，取消接管')
    renameSync(join(temp, '.caw'), target)
    return { project, reused: false }
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}

export function adoptionUpdate(directory: string, input: unknown) {
  const cmd = parse(adoptionAction, input)
  const store = new Store(directory)
  const { root, project } = store
  const adopted = project.adoption
  if (!adopted) throw new CawError('NOT_ADOPTED', '此项目没有接管记录')
  if (cmd.action === 'restore') {
    const records = store.keys().map((key) => ({ key, token: store.get(key).token }))
    const destination = '.caw-backup-' + project.id
    const confirmation = sha(JSON.stringify([root, project, records]))
    if (!cmd.confirm)
      return {
        confirmation,
        destination,
        records,
        notice: '将管理目录移至同级备份，保留全部工作线和工程文件',
      }
    if (cmd.confirm !== confirmation) throw new CawError('CONFLICT', '恢复预览已变化')
    if (existsSync(local(root, destination))) throw new CawError('EXISTS', '已有备份，不能覆盖')
    const source = local(root, '.caw')
    if (
      [source, local(root, '.caw/work')].some(
        (d) => existsSync(d) && readdirSync(d).some((file) => file.endsWith('.lock')),
      )
    )
      throw new CawError('BUSY', '有工作线正在写入')
    renameSync(source, join(root, destination))
    return { backup: destination, restoreTo: '.caw' }
  }
  return commit(local(root, '.caw/project.json'), (raw) => {
    const current = parse(projectSchema, json(raw ?? '', 'project.json'))
    const a = current.adoption
    if (!a || a.migration !== adopted.migration || a.state === 'verified')
      throw new CawError('CONFLICT', '接管状态已变化')
    const { work, token } = store.get(cmd.line)
    if (token !== cmd.expected) throw new CawError('CONFLICT', '工作线已变化')
    if (a.checklist?.some((i) => i.status === '待核实' || i.status === '有冲突'))
      throw new CawError('GAPS', '接管清单仍有未核实事项')
    if (a.gaps.length && !cmd.resolved) throw new CawError('GAPS', '请说明遗留缺口如何解决')
    if (
      track(root, a.refs).some((r) => !r.digest) ||
      work.status !== 'completed' ||
      work.workflow?.snapshot.name !== 'change' ||
      work.workflow.stage !== 'done' ||
      gates(root, work).issues.length
    )
      throw new CawError('BLOCKED', '需保留有效引用，并在不依赖旧系统时完成一次可复验的 Change')
    a.state = 'verified'
    a.verification = {
      line: work.id,
      revision: work.revision,
      evidence: cmd.evidence,
      at: new Date().toISOString(),
      resolved: cmd.resolved,
    }
    return current
  }).value
}

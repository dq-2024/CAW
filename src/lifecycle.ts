import { templates } from './templates.js'
import { track } from './changes.js'
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { resolve } from 'node:path'
import { z } from 'zod'
import {
  CawError,
  digest,
  id,
  json,
  parse,
  relativeFile,
  reusable,
  template,
  basisList,
  rigor,
} from './model.js'
import { commit, init, local, sha, Store } from './store.js'
import { create } from './core.js'
import { Workspace } from './workspace.js'

export { templates }
export const homeOf = (directory?: string) =>
  resolve(directory ?? process.env.CAW_HOME ?? resolve(homedir(), '.caw'))
const text = z.string().trim().min(1)
const event = z.strictObject({
  action: z.enum(['capture', 'note', 'pause', 'drop', 'restart', 'promote']),
  reason: text,
  source: text,
  hypotheses: z.array(text).default([]),
  evidence: z.array(text).default([]),
  unknowns: z.array(text).default([]),
  summary: text.optional(),
  privateQuestions: z.array(text).optional(),
  resolvedQuestions: z.array(text).optional(),
})
const idea = z.strictObject({
  schemaVersion: z.literal(1),
  id,
  title: text,
  state: z.enum(['exploring', 'paused', 'dropped', 'promoted']),
  history: z.array(event.extend({ at: z.iso.datetime() })),
  projectId: z.uuid().optional(),
})
const change = event.extend({ expected: digest.optional(), title: text.optional() })
const asset = z.strictObject({
  schemaVersion: z.literal(1),
  id,
  origin: z.strictObject({
    projectId: z.uuid(),
    workId: id,
    revision: z.int().positive(),
    planDigest: digest.optional(),
  }),
  applicability: reusable.shape.principle.optional(),
  content: reusable,
})
type Kind = 'ideas' | 'library'
function folder(home: string, kind: Kind) {
  mkdirSync(home, { recursive: true, mode: 0o700 })
  const directory = local(realpathSync(home), kind)
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  return directory
}
const file = (home: string, kind: Kind, key: string) =>
  local(folder(home, kind), parse(id, key) + '.json')
const version = (data: unknown) => sha(JSON.stringify(data))
export function catalog(home: string, kind: Kind, key?: string) {
  const directory = folder(home, kind)
  const ids = key
    ? [key]
    : readdirSync(directory)
        .filter((f) => f.endsWith('.json'))
        .sort()
        .map((f) => f.slice(0, -5))
  return ids.map((k) => {
    const raw = json(readFileSync(file(home, kind, k), 'utf8'), k)
    const item = kind === 'ideas' ? parse(idea, raw) : parse(asset, raw)
    if (item.id !== k) throw new CawError('MISMATCH', '文件名与记录不一致')
    return { item, version: version(item) }
  })
}
export function explore(home: string, root: string, key: string, data: unknown) {
  const { title, expected, ...entry } = parse(change, data)
  const result = commit(file(home, 'ideas', key), (raw) => {
    const current = raw === undefined ? undefined : parse(idea, json(raw, key))
    if (current?.id && current.id !== key) throw new CawError('MISMATCH', '创意 ID 不匹配')
    if (current && (!expected || expected !== version(current)))
      throw new CawError('CONFLICT', '创意已变化，请重新读取')
    if (!current && (entry.action !== 'capture' || expected))
      throw new CawError('NOT_FOUND', '请先记录创意')
    const value =
      current ?? parse(idea, { schemaVersion: 1, id: key, title, state: 'exploring', history: [] })
    if (current) {
      const valid =
        value.state === 'exploring'
          ? ['note', 'pause', 'drop', 'promote']
          : value.state === 'promoted'
            ? []
            : ['restart']
      if (title || !valid.includes(entry.action))
        throw new CawError('INVALID_STATE', '当前状态不允许此操作')
    }
    if (entry.action === 'promote') {
      if (!entry.summary) throw new CawError('INVALID_DATA', '立项需要确认后的公开摘要')
      const questions = [...new Set(value.history.flatMap((h) => h.unknowns))]
      const classified = [
        ...entry.unknowns,
        ...(entry.privateQuestions ?? []),
        ...(entry.resolvedQuestions ?? []),
      ]
      if (
        questions.some((q) => !classified.includes(q)) ||
        new Set(classified).size !== classified.length
      )
        throw new CawError('UNRESOLVED', '请逐项指定带入项目、仅留个人空间或已解决的未决问题', {
          questions,
        })
      const origin = {
        idea: key,
        summary: entry.summary,
        unknowns: entry.unknowns,
        reason: entry.reason,
        source: entry.source,
      }
      if (!existsSync(local(realpathSync(root), '.caw/project.json'))) {
        if (existsSync(local(realpathSync(root), '.caw')))
          throw new CawError('EXISTS', '已有 .caw 目录，请先核对')
        init(root, value.title, origin)
      }
      const store = new Store(root)
      if (version(store.project.origin ?? null) !== version(origin))
        throw new CawError('MISMATCH', '目标目录已属于另一个项目或立项摘要不同')
      const ws = new Workspace(home),
        index = ws.read()
      const item = index.projects.find((p) => p.root === store.root)
      if (item && item.projectId !== store.project.id)
        throw new CawError('MISMATCH', '工作空间登记的项目 ID 不同')
      if (!item) ws.manage({ action: 'register', version: index.version, root: store.root })
      value.projectId = store.project.id
      value.state = 'promoted'
    }
    if (entry.action === 'pause') value.state = 'paused'
    if (entry.action === 'drop') value.state = 'dropped'
    if (entry.action === 'restart') value.state = 'exploring'
    value.history.push({ ...entry, at: new Date().toISOString() })
    return value
  })
  return { item: result.value, version: version(result.value) }
}

const extract = z.strictObject({
  work: id,
  applicability: reusable.shape.principle.optional(),
  principle: reusable.shape.principle,
  skill: id,
  confirm: digest.optional(),
})
export function collect(home: string, root: string, key: string, data: unknown) {
  const cmd = parse(extract, data)
  const { work } = new Store(root).get(cmd.work)
  if (!work.workflow) throw new CawError('NO_WORKFLOW', '需从已有工作流提炼检查项')
  const item = parse(asset, {
    schemaVersion: 1,
    id: key,
    origin: {
      projectId: work.projectId,
      workId: work.id,
      revision: work.revision,
      planDigest: track(root, [work.workflow.snapshot.plan])[0]?.digest ?? undefined,
    },
    applicability: cmd.applicability,
    content: { principle: cmd.principle, skill: cmd.skill, checks: work.workflow.snapshot.checks },
  })
  const confirmation = version(item)
  if (!cmd.confirm) return { preview: item, confirmation }
  if (cmd.confirm !== confirmation) throw new CawError('CONFLICT', '内容或来源版本变化，请重新预览')
  return commit(file(home, 'library', key), (raw) => {
    if (raw !== undefined) throw new CawError('EXISTS', '同名资产已存在，请另存为新版本')
    return item
  }).value
}

const kickoff = z.strictObject({
  goal: text,
  next: text,
  plan: relativeFile,
  artifact: relativeFile,
  authorization: text.optional(),
  required: basisList.optional(),
  references: basisList.optional(),
  rigor: rigor.default('standard'),
  from: id.optional(),
  checks: template.shape.checks.optional(),
  delivery: template.shape.delivery.default('local'),
  source: text,
  asset: id.optional(),
  assetVersion: digest.optional(),
  impact: text.optional(),
  confirm: digest.optional(),
})
export function startWork(
  home: string,
  root: string,
  key: string,
  kind: 'build' | 'change',
  data: unknown,
) {
  const cmd = parse(kickoff, data)
  const store = new Store(root)
  const plan = local(store.root, cmd.plan)
  if (cmd.plan === cmd.artifact || !existsSync(plan))
    throw new CawError('INVALID_DATA', '需要已有方案文件和不同的产物路径')
  if (kind === 'change' && !cmd.impact) throw new CawError('INVALID_DATA', '请记录现状与变更影响')
  const imported = cmd.asset
    ? parse(asset, catalog(home, 'library', cmd.asset)[0]?.item)
    : undefined
  if (imported && version(imported) !== cmd.assetVersion)
    throw new CawError('CONFLICT', '请核对资产并提供当前 assetVersion')
  const base = templates[kind].checks
  const defaults =
    imported?.content.checks ??
    (cmd.rigor === 'strict'
      ? [...base, 'recovery', 'boundary']
      : cmd.rigor === 'light'
        ? ['smoke']
        : base)
  const predecessor = cmd.from ? store.get(cmd.from) : undefined
  if (predecessor && kind !== 'change') throw new CawError('INVALID_DATA', '请用 Change 接续旧工作')
  const required = cmd.required ?? []
  if (required.includes(cmd.plan) || required.includes(cmd.artifact))
    throw new CawError('INVALID_DATA', '方案、必需依据与产物不能重复')
  const inputs = track(store.root, [cmd.plan, ...required, ...(cmd.references ?? [])])
  if (inputs.slice(0, 1 + required.length).some((i) => !i.digest))
    throw new CawError('MISSING_INPUT', '缺少方案或必需依据')
  const checks = cmd.checks ?? defaults
  const snapshot = parse(template, {
    name: kind,
    required: cmd.required,
    rigor: cmd.rigor,
    version: 1,
    plan: cmd.plan,
    artifact: cmd.artifact,
    checks,
    delivery: cmd.delivery,
  })
  const reuse = imported
    ? { asset: imported.id, version: version(imported), ...imported.content }
    : undefined
  const work = {
    id: parse(id, key),
    goal: cmd.goal,
    next: cmd.next,
    mode: cmd.authorization ? 'implement' : 'discuss',
    authorization: cmd.authorization,
    inputs: inputs.map((i) => i.path),
    decisions: cmd.impact ? [{ summary: cmd.impact, ref: cmd.plan }] : [],
  }
  const preview = {
    project: store.project.id,
    inputs,
    approvals: ['方案确认', '独立实施授权', '人工验收'],
    predecessor: predecessor
      ? {
          id: predecessor.work.id,
          goal: predecessor.work.goal,
          progress: predecessor.work.progress,
          token: predecessor.token,
        }
      : undefined,
    source: cmd.source,
    work,
    snapshot,
    reuse,
    omitted: defaults.filter((c) => !checks.includes(c)),
    added: checks.filter((c) => !defaults.includes(c)),
    planDigest: sha(readFileSync(plan)),
  }
  const confirmation = version(preview)
  if (!cmd.confirm) return { preview, confirmation }
  if (cmd.confirm !== confirmation)
    throw new CawError('CONFLICT', '工作线或方案有变化，重新预览后再创建')
  return create(store, work, cmd.source, {
    predecessor: predecessor
      ? { id: predecessor.work.id, revision: predecessor.work.revision }
      : undefined,
    workflow: { snapshot, stage: 'plan', history: [] },
    reuse,
    source: cmd.source,
  })
}

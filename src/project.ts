import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { z } from 'zod'
import {
  briefSchema,
  CawError,
  classification,
  digest,
  eventType,
  json,
  markdownPath,
  parse,
  projectSchema,
  type Project,
} from './model.js'
import { commit, local, sha, Store } from './store.js'
import { track } from './changes.js'

const text = z.string().trim().min(1)
const input = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('brief'),
    expected: digest,
    brief: briefSchema,
    replace: z.boolean().default(false),
    reason: text,
    source: text,
    ref: markdownPath.optional(),
  }),
  z.strictObject({
    action: z.literal('event'),
    expected: digest,
    type: eventType,
    title: text,
    reason: text,
    source: text,
    ref: markdownPath.optional(),
    supersedes: z.uuid().optional(),
  }),
  z.strictObject({
    action: z.literal('classify'),
    expected: digest,
    path: markdownPath,
    content: digest,
    metadata: classification,
  }),
])
export const projectToken = (p: Project) => sha(JSON.stringify(p))

function currentDigest(root: string, path: string) {
  try {
    return track(root, [path])[0]?.digest
  } catch {
    return null
  }
}
export function readProject(store: Store) {
  const p = store.project
  const digests = new Map<string, string | null>()
  for (const e of p.events ?? [])
    if (e.ref && !digests.has(e.ref)) digests.set(e.ref, currentDigest(store.root, e.ref) ?? null)
  return {
    project: p,
    token: projectToken(p),
    events: (p.events ?? []).map((event) => {
      const current = event.ref ? digests.get(event.ref) : null
      return {
        ...event,
        reference: !event.ref
          ? null
          : !current
            ? 'missing'
            : current !== event.digest
              ? 'changed'
              : 'current',
      }
    }),
  }
}

export function editProject(store: Store, data: unknown) {
  const change = parse(input, data)
  const file = local(store.root, '.caw/project.json')
  const { value } = commit(file, (raw) => {
    const p = parse(projectSchema, json(raw ?? '', file))
    if (p.id !== store.project.id || projectToken(p) !== change.expected)
      throw new CawError('CONFLICT', '项目资料已变化，请刷新后核对')
    if (change.action === 'classify') {
      const { path, metadata } = change
      if (metadata.lines.some((key) => !store.has(key)))
        throw new CawError('NOT_FOUND', '关联的工作线不存在')
      if (metadata.milestone && !p.brief?.milestones?.some((m) => m.name === metadata.milestone))
        throw new CawError('NOT_FOUND', '找不到里程碑')
      const fingerprint = track(store.root, [path])[0]?.digest
      if (change.content !== fingerprint) throw new CawError('CONFLICT', '文档已变更，请重新核对')
      p.documents = [
        ...(p.documents ?? []).filter((d) => d.path !== path),
        { ...metadata, path, digest: fingerprint },
      ]
    } else {
      const events = (p.events ??= [])
      const ref = change.ref
      const fingerprint = ref ? track(store.root, [ref])[0]?.digest : undefined
      if (ref && !fingerprint) throw new CawError('MISSING_INPUT', '依据文件不存在')
      const base = {
        id: randomUUID(),
        at: new Date().toISOString(),
        source: change.source,
        reason: change.reason,
        ref,
        digest: fingerprint ?? undefined,
      }
      if (change.action === 'event') {
        if (
          change.supersedes &&
          (!events.some((e) => e.id === change.supersedes && e.type === '决策') ||
            change.type !== '决策' ||
            events.some((e) => e.supersedes === change.supersedes))
        )
          throw new CawError('INVALID_DATA', '仅可替代仍有效的项目决策')
        events.push({
          ...base,
          type: change.type,
          title: change.title,
          supersedes: change.supersedes,
        })
      } else {
        const old = p.brief ?? {}
        const next = change.replace ? change.brief : { ...old, ...change.brief }
        for (const m of next.milestones ?? []) {
          if (
            m.ref &&
            !old.milestones?.some((o) => o.ref === m.ref) &&
            !currentDigest(store.root, m.ref)
          )
            throw new CawError('MISSING_INPUT', '里程碑依据不可用 · ' + m.ref)
        }
        const fields = {
          phase: '阶段',
          goal: '目标',
          focus: '当前重点',
          version: '版本',
          priority: '优先级',
          next: '下一步',
          risks: '风险',
          milestones: '里程碑',
        }
        const changes = (Object.keys(fields) as (keyof typeof fields)[]).filter(
          (k) => JSON.stringify(old[k]) !== JSON.stringify(next[k]),
        )
        if (!changes.length) throw new CawError('INVALID_DATA', '项目资料无变化')
        const summary = (v: unknown): string =>
          Array.isArray(v)
            ? v
                .map((i) =>
                  typeof i === 'string'
                    ? i
                    : i.name + ' · ' + i.status + (i.ref ? ' (' + i.ref + ')' : ''),
                )
                .join('、') || '无'
            : String(v ?? '未记录')
        for (const key of changes) {
          events.push({
            ...base,
            id: randomUUID(),
            type: key === 'phase' ? '阶段' : key === 'milestones' ? '里程碑' : '项目更新',
            title: fields[key] + ' · ' + summary(old[key]) + ' → ' + summary(next[key]),
          })
        }
        p.brief = next
      }
    }
    return parse(projectSchema, p)
  })
  return { project: value, token: projectToken(value) }
}

export function projectCommand(store: Store, stdin: boolean) {
  return stdin ? editProject(store, json(readFileSync(0, 'utf8'), 'stdin')) : readProject(store)
}

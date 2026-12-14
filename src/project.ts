import { gates } from './workflow.js'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { z } from 'zod'
import {
  briefSchema,
  auditItem,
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
    action: z.literal('checklist'),
    expected: digest,
    items: z.array(auditItem),
    reason: text,
    source: text,
  }),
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
    if (change.action === 'checklist') {
      if (!p.adoption) throw new CawError('INVALID_STATE', '此项目没有接管记录')
      const old = p.adoption.checklist ?? []
      if (
        old.some((o) => !change.items.some((i) => i.area === o.area)) ||
        new Set(change.items.map((i) => i.area)).size !== change.items.length
      )
        throw new CawError('INVALID_DATA', '清单需保留原有事项且名称唯一')
      const diff = change.items.filter(
        (i) => !old.some((x) => JSON.stringify(x) === JSON.stringify(i)),
      )
      if (!diff.length) throw new CawError('INVALID_DATA', '清单无变化')
      p.adoption.checklist = change.items
      ;(p.events ??= []).push({
        id: randomUUID(),
        at: new Date().toISOString(),
        type: '项目更新',
        title:
          '接管核对 · ' + diff.map((i) => i.area + ' · ' + i.status + ' · ' + i.note).join('、'),
        reason: change.reason,
        source: change.source,
      })
    } else if (change.action === 'classify') {
      const { path, metadata } = change
      if (metadata.lines.some((key) => !store.has(key)))
        throw new CawError('NOT_FOUND', '关联的工作线不存在')
      if (metadata.milestone && !p.brief?.milestones?.some((m) => m.name === metadata.milestone))
        throw new CawError('NOT_FOUND', '找不到里程碑')
      const fingerprint = track(store.root, [path])[0]?.digest
      if (change.content !== fingerprint) throw new CawError('CONFLICT', '文档已变更，请重新核对')
      const prior = p.documents?.find((d) => d.path === path)
      ;(p.events ??= []).push({
        id: randomUUID(),
        at: new Date().toISOString(),
        source: '文档索引',
        type: '项目更新',
        title: '文档 · ' + path + ' · ' + (prior?.status ?? '未标注') + ' → ' + metadata.status,
        reason: [metadata.purpose, metadata.version, metadata.milestone, ...metadata.lines]
          .filter(Boolean)
          .join(' · '),
        ref: path,
        digest: fingerprint,
      })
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
        for (const m of old.milestones ?? []) {
          if (
            !next.milestones?.some((x) => x.name === m.name) &&
            p.documents?.some((d) => d.milestone === m.name)
          )
            throw new CawError('CONFLICT', '里程碑仍被文档引用，请先调整关联')
        }
        for (const m of next.milestones ?? []) {
          for (const id of m.lines ?? []) {
            const w = store.get(id).work
            if (
              m.status === '已完成' &&
              !old.milestones?.some(
                (o) => o.name === m.name && o.status === '已完成' && o.lines?.includes(id),
              ) &&
              w.workflow &&
              gates(store.root, w).issues.length
            )
              throw new CawError('BLOCKED', '里程碑交付依据需复核 · ' + id)
            if (m.status === '已完成' && w.status !== 'completed')
              throw new CawError('BLOCKED', '里程碑还有未完成工作 · ' + id)
          }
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
          audience: '目标用户',
          scenario: '使用场景',
          excluded: '范围外',
          success: '成功条件',
          questions: '未决问题',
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
                    : [
                        i.name,
                        i.status,
                        i.version,
                        i.ref,
                        i.criteria,
                        i.entry,
                        i.remaining,
                        i.lines?.join('/'),
                      ]
                        .filter(Boolean)
                        .join(' · '),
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

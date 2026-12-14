import { phases, purposes, validity, eventTypes } from './vocabulary.js'
import { z } from 'zod'

export class CawError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message)
  }
}

export function parse<T>(schema: z.ZodType<T>, data: unknown, source = '输入'): T {
  const result = schema.safeParse(data)
  if (!result.success) {
    throw new CawError('INVALID_DATA', source + ' 未通过校验', result.error.issues)
  }
  return result.data
}

export function json(raw: string, source: string): unknown {
  try {
    return JSON.parse(raw)
  } catch {
    throw new CawError('INVALID_JSON', source + ' 不是有效 JSON，请检查内容或合并冲突')
  }
}

const text = z.string().trim().min(1)
export const id = z
  .string()
  .regex(/^[a-z0-9][a-z0-9_-]{0,63}$/, '请使用小写字母、数字、下划线或短横线')
export const priority = z.enum(['low', 'normal', 'high'])
export const relativeFile = text.refine(
  (name) =>
    !/[:\\\x00-\x1f]/.test(name) &&
    name.split('/').every((part) => !['', '.', '..', '.git', '.caw'].includes(part.toLowerCase())),
  '需要项目内的相对文件路径，排除 .git 和 .caw',
)
export const digest = z.string().regex(/^[a-f0-9]{64}$/)
export const reusable = z.strictObject({
  principle: text
    .max(400)
    .refine(
      (s) =>
        !/[\/\\]|[\r\n]|-----BEGIN|(?:token|password|secret|api[_-]?key)\s*[:=]|sk-[\w-]{12,}/i.test(
          s,
        ),
      '请移除路径、密钥或多行样本',
    ),
  skill: id,
  checks: z
    .array(id)
    .min(1)
    .refine((a) => new Set(a).size === a.length),
})
const tracked = z.strictObject({ path: relativeFile, digest: digest.nullable() })
const report = z.strictObject({ agent: text, at: z.iso.datetime() })
const decision = z.strictObject({ summary: text, ref: relativeFile.optional() })
const evidenceInput = z.strictObject({
  check: id.optional(),
  summary: text,
  result: z.enum(['passed', 'failed', 'unverified']),
  inputs: z.array(relativeFile).min(1),
})
const evidence = evidenceInput
  .extend({ inputs: z.array(tracked).min(1), source: report })
  .extend({ scopeDigest: digest.optional() })
export const approvalKind = z.enum(['plan', 'implement', 'accept'])
export const basisList = z.array(relativeFile).refine((xs) => new Set(xs).size === xs.length)
export const rigor = z.enum(['light', 'standard', 'strict'])
export const remedy = z.enum(['evidence', 'rework', 'scope'])
export const template = z.strictObject({
  name: id,
  version: z.int().positive(),
  plan: relativeFile,
  artifact: relativeFile,
  required: basisList.optional(),
  rigor: rigor.optional(),
  checks: z
    .array(id)
    .min(1)
    .refine((a) => new Set(a).size === a.length),
  delivery: z.enum(['local', 'simulation']),
})
const workflow = z.strictObject({
  snapshot: template,
  originalScope: z
    .strictObject({ mode: z.literal('discuss'), authorization: text.optional() })
    .optional(),
  revisions: z
    .array(
      z.strictObject({
        previous: template,
        at: z.iso.datetime(),
        reason: text,
        source: text,
        revision: z.int(),
      }),
    )
    .optional(),
  retestFrom: z.int().nonnegative().optional(),
  stage: z.enum(['plan', 'implement', 'verify', 'accept', 'release', 'done']),
  history: z.array(
    z.strictObject({
      kind: approvalKind,
      remedy: remedy.optional(),
      previousRetest: z.int().nonnegative().optional(),
      reconsider: z.boolean().optional(),
      authorization: text.optional(),
      outcome: z.enum(['approve', 'reject', 'revoke']),
      reason: text,
      source: text,
      at: z.iso.datetime(),
      expires: z.iso.datetime().optional(),
      binding: digest,
      revision: z.int().positive(),
    }),
  ),
  request: z
    .strictObject({
      requestId: z.uuid(),
      artifact: digest,
      binding: digest,
      expires: z.iso.datetime(),
    })
    .optional(),
  receipt: z
    .strictObject({
      requestId: z.uuid(),
      artifact: digest,
      at: z.iso.datetime(),
      registration: digest,
    })
    .optional(),
})
export type Workflow = z.infer<typeof workflow>
const baseline = z.strictObject({
  head: z.string().nullable(),
  inputs: z.array(tracked),
  dirty: z.array(z.strictObject({ path: text, status: z.string() })),
})
export const markdownPath = relativeFile.refine(
  (p) => /\.md$/i.test(p) && !p.split('/').some((c) => c.startsWith('.')),
  '需要项目内非隐藏 Markdown 路径',
)
export const auditItem = z.strictObject({
  area: text,
  source: text,
  status: z.enum(['待核实', '有冲突', '已核实', '不适用']),
  note: text,
})
export const briefSchema = z.strictObject({
  phase: z.enum(phases).optional(),
  version: text.optional(),
  goal: text.optional(),
  audience: text.optional(),
  scenario: text.optional(),
  excluded: text.optional(),
  success: text.optional(),
  questions: z.array(text).optional(),
  focus: text.optional(),
  next: text.optional(),
  priority: priority.optional(),
  risks: z.array(text).optional(),
  milestones: z
    .array(
      z.strictObject({
        name: text,
        version: text.optional(),
        criteria: text.optional(),
        entry: text.optional(),
        remaining: text.optional(),
        lines: z
          .array(id)
          .refine((a) => new Set(a).size === a.length)
          .optional(),
        status: z.enum(['计划中', '进行中', '已完成', '暂缓']),
        ref: markdownPath.optional(),
      }),
    )
    .refine((list) => new Set(list.map((m) => m.name)).size === list.length, '里程碑名称不可重复')
    .optional(),
})
export const classification = z.strictObject({
  purpose: z.enum(purposes),
  status: z.enum(validity),
  lines: z.array(id),
  milestone: text.optional(),
  version: text.optional(),
})
export const eventType = z.enum(eventTypes)
const eventSchema = z.strictObject({
  id: z.uuid(),
  type: eventType,
  title: text,
  reason: text,
  at: z.iso.datetime(),
  source: text,
  ref: markdownPath.optional(),
  digest: digest.optional(),
  supersedes: z.uuid().optional(),
})
export const projectSchema = z.strictObject({
  schemaVersion: z.literal(1),
  id: z.uuid(),
  name: text,
  brief: briefSchema.optional(),
  anchor: z
    .strictObject({
      at: z.iso.datetime(),
      head: z.string().nullable(),
      branch: z.string().nullable(),
      dirty: digest,
      files: z.array(tracked),
      lines: z.record(id, z.int()),
      events: z.int().nonnegative().optional(),
    })
    .optional(),
  events: z.array(eventSchema).optional(),
  documents: z.array(classification.extend({ path: markdownPath, digest })).optional(),
  origin: z
    .strictObject({ idea: id, summary: text, unknowns: z.array(text), reason: text, source: text })
    .optional(),
  adoption: z
    .strictObject({
      source: text,
      refs: z.array(relativeFile),
      gaps: z.array(text),
      migration: digest,
      checklist: z.array(auditItem).optional(),
      baseline: z.array(tracked).optional(),
      state: z.enum(['partial', 'verified']),
      resolution: text.optional(),
      verification: z
        .strictObject({
          line: id,
          revision: z.int(),
          evidence: text,
          at: z.iso.datetime(),
          resolved: text.optional(),
        })
        .optional(),
    })
    .optional(),
})
export const createSchema = z
  .strictObject({
    id,
    goal: text,
    next: text,
    mode: z.enum(['discuss', 'implement']).default('discuss'),
    authorization: text.optional(),
    inputs: z.array(relativeFile).default([]),
    decisions: z.array(decision).default([]),
  })
  .refine((d) => d.mode !== 'implement' || d.authorization, '实施模式必须记录本次用户授权依据')

const workStatus = z.enum(['ready', 'active', 'pauseRequested', 'paused', 'completed', 'closed'])
export const workSchema = z.strictObject({
  schemaVersion: z.literal(1),
  projectId: z.uuid(),
  id,
  goal: text,
  next: text,
  priority,
  workflow: workflow.optional(),
  predecessor: z.strictObject({ id, revision: z.int().positive() }).optional(),
  reviews: z
    .array(
      z.strictObject({ fingerprint: digest, reason: text, source: text, at: z.iso.datetime() }),
    )
    .optional(),
  closure: z
    .strictObject({ reason: text, source: text, at: z.iso.datetime(), successor: id.optional() })
    .optional(),
  reuse: reusable.extend({ asset: id, version: digest }).optional(),
  source: text.optional(),
  revision: z.int().positive(),
  status: workStatus,
  transitions: z
    .array(
      z.strictObject({
        at: z.iso.datetime(),
        revision: z.int().positive(),
        status: workStatus,
        stage: workflow.shape.stage.optional(),
      }),
    )
    .optional(),
  scope: z.discriminatedUnion('mode', [
    z.strictObject({ mode: z.literal('discuss'), authorization: text.optional() }),
    z.strictObject({ mode: z.literal('implement'), authorization: text }),
  ]),
  progress: z.string(),
  decisions: z.array(decision.extend({ source: report, digest: digest.nullable().optional() })),
  evidence: z.array(evidence),
  baseline,
  lastReport: report.nullable(),
})
export type Work = z.infer<typeof workSchema>
export type Project = z.infer<typeof projectSchema>
export type Baseline = Work['baseline']
export type Tracked = Baseline['inputs'][number]

export const expected = z.string().regex(/^[1-9][0-9]*:[a-f0-9]{64}$/)
export const updateSchema = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('checkpoint'),
    expected,
    agent: text,
    progress: text,
    next: text,
    decisions: z.array(decision).default([]),
    evidence: z.array(evidenceInput).default([]),
    inputs: z.array(relativeFile).default([]),
  }),
  z.strictObject({ action: z.literal('pause'), expected }),
  z.strictObject({ action: z.literal('ack-pause'), expected, agent: text }),
  z.strictObject({ action: z.literal('resume'), expected }),
  z.strictObject({ action: z.literal('priority'), expected, priority }),
])

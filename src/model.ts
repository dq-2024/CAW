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
export const template = z.strictObject({
  name: id,
  version: z.int().positive(),
  plan: relativeFile,
  artifact: relativeFile,
  checks: z
    .array(id)
    .min(1)
    .refine((a) => new Set(a).size === a.length),
  delivery: z.enum(['local', 'simulation']),
})
const workflow = z.strictObject({
  snapshot: template,
  stage: z.enum(['plan', 'implement', 'verify', 'accept', 'release', 'done']),
  history: z.array(
    z.strictObject({
      kind: approvalKind,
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
export const projectSchema = z.strictObject({
  schemaVersion: z.literal(1),
  id: z.uuid(),
  name: text,
  origin: z
    .strictObject({ idea: id, summary: text, unknowns: z.array(text), reason: text, source: text })
    .optional(),
  adoption: z
    .strictObject({
      source: text,
      refs: z.array(relativeFile),
      gaps: z.array(text),
      migration: digest,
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

export const workSchema = z.strictObject({
  schemaVersion: z.literal(1),
  projectId: z.uuid(),
  id,
  goal: text,
  next: text,
  priority,
  workflow: workflow.optional(),
  reuse: reusable.extend({ asset: id, version: digest }).optional(),
  source: text.optional(),
  revision: z.int().positive(),
  status: z.enum(['ready', 'active', 'pauseRequested', 'paused', 'completed']),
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

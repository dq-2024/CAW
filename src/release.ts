import { verify } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { z } from 'zod'
import { CawError, digest, id, parse, expected, type Work } from './model.js'
import { local, sha, Store } from './store.js'
import { gates } from './workflow.js'

export const requestSchema = z.strictObject({
  action: z.literal('register-test-artifact'),
  target: z.literal('isolated-test'),
  projectId: z.uuid(),
  workId: id,
  requestId: z.uuid(),
  artifact: digest,
  binding: digest,
  expires: z.iso.datetime(),
})
export type Request = z.infer<typeof requestSchema>
export const receiptSchema = z.strictObject({
  request: requestSchema,
  at: z.iso.datetime(),
  signature: z.base64(),
})
export const registration = (r: Request) => sha(JSON.stringify(parse(requestSchema, r)))

export function proposal(root: string, w: Work, executedAt?: number) {
  const f = w.workflow
  if (!f?.request || f.stage !== 'release' || f.snapshot.delivery !== 'simulation')
    throw new CawError('NO_REQUEST', '没有待处理的模拟发布请求')
  // A delayed, authenticated receipt describes a past action. Check its
  // execution time, but still require the same request and unchanged inputs.
  const state = gates(root, w, executedAt)
  if (state.issues.length) throw new CawError('BLOCKED', '请核对过期或缺失的依据', state.issues)
  return parse(requestSchema, {
    action: 'register-test-artifact',
    target: 'isolated-test',
    projectId: w.projectId,
    workId: w.id,
    ...f.request,
  })
}

// This envelope is for a test artifact only. No repository paths go to the executor.
export function envelope(store: Store, key: string) {
  const { work } = store.get(key)
  const request = proposal(store.root, work)
  const bytes = readFileSync(local(store.root, work.workflow!.snapshot.artifact))
  if (sha(bytes) !== request.artifact) throw new CawError('CHANGED', '测试产物已变化')
  return { request, content: bytes.toString('base64') }
}

export function attachReceipt(
  store: Store,
  key: string,
  token: unknown,
  input: unknown,
  publicKey: string,
) {
  const receipt = parse(receiptSchema, input)
  const { request, at, signature } = receipt
  const registrationId = registration(request)
  if (
    !verify(
      null,
      Buffer.from(registrationId + ' ' + at),
      publicKey,
      Buffer.from(signature, 'base64'),
    )
  )
    throw new CawError('INVALID_RECEIPT', '回执签名无效')
  return store.save(key, parse(expected, token), (w) => {
    if (
      !w?.workflow ||
      registration(proposal(store.root, w, Date.parse(at))) !== registrationId ||
      Date.parse(at) >= Date.parse(request.expires)
    )
      throw new CawError('MISMATCH', '回执与当前申请不一致')
    w.workflow.receipt = {
      requestId: request.requestId,
      artifact: request.artifact,
      at,
      registration: registrationId,
    }
    w.workflow.stage = 'done'
    w.status = 'completed'
    return w
  })
}

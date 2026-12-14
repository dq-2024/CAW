// Test registration only. Run under the trusted executor identity, outside the project.
// Each private record IS the simulated target. Its signed receipt is committed
// together with the consumption of a single approval in one atomic rename.
import { generateKeyPairSync, sign } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync, statSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { CawError, json, parse } from './model.js'
import { commit, sha } from './store.js'
import { registration, requestSchema, receiptSchema } from './release.js'

const entry = z.strictObject({
  request: requestSchema,
  approvedAt: z.iso.datetime(),
  revokedAt: z.iso.datetime().optional(),
  receipt: receiptSchema.optional(),
})
const packet = z.strictObject({ request: requestSchema, content: z.base64() })

export function initRegistry(directory: string) {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  mkdirSync(directory, { mode: 0o700 })
  writeFileSync(
    join(directory, 'signing.pem'),
    privateKey.export({ type: 'pkcs8', format: 'pem' }),
    { mode: 0o600, flag: 'wx' },
  )
  return publicKey.export({ type: 'spki', format: 'pem' }).toString()
}

export class Registry {
  private readonly dir: string
  constructor(directory: string) {
    this.dir = realpathSync(directory)
    const stat = statSync(this.dir)
    if (
      !stat.isDirectory() ||
      !process.getuid ||
      stat.uid !== process.getuid() ||
      (stat.mode & 0o077) !== 0
    )
      throw new CawError('NOT_OWNER', '仅允许执行身份使用私有登记目录')
  }
  private file(requestId: string) {
    return join(this.dir, parse(z.uuid(), requestId) + '.json')
  }
  lookup(requestId: string) {
    return parse(entry, json(readFileSync(this.file(requestId), 'utf8'), 'registry'))
  }
  approve(data: unknown, confirmation: string) {
    const request = parse(requestSchema, data)
    if (registration(request) !== confirmation)
      throw new CawError('MISMATCH', '确认摘要与申请不匹配')
    return commit(this.file(request.requestId), (raw) => {
      if (raw !== undefined) throw new CawError('EXISTS', '不可覆盖已处理的申请')
      const remaining = Date.parse(request.expires) - Date.now()
      if (remaining <= 0 || remaining > 900000)
        throw new CawError('EXPIRED', '批准期限须在未来 15 分钟内')
      return { request, approvedAt: new Date().toISOString() }
    }).value
  }
  revoke(requestId: string) {
    return commit(this.file(requestId), (raw) => {
      const record = this.decode(raw)
      if (record.receipt) throw new CawError('CONSUMED', '登记已完成，不能撤销已发生的动作')
      record.revokedAt ??= new Date().toISOString()
      return record
    }).value
  }
  private decode(raw?: string) {
    if (!raw) throw new CawError('NOT_APPROVED', '执行端没有批准该申请')
    return parse(entry, json(raw, 'registry'))
  }
  execute(input: unknown) {
    const { request, content } = parse(packet, input)
    const hash = registration(request)
    if (sha(Buffer.from(content, 'base64')) !== request.artifact)
      throw new CawError('CHANGED', '实际产物摘要与申请不符')
    const file = this.file(request.requestId)
    try {
      return commit(file, (raw) => {
        const current = this.decode(raw)
        if (registration(current.request) !== hash) throw new CawError('MISMATCH', '授权范围不一致')
        if (current.receipt) throw new Replay(current.receipt)
        if (current.revokedAt) throw new CawError('REVOKED', '批准已撤销')
        const key = readFileSync(join(this.dir, 'signing.pem'))
        const at = new Date().toISOString()
        if (Date.parse(at) >= Date.parse(request.expires))
          throw new CawError('EXPIRED', '批准已过期')
        const signature = sign(null, Buffer.from(hash + ' ' + at), key).toString('base64')
        return { ...current, receipt: { request, at, signature } }
      }).value.receipt
    } catch (error) {
      if (error instanceof Replay) return error.receipt
      throw error
    }
  }
}
class Replay extends Error {
  constructor(readonly receipt: z.infer<typeof receiptSchema>) {
    super('already registered')
  }
}

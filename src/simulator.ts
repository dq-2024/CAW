// Deliberately separate from the caw bin. Only the trusted test operator
// invokes this process. Never expose approval operations to the requester.
import { readFileSync } from 'node:fs'
import { CawError, json, parse } from './model.js'
import { initRegistry, Registry } from './registry.js'
import { registration, requestSchema } from './release.js'

function main() {
  const [directory, cmd, arg] = process.argv.slice(2)
  if (!directory || !cmd) throw new CawError('USAGE', '需要私有目录和操作')
  if (cmd === 'init') return initRegistry(directory)
  const registry = new Registry(directory)
  const input = () => json(readFileSync(0, 'utf8'), 'stdin')
  switch (cmd) {
    case 'review': {
      const request = parse(requestSchema, input())
      return { request, confirmation: registration(request) }
    }
    case 'approve':
      return registry.approve(input(), arg ?? '')
    case 'revoke':
      return registry.revoke(arg ?? '')
    case 'lookup':
      return registry.lookup(arg ?? '')
    case 'execute':
      return registry.execute(input())
    default:
      throw new CawError('USAGE', '需要 init、review、approve、revoke、execute 或 lookup')
  }
}
try {
  const result = main()
  console.log(typeof result === 'string' ? result : JSON.stringify(result, null, 2))
} catch (e) {
  console.error(
    JSON.stringify({
      code: (e as NodeJS.ErrnoException).code ?? 'ERROR',
      message: (e as Error).message,
    }),
  )
  process.exitCode = 1
}

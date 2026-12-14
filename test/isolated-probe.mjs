import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { randomUUID, createHash } from 'node:crypto'

// Only the test driver switches identity. Child processes cannot select a UID.
const executor = 10003
const privateDir = '/tmp/protected'
const operator = ['/app/dist/simulator.js', privateDir]
const run = (uid, args, input, code) => {
  const child = spawnSync(process.execPath, args, {
    uid,
    gid: uid,
    cwd: '/tmp',
    encoding: 'utf8',
    input: JSON.stringify(input),
    env: { PATH: '/usr/local/bin:/usr/bin:/bin' },
    timeout: 5000,
  })
  assert.equal(child.status, code ? 1 : 0, child.error?.message || child.stderr || child.stdout)
  if (code) assert.equal(JSON.parse(child.stderr).code, code)
  return child.stdout
}
const service = (args, data, code) => run(executor, [...operator, ...args], data, code)
const publicKey = service(['init'])
const content = Buffer.from('M2 fixture')
const request = {
  action: 'register-test-artifact',
  target: 'isolated-test',
  projectId: randomUUID(),
  workId: 'sample',
  requestId: randomUUID(),
  binding: 'b'.repeat(64),
  artifact: createHash('sha256').update(content).digest('hex'),
  expires: new Date(Date.now() + 300000).toISOString(),
}
const packet = { request, content: content.toString('base64') }
const { confirmation } = JSON.parse(service(['review'], request))
const entry = privateDir + '/' + request.requestId + '.json'
for (const uid of [10001, 10002]) {
  run(uid, [
    '-e',
    `
    const fs=require('node:fs'),assert=require('node:assert/strict')
    const [entry,key]=process.argv.slice(1)
    assert.throws(()=>fs.readFileSync(key),{code:'EACCES'})
    assert.throws(()=>fs.writeFileSync(entry,'forged'),{code:'EACCES'})
    assert.throws(()=>fs.writeFileSync('/app/dist/simulator.js','fake'),e=>['EACCES','EROFS'].includes(e.code))
    assert.throws(()=>process.setuid(10003),{code:'EPERM'})
    assert.equal(fs.existsSync('/var/run/docker.sock'),false)
  `,
    entry,
    privateDir + '/signing.pem',
  ])
  run(uid, [...operator, 'approve', confirmation], request, 'NOT_OWNER')
  console.log(
    'uid',
    uid,
    'denied: key read, target write, executor edits, identity switch, self-approval',
  )
}
service(['execute'], packet, 'NOT_APPROVED')
service(['approve', confirmation], request)
service(['execute'], { ...packet, content: 'QQ==' }, 'CHANGED')
assert.ok(!JSON.parse(service(['lookup', request.requestId])).receipt)
const receipt = JSON.parse(service(['execute'], packet))
assert.deepEqual(JSON.parse(service(['lookup', request.requestId])).receipt, receipt)
assert.deepEqual(JSON.parse(service(['execute'], packet)), receipt)
assert.ok(publicKey.includes('PUBLIC KEY'))
console.log('uid', executor, 'one signed registration; lookup and replay matched')

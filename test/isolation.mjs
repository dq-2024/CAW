// Optional. Mount only built modules, Zod and this test, never the checkout or Docker socket.
import { mkdtempSync, cpSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'

const dir = mkdtempSync(join(tmpdir(), 'caw-isolation-'))
try {
  cpSync('dist', join(dir, 'dist'), { recursive: true })
  cpSync('node_modules/zod', join(dir, 'node_modules/zod'), { recursive: true, dereference: true })
  cpSync('test/isolated-probe.mjs', join(dir, 'probe.mjs'))
  cpSync('package.json', join(dir, 'package.json'))
  execFileSync(
    'docker',
    [
      'run',
      '--rm',
      '--network=none',
      '--read-only',
      '--security-opt=no-new-privileges',
      '--cap-drop=ALL',
      '--cap-add=SETUID',
      '--cap-add=SETGID',
      '--tmpfs',
      '/tmp:rw,noexec,nosuid,nodev,mode=1777,size=16m',
      '--mount',
      'type=bind,source=' + dir + ',target=/app,readonly',
      'node:24-alpine',
      'node',
      '/app/probe.mjs',
    ],
    { stdio: 'inherit', timeout: 60000 },
  )
} finally {
  rmSync(dir, { recursive: true, force: true })
}

import { execFileSync } from 'node:child_process'
import { lstatSync, readFileSync } from 'node:fs'
import type { Baseline, Tracked, Work } from './model.js'
import { local, sha } from './store.js'

function git(cwd: string, args: string[]) {
  try {
    return execFileSync('git', ['--no-optional-locks', '-c', 'core.fsmonitor=false', ...args], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 5000,
      maxBuffer: 8 * 1024 * 1024,
    })
  } catch {
    return null
  }
}

export function repository(root: string) {
  const raw = git(root, ['status', '--porcelain=v1', '--no-renames', '-z', '-uall', '--', '.'])
  if (raw === null) return { available: false, head: null, branch: null, dirty: [] }
  const head = git(root, ['rev-parse', '--verify', 'HEAD'])?.trim() ?? null
  const branch = git(root, ['symbolic-ref', '--quiet', '--short', 'HEAD'])?.trim() ?? null
  const prefix = git(root, ['rev-parse', '--show-prefix'])?.trim() ?? ''
  const dirty = raw
    .split('\0')
    .filter(Boolean)
    .map((entry) => ({
      path: entry.slice(3 + prefix.length),
      status: entry.slice(0, 2),
    }))
    .filter(({ path }) => !path.startsWith('.caw/'))
  return { available: true, head, branch, dirty }
}

export function track(root: string, paths: string[]): Tracked[] {
  return [...new Set(paths)].map((path) => {
    const file = local(root, path)
    const exists = lstatSync(file, { throwIfNoEntry: false })?.isFile()
    return { path, digest: exists ? sha(readFileSync(file)) : null }
  })
}

export function snapshot(root: string, paths: string[]): Baseline {
  const { head, dirty } = repository(root)
  return { head, dirty, inputs: track(root, paths) }
}

function compare(before: Tracked[], now: Map<string, string | null>) {
  return before.map(({ path, digest }) => {
    const current = now.get(path)
    const state =
      current == null
        ? 'missing'
        : digest === null
          ? 'unknown'
          : current === digest
            ? 'same'
            : 'changed'
    return { path, state, previous: digest, current: current ?? null }
  })
}

export function inspect(root: string, work: Work, gitState = repository(root)) {
  const { baseline, evidence } = work
  const decisions = work.decisions.flatMap((d) =>
    d.ref ? [{ path: d.ref, digest: d.digest ?? null }] : [],
  )
  const paths = [...baseline.inputs, ...decisions, ...evidence.flatMap((e) => e.inputs)].map(
    (input) => input.path,
  )
  const current = new Map(track(root, paths).map(({ path, digest }) => [path, digest]))
  const inputs = compare(baseline.inputs, current)
  const checks = evidence.map((e) => {
    const files = compare(e.inputs, current)
    const state = files.some((f) => f.state === 'changed')
      ? 'stale'
      : files.every((f) => f.state === 'same')
        ? 'current'
        : 'unknown'
    return { summary: e.summary, state, files }
  })
  return { git: gitState, inputs, decisions: compare(decisions, current), checks }
}

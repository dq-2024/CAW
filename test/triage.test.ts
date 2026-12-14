import { it, expect } from 'vitest'
import { makeDemo } from '../src/demo.js'
import { Workspace } from '../src/workspace.js'
import { state, needs, followUp } from '../web/data.js'
import { rmSync } from 'node:fs'

it('routes by current permission and never assigns a human gate to an agent', () => {
  const dir = makeDemo()
  try {
    const project = new Workspace(dir).snapshot().projects[1]!
    const line = project.lines.find((l) => l.work.id === 'csv-export')!
    expect(state(line)).toBe('agent')
    expect(needs(line)).toBe(false)
    expect(followUp({ line, project }).files.map((f) => f.path)).toEqual([
      'docs/csv-export-result.md',
    ])
    const g = line.gates!
    for (const reason of ['missing', 'failed', 'unverified', 'stale']) {
      g.issues = ['check.regression.' + reason]
      expect(state(line)).toBe('agent')
    }
    g.canImplement = false
    g.issues.push('implement.expired')
    expect(state(line)).toBe('review')
    expect(needs(line)).toBe(true)
    g.issues = ['plan.missingFile']
    expect(state(line)).toBe('blocked')
    expect(needs(line)).toBe(false)
    expect(followUp({ line, project }).instruction).toContain('只分析')
    line.work.status = 'paused'
    expect(state(line)).toBe('paused')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

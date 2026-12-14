import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { init, Store } from './store.js'
import { Workspace } from './workspace.js'
import { create, update } from './core.js'
import { workflowUpdate, gates } from './workflow.js'
import { collect, explore } from './lifecycle.js'

// Isolated, editable examples use the same write paths as real work lines.
export function makeDemo() {
  const dir = mkdtempSync(join(tmpdir(), 'caw-demo-'))
  const space = new Workspace(dir)
  function project(folder: string, name: string) {
    const root = join(dir, folder)
    mkdirSync(join(root, 'docs'), { recursive: true })
    init(root, name)
    space.manage({ action: 'register', root, version: space.read().version })
    writeFileSync(
      join(root, 'README.md'),
      '# ' + name + '\n\n本项目仅用于演示工作台。所有内容均为示例，可自由尝试操作。',
    )
    return new Store(root)
  }
  function sample(
    s: Store,
    key: string,
    goal: string,
    progress: string,
    next: string,
    agent: string,
    stage: string,
    mins: number,
    high = false,
  ) {
    const plan = 'docs/' + key + '.md',
      artifact = 'docs/' + key + '-result.md'
    const put = (path: string, body: string) => writeFileSync(join(s.root, path), body)
    const title = goal + '方案'
    if (stage === 'active') put(artifact, '# ' + goal + '样例\n\n准备中')
    put(
      plan,
      '# ' +
        title +
        '\n\n' +
        progress +
        '\n\n## 本次范围\n\n' +
        next +
        '\n\n## 验收标准\n\n- 保留已有用户数据\n- 核对主要场景与异常路径\n- 检查返回后能否继续原有操作\n\n## 交付方式\n\n仅供本地体验。参考[项目说明](../README.md)。',
    )
    const expected = () => s.get(key).token
    const change = (action: string, opts = {}) =>
      workflowUpdate(s, key, { action, expected: expected(), ...opts })
    const approve = (kind: 'plan' | 'implement' | 'accept') =>
      change('decision', {
        kind,
        outcome: 'approve',
        source: '演示用户',
        reason: '同意当前范围',
        binding: gates(s.root, s.get(key).work).bindings[kind],
      })
    create(
      s,
      {
        id: key,
        goal,
        next,
        mode: 'implement',
        authorization: '限演示项目的本地开发与验证',
        inputs: [plan],
      },
      agent,
    )
    change('configure', {
      template: {
        name: 'change',
        version: 1,
        plan,
        artifact,
        checks: ['regression'],
        delivery: 'local',
      },
    })
    if (stage !== 'plan') {
      approve('plan')
      change('advance')
    }
    if (!['plan', 'implement'].includes(stage)) {
      approve('implement')
      change('advance')
    }
    const evidence = []
    if (['accept', 'done', 'stale'].includes(stage)) {
      put(
        artifact,
        '# ' +
          goal +
          '验证报告\n\n' +
          progress +
          '\n\n| 场景 | 结果 |\n| --- | --- |\n| 核心操作 | 通过 |\n| 异常恢复 | 通过 |\n\n[返回方案](./' +
          key +
          '.md)',
      )
      evidence.push({
        summary: '主要场景回归',
        check: 'regression',
        inputs: [artifact, plan],
        result: 'passed',
      })
    }
    update(s, key, {
      expected: expected(),
      action: 'checkpoint',
      agent,
      progress,
      next,
      evidence,
      decisions: [{ summary: '首版仅提供本地体验', ref: plan }],
    })
    if (high) update(s, key, { expected: expected(), action: 'priority', priority: 'high' })
    if (stage === 'accept' || stage === 'done') change('advance')
    if (stage === 'paused') {
      update(s, key, { expected: expected(), action: 'pause' })
      update(s, key, { expected: expected(), action: 'ack-pause', agent })
    }
    // Use relative timestamps for the fictional reports only.
    s.save(key, expected(), (w) => {
      w!.lastReport!.at = new Date(Date.now() - mins * 60000).toISOString()
      return w!
    })
    if (stage === 'stale') put(artifact, '# 修订后的导出样本\n\n字段顺序已调整，需要重新核对。')
    if (stage === 'done') {
      approve('accept')
      change('advance')
    }
  }
  const a = project('trail', '山径 · 徒步助手')
  sample(
    a,
    'offline-map',
    '离线地图缓存',
    '已整理弱网场景和分区缓存方案。',
    '确认离线区域与缓存容量上限。',
    'Codex',
    'plan',
    6,
    true,
  )
  sample(
    a,
    'track',
    '轨迹断点续录',
    '已验证后台切换和中断恢复。',
    '体验续录流程并验收。',
    'OpenCode',
    'accept',
    28,
  )
  sample(
    a,
    'route-share',
    '路线分享卡片',
    '完成路线封面和海拔曲线。',
    '本地交付完成。',
    'Codex',
    'done',
    180,
  )
  const b = project('tide', '潮汐日志')
  sample(
    b,
    'csv-export',
    '钓获记录导出',
    '导出字段调整后，原有验证结果已过期。',
    '核对字段并重新执行回归。',
    'OpenCode',
    'stale',
    15,
    true,
  )
  sample(
    b,
    'sync',
    '多设备同步',
    '已确定优先支持手动同步。',
    '比较两种冲突处理方式。',
    'Codex',
    'paused',
    240,
  )
  const c = project('studio', '像素工坊')
  sample(
    c,
    'batch',
    '批量裁切预览',
    '已确认裁切边界和预览交互。',
    '确认授权后在本地实施。',
    'Codex',
    'implement',
    47,
  )
  sample(
    c,
    'palette',
    '调色板管理',
    '已完成颜色分组设计，正在准备样例。',
    '验证颜色排序。',
    'OpenCode',
    'active',
    84,
  )
  explore(dir, dir, 'trail-notes', {
    action: 'capture',
    title: '语音记录徒步见闻',
    source: '演示样本',
    reason: '单手操作时希望快速记录沿途信息。',
    hypotheses: ['离线语音笔记能减少停留时间。'],
    unknowns: ['何时需要定位和文字整理？'],
  })
  const sampleAsset = {
    work: 'route-share',
    skill: 'caw-handoff',
    principle: '先在本地验证核心路径，再考虑增加服务。',
  }
  const preview = collect(dir, a.root, 'local-check', sampleAsset)
  if ('confirmation' in preview)
    collect(dir, a.root, 'local-check', { ...sampleAsset, confirm: preview.confirmation })
  return dir
}

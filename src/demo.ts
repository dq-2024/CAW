import { randomUUID } from 'node:crypto'
import type { Project } from './model.js'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { init, Store, sha, commit, local } from './store.js'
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
    if (stage === 'stale') put(artifact, '# 修订后的导出样本\n\n字段顺序已调整，需要重新核对。')

    // Only the isolated demo rewrites event times to simulate earlier work.
    s.save(key, expected(), (w) => {
      const at = new Date(Date.now() - mins * 60000).toISOString()
      for (const t of [
        ...(w!.transitions ?? []),
        ...w!.workflow!.history,
        w!.lastReport!,
        ...w!.decisions.map((d) => d.source),
        ...w!.evidence.map((e) => e.source),
      ])
        t.at = at
      return w!
    })
    if (stage === 'done') {
      approve('accept')
      change('advance')
      s.save(key, expected(), (w) => {
        const at = w!.lastReport!.at
        for (const t of [...(w!.transitions ?? []), ...w!.workflow!.history]) t.at = at
        return w!
      })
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
  function profile(
    s: Store,
    brief: NonNullable<Project['brief']>,
    decision: string,
    reason: string,
  ) {
    const ref = 'docs/requirements.md'
    const body =
      '# ' +
      s.project.name +
      ' · 产品需求\n\n## 版本目标\n\n' +
      brief.goal +
      '\n\n## 当前范围\n\n' +
      brief.focus +
      '\n\n## 取舍\n\n' +
      decision +
      '。' +
      reason
    const previous = '# 初版需求草案\n\n早期设想已由[当前需求](./requirements.md)替代。'
    writeFileSync(join(s.root, ref), body)
    writeFileSync(join(s.root, 'docs/notes.md'), previous)
    const event = { ref, digest: sha(body), source: '演示用户', reason }
    commit(local(s.root, '.caw/project.json'), () => ({
      ...s.project,
      brief,
      events: [
        {
          ...event,
          id: randomUUID(),
          type: '阶段',
          title: '进入' + brief.phase,
          at: new Date(Date.now() - 4 * 86400000).toISOString(),
        },
        {
          ...event,
          id: randomUUID(),
          type: '决策',
          title: decision,
          at: new Date(Date.now() - 86400000).toISOString(),
        },
      ],
      documents: [
        {
          path: ref,
          digest: sha(body),
          status: '当前有效',
          purpose: '产品需求',
          lines: [],
          version: brief.version,
          milestone: brief.milestones?.[1]?.name,
        },
        {
          path: 'docs/notes.md',
          digest: sha(previous),
          status: '已替代',
          purpose: '产品需求',
          lines: [],
        },
      ],
    }))
  }
  profile(
    a,
    {
      phase: 'MVP 开发',
      audience: '周末徒步者',
      scenario: '无网络的山路上查看路线',
      success: '下载区域可离线浏览，轨迹中断后可接续',
      excluded: '跨设备同步',
      questions: ['单个下载区域容量上限是多少？'],
      version: 'v0.3',
      priority: 'high',
      goal: '让徒步者在无信号的山路上也能看地图、记轨迹',
      focus: '完成离线缓存与轨迹中断恢复。',
      next: '确认缓存上限，验收续录流程。',
      risks: ['大范围地图可能占满设备存储。'],
      milestones: [
        {
          name: 'M1 · 路线分享',
          status: '已完成',
          version: 'v0.2',
          lines: ['route-share'],
          criteria: '封面和曲线可在本地查看',
          entry: 'docs/route-share-result.md',
          ref: 'docs/route-share-result.md',
        },
        {
          name: 'M2 · 离线可用',
          status: '进行中',
          version: 'v0.3',
          lines: ['offline-map', 'track'],
          criteria: '离线浏览已选区域，中断后可继续记录轨迹',
          remaining: '在山路上复测存储和耗电',
          ref: 'docs/requirements.md',
        },
        { name: 'M3 · 路测验收', status: '计划中' },
      ],
    },
    '优先支持分区下载',
    '整张地图体积过大，首版只下载计划路线附近的区域。',
  )
  profile(
    b,
    {
      phase: '持续迭代',
      version: 'v1.2',
      priority: 'normal',
      goal: '让钓友随时记录和导出钓获',
      focus: '统一导出字段与顺序。',
      next: '重新核对样本并回归。',
      risks: ['旧版表格可能错列。'],
    },
    '暂缓自动同步',
    '先验证多设备冲突处理。',
  )
  profile(
    c,
    {
      phase: '原型验证',
      version: 'v0.1',
      priority: 'low',
      goal: '一次完成整组像素素材的裁切与配色',
      focus: '验证批量预览交互。',
      next: '制作边界样例。',
    },
    '先预览再写入',
    '避免批量覆盖源文件。',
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
    applicability: '适用于可在本机独立完成回归的小型变更。',
    skill: 'caw-handoff',
    principle: '先在本地验证核心路径，再考虑增加服务。',
  }
  const preview = collect(dir, a.root, 'local-check', sampleAsset)
  if ('confirmation' in preview)
    collect(dir, a.root, 'local-check', { ...sampleAsset, confirm: preview.confirmation })
  commit(local(b.root, '.caw/project.json'), () => {
    const project = new Store(b.root).project
    return {
      ...project,
      adoption: {
        source: '演示 · 旧版手工清单',
        refs: ['README.md'],
        gaps: ['旧版导出表格兼容性待核对'],
        migration: sha('demo'),
        state: 'partial',
        baseline: [
          {
            path: 'README.md',
            digest: sha('# 潮汐日志\n\n本项目仅用于演示工作台。所有内容均为示例，可自由尝试操作。'),
          },
        ],
        checklist: [
          {
            area: '现行需求',
            source: 'docs/requirements.md',
            status: '已核实',
            note: '沿用项目中的产品需求',
          },
          {
            area: '导出兼容性',
            source: '旧版表格',
            status: '待核实',
            note: '比对字段次序和导入结果',
          },
        ],
      },
    }
  })
  return dir
}

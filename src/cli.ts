#!/usr/bin/env node
import { readFileSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { CawError, json } from './model.js'
import { init, Store } from './store.js'
import { create, context, update } from './core.js'
import { workflowUpdate, previewRevision } from './workflow.js'
import { attachReceipt, envelope } from './release.js'

const help = `caw · 本地工作线交接

  init [项目名称]
  ui [--workspace <个人目录>] [--port <端口>] [--demo]
  summary [--json] [--stdin]  项目动态摘要与交接基线
  project [--stdin]       项目概览、历史与文档分类
  templates
  idea [id] [--stdin]     Explore · 记录、暂缓、放弃、重启或立项
  build|change <id> --stdin  预览模板并按确认摘要生成工作线
  adopt [--stdin]         只读盘点，或预览并按确认摘要接管
  adoption --stdin        验证接管成果或恢复到接管前
  asset [id] [--stdin]    预览、确认和读取个人资产
  guides [--stdin]        预览安装或卸载共享指引和 Skill
  create <id> --goal <目标> --next <下一步> [--input <文件> ...]
         [--mode discuss|implement] [--authorization <授权依据>]
  list
  context [id 或关键词]
  checkpoint <id> --stdin
  configure|decision|revise|close|ack-change <id> --stdin
  advance|request-release <id> --expected <token>
  release-envelope <id>  （仅测试产物，含文件内容）
  attach-receipt <id> --expected <token> --stdin
  pause|ack-pause|resume <id> --expected <token>
  priority <id> low|normal|high --expected <token>

通用选项  --root <项目根目录>  --agent <报告者>  --json
默认仅讨论。implement 需要已有的本地实施授权，不包含发布。
checkpoint 接收 JSON 对象，必填 expected、agent、progress、next。
expected 使用上次读取的完整 token。冲突后重新核对，不能盲目重试。
`

async function run() {
  const {
    values: o,
    positionals: [cmd, key, arg, ...rest],
  } = parseArgs({
    allowPositionals: true,
    options: {
      root: { type: 'string' },
      workspace: { type: 'string' },
      port: { type: 'string' },
      demo: { type: 'boolean' },
      json: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
      agent: { type: 'string' },
      goal: { type: 'string' },
      next: { type: 'string' },
      mode: { type: 'string' },
      authorization: { type: 'string' },
      input: { type: 'string', multiple: true },
      expected: { type: 'string' },
      stdin: { type: 'boolean' },
    },
  })
  if (!cmd || o.help || cmd === 'help') return help
  if (
    rest.length ||
    (cmd !== 'priority' && arg) ||
    (['project', 'summary', 'list'].includes(cmd) && key)
  )
    throw new CawError('USAGE', '多余参数，请查看 --help')
  const root = resolve(o.root ?? '.')
  if (cmd === 'ui') {
    if (key) throw new CawError('USAGE', '请使用 --workspace 指定个人目录')
    const { start } = await import('./server.js')
    await start(o)
    return
  }
  if (cmd === 'init') return init(root, key ?? basename(root))
  if (cmd === 'guides') {
    if (key) throw new CawError('USAGE', 'guides 使用 --stdin')
    return (await import('./guides.js')).guides(
      root,
      o.stdin ? json(readFileSync(0, 'utf8'), 'stdin') : { action: 'install' },
    )
  }
  if (['templates', 'idea', 'build', 'change', 'adopt', 'adoption', 'asset'].includes(cmd)) {
    if (arg || (['templates', 'adopt', 'adoption'].includes(cmd) && key))
      throw new CawError('USAGE', '多余参数')
    const { catalog, collect, explore, homeOf, startWork, templates } =
      await import('./lifecycle.js')
    const home = homeOf(o.workspace)
    if (cmd === 'templates') return templates
    if (!o.stdin && (cmd === 'idea' || cmd === 'asset'))
      return catalog(home, cmd === 'idea' ? 'ideas' : 'library', key)
    if (cmd === 'adopt' && !o.stdin) return (await import('./adopt.js')).adopt(root)
    if (!o.stdin) throw new CawError('USAGE', cmd + ' 需要 --stdin')
    const body = json(readFileSync(0, 'utf8'), 'stdin')
    if (cmd === 'adopt') return (await import('./adopt.js')).adopt(root, body)
    if (cmd === 'adoption') return (await import('./adopt.js')).adoptionUpdate(root, body)
    if (!key) throw new CawError('USAGE', '需要 ID')
    if (cmd === 'idea') return explore(home, root, key, body)
    if (cmd === 'asset') return collect(home, root, key, body)
    if (cmd === 'build' || cmd === 'change') return startWork(home, root, key, cmd, body)
  }
  const store = new Store(root)
  if (cmd === 'summary') {
    if (o.stdin)
      return (await import('./summary.js')).anchorProject(
        store,
        json(readFileSync(0, 'utf8'), 'stdin'),
      )
    const view = (await import('./workspace.js')).projectView(store)
    return o.json
      ? { projectId: store.project.id, token: view.metadata.token, ...view.summary }
      : view.summary.text
  }
  if (cmd === 'project') return (await import('./project.js')).projectCommand(store, !!o.stdin)
  if (cmd === 'list') return store.list()
  if (cmd === 'context') {
    const ctx = context(store, key)
    if (o.json) return ctx
    const { project, work: w, review: r } = ctx
    const scope =
      w.status === 'completed' || w.status === 'closed'
        ? '工作线已结束'
        : w.status === 'paused' || w.status === 'pauseRequested'
          ? '暂停期间不可实施'
          : w.scope.mode === 'discuss' || ctx.gates?.canImplement === false
            ? '仅讨论和管理文档'
            : '仅授权范围内的本地实施'
    return [
      project.name + ' / ' + w.id + ' · ' + w.status + ' · ' + w.priority,
      '目标  ' + w.goal,
      ...(ctx.project.origin
        ? [
            '立项  ' + ctx.project.origin.summary,
            ...ctx.project.origin.unknowns.map((i) => '未决  ' + i),
          ]
        : []),
      ...(ctx.project.adoption
        ? ['接管  ' + ctx.project.adoption.state + ' · ' + ctx.project.adoption.source]
        : []),
      ...(w.source ? ['来源  ' + w.source] : []),
      ...(w.reuse
        ? ['复用  ' + w.reuse.principle, 'Skill  ' + w.reuse.skill + ' · ' + ctx.skill]
        : []),
      '范围  ' + scope + '，未授权发布',
      '依据  ' + (w.scope.authorization ?? '默认讨论'),
      '进展  ' + (w.progress || '暂无报告'),
      ...(ctx.gates
        ? ['阶段  ' + ctx.gates.stage, '阻塞  ' + (ctx.gates.issues.join('、') || '无')]
        : []),
      '下一步  ' + w.next,
      ...w.decisions.map((d) => '决定  ' + d.summary + (d.ref ? ' · ' + d.ref : '')),
      'Git  ' +
        (r.git.available
          ? [r.git.branch, r.git.head ?? '尚无提交'].filter(Boolean).join(' · ')
          : '不可用，仅核对登记文件'),
      ...r.git.dirty.map((f) => '  ' + f.status + ' ' + f.path),
      ...r.inputs.filter((i) => i.state !== 'same').map((i) => '核对  ' + i.state + ' ' + i.path),
      ...r.decisions
        .filter((i) => i.state !== 'same')
        .map((i) => '决定依据  ' + i.state + ' ' + i.path),
      ...r.checks.map(
        (e, i) => '证据  ' + w.evidence[i]!.result + ' · ' + e.state + ' · ' + e.summary,
      ),
      'token  ' + ctx.token,
      ctx.handoff,
    ].join('\n')
  }
  if (!key) throw new CawError('USAGE', '需要命令和工作线 ID，请查看 --help')
  switch (cmd) {
    case 'release-envelope':
      return envelope(store, key)
    case 'attach-receipt': {
      const pub = process.env.CAW_TEST_PUBLIC_KEY
      if (!o.stdin || !pub)
        throw new CawError('USAGE', '需要 --stdin 和预先信任的 CAW_TEST_PUBLIC_KEY 公钥文件')
      return attachReceipt(
        store,
        key,
        o.expected,
        json(readFileSync(0, 'utf8'), 'stdin'),
        readFileSync(pub, 'utf8'),
      )
    }
    case 'create':
      return create(
        store,
        {
          id: key,
          goal: o.goal,
          next: o.next,
          mode: o.mode,
          inputs: o.input,
          authorization: o.authorization,
        },
        o.agent ?? 'user',
      )
    case 'revise':
    case 'ack-change':
    case 'close':
    case 'configure':
    case 'decision':
    case 'checkpoint': {
      if (!o.stdin) throw new CawError('USAGE', cmd + ' 需要 --stdin')
      const body = json(readFileSync(0, 'utf8'), 'stdin')
      if (!body || typeof body !== 'object' || Array.isArray(body) || 'action' in body)
        throw new CawError('INVALID_DATA', '需要不含 action 的进展对象')
      if (cmd === 'revise' && !('binding' in body))
        return previewRevision(store, key, { ...body, action: cmd })
      const apply = cmd === 'checkpoint' ? update : workflowUpdate
      return apply(store, key, { ...body, action: cmd })
    }
    case 'advance':
    case 'request-release':
      return workflowUpdate(store, key, { action: cmd, expected: o.expected })
    case 'priority':
      return update(store, key, { action: cmd, expected: o.expected, priority: arg })
    case 'ack-pause':
      return update(store, key, { action: cmd, expected: o.expected, agent: o.agent })
    case 'resume':
    case 'pause':
      return update(store, key, { action: cmd, expected: o.expected })
    default:
      throw new CawError('USAGE', '未知命令，请查看 --help')
  }
}

try {
  const result = await run()
  if (result !== undefined)
    console.log(typeof result === 'string' ? result : JSON.stringify(result, null, 2))
} catch (error) {
  const e = error as Error & { code?: string }
  console.error(
    JSON.stringify({
      code: e.code ?? 'ERROR',
      message: e.message,
      details: e instanceof CawError ? e.details : undefined,
    }),
  )
  process.exitCode = 1
}

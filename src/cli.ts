#!/usr/bin/env node
import { readFileSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { CawError, json } from './model.js'
import { init, Store, discover } from './store.js'
import { create, context, update } from './core.js'
import { workflowUpdate, previewRevision } from './workflow.js'
import { attachReceipt, envelope } from './release.js'

const help = `caw · 本地工作线交接

  caw                     打开工作台，自动定位当前副本
  setup [项目名称] [--goal <目标>] [--preview] [--confirm <摘要>] [--skip-guides]
  doctor [--fix]          检查环境，补齐登记和缺失指引
  stop                    停止此个人空间的工作台
  rollback | uninstall    离线安装包的回退或卸载
  init [项目名称]          初始化并登记。--local-only 仅创建项目记录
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
      preview: { type: 'boolean' },
      confirm: { type: 'string' },
      'skip-guides': { type: 'boolean' },
      fix: { type: 'boolean' },
      'local-only': { type: 'boolean' },
      'no-open': { type: 'boolean' },
      version: { type: 'boolean' },
    },
  })
  if (o.help || cmd === 'help') return help
  if (o.version)
    return JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version
  if (
    rest.length ||
    (cmd !== 'priority' && arg) ||
    (['project', 'summary', 'list'].includes(cmd ?? '') && key)
  )
    throw new CawError('USAGE', '多余参数，请查看 --help')
  const directory = resolve(o.root ?? '.')
  const personal = resolve(
    o.workspace ?? process.env.CAW_HOME ?? resolve((await import('node:os')).homedir(), '.caw'),
  )
  const root = ['idea', 'init', 'adopt', 'templates', 'ui', 'doctor', 'stop', 'setup'].includes(
    cmd ?? '',
  )
    ? directory
    : discover(directory, personal)
  if (!cmd || cmd === 'open' || cmd === 'stop') {
    if (key) throw new CawError('USAGE', '请使用 --root 指定目录')
    const { launch, stop } = await import('./launcher.js')
    if (cmd === 'stop') return stop(personal, !!o.demo)
    const result = await launch(personal, root, !!o.demo, !o['no-open'] && !o.json, o.port)
    return o.json ? result : 'CAW · ' + result.url + (result.warning ? ' · ' + result.warning : '')
  }
  if (cmd === 'setup' || cmd === 'doctor') {
    const { setup, doctor } = await import('./setup.js')
    if (cmd === 'doctor') {
      if (key) throw new CawError('USAGE', '请使用 --root 指定目录')
      const report = doctor(personal, directory, !!o.fix)
      const running = await (await import('./launcher.js')).running(personal)
      report.push({
        label: '本地工作台',
        state: running ? '运行中' : '未启动',
        detail: running?.url ?? '运行 caw 打开',
      })
      return o.json
        ? report
        : report.map((r) => r.label + ' · ' + r.state + ' · ' + r.detail).join('\n')
    }
    const args = {
      root: directory,
      name: key,
      goal: o.goal,
      skipGuides: o['skip-guides'],
      confirm: o.confirm,
    }
    let result = setup(personal, args, !o.preview)
    if (o.json) return result
    const view = result.preview
    const lines = [
      'CAW · ' + view.name + ' · ' + view.root,
      ...view.notes,
      ...view.refs.map((path) => '接管参考 · ' + path),
      ...view.changes.map((v) => '新增 · ' + v),
      ...view.preserved.map((v) => '保留 · ' + v),
      ...view.warnings,
    ]
    if (!o.preview && result.needsConfirmation && process.stdin.isTTY) {
      console.log(lines.join('\n'))
      const rl = (await import('node:readline/promises')).createInterface({
        input: process.stdin,
        output: process.stdout,
      })
      try {
        if (
          !['y', 'yes'].includes((await rl.question('确认接入并登记？[y/N] ')).trim().toLowerCase())
        )
          return '已取消，未写入'
      } finally {
        rl.close()
      }
      result = setup(personal, { ...args, confirm: result.confirmation }, true)
      lines.length = 0
    }
    if (!result.entry)
      return [...lines, '预览 · 未写入，核对后运行 caw setup 或由 Agent 代为确认'].join('\n')
    return [
      '已接入 · ' + result.entry.name + ' · ' + result.entry.root,
      ...view.warnings,
      '运行 caw 打开工作台，或 caw summary 查看摘要。',
    ].join('\n')
  }
  if (cmd === 'ui') {
    if (key) throw new CawError('USAGE', '请使用 --workspace 指定个人目录')
    const { start } = await import('./server.js')
    await start(o)
    return
  }
  if (cmd === 'init') {
    if (o['local-only']) return init(root, key ?? basename(root))
    const { setup } = await import('./setup.js')
    const preview = setup(personal, { root, name: key, skipGuides: o['skip-guides'] })
    if (preview.preview.kind === 'managed')
      throw new CawError('EXISTS', '已初始化，请用 caw setup 核对登记')
    if (preview.preview.kind !== 'new' || preview.needsConfirmation)
      throw new CawError('EXISTS', '已有工程，请用 caw setup 预览接管')
    setup(
      personal,
      { root, name: key, skipGuides: o['skip-guides'], confirm: preview.confirmation },
      true,
    )
    return new Store(root).project
  }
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
    if (cmd === 'adopt') {
      const result = (await import('./adopt.js')).adopt(root, body)
      if ('project' in result && !o['local-only']) {
        const { register } = await import('./setup.js')
        const { Workspace } = await import('./workspace.js')
        register(new Workspace(home), new Store(root))
      }
      return result
    }
    if (cmd === 'adoption') return (await import('./adopt.js')).adoptionUpdate(root, body)
    if (!key) throw new CawError('USAGE', '需要 ID')
    if (cmd === 'idea') {
      const result = explore(home, root, key, body)
      if (result.item.state === 'promoted' && !o['skip-guides']) {
        const { setup } = await import('./setup.js')
        const input = { root }
        const plan = setup(home, input)
        if (!plan.preview.warnings.length && plan.preview.preserved.length === 0)
          setup(home, { root, confirm: plan.confirmation }, true)
        else if (plan.preview.warnings.length || plan.preview.changes.length)
          return { ...result, notice: '已立项，保留已有指引。请用 caw setup 预览入口。' }
      }
      return result
    }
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

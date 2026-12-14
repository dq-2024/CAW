import { existsSync, readdirSync, realpathSync, statSync, lstatSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path'
import { z } from 'zod'
import { adopt } from './adopt.js'
import { create } from './core.js'
import { editProject, projectToken } from './project.js'
import { guides } from './guides.js'
import { CawError, digest, parse } from './model.js'
import { discover, init, local, sha, Store } from './store.js'
import { Workspace } from './workspace.js'

const text = z.string().trim().min(1)
const options = z.strictObject({
  root: text.refine(isAbsolute),
  name: text.optional(),
  goal: text.optional(),
  confirm: digest.optional(),
  skipGuides: z.boolean().optional(),
})
export function projectRoot(directory: string, workspace: string) {
  const start = realpathSync(directory)
  const found = discover(start, workspace)
  if (existsSync(join(found, '.caw'))) return found
  for (let parent = start; ; parent = dirname(parent)) {
    if (existsSync(join(parent, '.git'))) return parent
    if (dirname(parent) === parent) break
  }
  return start
}
export function register(space: Workspace, store: Store) {
  const index = space.read()
  const existing = index.projects.find((p) => p.root === store.root)
  if (existing) {
    if (existing.projectId !== store.project.id)
      throw new CawError('MISMATCH', '目录与登记的项目身份不同，请核对副本')
    if (existing.archived) throw new CawError('ARCHIVED', '副本已归档，请在项目库恢复')
    return existing
  }
  return space
    .manage({ action: 'register', version: index.version, root: store.root })
    .projects.find((p) => p.root === store.root)!
}
export function userSkills() {
  return ['.agents/skills/caw', '.claude/skills/caw'].map((dir) => {
    const file = join(homedir(), dir, 'SKILL.md')
    try {
      const installed =
        existsSync(file) &&
        /^name: caw$/m.test(readFileSync(file, 'utf8')) &&
        existsSync(join(dirname(file), 'lifecycle.md'))
      return { file, installed }
    } catch {
      return { file, installed: false }
    }
  })
}
function guidePlan(root: string, skip: boolean) {
  if (skip)
    return {
      warnings: ['跳过项目指引，保留原有入口'],
      changes: [],
      preserved: [],
      confirmation: undefined,
      entriesOnly: true,
    }
  try {
    const entriesOnly = userSkills()[0]!.installed
    const plan = guides(root, { action: 'install', entriesOnly }, true)
    return {
      ...plan,
      entriesOnly,
      warnings:
        plan.preserved.includes('AGENTS.md') &&
        !readFileSync(local(root, 'AGENTS.md'), 'utf8').includes('caw summary')
          ? ['原 AGENTS.md 已保留，使用个人 Skill 或显式调用 CAW']
          : [],
    }
  } catch (e) {
    if (!(e instanceof CawError)) throw e
    return {
      warnings: [e.message + '。保留已有文件，暂不安装项目指引'],
      confirmation: undefined,
      changes: [],
      preserved: [],
      entriesOnly: true,
    }
  }
}
export function setup(home: string, input: unknown, apply = false) {
  const cmd = parse(options, input)
  if (!existsSync(cmd.root) || !statSync(cmd.root).isDirectory())
    throw new CawError('NOT_FOUND', '请选择已有目录')
  const root = projectRoot(cmd.root, home)
  const space = new Workspace(home, true)
  const target = local(root, '.caw')
  if (
    root === dirname(root) ||
    root === realpathSync(homedir()) ||
    !(
      relative(space.directory, root) === '..' ||
      relative(space.directory, root).startsWith('..' + sep)
    ) ||
    target === space.directory ||
    space.directory.startsWith(target + sep) ||
    root.split('/').includes('.git') ||
    root.split('/').includes('.caw')
  )
    throw new CawError('INVALID_DATA', '请选择独立的项目目录，不能使用主目录、个人空间或管理目录')
  const store = existsSync(target) ? new Store(root) : undefined
  const listing = readdirSync(root)
    .filter((n) => !['.git', '.DS_Store'].includes(n))
    .sort()
  const kind = store ? 'managed' : listing.length ? 'adopt' : 'new'
  const index = space.read()
  const existing = index.projects.find((p) => p.root === root)
  if (existing && existing.projectId !== store?.project.id)
    throw new CawError('MISMATCH', '已登记的项目身份与目录不一致，请先核对项目库')
  if (existing?.archived) throw new CawError('ARCHIVED', '该工作副本已归档，请在项目库恢复')
  const name = store?.project.name ?? cmd.name ?? basename(root)
  const scan = kind === 'adopt' ? adopt(root) : undefined
  const inventory = scan && 'files' in scan ? scan : undefined
  const conflicts =
    inventory?.conflicts ??
    (store
      ? (store.project.adoption?.gaps.filter((g) => /AGENTS|CLAUDE|\.claude/.test(g)) ?? [])
      : [])
  const refs = inventory
    ? [
        ...inventory.files.filter(
          (path) =>
            /^(readme(\.md)?|package\.json|pyproject\.toml|cargo\.toml|go\.mod|pom\.xml)$/i.test(
              path,
            ) && !lstatSync(local(root, path)).isSymbolicLink(),
        ),
        ...inventory.documents.filter((path) =>
          /^docs\/(prd|architecture|requirements)\.md$/i.test(path),
        ),
      ]
    : []
  const migration = {
    name,
    refs,
    source: 'CAW 接入盘点',
    gaps: ['请核实产品范围、在途任务及外部依赖', ...conflicts],
    work: [],
    resolution: '保留已有指引，冲突留在接管清单中核对',
  }
  const proposal = inventory ? adopt(root, migration) : undefined
  const guide = guidePlan(root, !!cmd.skipGuides || !!conflicts.length)

  const goal = cmd.goal
  const line = goal ? 'start' : undefined
  if (store && line && store.has(line) && store.get(line).work.goal !== goal)
    throw new CawError('CONFLICT', '已有不同目标的 start 工作线，请单独创建工作线')
  const preview = {
    kind,
    root,
    name,
    goal,
    workspace: space.directory,
    registered: !!existing,
    projectId: store?.project.id,
    changes: [
      ...(!store ? ['.caw/project.json'] : []),
      ...(kind === 'adopt' ? ['.caw/import.sha256'] : []),
      ...(guide.changes.length ? ['.caw/guides.json'] : []),
      ...guide.changes,
      ...(line && !store?.has(line) ? ['.caw/work/start.json'] : []),
      ...(!existing ? ['登记到个人项目库'] : []),
    ],
    preserved: conflicts.length
      ? (inventory?.instructions.map((i) => i.path) ?? [])
      : guide.preserved,
    warnings: [...conflicts, ...guide.warnings],
    refs,
    notes: kind === 'adopt' ? ['仅部分接管，保留业务文件与历史指引。接入后核对接管清单。'] : [],
  } as const
  const migrationToken = proposal && 'confirmation' in proposal ? proposal.confirmation : undefined
  const confirmation = sha(
    JSON.stringify([
      preview,
      guide.confirmation,
      migrationToken,
      index.version,
      listing,
      cmd.skipGuides ?? false,
    ]),
  )
  const needsConfirmation =
    kind === 'adopt' ||
    (kind === 'managed' && guide.changes.length > 0) ||
    (!store && root !== realpathSync(cmd.root))
  if (cmd.confirm && cmd.confirm !== confirmation)
    throw new CawError('CONFLICT', '目录、入口或清单已变化，请重新预览')
  if (!apply || (needsConfirmation && !cmd.confirm))
    return { preview, confirmation, needsConfirmation }
  if (!store) {
    if (migrationToken) adopt(root, { ...migration, confirm: migrationToken })
    else init(root, name)
  }
  const project = new Store(root)
  if (!store && goal)
    editProject(project, {
      action: 'brief',
      expected: projectToken(project.project),
      brief: { goal, phase: kind === 'new' ? '产品定义' : undefined },
      source: '项目接入',
      reason: '记录用户指定的初始目标',
    })
  if (line && goal && !project.has(line))
    create(project, { id: line, goal, next: '明确目标用户、首版范围和成功条件' }, 'CAW')
  if (guide.confirmation && guide.changes.length)
    guides(root, { action: 'install', confirm: guide.confirmation, entriesOnly: guide.entriesOnly })
  const entry = register(new Workspace(space.directory), project)
  return {
    preview,
    confirmation,
    needsConfirmation: false,
    entry,
    route: '/?view=project&copy=' + entry.key,
  }
}
export function doctor(home: string, directory: string, fix = false) {
  const space = new Workspace(home, !fix)
  const root = discover(directory, home)
  const checked: { label: string; state: string; detail: string }[] = []
  const add = (label: string, state: string, detail: string) =>
    checked.push({ label, state, detail })
  add(
    '运行时',
    Number(process.versions.node.split('.')[0]) >= 24 ? '可用' : '需升级',
    process.version + ' · ' + process.execPath,
  )
  const installed = join(homedir(), '.local/bin/caw')
  const visible = process.env.PATH?.split(':').find((d) => existsSync(join(d, 'caw')))
  add(
    '命令入口',
    visible && join(visible, 'caw') === installed
      ? '可用'
      : existsSync(installed)
        ? '请核对 PATH'
        : '未发现',
    installed,
  )
  add('客户端发现', '需在新会话验证', 'Skill 文件存在不代表客户端已加载或允许执行命令')
  for (const [i, skill] of userSkills().entries())
    add(
      i ? 'Claude Code Skill' : 'Codex / OpenCode Skill',
      skill.installed ? '已安装' : '未安装',
      skill.file,
    )
  try {
    const index = space.read()
    add('个人空间', existsSync(space.directory) ? '可用' : '未初始化', space.directory)
    if (!existsSync(join(root, '.caw/project.json'))) {
      add(
        '当前目录',
        existsSync(join(root, '.caw')) && join(root, '.caw') !== space.directory
          ? '需核对'
          : '未接入',
        '请使用 caw setup · ' + root,
      )
    } else {
      const store = new Store(root)
      const entry = fix ? register(space, store) : index.projects.find((p) => p.root === store.root)
      add(
        '项目登记',
        entry?.archived
          ? '已归档'
          : entry?.projectId === store.project.id
            ? '已登记'
            : entry
              ? '身份不匹配'
              : '未登记',
        root,
      )
      const plan = guidePlan(root, false)
      if (fix && !plan.warnings.length && plan.confirmation && plan.changes.length)
        guides(root, {
          action: 'install',
          confirm: plan.confirmation,
          entriesOnly: plan.entriesOnly,
        })
      const after = fix ? guidePlan(root, false) : plan
      add(
        '项目指引',
        after.changes.length || after.warnings.length ? '待核对' : '已就绪',
        [...after.changes, ...after.warnings].join('、') || '已检查项目入口',
      )
      for (const key of store.keys()) store.get(key)
      add('工作线格式', '通过', store.keys().length + ' 条')
    }
    for (const p of space.read().projects.filter((p) => !p.archived)) {
      try {
        if (new Store(p.root).project.id !== p.projectId) throw Error()
      } catch {
        add(p.name, '目录失联或身份不符', p.root)
      }
    }
  } catch (e) {
    add('检查异常', '需核对', (e as Error).message)
  }
  return checked
}

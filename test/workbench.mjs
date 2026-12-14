import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
  existsSync,
  mkdirSync,
  renameSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { Workspace } from '../dist/workspace.js'
import { makeDemo } from '../dist/demo.js'
import { server } from '../dist/server.js'

const dir = makeDemo()
const external = mkdtempSync(join(dir, '..', 'caw-extra-'))
const space = new Workspace(dir)
const app = server(space)
const project = space.read().projects[0]
const cli = (...args) =>
  JSON.parse(
    execFileSync(
      process.execPath,
      [resolve('dist/cli.js'), '--root', project.root, ...args, '--json'],
      { encoding: 'utf8' },
    ),
  )
const context = () => cli('context', 'offline-map')
const file = join(project.root, 'docs/offline-map.md')
const content = readFileSync(file, 'utf8')
const errors = []
let b
try {
  const url = await app.listen({ port: 0, host: '127.0.0.1' })
  const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  const executablePath = process.env.CAW_CHROMIUM ?? (existsSync(chrome) ? chrome : undefined)
  b = await chromium.launch({ executablePath })
  const p = await b.newPage({
    viewport: { width: 1440, height: 920 },
    permissions: ['clipboard-read', 'clipboard-write'],
  })
  p.setDefaultTimeout(6000)
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('request', (r) => {
    if (!r.url().startsWith(url + '/')) errors.push('external ' + r.url())
  })
  const btn = (name, root = p) => root.getByRole('button', { name, exact: true })
  const click = async (name) => btn(name).click()
  const dialog = p.getByRole('dialog')
  const submit = async (name) => btn(name, dialog).click()
  const refresh = async () => {
    const wait = p.waitForResponse((r) => r.url().endsWith('/api/workspace'))
    await click('刷新工作空间')
    await wait
  }
  const shot = async (name) => {
    if (process.env.CAW_SHOTS)
      await p.screenshot({ path: join(process.env.CAW_SHOTS, name + '.png') })
  }
  await p.goto(url)
  await p.locator('.row').first().waitFor()
  assert.equal(await p.locator('.row').count(), 7)
  await shot('overview')
  await click('创意库')
  await click('记录创意')
  await dialog.getByLabel('创意描述').fill('断网时使用的徒步日志')
  await submit('记录创意')
  await p.getByText('断网时使用的徒步日志').waitFor()
  await p
    .locator('.tiles section')
    .filter({ hasText: '断网时使用的徒步日志' })
    .getByText('暂缓')
    .click()
  await dialog.getByLabel('依据或探索进展').fill('尚缺访谈')
  await submit('暂缓')
  await click('重启探索')
  await dialog.getByLabel('依据或探索进展').fill('补充访谈')
  await submit('重启探索')
  await p.getByText('补充访谈', { exact: true }).waitFor()
  await click('模板与资产')
  await p.getByText('Skill · caw-handoff').waitFor()
  for (const name of ['Explore', 'Build', 'Change', 'Adopt'])
    await p.getByRole('heading', { name }).waitFor()
  await shot('library')
  const template = p
    .locator('.tiles section')
    .filter({ has: p.getByRole('heading', { name: 'Change' }) })
  await template.getByText('查看节点要求').click()
  assert.equal(await p.locator('.node-grid').getByText('程序检查').count(), 4)
  await p
    .locator('.node-grid')
    .getByText(/默认 regression/)
    .waitFor()
  await shot('template')
  await template.getByText('收起节点要求').click()
  await p.getByText('查看资产详情').click()
  await p.getByText('资产原文 · JSON').click()
  await p
    .locator('.inspect pre')
    .getByText(/caw-handoff/)
    .waitFor()
  await p.getByText('原文与提炼时一致').waitFor()
  await shot('asset')
  await click('查看当前方案原文')
  await p.locator('article h1').getByText('路线分享卡片方案').waitFor()
  await click('返回模板与资产')
  await p.locator('nav .nav').filter({ hasText: '待 Agent 处理' }).click()
  await p.locator('.row').filter({ hasText: '钓获记录导出' }).click()
  await click('安装与使用')
  await dialog.getByRole('heading', { name: '快速开始', exact: true }).waitFor()
  await dialog.getByLabel('搜索指南').fill('STALE_DECISION')
  await dialog.getByLabel('搜索指南').press('Enter')
  await dialog.getByRole('heading', { name: '常见问题', exact: true }).waitFor()
  const chapters = dialog.locator('.guide-index')
  await btn('安装与启动', chapters).click()
  await dialog
    .locator('.example')
    .filter({ hasText: 'pnpm install --frozen-lockfile' })
    .locator('button')
    .first()
    .click()
  assert.match(
    await p.evaluate(() => navigator.clipboard.readText()),
    /pnpm install --frozen-lockfile/,
  )
  await shot('guide')
  await btn('CLI 操作示例', chapters).click()
  await dialog.getByText('caw adoption --stdin', { exact: true }).waitFor()
  await p.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  assert.equal(await p.locator('.details h2').innerText(), '钓获记录导出')
  await click('查看变化')
  await p.locator('.change-list').getByText('docs/csv-export-result.md').waitFor()
  await shot('review')
  await click('复制重新验证指令')
  const instruction = await p.evaluate(() => navigator.clipboard.readText())
  for (const term of [
    'caw context csv-export',
    'regression',
    'csv-export-result.md',
    '禁止代替用户验收',
  ])
    assert.ok(instruction.includes(term))
  assert.equal(
    space.snapshot().projects[1].lines.find((l) => l.work.id === 'csv-export').work.workflow.stage,
    'verify',
  )
  const tide = space.read().projects[1]
  const tideCli = (args, body) =>
    JSON.parse(
      execFileSync(
        process.execPath,
        [resolve('dist/cli.js'), '--root', tide.root, ...args, '--json'],
        { encoding: 'utf8', input: JSON.stringify(body) },
      ),
    )
  const stale = tideCli(['context', 'csv-export'])
  const checked = tideCli(['checkpoint', 'csv-export', '--stdin'], {
    expected: stale.token,
    agent: 'fixture',
    progress: '模拟回归通过',
    next: '等待验收',
    evidence: [
      {
        check: 'regression',
        result: 'passed',
        summary: '虚构数据测试',
        inputs: [stale.work.workflow.snapshot.artifact],
      },
    ],
  })
  tideCli(['advance', 'csv-export', '--expected', checked.token])
  await refresh()
  await p.locator('.row').filter({ hasText: '钓获记录导出' }).waitFor({ state: 'detached' })
  await p.locator('nav .nav').filter({ hasText: '待我处理' }).click()
  await p.locator('.row').filter({ hasText: '钓获记录导出' }).getByText('待验收').waitFor()
  await p.locator('.row').filter({ hasText: '离线地图缓存' }).click()
  await click('查看方案依据')
  await p.locator('article h1').waitFor()
  assert.match(await p.locator('article').innerText(), /弱网/)
  await p.getByLabel('搜索项目文档').fill('弱网')
  assert.equal(await p.locator('.doclink').count(), 1)
  await shot('reader')
  await click('项目说明')
  await p
    .locator('article')
    .getByText(/仅用于演示/)
    .waitFor()
  await p.getByLabel('搜索项目文档').fill('')
  await p.locator('.doclink').filter({ hasText: '离线地图缓存' }).click()
  writeFileSync(
    file,
    content +
      '\n\n<script>alert(1)</script>\n\n![remote](https://example.invalid/a.png)\n\n' +
      '滚动测试内容\n\n'.repeat(80),
  )
  await refresh()
  await p.locator('article').getByText('滚动测试内容').first().waitFor()
  assert.equal(await p.locator('article script, article img').count(), 0)
  await p.locator('.reader-scroll').evaluate((e) => {
    e.scrollTop = 530
    e.dispatchEvent(new Event('scroll'))
  })
  await click('返回工作线')
  await click('查看方案依据')
  await p.waitForFunction(() => document.querySelector('.reader-scroll')?.scrollTop === 530)
  writeFileSync(file, content)
  await refresh()
  await click('返回工作线')
  await refresh()
  await click('确认方案')
  await dialog.getByLabel('决定依据').fill('旧方案')
  writeFileSync(file, content + '\n范围变化')
  await submit('确认方案')
  await dialog.getByRole('alert').waitFor()
  assert.equal(context().work.workflow.history.length, 0)
  await btn('取消', dialog).click()
  await refresh()
  await click('确认方案')
  await dialog.getByLabel('决定依据').fill('范围已重新核对')
  await submit('确认方案')
  await dialog.waitFor({ state: 'hidden' })
  await p.locator('.details h2').getByText('离线地图缓存').waitFor()
  await btn('推进至实施').waitFor()
  await click('处理下一项')
  assert.notEqual(await p.locator('.details h2').innerText(), '离线地图缓存')
  const decided = context()
  assert.equal(decided.work.workflow.history[0].reason, '范围已重新核对')
  assert.equal(decided.gates.canImplement, false)
  await p.locator('nav .nav').filter({ hasText: '工作概览' }).click()
  await p.locator('.row').filter({ hasText: '离线地图缓存' }).click()
  await p.getByLabel('优先级').selectOption('low')
  await p.waitForFunction(() => document.querySelector('.select .bars.low'))
  assert.equal(context().work.priority, 'low')
  await click('暂停')
  await submit('暂停工作')
  await btn('等待确认').waitFor()
  assert.match(await p.locator('.metrics .pauseRequested').innerText(), /1/)
  const pending = context()
  assert.equal(pending.work.status, 'pauseRequested')
  cli('ack-pause', 'offline-map', '--agent', 'test-cli', '--expected', pending.token)
  await refresh()
  await click('恢复工作')
  await submit('恢复工作')
  await p.locator('.details .status').getByText('待接手').waitFor()
  assert.equal(context().work.status, 'ready')
  await click('复制交接指引')
  assert.match(await p.evaluate(() => navigator.clipboard.readText()), /caw context offline-map/)
  await p.locator('nav .nav').filter({ hasText: '山径' }).click()
  await p.getByText('MVP 开发', { exact: true }).waitFor()
  await p.locator('.milestone').filter({ hasText: 'M2 · 离线可用' }).waitFor()
  await shot('project')
  await click('编辑概览')
  await dialog.getByLabel('当前版本').fill('v0.4')
  await dialog.getByLabel('变更依据').fill('准备实地测试')
  await submit('保存记录')
  await p.getByText('v0.4', { exact: true }).waitFor()
  await click('决策与历史')
  await p.getByText('准备实地测试').waitFor()
  await click('新增记录')
  await dialog.getByLabel('记录标题').fill('缩小首轮测试范围')
  await dialog.getByLabel('变更依据').fill('优先验证离线可用性')
  await dialog.getByLabel('关联原文').fill('docs/requirements.md')
  await submit('保存记录')
  await p.getByLabel('筛选历史类型').selectOption({ label: '决策' })
  await shot('history')
  await p
    .locator('.event')
    .filter({ hasText: '缩小首轮测试范围' })
    .getByText('docs/requirements.md')
    .click()
  await p.getByLabel('按用途筛选').selectOption('产品需求')
  assert.equal(await p.locator('.doclink').count(), 2)
  await p.getByLabel('按状态筛选').selectOption('当前有效')
  await p.getByLabel('按范围筛选').selectOption({ label: '里程碑 · M2 · 离线可用' })
  assert.equal(await p.locator('.doclink').count(), 1)
  await p.locator('article').getByText('优先支持分区下载', { exact: false }).waitFor()
  await shot('classified')
  await click('重置筛选')
  await p.locator('.doclink').filter({ hasText: 'README.md' }).click()
  await click('编辑分类')
  await dialog.getByLabel('文档用途').selectOption('设计')
  await dialog.getByLabel('有效状态').selectOption('草稿')
  await submit('保存记录')
  await p
    .locator('.docmeta')
    .getByText(/设计 · 草稿 · 已标注/)
    .waitFor()
  await click('返回决策与历史')
  assert.equal(await p.getByLabel('筛选历史类型').inputValue(), '决策')
  await p.reload()
  await p.getByLabel('筛选历史类型').waitFor()
  assert.equal(await p.getByLabel('筛选历史类型').inputValue(), '决策')
  await click('版本与里程碑')
  await p.getByText('验收场景 · 离线浏览已选区域，中断后可继续记录轨迹').waitFor()
  await shot('delivery')
  await click('动态摘要')
  await click('复制动态摘要')
  assert.match(await p.evaluate(() => navigator.clipboard.readText()), /缩小首轮测试范围/)
  await click('记录交接基线')
  await submit('确认记录')
  await p.getByText('已登记内容无变化', { exact: true }).waitFor()
  await shot('summary')
  await p.goBack()
  await p.getByText('版本范围与交付', { exact: true }).waitFor()
  await p.locator('nav .nav').filter({ hasText: '潮汐日志' }).click()
  await click('接管清单')
  await click('核对接管清单')
  await dialog.getByLabel('结论与下一步').last().fill('核对旧表格字段')
  await dialog.getByLabel('变更依据').fill('补充接管核对')
  await submit('保存记录')
  await dialog.waitFor({ state: 'hidden' })
  await shot('checklist')
  await p.locator('nav .nav').filter({ hasText: '山径' }).click()
  await click('项目概览')
  await click('项目文档')
  await p.locator('article').waitFor()
  await click('返回项目概览')
  await click('项目库')
  await shot('portfolio')
  await p.getByLabel('筛选项目').selectOption('attention')
  await p.getByLabel('排序项目').selectOption('priority')
  await p.locator('.manage-row').first().getByText('山径 · 徒步助手', { exact: true }).click()
  await p.setViewportSize({ width: 390, height: 820 })
  assert.equal(await p.locator('.content').evaluate((e) => e.scrollWidth <= e.clientWidth), true)
  assert.ok(
    await p
      .locator('.tabs')
      .evaluate(
        (t) =>
          t.previousElementSibling.getBoundingClientRect().bottom <= t.getBoundingClientRect().top,
      ),
  )
  await shot('project-mobile')
  await click('工作线')
  await p.locator('.row').first().click()
  await btn('返回列表').waitFor()
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  await shot('mobile')
  await click('返回列表')
  await click('展开导航')
  await click('安装与使用')
  await dialog.getByRole('heading', { name: '快速开始', exact: true }).waitFor()
  assert.equal(await dialog.evaluate((e) => e.scrollWidth <= e.clientWidth), true)
  await shot('guide-mobile')
  await click('关闭指南')
  await click('展开导航')
  await click('项目库')
  await p.locator('.manage-row').first().getByText('归档', { exact: true }).click()
  await submit('确认')
  await click('查看已归档')
  await p.locator('.manage-row').first().getByText('已归档').waitFor()
  assert.equal(space.snapshot().projects[0].lines.length, 0)
  await click('展开导航')
  await click('模板与资产')
  await p.getByText('查看资产详情').click()
  await p.getByText('来源已归档').waitFor()
  await click('展开导航')
  await click('项目库')
  await p.locator('.manage-row').first().getByText('恢复').click()
  await submit('确认')
  await click('清除项目筛选')
  await p.locator('.manage-row').first().getByText('归档', { exact: true }).waitFor()
  await p.setViewportSize({ width: 1280, height: 840 })
  const extra = join(external, 'extra')
  mkdirSync(extra)
  execFileSync(process.execPath, [
    resolve('dist/cli.js'),
    '--root',
    extra,
    'init',
    '临时空项目',
    '--local-only',
  ])
  await p.locator('main').getByRole('button', { name: '接入项目' }).click()
  await dialog.getByLabel('项目目录').fill(extra)
  await submit('预览接入')
  await submit('确认接入')
  await dialog.waitFor({ state: 'hidden' })
  await click('项目库')
  const extraRow = p.locator('.manage-row').filter({ hasText: '临时空项目' })
  await extraRow.waitFor()
  renameSync(extra, extra + '-moved')
  await refresh()
  await extraRow.getByText('失联', { exact: true }).waitFor()
  await extraRow.getByText('重新定位').click()
  await dialog.getByLabel('项目目录').fill(extra + '-moved')
  await submit('核对并保存')
  await extraRow.getByText('本地', { exact: true }).waitFor()
  await extraRow.getByText('临时空项目', { exact: true }).click()
  await p.getByText('阶段未记录').waitFor()
  await p.getByText('尚未创建工作线').waitFor()
  await click('编辑概览')
  await dialog.getByLabel('项目阶段').selectOption('原型验证')
  await dialog.getByLabel('变更依据').fill('创建原型')
  await submit('保存记录')
  await p.getByText('原型验证', { exact: true }).waitFor()
  // Exercise a portfolio larger than the sidebar, including an archived source.
  for (let i = 0; i < 6; i++) {
    const folder = join(dir, 'p' + i)
    mkdirSync(folder)
    execFileSync(process.execPath, [
      resolve('dist/cli.js'),
      '--root',
      folder,
      'init',
      '--local-only',
      '示例项目' + i,
    ])
    space.manage({ action: 'register', root: folder, version: space.read().version })
  }
  await click('项目库')
  await refresh()
  await p.locator('.manage-row').nth(9).waitFor()
  assert.equal(await p.locator('.project-list .nav').count(), 5)
  await p.getByLabel('搜索项目库').fill('示例项目5')
  assert.equal(await p.locator('.manage-row').count(), 1)
  await p.locator('.manage-row').getByText('示例项目5', { exact: true }).click()
  await p.getByText('阶段未记录').waitFor()
  await p.locator('nav .nav').filter({ hasText: '待我处理' }).click()
  await p.locator('.row').filter({ hasText: '轨迹断点续录' }).click()
  await click('验收成果')
  assert.match(await dialog.innerText(), /送验产物 docs\/track-result.md/)
  await submit('取消')
  await click('驳回')
  await dialog.getByLabel('后续处理').selectOption('evidence')
  await dialog.getByLabel('决定依据').fill('补充证据')
  await submit('驳回验收')
  await btn('复制补充验证指令').waitFor()
  assert.equal(await btn('验收成果').count(), 0)
  await shot('reject')
  await click('依据未变，改判验收')
  await dialog.getByLabel('决定依据').fill('原证据足够，试验改判')
  await submit('改判并验收成果')
  await btn('推进至完成').waitFor()
  await click('工作概览')
  await p.locator('.row').filter({ hasText: '离线地图缓存' }).click()
  await click('核对或替换依据')
  await dialog.getByLabel('新方案路径').fill('docs/requirements.md')
  await dialog.getByLabel('变更原因').fill('本地验证新方案')
  await submit('预览影响')
  await btn('确认替换并重新评审', dialog).waitFor()
  await shot('revise')
  await submit('确认替换并重新评审')
  await dialog.waitFor({ state: 'hidden' })
  assert.equal(context().work.workflow.snapshot.plan, 'docs/requirements.md')
  await click('确认方案')
  await dialog.getByLabel('决定依据').fill('确认新方案')
  await submit('确认方案')
  await dialog.waitFor({ state: 'hidden' })
  assert.equal(context().gates.canImplement, false)
  assert.deepEqual(errors, [])
  await app.close()
  cli('priority', 'offline-map', 'normal', '--expected', context().token)
  assert.equal(
    space.snapshot().projects[0].lines.find((i) => i.work.id === 'offline-map').work.priority,
    'normal',
  )
  console.log(
    'PASS · 项目概览、历史、分类、模板、资产、十项目比较、旧审批拒绝、审批写回、优先级、暂停与恢复、交接、移动端、归档、关闭后 CLI',
  )
} finally {
  await b?.close()
  await app.close()
  rmSync(external, { recursive: true, force: true })
  rmSync(dir, { recursive: true, force: true })
}

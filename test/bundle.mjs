import assert from 'node:assert/strict'
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  existsSync,
  rmSync,
  realpathSync,
  unlinkSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { chromium } from 'playwright'

const temp = realpathSync(mkdtempSync(join(tmpdir(), 'caw-offline-')))
const home = join(temp, 'user home'),
  root = join(temp, '示例工程'),
  old = join(temp, '老项目'),
  web = join(temp, '浏览器接入')
for (const dir of [home, root, old, web]) mkdirSync(dir)
const env = {
  HOME: home,
  ZDOTDIR: home,
  PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
  SHELL: '/bin/zsh',
  TMPDIR: temp,
  LANG: 'en_US.UTF-8',
}
const run = (file, args, cwd = root) =>
  execFileSync(file, args, { env, encoding: 'utf8', cwd, timeout: 60000 })
const caw = join(home, '.local/bin/caw')
const read = (file) => readFileSync(file, 'utf8')
const command = (...args) => run(caw, args)
const get = (...args) => JSON.parse(command(...args, '--json'))
const install = (...args) => run(join(temp, 'CAW/Install.command'), ['--yes', '--no-open', ...args])
const workspace = join(home, '.caw/workspace.json')
const tool = join(home, '.local/share/caw-tool')
const current = () => read(join(tool, 'current'))
const zshrc = join(home, '.zshrc')
const skill = join(home, '.agents/skills/caw/SKILL.md')
const claude = join(home, '.claude/skills/caw/SKILL.md')
const save = (name, text) => writeFileSync(name, text)
const initial = 'export EXAMPLE="preserved"\n'
let browser
try {
  run('/usr/bin/unzip', ['-q', resolve('releases/CAW-macOS-arm64.zip'), '-d', temp])
  save(zshrc, initial)
  install()
  const first = current()
  assert.equal(run('/bin/zsh', ['-ic', 'command -v caw']).trim(), caw)
  assert(read(skill).includes('name: caw'))
  assert(read(skill).includes('](lifecycle.md)'))
  assert(read(claude).includes('name: caw'))
  assert(!existsSync(workspace))
  const app = get('--no-open')
  assert.equal(app.reused, false)
  const second = get('--no-open')
  assert.equal(app.url, second.url)
  assert(second.reused)
  browser = await chromium.launch({ executablePath: process.env.CAW_CHROMIUM })
  const page = await browser.newPage({ viewport: { width: 1320, height: 820 } })
  page.setDefaultTimeout(6000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const button = (name, scope = page) => scope.getByRole('button', { name, exact: true })
  const shot = async (name) => {
    if (process.env.CAW_SHOTS)
      await page.screenshot({ path: join(process.env.CAW_SHOTS, name + '.png') })
  }
  await page.goto(app.url)
  await page.getByText('今天从哪里开始？').waitFor()
  await shot('welcome')
  await page.setViewportSize({ width: 390, height: 840 })
  await shot('welcome-mobile')
  assert(await page.locator('.welcome').evaluate((e) => e.scrollWidth <= e.clientWidth))
  await page.setViewportSize({ width: 1320, height: 820 })
  await page.locator('.entry-tiles button').filter({ hasText: '创建新项目' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('项目目录').fill(web)
  await dialog.getByLabel(/首个讨论目标/).fill('验证首次项目体验')
  await button('预览接入', dialog).click()
  await button('确认接入', dialog).waitFor()
  assert(!existsSync(join(web, '.caw')))
  await shot('welcome-plan')
  await button('确认接入', dialog).click()
  await page.getByRole('heading', { name: '浏览器接入', exact: true }).waitFor()
  const webSummary = JSON.parse(run(caw, ['summary', '--json'], web))
  assert.equal(webSummary.work[0].authority, '不可实施')
  assert.equal(webSummary.brief.goal, '验证首次项目体验')
  const project = get('setup', '项目 A', '--goal', '确认第一版范围')
  const deep = join(root, 'src')
  mkdirSync(deep)
  const url = JSON.parse(run(caw, ['--no-open', '--json'], deep)).url
  assert.equal(new URL(url).searchParams.get('copy'), project.entry.key)
  assert.equal(JSON.parse(run(caw, ['summary', '--json'], deep)).projectId, project.entry.projectId)
  await page.goto(url)
  await page.getByRole('heading', { name: '项目 A', exact: true }).waitFor()
  await button('安装与使用').click()
  await dialog.getByRole('heading', { name: '快速开始', exact: true }).waitFor()
  await button('关闭指南', dialog).click()
  assert.deepEqual(get('setup').preview.changes, [])
  save(join(old, 'README.md'), '# 旧项目')
  save(join(old, 'AGENTS.md'), 'keep')
  const preview = JSON.parse(run(caw, ['setup', '--json'], old))
  assert.equal(preview.needsConfirmation, true)
  assert(!existsSync(join(old, '.caw')))
  run(caw, ['setup', '--confirm', preview.confirmation], old)
  assert.equal(read(join(old, 'AGENTS.md')), 'keep')
  assert.equal(JSON.parse(read(workspace)).projects.length, 3)
  const demo = get('--demo', '--no-open')
  assert.notEqual(demo.url, app.url)
  const sample = await (await fetch(demo.url + 'api/workspace')).json()
  assert.equal(sample.demo, true)
  assert.equal(sample.projects.length, 3)
  command('stop', '--demo')
  assert.deepEqual(errors, [])
  await browser.close()
  browser = undefined
  const oldWorkspace = read(workspace)
  const projectFile = join(root, '.caw/project.json')
  const snapshot = read(projectFile)
  save(claude, read(claude) + '\n自定义内容')
  install()
  assert.notEqual(current(), first)
  assert.equal((read(zshrc).match(/CAW managed >>>/g) ?? []).length, 1)
  assert(get('doctor').some((r) => r.label === '本地工作台' && r.state === '未启动'))
  command('rollback', '--yes', '--no-open')
  assert.equal(current(), first)
  assert(read(claude).includes('自定义内容'))
  assert.equal(read(workspace), oldWorkspace)
  command('uninstall', '--yes')
  assert(!existsSync(caw))
  assert(!existsSync(skill))
  assert(read(claude).includes('自定义内容'))
  assert.equal(read(zshrc), initial)
  assert.equal(read(workspace), oldWorkspace)
  assert.equal(snapshot, read(projectFile))
  install('--no-skills', '--no-path')
  assert(!existsSync(skill))
  assert.equal(read(zshrc), initial)
  command('uninstall', '--yes')
  save(caw, 'keep')
  assert.throws(() => install())
  assert.equal(read(caw), 'keep')
  unlinkSync(caw)
  console.log(
    'PASS · 离线安装、干净 PATH、首屏与预览、项目直达、服务复用、演示隔离、升级回退、保留用户修改与卸载',
  )
} finally {
  await browser?.close()
  if (existsSync(join(tool, 'install.json'))) {
    for (const args of [[], ['--demo']])
      try {
        command('stop', ...args)
      } catch {}
  }
  rmSync(temp, { recursive: true, force: true })
}

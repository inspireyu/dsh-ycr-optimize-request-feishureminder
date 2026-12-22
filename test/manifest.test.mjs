import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.dirname(fileURLToPath(new URL('../package.json', import.meta.url)))
const read = (relative) => readFileSync(path.join(root, relative), 'utf8')
const pkg = JSON.parse(read('package.json'))

test('manifest describes a local, zero-dependency DSH Host bundle', () => {
  assert.equal(pkg.name, 'dsh-ycr-optimize-request-feishureminder')
  assert.equal(pkg.version, '0.2.1')
  assert.equal(pkg.type, 'module')
  assert.equal(pkg.main, 'lib/index.js')
  assert.equal(pkg.license, 'MIT')
  assert.equal(pkg.engines.dsh, '^0.3.0-rc.4')
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml')
  assert.deepEqual(pkg.scripts, { test: 'node --test' })
  assert.equal(pkg.dependencies, undefined)
  assert.ok(pkg.files.includes('lib'))
  for (const required of ['locale', 'icon.svg', 'cordis.patch.yml', 'README.md', 'CHANGELOG.md', 'LICENSE']) assert.ok(pkg.files.includes(required), required)
  assert.equal(pkg.exports['.'], './lib/index.js')
  assert.equal(pkg.exports['./icon'], './icon.svg')
})

test('bundle patch inserts the same row name exported by the plugin', () => {
  const patch = read('cordis.patch.yml')
  assert.match(patch, /^\s*- insert:/mu)
  assert.match(patch, /^\s*- id: ycr-request-feishureminder$/mu)
  assert.match(patch, /^\s*name: 'dsh-ycr-optimize-request-feishureminder'$/mu)
})

test('Chinese and English display metadata is complete and localized', () => {
  const zh = JSON.parse(read('locale/zh.json')).meta
  const en = JSON.parse(read('locale/en.json')).meta
  assert.equal(zh.title, '飞书审批提醒')
  assert.match(zh.description, /5 秒和 60 秒/u)
  assert.match(zh.description, /5 秒和 15 秒/u)
  assert.match(zh.description, /自动电脑操作授权/u)
  assert.match(zh.description, /recipientOpenId/u)
  assert.match(en.title, /Feishu approval reminders/u)
  assert.match(en.description, /5 and 60 seconds/u)
  assert.match(en.description, /5 and 15 seconds/u)
  assert.match(en.description, /Computer Use/u)
  assert.match(en.description, /recipientOpenId/u)
  assert.equal(zh.detail, undefined)
  assert.equal(en.detail, undefined)
})

test('icon is a small self-contained SVG without scripts, text, links, or remote resources', () => {
  const icon = read('icon.svg')
  assert.match(icon, /^<svg[^>]+width="36"[^>]+height="36"[^>]+viewBox="0 0 36 36"/u)
  assert.match(icon, /aria-label=/u)
  assert.ok(!/<(?:script|style|text|image|foreignObject|use|a)\b/iu.test(icon))
  assert.ok(!/\son\w+=/u.test(icon))
  assert.ok(!/https?:\/\//u.test(icon.replace('xmlns="http://www.w3.org/2000/svg"', '')), 'no remote resource URLs beyond the SVG namespace')
  assert.ok(statSync(path.join(root, 'icon.svg')).size < 256 * 1024)
  assert.ok(icon.trimEnd().endsWith('</svg>'))
})

test('README is Chinese first, English second, and documents the required configuration', () => {
  const readme = read('README.md')
  assert.match(readme, /^# dsh-ycr-optimize-request-feishureminder\n/u)
  const chinese = readme.indexOf('\n## 中文')
  const english = readme.indexOf('\n## English')
  assert.ok(chinese > 0 && english > chinese)
  assert.match(readme, /recipientOpenId/u)
  assert.match(readme, /larkCliPath/u)
  assert.match(readme, /5 秒/u)
  assert.match(readme, /60 秒/u)
  assert.match(readme, /15 秒/u)
  assert.match(readme, /自动电脑操作/u)
  assert.match(readme, /5 seconds/u)
  assert.match(readme, /60 seconds/u)
  assert.match(readme, /15 seconds/u)
  assert.match(readme, /Computer Use/u)
  assert.match(readme, /^## License$/mu)
})

test('repository metadata, license, changelog, and CI files are present', () => {
  assert.match(pkg.repository.url, /github\.com\/inspireyu\/dsh-ycr-optimize-request-feishureminder\.git$/u)
  assert.equal(pkg.homepage, 'https://github.com/inspireyu/dsh-ycr-optimize-request-feishureminder#readme')
  assert.match(read('LICENSE'), /^MIT License\n/u)
  assert.match(read('CHANGELOG.md'), /^## \[0\.2\.1\] - 2026-12-22$/mu)
  assert.match(read('CHANGELOG.md'), /^## \[0\.2\.0\] - 2026-12-21$/mu)
  assert.match(read('CHANGELOG.md'), /^## \[0\.1\.0\] - 2026-12-20$/mu)
  const ci = read('.github/workflows/ci.yml')
  assert.match(ci, /node-version: \[20, 22\]/u)
  assert.match(ci, /npm test/u)
  assert.match(ci, /npm pack --dry-run/u)
  assert.equal(read('.gitattributes').split('\n')[0], '* text=auto eol=lf')
  assert.ok(read('.gitignore').includes('node_modules/'))
})

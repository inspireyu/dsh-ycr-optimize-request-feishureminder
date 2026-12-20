import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  assertLarkCliFile, buildSendArgs, createFeishuTransport, defaultLarkCliPath, normalizeFeishuSettings,
} from '../lib/feishu.js'

const recipient = 'ou_0123456789abcdef0123456789abcdef'
const cliPath = path.resolve('fake-lark-cli', process.platform === 'win32' ? 'lark-cli.exe' : 'lark-cli')
const delivery = { text: '[DSH 待审批] 有操作等待你批准：\n\n测试；', idempotencyKey: 'dsh-ycr-fr:test:5s' }

function makeChild() {
  const child = new EventEmitter()
  child.stdout = new EventEmitter()
  child.stderr = new EventEmitter()
  child.killed = false
  child.kill = () => { child.killed = true }
  return child
}

function fakeSpawn(record, behavior) {
  return (file, args, options) => {
    record.push({ file, args, options })
    const child = makeChild()
    queueMicrotask(() => behavior(child))
    return child
  }
}

test('settings validate an open_id; default path follows profileContext.dir even for a custom profile', () => {
  const customProfileDir = path.resolve('profile-fixture', 'work')
  const settings = normalizeFeishuSettings({ recipientOpenId: '  ' + recipient + '  ' }, { profileDir: customProfileDir })
  assert.equal(settings.recipientOpenId, recipient)
  assert.equal(settings.larkCliPath, defaultLarkCliPath(customProfileDir))
  assert.ok(settings.larkCliPath.endsWith(path.join('work', 'node_modules', '@larksuite', 'cli', 'bin', process.platform === 'win32' ? 'lark-cli.exe' : 'lark-cli')))
  assert.ok(defaultLarkCliPath(customProfileDir, 'linux').endsWith(path.join('node_modules', '@larksuite', 'cli', 'bin', 'lark-cli')))
  assert.ok(defaultLarkCliPath(customProfileDir, 'win32').endsWith(path.join('node_modules', '@larksuite', 'cli', 'bin', 'lark-cli.exe')))
  assert.equal(normalizeFeishuSettings({ recipientOpenId: recipient, larkCliPath: cliPath }).larkCliPath, cliPath)
  assert.throws(() => normalizeFeishuSettings({}, { profileDir: customProfileDir }), /recipientOpenId/u)
  assert.throws(() => normalizeFeishuSettings({ recipientOpenId: 'not-an-open-id' }, { profileDir: customProfileDir }), /recipientOpenId/u)
  assert.throws(() => normalizeFeishuSettings({ recipientOpenId: recipient, larkCliPath: 'relative/lark-cli' }), /absolute path/u)
  assert.throws(() => normalizeFeishuSettings({ recipientOpenId: recipient }), /larkCliPath is required/u)
  assert.throws(() => defaultLarkCliPath('relative-profile'), /profile directory must be an absolute path/u)
})

test('activation rejects a missing CLI path or a directory path immediately', () => {
  const existingFile = fileURLToPath(import.meta.url)
  assert.doesNotThrow(() => assertLarkCliFile(existingFile))
  assert.throws(() => assertLarkCliFile(path.join(path.dirname(existingFile), 'missing-lark-cli')), /larkCliPath was not found/u)
  assert.throws(() => assertLarkCliFile(path.dirname(existingFile)), /must point to a file/u)
})

test('argv uses explicit bot identity and a direct plain-text message', () => {
  const args = buildSendArgs({ recipientOpenId: recipient }, delivery)
  assert.deepEqual(args.slice(0, 6), ['im', '+messages-send', '--as', 'bot', '--user-id', recipient])
  assert.deepEqual(args.slice(6), ['--text', delivery.text, '--idempotency-key', delivery.idempotencyKey])
  assert.equal(args[6], '--text', 'plain text, not markdown, post, or an interactive card')
  assert.ok(!args.includes('--chat-id'))
  assert.ok(!args.includes('--markdown'))
})

test('transport spawns lark-cli without a shell, from a stable cwd, and resolves on exit code 0', async () => {
  const calls = []
  const stableCwd = path.resolve('stable-home')
  const spawnImpl = fakeSpawn(calls, (child) => {
    child.stdout.emit('data', Buffer.from('{"ok":true}'))
    child.stderr.emit('data', Buffer.from('ignored warning'))
    child.emit('close', 0, null)
  })
  const send = createFeishuTransport({ larkCliPath: cliPath, recipientOpenId: recipient, spawnImpl, cwd: stableCwd, env: { TEST_ENV: '1' } })
  assert.deepEqual(await send(delivery), { ok: true })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].file, cliPath)
  assert.deepEqual(calls[0].args, buildSendArgs({ recipientOpenId: recipient }, delivery))
  assert.equal(calls[0].options.shell, false)
  assert.equal(calls[0].options.windowsHide, true)
  assert.equal(calls[0].options.cwd, stableCwd)
  assert.equal(calls[0].options.env.TEST_ENV, '1')
  assert.equal(calls[0].options.env.LARKSUITE_CLI_NO_UPDATE_NOTIFIER, '1')
  assert.deepEqual(calls[0].options.stdio, ['ignore', 'pipe', 'pipe'])
})

test('a non-zero lark-cli exit is rejected with an exit code and bounded stderr detail', async () => {
  const calls = []
  const send = createFeishuTransport({
    larkCliPath: cliPath, recipientOpenId: recipient, cwd: process.cwd(),
    spawnImpl: fakeSpawn(calls, (child) => {
      child.stderr.emit('data', Buffer.from('Error: permission denied\nsecond line'))
      child.emit('close', 2, null)
    }),
  })
  await assert.rejects(send(delivery), (error) => {
    assert.match(error.message, /exit code 2/u)
    assert.match(error.message, /permission denied second line/u)
    assert.ok(error.message.length < 700)
    return true
  })
})

test('a spawn error is rejected and a hung CLI is killed at the configured timeout', async () => {
  const failed = createFeishuTransport({
    larkCliPath: cliPath, recipientOpenId: recipient, cwd: process.cwd(),
    spawnImpl: fakeSpawn([], (child) => child.emit('error', Object.assign(new Error('spawn ENOENT'), { code: 'ENOENT' }))),
  })
  await assert.rejects(failed(delivery), /spawn ENOENT/u)

  let timedOutChild
  const hung = createFeishuTransport({
    larkCliPath: cliPath, recipientOpenId: recipient, cwd: process.cwd(), timeoutMs: 15,
    spawnImpl: (file, args, options) => { timedOutChild = makeChild(); return timedOutChild },
  })
  await assert.rejects(hung(delivery), /timed out after 15 ms/u)
  assert.equal(timedOutChild.killed, true)

  const threw = createFeishuTransport({
    larkCliPath: cliPath, recipientOpenId: recipient, cwd: process.cwd(),
    spawnImpl: () => { throw new Error('bad working directory') },
  })
  await assert.rejects(threw(delivery), /bad working directory/u)
})

test('transport rejects malformed delivery objects before spawning', async () => {
  let spawned = false
  const send = createFeishuTransport({
    larkCliPath: cliPath, recipientOpenId: recipient,
    spawnImpl: () => { spawned = true; return makeChild() },
  })
  await assert.rejects(send({ text: 'missing key' }), /idempotencyKey/u)
  assert.equal(spawned, false)
})

import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as plugin from '../lib/index.js'

const recipient = 'ou_0123456789abcdef0123456789abcdef'
const cliPath = fileURLToPath(import.meta.url)
const session = { id: 's1', header: { cwd: 'D:\\work\\sample' } }

test('the exported row name matches the bundle and the plugin is Host-only', () => {
  assert.equal(plugin.name, 'ycr-request-feishureminder')
  assert.equal(typeof plugin.apply, 'function')
  assert.ok(!('inject' in plugin) || !plugin.inject.includes('approval'), 'does not register an approval answerer')
})

test('apply subscribes to committed session events and cleanup removes the listener and timers', () => {
  let handler
  let cleanup
  let offCalled = false
  const ctx = {
    logger: { warn() {} },
    get: () => undefined,
    on: (event, listener) => {
      assert.equal(event, 'session/event')
      handler = listener
      return () => { offCalled = true }
    },
    effect: (execute, label) => {
      assert.match(label, /approval reminders/)
      cleanup = execute()
      return cleanup
    },
  }
  const originalSetTimeout = globalThis.setTimeout
  const originalClearTimeout = globalThis.clearTimeout
  const scheduled = []
  const cleared = []
  globalThis.setTimeout = (fn, ms) => { scheduled.push(ms); return scheduled.length }
  globalThis.clearTimeout = (id) => { cleared.push(id) }
  try {
    plugin.apply(ctx, { recipientOpenId: recipient, larkCliPath: cliPath })
    assert.equal(typeof handler, 'function')
    assert.equal(typeof cleanup, 'function')
    handler(session, { type: 'approval/asked', data: { id: 'wired-approval', toolName: 'pwsh', reason: 'escalate sandbox to danger-full-access: test' } })
    assert.deepEqual(scheduled, [5000, 60000])
    handler(session, { type: 'approval/decided', data: { id: 'wired-approval', outcome: 'rejected' } })
    assert.deepEqual(cleared, [1, 2])
    handler(session, { type: 'approval/asked', data: { id: 'wired-approval-2', toolName: 'pwsh' } })
    cleanup()
    assert.equal(offCalled, true)
    assert.deepEqual(cleared, [1, 2, 3, 4])
  } finally {
    globalThis.setTimeout = originalSetTimeout
    globalThis.clearTimeout = originalClearTimeout
  }
})

test('a missing or invalid recipient fails activation before touching the context', () => {
  let touched = false
  const ctx = {
    logger: { warn() {} },
    get: () => undefined,
    on: () => { touched = true },
    effect: () => { touched = true },
  }
  assert.throws(() => plugin.apply(ctx, {}), /recipientOpenId/u)
  assert.throws(() => plugin.apply(ctx, { recipientOpenId: recipient, larkCliPath: 'relative/path' }), /absolute path/u)
  assert.throws(() => plugin.apply(ctx, { recipientOpenId: recipient, larkCliPath: path.join(path.dirname(cliPath), 'missing-lark-cli.exe') }), /larkCliPath was not found/u)
  assert.equal(touched, false)
})

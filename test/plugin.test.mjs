import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as plugin from '../lib/index.js'

const recipient = 'ou_0123456789abcdef0123456789abcdef'
const cliPath = fileURLToPath(import.meta.url)
const session = { id: 's1', header: { cwd: 'D:\\work\\sample' } }
const asked = (id, overrides = {}) => ({
  type: 'approval/asked',
  data: { id, toolName: 'pwsh', reason: 'escalate sandbox to danger-full-access: test', ...overrides },
})
const decided = (id) => ({ type: 'approval/decided', data: { id, outcome: 'rejected' } })

function makeHarness({ title = '测试会话' } = {}) {
  const handlers = new Map()
  let cleanup
  let label
  const ctx = {
    logger: { warn() {} },
    get: (name) => name === 'sessionTitle' ? { get: () => ({ title }) } : undefined,
    on: (event, listener, options) => {
      handlers.set(event, { listener, options })
      return () => { handlers.delete(event) }
    },
    effect: (execute, effectLabel) => {
      label = effectLabel
      cleanup = execute()
      return cleanup
    },
  }
  return { ctx, handlers, get label() { return label }, get cleanup() { return cleanup } }
}

test('the exported row name matches the bundle and the plugin is Host-only', () => {
  assert.equal(plugin.name, 'ycr-request-feishureminder')
  assert.equal(typeof plugin.apply, 'function')
  assert.ok(!('inject' in plugin) || !plugin.inject.includes('approval'), 'does not register an approval answerer')
})

test('apply wires approval events and a prepended CUA pass-through observer', async () => {
  const originalSetTimeout = globalThis.setTimeout
  const originalClearTimeout = globalThis.clearTimeout
  const scheduled = []
  const cleared = []
  let nextTimerId = 1
  globalThis.setTimeout = (fn, ms) => { scheduled.push(ms); return nextTimerId++ }
  globalThis.clearTimeout = (id) => { cleared.push(id) }
  try {
    const h = makeHarness()
    plugin.apply(h.ctx, { recipientOpenId: recipient, larkCliPath: cliPath })
    assert.deepEqual([...h.handlers.keys()].sort(), ['session/event', 'user-questions/request'])
    assert.equal(h.handlers.get('user-questions/request').options.prepend, true)
    assert.match(h.label, /approval and computer-use reminders/u)
    assert.equal(h.handlers.get('session/event').options, undefined)

    const approvalEvent = h.handlers.get('session/event').listener
    approvalEvent(session, asked('wired-approval'))
    assert.deepEqual(scheduled, [5_000, 60_000])
    approvalEvent(session, decided('wired-approval'))
    assert.deepEqual(cleared, [1, 2])

    const questionHandler = h.handlers.get('user-questions/request').listener
    let nextCalls = 0
    const plainAnswer = { answers: [] }
    assert.deepEqual(await questionHandler({ questions: [{ id: 'ask-user-question' }] }, () => {
      nextCalls++
      return Promise.resolve(plainAnswer)
    }), plainAnswer)
    assert.equal(nextCalls, 1)
    assert.equal(scheduled.length, 2, 'ordinary user questions do not schedule reminders')

    const cuaRequest = {
      questions: [{ id: 'cua-system-input', intent: { kind: 'approval', approve: 'Allow', reject: 'Deny' } }],
      agent: { session },
    }
    const answer = { answers: [{ id: 'cua-system-input', selected: ['Allow'] }] }
    let releaseNext
    let scheduledInsideNext
    const pendingAnswer = questionHandler(cuaRequest, () => {
      nextCalls++
      scheduledInsideNext = scheduled.length
      return new Promise(resolve => { releaseNext = resolve })
    })
    assert.equal(nextCalls, 2)
    assert.equal(scheduledInsideNext, 2, 'next() runs before the observer schedules its timers')
    assert.deepEqual(scheduled.slice(-2), [5_000, 20_000])
    releaseNext(answer)
    assert.deepEqual(await pendingAnswer, answer)
    assert.deepEqual(cleared.slice(-2), [3, 4], 'settling the original request cancels both CUA timers')

    const failure = new Error('approval withdrawn')
    let rejectNext
    const rejectedAnswer = questionHandler(cuaRequest, () => {
      nextCalls++
      return new Promise((_resolve, reject) => { rejectNext = reject })
    })
    assert.deepEqual(scheduled.slice(-2), [5_000, 20_000])
    rejectNext(failure)
    await assert.rejects(rejectedAnswer, error => error === failure, 'the observer rethrows the original failure')
    assert.deepEqual(cleared.slice(-2), [5, 6])

    const abort = new AbortController()
    let releaseAborted
    const abortedAnswer = questionHandler({ ...cuaRequest, signal: abort.signal }, () => {
      nextCalls++
      return new Promise(resolve => { releaseAborted = resolve })
    })
    assert.deepEqual(scheduled.slice(-2), [5_000, 20_000])
    abort.abort()
    assert.deepEqual(cleared.slice(-2), [7, 8], 'aborting the request cancels both timers even before next() settles')
    releaseAborted(answer)
    assert.deepEqual(await abortedAnswer, answer)

    approvalEvent(session, asked('cleanup-pending'))
    assert.deepEqual(scheduled.slice(-2), [5_000, 60_000])
    h.cleanup()
    assert.equal(h.handlers.size, 0)
    assert.deepEqual(cleared.slice(-2), [9, 10])
  } finally {
    globalThis.setTimeout = originalSetTimeout
    globalThis.clearTimeout = originalClearTimeout
  }
})

test('the CUA observer leaves a non-CUA request untouched when the original next throws', async () => {
  const originalSetTimeout = globalThis.setTimeout
  const originalClearTimeout = globalThis.clearTimeout
  const scheduled = []
  globalThis.setTimeout = (fn, ms) => { scheduled.push(ms); return scheduled.length }
  globalThis.clearTimeout = () => {}
  try {
    const h = makeHarness()
    plugin.apply(h.ctx, { recipientOpenId: recipient, larkCliPath: cliPath })
    const questionHandler = h.handlers.get('user-questions/request').listener
    const failure = new Error('original answerer failed')
    await assert.rejects(questionHandler({ questions: [] }, () => { throw failure }), error => error === failure)
    assert.equal(scheduled.length, 0)
    h.cleanup()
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

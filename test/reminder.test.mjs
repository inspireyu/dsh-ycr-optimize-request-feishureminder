import test from 'node:test'
import assert from 'node:assert/strict'
import { createReminderController, FIRST_REMINDER_DELAY_MS, SECOND_REMINDER_DELAY_MS } from '../lib/reminder.js'
import { buildReminderText, idempotencyKey } from '../lib/message.js'

const flush = () => new Promise(resolve => setImmediate(resolve))
const session = { id: 's1', header: { cwd: 'D:\\work\\sample' } }
const asked = (id, overrides = {}) => ({
  type: 'approval/asked',
  data: { id, toolName: 'pwsh', reason: 'escalate sandbox to danger-full-access: inspect service', ...overrides },
})
const decided = (id, outcome = 'allowed-once') => ({ type: 'approval/decided', data: { id, outcome } })

class FakeClock {
  now = 0
  next = 1
  tasks = new Map()
  setTimer = (fn, delay) => {
    const id = this.next++
    this.tasks.set(id, { at: this.now + delay, fn })
    return id
  }
  clearTimer = (id) => { this.tasks.delete(id) }
  advanceTo(target) {
    for (;;) {
      const candidates = [...this.tasks.entries()].filter(([, task]) => task.at <= target).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])
      if (candidates.length === 0) break
      const [id, task] = candidates[0]
      this.tasks.delete(id)
      this.now = task.at
      task.fn()
    }
    this.now = target
  }
  dueTimes() { return [...this.tasks.values()].map(task => task.at).sort((a, b) => a - b) }
}

function harness({ deliver, titleForSession = () => '修复 Windows 构建脚本' } = {}) {
  const clock = new FakeClock()
  const delivered = []
  const warnings = []
  const controller = createReminderController({
    deliver: deliver ?? (async (delivery) => { delivered.push(delivery) }),
    log: { warn: (message) => warnings.push(message), info() {}, error() {} },
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
    titleForSession,
  })
  return { clock, delivered, warnings, controller }
}

test('a still-pending approval sends exactly once at 5s and once at 60s from asked', async () => {
  const { clock, delivered, controller } = harness()
  controller.onEvent(session, asked('approval-1'))
  assert.equal(controller.pendingCount(), 1)
  assert.equal(FIRST_REMINDER_DELAY_MS, 5_000)
  assert.equal(SECOND_REMINDER_DELAY_MS, 60_000)
  assert.deepEqual(clock.dueTimes(), [5_000, 60_000])

  clock.advanceTo(4_999); await flush()
  assert.equal(delivered.length, 0)
  clock.advanceTo(5_000); await flush()
  assert.equal(delivered.length, 1)
  assert.equal(delivered[0].stage, 'first')
  assert.equal(delivered[0].reminderId, 'approval-1')
  assert.equal(delivered[0].idempotencyKey, idempotencyKey('approval-1', 'first'))
  assert.equal(delivered[0].text, buildReminderText({ action: '提权运行 PowerShell 命令（完全访问权限）', session: '修复 Windows 构建脚本' }, 'first'))

  clock.advanceTo(59_999); await flush()
  assert.equal(delivered.length, 1)
  clock.advanceTo(60_000); await flush()
  assert.equal(delivered.length, 2)
  assert.equal(delivered[1].stage, 'second')
  assert.equal(delivered[1].idempotencyKey, idempotencyKey('approval-1', 'second'))
  assert.match(delivered[1].text, /^\[DSH 待审批\] 仍未处理，已等待约 1 分钟：/u)
  assert.equal(controller.pendingCount(), 1)

  clock.advanceTo(600_000); await flush()
  assert.equal(delivered.length, 2, 'no third reminder is ever sent')
})

test('start supports a custom second deadline/heading and a generic reminder id', async () => {
  const { clock, delivered, controller } = harness()
  const context = { action: '自动电脑操作请求“使用系统鼠标和键盘”', session: '自动填写表格' }
  const options = { secondDelayMs: 20_000, secondHeading: '[DSH 待审批] 仍未处理，已等待约 20 秒：' }
  assert.equal(controller.start('cua:generic', context, options), true)
  assert.equal(controller.start('cua:generic', context, options), false, 'a duplicate start does not reset timers')
  assert.deepEqual(clock.dueTimes(), [5_000, 20_000])

  clock.advanceTo(5_000); await flush()
  assert.equal(delivered.length, 1)
  assert.equal(delivered[0].reminderId, 'cua:generic')
  assert.equal(delivered[0].stage, 'first')
  assert.match(delivered[0].text, /自动电脑操作请求“使用系统鼠标和键盘”；/u)
  clock.advanceTo(19_999); await flush()
  assert.equal(delivered.length, 1)
  clock.advanceTo(20_000); await flush()
  assert.equal(delivered.length, 2)
  assert.equal(delivered[1].stage, 'second')
  assert.equal(delivered[1].idempotencyKey, idempotencyKey('cua:generic', 'second', '20s'))
  assert.match(delivered[1].text, /^\[DSH 待审批\] 仍未处理，已等待约 20 秒：/u)
  controller.settle('cua:generic')
  assert.equal(controller.pendingCount(), 0)
  clock.advanceTo(120_000); await flush()
  assert.equal(delivered.length, 2, 'no third reminder is ever sent')
})

test('settle cancels a generic reminder and invalid second delays are rejected', async () => {
  const { clock, delivered, controller } = harness()
  const context = { action: '自动电脑操作请求访问应用「记事本」', session: '修复文档' }
  assert.throws(() => controller.start('bad-delay', context, { secondDelayMs: 0 }), /secondDelayMs/u)
  assert.equal(controller.pendingCount(), 0)
  assert.equal(controller.start('cua:stop', context), true)
  clock.advanceTo(4_999)
  controller.settle('cua:stop')
  assert.equal(clock.tasks.size, 0)
  assert.equal(controller.pendingCount(), 0)
  clock.advanceTo(120_000); await flush()
  assert.equal(delivered.length, 0)
  controller.settle('missing')
})

test('all final outcomes before 5s cancel both reminders silently', async () => {
  for (const outcome of ['allowed-once', 'rejected', 'cancelled', 'unavailable']) {
    const { clock, delivered, controller } = harness()
    controller.onEvent(session, asked('approval-' + outcome))
    clock.advanceTo(4_999)
    controller.onEvent(session, decided('approval-' + outcome, outcome))
    assert.equal(controller.pendingCount(), 0)
    assert.equal(clock.tasks.size, 0)
    clock.advanceTo(120_000); await flush()
    assert.equal(delivered.length, 0, outcome)
  }
})

test('a decision after the first reminder cancels the second and later sends', async () => {
  const { clock, delivered, controller } = harness()
  controller.onEvent(session, asked('approval-2'))
  clock.advanceTo(5_000); await flush()
  assert.equal(delivered.length, 1)
  controller.onEvent(session, decided('approval-2', 'cancelled'))
  assert.equal(controller.pendingCount(), 0)
  assert.equal(clock.tasks.size, 0)
  clock.advanceTo(600_000); await flush()
  assert.equal(delivered.length, 1)
})

test('multiple approvals are tracked independently, including late decisions', async () => {
  const { clock, delivered, controller } = harness({ titleForSession: (s) => s.id === 's1' ? '修复 Windows 构建脚本' : '第二个会话' })
  controller.onEvent(session, asked('a'))
  clock.advanceTo(1_000)
  controller.onEvent({ id: 's2', header: { cwd: 'D:\\work\\second' } }, asked('b'))
  assert.deepEqual(clock.dueTimes(), [5_000, 6_000, 60_000, 61_000])
  clock.advanceTo(5_000); await flush()
  assert.deepEqual(delivered.map(d => [d.reminderId, d.stage]), [['a', 'first']])
  controller.onEvent(session, decided('a', 'rejected'))
  clock.advanceTo(6_000); await flush()
  assert.deepEqual(delivered.map(d => [d.reminderId, d.stage]), [['a', 'first'], ['b', 'first']])
  assert.match(delivered[1].text, /会话：第二个会话。/u)
  clock.advanceTo(60_000); await flush()
  assert.equal(delivered.length, 2, 'a must not receive a second reminder after its decision')
  clock.advanceTo(61_000); await flush()
  assert.deepEqual(delivered.map(d => [d.reminderId, d.stage]), [['a', 'first'], ['b', 'first'], ['b', 'second']])
})

test('duplicate and unknown approval events do not duplicate timers, sends, or errors', async () => {
  const { clock, delivered, warnings, controller } = harness()
  controller.onEvent(session, asked('dup'))
  controller.onEvent(session, asked('dup'))
  controller.onEvent(session, decided('missing'))
  assert.deepEqual(clock.dueTimes(), [5_000, 60_000])
  clock.advanceTo(5_000); await flush()
  controller.onEvent(session, decided('dup', 'allowed-once'))
  controller.onEvent(session, decided('dup', 'rejected'))
  clock.advanceTo(120_000); await flush()
  assert.equal(delivered.length, 1)
  assert.deepEqual(warnings, [])
})

test('a failed first delivery is logged and does not suppress the second attempt', async () => {
  const attempts = []
  const { clock, warnings, controller } = harness({
    deliver: async (delivery) => {
      attempts.push(delivery.stage)
      if (delivery.stage === 'first') throw new Error('Feishu temporarily unavailable')
    },
  })
  controller.onEvent(session, asked('approval-fail'))
  clock.advanceTo(5_000); await flush()
  assert.deepEqual(attempts, ['first'])
  assert.equal(warnings.length, 1)
  assert.match(warnings[0], /first reminder .* failed: Feishu temporarily unavailable/u)
  clock.advanceTo(60_000); await flush()
  assert.deepEqual(attempts, ['first', 'second'])
})

test('disposal cancels timers and ignores subsequent events', async () => {
  const { clock, delivered, controller } = harness()
  controller.onEvent(session, asked('approval-dispose'))
  clock.advanceTo(4_999)
  controller.dispose()
  controller.dispose()
  assert.equal(controller.pendingCount(), 0)
  assert.equal(clock.tasks.size, 0)
  controller.onEvent(session, asked('after-dispose'))
  clock.advanceTo(600_000); await flush()
  assert.equal(delivered.length, 0)
})

test('title lookup failures fall back to the session workspace name; malformed asks are ignored safely', async () => {
  const { clock, delivered, warnings, controller } = harness({ titleForSession: () => { throw new Error('title unavailable') } })
  controller.onEvent(session, asked('approval-title-fail'))
  clock.advanceTo(5_000); await flush()
  assert.match(delivered[0].text, /会话：sample。/u)
  controller.onEvent(session, { type: 'approval/asked', data: { id: 7, toolName: 'pwsh' } })
  controller.onEvent(session, { type: 'approval/asked', data: { toolName: 'pwsh' } })
  assert.equal(warnings.length, 2)
  assert.equal(clock.dueTimes().length, 1, 'the valid approval still has its 60s timer')
})

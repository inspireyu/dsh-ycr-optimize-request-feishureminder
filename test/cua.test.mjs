import test from 'node:test'
import assert from 'node:assert/strict'
import {
  CUA_APP_ACCESS_ID, CUA_SECOND_REMINDER_DELAY_MS, CUA_SECOND_REMINDER_HEADING, CUA_SYSTEM_INPUT_ID,
  describeCuaApproval,
} from '../lib/cua.js'
import { buildReminderTexts, idempotencyKey } from '../lib/message.js'

const session = { id: 's1', header: { cwd: 'D:\\work\\sample' } }
const approvalQuestion = (id, extra = {}) => ({
  id,
  question: 'Permission?',
  options: [{ label: 'Allow' }, { label: 'Deny' }],
  intent: { kind: 'approval', approve: 'Allow', reject: 'Deny' },
  ...extra,
})

test('system-input approval produces the agreed quoted action and 20-second second reminder', () => {
  const request = { questions: [approvalQuestion(CUA_SYSTEM_INPUT_ID)] }
  const context = describeCuaApproval(request, session, '自动填写表格')
  assert.deepEqual(context, {
    action: '自动电脑操作请求“使用系统鼠标和键盘”',
    session: '自动填写表格',
  })
  assert.equal(CUA_SECOND_REMINDER_DELAY_MS, 20_000)
  assert.equal(CUA_SECOND_REMINDER_HEADING, '[DSH 待审批] 仍未处理，已等待约 20 秒：')
  const texts = buildReminderTexts(context, { secondHeading: CUA_SECOND_REMINDER_HEADING })
  assert.equal(texts.first, [
    '[DSH 待审批] 有操作等待你批准：',
    '',
    '自动电脑操作请求“使用系统鼠标和键盘”；',
    '',
    '会话：自动填写表格。',
    '',
    '请回到 DSH 批准或拒绝。',
  ].join('\n'))
  assert.equal(texts.second, [
    '[DSH 待审批] 仍未处理，已等待约 20 秒：',
    '',
    '自动电脑操作请求“使用系统鼠标和键盘”；',
    '',
    '会话：自动填写表格。',
    '',
    '请回到 DSH 批准或拒绝。',
  ].join('\n'))
  assert.equal(idempotencyKey('cua:example', 'second', '20s'), idempotencyKey('cua:example', 'second', '20s'))
  assert.match(idempotencyKey('cua:example', 'second', '20s'), /:20s$/u)
})

test('application access includes a clean, bounded app name', () => {
  const request = { questions: [approvalQuestion(CUA_APP_ACCESS_ID, {
    intent: { kind: 'approval', approve: 'Allow for this session', reject: 'Deny', subject: { name: '  记事本\n ' } },
  })] }
  assert.deepEqual(describeCuaApproval(request, session, '修复文档'), {
    action: '自动电脑操作请求访问应用「记事本」',
    session: '修复文档',
  })
  const unnamed = { questions: [approvalQuestion(CUA_APP_ACCESS_ID)] }
  assert.equal(describeCuaApproval(unnamed, session).action, '自动电脑操作请求访问一个应用')
  const veryLong = { questions: [approvalQuestion(CUA_APP_ACCESS_ID, { intent: { kind: 'approval', subject: { name: '应用'.repeat(100) } } })] }
  const action = describeCuaApproval(veryLong, session).action
  assert.ok(Array.from(action).length <= 48)
  assert.ok(action.startsWith('自动电脑操作请求访问应用「'))
  assert.ok(!action.includes('\n'))
})

test('non-CUA, non-approval, and malformed user questions are ignored', () => {
  assert.equal(describeCuaApproval(undefined, session), undefined)
  assert.equal(describeCuaApproval({}, session), undefined)
  assert.equal(describeCuaApproval({ questions: 'not an array' }, session), undefined)
  assert.equal(describeCuaApproval({ questions: [approvalQuestion('cua-other')] }, session), undefined)
  assert.equal(describeCuaApproval({ questions: [{ id: CUA_SYSTEM_INPUT_ID, intent: { kind: 'plan-review' } }] }, session), undefined)
  assert.equal(describeCuaApproval({ questions: [approvalQuestion('ask-user-question')] }, session), undefined)
  assert.equal(describeCuaApproval({ questions: [null, { id: CUA_APP_ACCESS_ID }] }, session), undefined)
})

test('session naming uses the existing title and workspace fallback for CUA reminders', () => {
  const request = { questions: [approvalQuestion(CUA_SYSTEM_INPUT_ID)] }
  assert.equal(describeCuaApproval(request, session, '').session, 'sample')
  assert.equal(describeCuaApproval(request, {}, undefined).session, '未命名会话')
})

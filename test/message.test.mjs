import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildReminderContext, buildReminderText, buildReminderTexts, idempotencyKey,
  normalizePhrase, sessionDisplayName, summarizeApproval,
} from '../lib/message.js'

const escalation = 'escalate sandbox to danger-full-access on local in D:\\project: Need administrator access to inspect a Windows service.'

test('first and second reminder text match the agreed plain-text layout', () => {
  const context = { action: '提权运行 PowerShell 命令（完全访问权限）', session: '修复 Windows 构建脚本' }
  assert.equal(buildReminderText(context, 'first'), [
    '[DSH 待审批] 有操作等待你批准：',
    '',
    '提权运行 PowerShell 命令（完全访问权限）；',
    '',
    '会话：修复 Windows 构建脚本。',
    '',
    '请回到 DSH 批准或拒绝。',
  ].join('\n'))
  assert.equal(buildReminderText(context, 'second'), [
    '[DSH 待审批] 仍未处理，已等待约 1 分钟：',
    '',
    '提权运行 PowerShell 命令（完全访问权限）；',
    '',
    '会话：修复 Windows 构建脚本。',
    '',
    '请回到 DSH 批准或拒绝。',
  ].join('\n'))
  assert.deepEqual(buildReminderTexts(context), { first: buildReminderText(context, 'first'), second: buildReminderText(context, 'second') })
  assert.throws(() => buildReminderText(context, 'third'), /stage/)
})

test('sandbox escalation summaries come from tool name and mode, not raw commands', () => {
  assert.equal(summarizeApproval({ toolName: 'pwsh', reason: escalation }), '提权运行 PowerShell 命令（完全访问权限）')
  assert.equal(summarizeApproval({ toolName: 'write', reason: 'escalate sandbox to workspace-write: edit config' }), '提权写入文件（工作区写入权限）')
  assert.equal(summarizeApproval({ toolName: 'apply_patch', reason: 'escalate sandbox to danger-full-access: update project' }), '提权修改文件（完全访问权限）')
  const unknownMode = summarizeApproval({ toolName: 'pwsh', reason: 'escalate sandbox to secret-token: do not echo this' })
  assert.equal(unknownMode, '运行 PowerShell 命令')
  assert.ok(!unknownMode.includes('secret-token'))
})

test('non-escalation and unknown approvals still receive a short safe summary', () => {
  assert.equal(summarizeApproval({ toolName: 'pwsh', reason: 'something else that\ncontains a secret' }), '运行 PowerShell 命令')
  assert.equal(summarizeApproval({ toolName: 'custom_tool' }), '使用 custom_tool 工具')
  assert.equal(summarizeApproval({}), '使用 未知工具 工具')
  const untrusted = summarizeApproval({ toolName: 'evil\n工具\u0007', reason: 'escalate sandbox to danger-full-access: do not include me' })
  assert.match(untrusted, /^提权使用 evil 工具 工具（完全访问权限）$/u)
  assert.ok(!untrusted.includes('\n'))
})

test('phrases are single-line, bounded by Unicode code points, and strip trailing punctuation', () => {
  assert.equal(normalizePhrase('  one\n\t two  ', 30), 'one two')
  assert.equal(normalizePhrase('完成。', 30), '完成')
  assert.equal(normalizePhrase('😀😀😀😀😀', 3), '😀😀…')
  const bounded = normalizePhrase('很长的内容'.repeat(100), 48)
  assert.equal(Array.from(bounded).length, 48)
  assert.ok(bounded.endsWith('…'))
})

test('session name prefers title, then workspace folder, then a neutral fallback', () => {
  const session = { header: { cwd: 'D:\\work\\Alpha\\' } }
  assert.equal(sessionDisplayName(session, '真实标题'), '真实标题')
  assert.equal(sessionDisplayName(session, '  '), 'Alpha')
  assert.equal(sessionDisplayName({ header: { cwd: '/home/me/project' } }, undefined), 'project')
  assert.equal(sessionDisplayName({}, undefined), '未命名会话')
  assert.equal(sessionDisplayName({ header: { cwd: 'D:\\work\\Alpha' } }, '一\n二'), '一 二')
  assert.equal(buildReminderContext({ toolName: 'pwsh', reason: escalation }, session, '标题').session, '标题')
})

test('idempotency keys are deterministic, stage-specific, and fit the 50-character limit', () => {
  const id = '12345678-1234-1234-1234-123456789abc'
  const first = idempotencyKey(id, 'first')
  const second = idempotencyKey(id, 'second')
  assert.equal(first, idempotencyKey(id, 'first'))
  assert.notEqual(first, second)
  assert.ok(first.length <= 50 && second.length <= 50)
  assert.ok(!first.includes(id))
  assert.throws(() => idempotencyKey('', 'first'), /reminderId/)
  assert.throws(() => idempotencyKey(id, 'other'), /stage/)
})

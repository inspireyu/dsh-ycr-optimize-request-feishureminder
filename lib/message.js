/** Plain-text Feishu reminder templates and safe summary helpers. */
import { createHash } from 'node:crypto'

export const FIRST_REMINDER_HEADING = '[DSH 待审批] 有操作等待你批准：'
export const SECOND_REMINDER_HEADING = '[DSH 待审批] 仍未处理，已等待约 1 分钟：'
export const REMINDER_ACTION = '请回到 DSH 批准或拒绝。'

export const MAX_ACTION_CHARS = 48
export const MAX_SESSION_CHARS = 32

const TOOL_ACTIONS = new Map([
  ['pwsh', '运行 PowerShell 命令'],
  ['powershell', '运行 PowerShell 命令'],
  ['bash', '运行 shell 命令'],
  ['shell', '运行 shell 命令'],
  ['write', '写入文件'],
  ['edit', '编辑文件'],
  ['apply_patch', '修改文件'],
  ['read', '读取文件'],
  ['read_image', '读取图片'],
])

const SANDBOX_MODE_LABELS = new Map([
  ['read-only', '只读权限'],
  ['workspace-write', '工作区写入权限'],
  ['danger-full-access', '完全访问权限'],
])

const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f]+/gu
const TRAILING_PUNCTUATION = /[。．.；;，,、\s]+$/u

/** Collapse arbitrary text to one bounded, single-line, human-readable phrase. */
export function normalizePhrase(value, maxChars) {
  if (typeof value !== 'string' || maxChars < 1) return ''
  const flattened = value.normalize('NFC').replace(CONTROL_CHARS, ' ').replace(/\s+/gu, ' ').trim()
  const plain = flattened.replace(TRAILING_PUNCTUATION, '').trimEnd()
  const chars = Array.from(plain)
  if (chars.length <= maxChars) return plain
  if (maxChars === 1) return '…'
  return `${chars.slice(0, maxChars - 1).join('').trimEnd()}…`
}

/**
 * Describe an approval without copying model-written commands or justifications.
 * Sandbox escalation reasons are machine-shaped, so only their target mode is read.
 */
export function summarizeApproval(data) {
  const toolName = normalizePhrase(typeof data?.toolName === 'string' ? data.toolName : '', 60)
  const action = TOOL_ACTIONS.get(toolName.toLowerCase()) ?? `使用 ${toolName || '未知工具'} 工具`
  const reason = typeof data?.reason === 'string' ? data.reason : ''
  const escalation = /^\s*escalate sandbox to ([a-z0-9-]+)/i.exec(reason)
  if (escalation === null) return normalizePhrase(action, MAX_ACTION_CHARS)
  const modeLabel = SANDBOX_MODE_LABELS.get(escalation[1].toLowerCase())
  // approval/asked.reason is free text. Only display labels from the closed
  // sandbox-mode vocabulary so an arbitrary token is never echoed.
  if (modeLabel === undefined) return normalizePhrase(action, MAX_ACTION_CHARS)
  return normalizePhrase(`提权${action}（${modeLabel}）`, MAX_ACTION_CHARS)
}

/** Prefer the session title, then the project directory name, then a neutral fallback. */
export function sessionDisplayName(session, title) {
  const titled = normalizePhrase(typeof title === 'string' ? title : '', MAX_SESSION_CHARS)
  if (titled) return titled
  const cwd = session?.header?.cwd
  if (typeof cwd === 'string') {
    const parts = cwd.replace(/[\\/]+$/u, '').split(/[\\/]/u).filter(Boolean)
    const folder = normalizePhrase(parts.at(-1) ?? '', MAX_SESSION_CHARS)
    if (folder) return folder
  }
  return '未命名会话'
}

/** Build the two immutable fields shared by both reminder stages. */
export function buildReminderContext(data, session, title) {
  return Object.freeze({
    action: summarizeApproval(data),
    session: sessionDisplayName(session, title),
  })
}

/** Render the exact agreed plain-text layout for one reminder stage. */
export function buildReminderText(context, stage, { secondHeading = SECOND_REMINDER_HEADING } = {}) {
  let heading
  if (stage === 'first') heading = FIRST_REMINDER_HEADING
  else if (stage === 'second') heading = secondHeading
  if (typeof heading !== 'string' || heading.length === 0) throw new RangeError('reminder stage must be "first" or "second"')
  const action = normalizePhrase(context?.action, MAX_ACTION_CHARS) || '有操作等待你批准'
  const session = normalizePhrase(context?.session, MAX_SESSION_CHARS) || '未命名会话'
  return `${heading}\n\n${action}；\n\n会话：${session}。\n\n${REMINDER_ACTION}`
}

/** Render both stages from one captured context so they cannot drift apart. */
export function buildReminderTexts(context, { secondHeading = SECOND_REMINDER_HEADING } = {}) {
  return Object.freeze({
    first: buildReminderText(context, 'first', { secondHeading }),
    second: buildReminderText(context, 'second', { secondHeading }),
  })
}

/** Stable per-reminder, per-stage key; it fits Feishu's 50-character limit. */
export function idempotencyKey(reminderId, stage, secondSuffix = '60s') {
  if (typeof reminderId !== 'string' || reminderId.length === 0) throw new TypeError('reminderId must be a non-empty string')
  if (stage !== 'first' && stage !== 'second') throw new RangeError('reminder stage must be "first" or "second"')
  const suffix = stage === 'first' ? '5s' : secondSuffix
  if (typeof suffix !== 'string' || suffix.length === 0) throw new TypeError('secondSuffix must be a non-empty string')
  const digest = createHash('sha256').update(reminderId).digest('hex').slice(0, 24)
  return `dsh-ycr-fr:${digest}:${suffix}`
}

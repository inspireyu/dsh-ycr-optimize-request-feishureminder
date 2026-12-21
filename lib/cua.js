/** Copy and timing policy for approvals owned by DSH Computer Use. */
import { MAX_ACTION_CHARS, normalizePhrase, sessionDisplayName } from './message.js'

export const CUA_APP_ACCESS_ID = 'cua-app-access'
export const CUA_SYSTEM_INPUT_ID = 'cua-system-input'
export const CUA_SECOND_REMINDER_DELAY_MS = 20_000
export const CUA_SECOND_REMINDER_HEADING = '[DSH 待审批] 仍未处理，已等待约 20 秒：'

const MAX_APP_NAME_CHARS = 32

/**
 * Describe a Computer Use permission prompt as reminder fields represented by
 * the same plain-text layout as tool approvals. Other user questions return
 * undefined. The localized app name is the only new data included.
 */
export function describeCuaApproval(request, session, title) {
  const questions = Array.isArray(request?.questions) ? request.questions : []
  const question = questions.find(item => item?.intent?.kind === 'approval'
    && (item.id === CUA_APP_ACCESS_ID || item.id === CUA_SYSTEM_INPUT_ID))
  if (question === undefined) return undefined

  let action = '自动电脑操作请求“使用系统鼠标和键盘”'
  if (question.id === CUA_APP_ACCESS_ID) {
    const appName = normalizePhrase(question.intent?.subject?.name, MAX_APP_NAME_CHARS)
    action = appName
      ? `自动电脑操作请求访问应用「${appName}」`
      : '自动电脑操作请求访问一个应用'
  }
  return Object.freeze({
    action: normalizePhrase(action, MAX_ACTION_CHARS),
    session: sessionDisplayName(session, title),
  })
}

/**
 * dsh-ycr-optimize-request-feishureminder
 * Host-only DeepSeek Harness plugin. It sends Feishu bot direct messages for tool
 * approvals pending at 5s and 60s, and for Computer Use approvals pending at 5s and 20s.
 * It observes; it never answers an approval or question and never alters their timing or policy.
 */
import { randomUUID } from 'node:crypto'
import {
  CUA_SECOND_REMINDER_DELAY_MS, CUA_SECOND_REMINDER_HEADING, describeCuaApproval,
} from './cua.js'
import { assertLarkCliFile, createFeishuTransport, normalizeFeishuSettings } from './feishu.js'
import { createReminderController } from './reminder.js'

/** Cordis row id; keep in sync with cordis.patch.yml. */
export const name = 'ycr-request-feishureminder'

/**
 * Activate the reminder watcher for this DSH profile.
 *
 * @param {object} ctx - Cordis context carrying the root logger and event bus.
 * @param {{ recipientOpenId: string, larkCliPath?: string }} config
 */
export function apply(ctx, config = {}) {
  const profile = typeof ctx.get === 'function' ? ctx.get('profileContext') : ctx.profileContext
  const settings = normalizeFeishuSettings(config, { profileDir: profile?.dir })
  assertLarkCliFile(settings.larkCliPath)
  const send = createFeishuTransport(settings)

  const titleForSession = (session) => {
    try {
      const service = typeof ctx.get === 'function' ? ctx.get('sessionTitle') : ctx.sessionTitle
      return service?.get?.(session)?.title
    } catch {
      return undefined
    }
  }

  const controller = createReminderController({
    deliver: send,
    log: ctx.logger,
    titleForSession,
  })

  ctx.effect(() => {
    const offApprovalEvents = ctx.on('session/event', controller.onEvent)

    // This is a pass-through waterfall observer. Calling next() first hands the
    // request to the normal UI answerer unchanged; the observer only times it.
    const offCuaQuestions = ctx.on('user-questions/request', async (request, next) => {
      const pending = next()
      let context
      try {
        const session = request?.agent?.session
        let title
        if (session !== undefined) {
          try { title = titleForSession(session) } catch { /* use the workspace-name fallback */ }
        }
        context = describeCuaApproval(request, session, title)
      } catch {
        return pending
      }
      if (context === undefined) return pending

      let reminderId
      try {
        reminderId = `cua:${randomUUID()}`
        controller.start(reminderId, context, {
          secondDelayMs: CUA_SECOND_REMINDER_DELAY_MS,
          secondHeading: CUA_SECOND_REMINDER_HEADING,
        })
      } catch {
        return pending
      }
      const onAbort = () => controller.settle(reminderId)
      const signal = request?.signal
      signal?.addEventListener?.('abort', onAbort, { once: true })
      if (signal?.aborted) onAbort()
      try {
        return await pending
      } finally {
        signal?.removeEventListener?.('abort', onAbort)
        controller.settle(reminderId)
      }
    }, { prepend: true })

    return () => {
      offApprovalEvents()
      offCuaQuestions()
      controller.dispose()
    }
  }, 'ycr-request-feishureminder: approval and computer-use reminders')
}

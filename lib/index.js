/**
 * dsh-ycr-optimize-request-feishureminder
 * Host-only DeepSeek Harness plugin. It reads committed approval audit events and
 * sends two Feishu bot direct messages for requests that remain pending at 5s and 60s.
 * It never answers an approval and never alters approval timing or policy.
 */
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
    const off = ctx.on('session/event', controller.onEvent)
    return () => {
      off()
      controller.dispose()
    }
  }, 'ycr-request-feishureminder: approval reminders')
}

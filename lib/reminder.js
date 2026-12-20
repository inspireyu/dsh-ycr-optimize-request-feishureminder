/** Approval lifecycle watcher: schedule, cancel, and deliver the two Feishu reminders. */
import { buildReminderContext, buildReminderTexts, idempotencyKey } from './message.js'

export const FIRST_REMINDER_DELAY_MS = 5_000
export const SECOND_REMINDER_DELAY_MS = 60_000

function errorMessage(error) {
  return (error instanceof Error ? error.message : String(error)).replace(/\s+/gu, ' ').slice(0, 1_000)
}

function shortId(id) {
  return id.length <= 8 ? id : id.slice(0, 8)
}

/**
 * Observe committed approval audit events, never the approval waterfall itself.
 * Timers start when `approval/asked` becomes live. Any matching final outcome
 * removes the entry and cancels both pending reminders.
 */
export function createReminderController({
  deliver,
  log = console,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
  titleForSession = () => undefined,
}) {
  if (typeof deliver !== 'function') throw new TypeError('deliver must be a function')

  const active = new Map()
  let disposed = false

  function warn(message) {
    try {
      if (typeof log?.warn === 'function') log.warn(`[dsh-ycr-optimize-request-feishureminder] ${message}`)
    } catch { /* logging must not break reminder scheduling */ }
  }

  function stop(approvalId) {
    const record = active.get(approvalId)
    if (record === undefined) return
    for (const timer of Object.values(record.timers)) clearTimer(timer)
    active.delete(approvalId)
  }

  async function fire(approvalId, stage) {
    if (disposed) return
    const record = active.get(approvalId)
    if (record === undefined || record.fired.has(stage)) return
    record.fired.add(stage)
    try {
      await deliver({
        approvalId,
        stage,
        text: record.texts[stage],
        idempotencyKey: idempotencyKey(approvalId, stage),
      })
    } catch (error) {
      // A failed first send never cancels the independently scheduled second send.
      warn(`Feishu ${stage} reminder for approval ${shortId(approvalId)} failed: ${errorMessage(error)}`)
    }
  }

  function schedule(record, stage, delay) {
    record.timers[stage] = setTimer(() => {
      void fire(record.id, stage)
    }, delay)
  }

  /** Handle one committed `session/event` payload. */
  function onEvent(session, event) {
    if (disposed) return
    if (event?.type === 'approval/asked') {
      const data = event.data
      if (typeof data?.id !== 'string' || data.id.length === 0) {
        warn('ignored approval/asked without an approval id')
        return
      }
      if (active.has(data.id)) return
      let title
      try { title = titleForSession(session) } catch { /* the session-name fallback still works */ }
      let context
      try {
        context = buildReminderContext(data, session, title)
      } catch (error) {
        warn(`could not build a reminder for approval ${shortId(data.id)}: ${errorMessage(error)}`)
        return
      }
      const record = {
        id: data.id,
        texts: buildReminderTexts(context),
        timers: {},
        fired: new Set(),
      }
      active.set(data.id, record)
      schedule(record, 'first', FIRST_REMINDER_DELAY_MS)
      schedule(record, 'second', SECOND_REMINDER_DELAY_MS)
      return
    }
    if (event?.type === 'approval/decided') {
      const id = event.data?.id
      if (typeof id === 'string') stop(id)
    }
  }

  /** Cancel every outstanding timer; safe to call more than once. */
  function dispose() {
    if (disposed) return
    disposed = true
    for (const record of active.values()) {
      for (const timer of Object.values(record.timers)) clearTimer(timer)
    }
    active.clear()
  }

  return Object.freeze({
    onEvent,
    dispose,
    pendingCount: () => active.size,
  })
}

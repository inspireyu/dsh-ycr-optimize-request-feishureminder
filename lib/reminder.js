/** Reminder lifecycle watcher: schedule, cancel, and deliver the two Feishu reminders. */
import { SECOND_REMINDER_HEADING, buildReminderContext, buildReminderTexts, idempotencyKey } from './message.js'

export const FIRST_REMINDER_DELAY_MS = 5_000
export const SECOND_REMINDER_DELAY_MS = 60_000

function errorMessage(error) {
  return (error instanceof Error ? error.message : String(error)).replace(/\s+/gu, ' ').slice(0, 1_000)
}

function shortId(id) {
  return id.length <= 8 ? id : id.slice(0, 8)
}

/**
 * Track live reminders from approval audit events or another Host observer.
 * Timers start when a request is observed; a final outcome, abort signal, or
 * explicit settle removes the entry and cancels both pending reminders.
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

  function stop(reminderId) {
    const record = active.get(reminderId)
    if (record === undefined) return
    for (const timer of Object.values(record.timers)) clearTimer(timer)
    active.delete(reminderId)
  }

  async function fire(reminderId, stage) {
    if (disposed) return
    const record = active.get(reminderId)
    if (record === undefined || record.fired.has(stage)) return
    record.fired.add(stage)
    try {
      await deliver({
        reminderId,
        stage,
        text: record.texts[stage],
        idempotencyKey: idempotencyKey(reminderId, stage, record.secondSuffix),
      })
    } catch (error) {
      // A failed first send never cancels the independently scheduled second send.
      warn(`Feishu ${stage} reminder for ${shortId(reminderId)} failed: ${errorMessage(error)}`)
    }
  }

  function schedule(record, stage, delay) {
    record.timers[stage] = setTimer(() => {
      void fire(record.id, stage)
    }, delay)
  }

  /**
   * Start reminders for one live request with a generic local reminder id.
   * Returns false when disposed or already tracked; duplicate starts never reset timers.
   */
  function start(reminderId, context, {
    secondDelayMs = SECOND_REMINDER_DELAY_MS,
    secondHeading = SECOND_REMINDER_HEADING,
  } = {}) {
    if (disposed || active.has(reminderId)) return false
    if (typeof reminderId !== 'string' || reminderId.length === 0) throw new TypeError('reminderId must be a non-empty string')
    if (!Number.isFinite(secondDelayMs) || secondDelayMs <= 0) throw new TypeError('secondDelayMs must be a positive number')
    const secondSuffix = secondDelayMs % 1_000 === 0 ? `${secondDelayMs / 1_000}s` : `${secondDelayMs}ms`
    const record = {
      id: reminderId,
      texts: buildReminderTexts(context, { secondHeading }),
      timers: {},
      fired: new Set(),
      secondSuffix,
    }
    active.set(reminderId, record)
    schedule(record, 'first', FIRST_REMINDER_DELAY_MS)
    schedule(record, 'second', secondDelayMs)
    return true
  }

  /** Stop one request's pending reminders; a no-op for unknown or already settled ids. */
  function settle(reminderId) {
    stop(reminderId)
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
      start(data.id, context)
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
    start,
    settle,
    dispose,
    pendingCount: () => active.size,
  })
}

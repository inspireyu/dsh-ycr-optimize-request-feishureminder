/** Feishu bot delivery through the DSH-installed lark-cli executable. */
import { spawn } from 'node:child_process'
import { statSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'

export const DEFAULT_DELIVERY_TIMEOUT_MS = 30_000

const OPEN_ID = /^ou_[A-Za-z0-9_-]+$/u

/** Locate the lark-cli bundled inside the DSH profile directory from profileContext.dir. */
export function defaultLarkCliPath(profileDir, platform = process.platform) {
  if (typeof profileDir !== 'string' || profileDir.trim() === '' || !path.isAbsolute(profileDir.trim())) {
    throw new TypeError('dsh-ycr-optimize-request-feishureminder: profileContext profile directory must be an absolute path')
  }
  return path.join(profileDir.trim(), 'node_modules', '@larksuite', 'cli', 'bin', platform === 'win32' ? 'lark-cli.exe' : 'lark-cli')
}

/** Validate and fill the small config surface used by the reminder controller. */
export function normalizeFeishuSettings(config = {}, { profileDir, platform = process.platform } = {}) {
  const recipientOpenId = typeof config?.recipientOpenId === 'string' ? config.recipientOpenId.trim() : ''
  if (!OPEN_ID.test(recipientOpenId)) {
    throw new TypeError('dsh-ycr-optimize-request-feishureminder: recipientOpenId must be a Feishu user open_id (ou_...)')
  }
  const configuredPath = config?.larkCliPath
  let larkCliPath
  if (configuredPath === undefined || configuredPath === '') {
    if (typeof profileDir !== 'string' || profileDir.trim() === '') {
      throw new TypeError('dsh-ycr-optimize-request-feishureminder: larkCliPath is required when profileContext is unavailable')
    }
    larkCliPath = defaultLarkCliPath(profileDir, platform)
  } else {
    larkCliPath = typeof configuredPath === 'string' ? configuredPath.trim() : ''
  }
  if (larkCliPath === '' || !path.isAbsolute(larkCliPath)) {
    throw new TypeError('dsh-ycr-optimize-request-feishureminder: larkCliPath must be an absolute path')
  }
  return Object.freeze({ recipientOpenId, larkCliPath })
}

/** Fail plugin activation early when the configured CLI path cannot possibly work. */
export function assertLarkCliFile(larkCliPath, statImpl = statSync) {
  let stats
  try {
    stats = statImpl(larkCliPath)
  } catch (error) {
    throw new Error(`dsh-ycr-optimize-request-feishureminder: larkCliPath was not found (${larkCliPath})`, { cause: error })
  }
  if (!stats.isFile()) {
    throw new TypeError(`dsh-ycr-optimize-request-feishureminder: larkCliPath must point to a file (${larkCliPath})`)
  }
}

/** Build exact argv entries: bot identity, direct message, plain text, staged idempotency key. */
export function buildSendArgs(settings, delivery) {
  return [
    'im', '+messages-send',
    '--as', 'bot',
    '--user-id', settings.recipientOpenId,
    '--text', delivery.text,
    '--idempotency-key', delivery.idempotencyKey,
  ]
}

function outputTail(value) {
  return value.replace(/\s+/gu, ' ').trim().slice(-500)
}

/**
 * Create the delivery function used by the reminder timers. The CLI runs without
 * a shell, from the user's home directory, so runtime delivery does not depend
 * on a work space remaining present.
 */
export function createFeishuTransport({
  larkCliPath,
  recipientOpenId,
  spawnImpl = spawn,
  timeoutMs = DEFAULT_DELIVERY_TIMEOUT_MS,
  env = process.env,
  cwd = homedir(),
  maxStderrChars = 8_192,
}) {
  const settings = Object.freeze({ recipientOpenId, larkCliPath })
  if (typeof spawnImpl !== 'function') throw new TypeError('spawnImpl must be a function')

  return async function send(delivery) {
    if (typeof delivery?.text !== 'string' || typeof delivery?.idempotencyKey !== 'string') {
      throw new TypeError('delivery requires text and idempotencyKey')
    }
    const args = buildSendArgs(settings, delivery)
    return await new Promise((resolve, reject) => {
      let settled = false
      let stderr = ''
      let child
      try {
        child = spawnImpl(larkCliPath, args, {
          cwd,
          env: {
            ...env,
            LARKSUITE_CLI_NO_UPDATE_NOTIFIER: '1',
            LARKSUITE_CLI_NO_SKILLS_NOTIFIER: '1',
          },
          windowsHide: true,
          shell: false,
          stdio: ['ignore', 'pipe', 'pipe'],
        })
      } catch (error) {
        reject(error)
        return
      }

      const timer = setTimeout(() => {
        if (settled) return
        settled = true
        try { child.kill?.() } catch { /* the child may already be gone */ }
        reject(new Error(`lark-cli timed out after ${timeoutMs} ms`))
      }, timeoutMs)
      timer.unref?.()

      child.stdout?.on('data', () => {})
      child.stderr?.on('data', (chunk) => {
        stderr = `${stderr}${String(chunk)}`.slice(-maxStderrChars)
      })
      child.once('error', (error) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        reject(error)
      })
      child.once('close', (code, signal) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        if (code === 0) {
          resolve({ ok: true })
          return
        }
        const detail = outputTail(stderr)
        const ending = code === null ? `signal ${signal ?? 'unknown'}` : `exit code ${code}`
        reject(new Error(`lark-cli failed (${ending})${detail ? `: ${detail}` : ''}`))
      })
    })
  }
}

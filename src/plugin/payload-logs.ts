import { type Config, defaultLoggerOptions } from 'payload'
import { pino } from 'pino'
import type { PostHog } from 'posthog-node'
import { BUILT_IN_SENSITIVE_PARAMETERS } from '../redaction/sensitive-parameters'

type PostHogLogRecord = Parameters<PostHog['captureLog']>[0]
type PostHogLogAttribute = NonNullable<PostHogLogRecord['attributes']>[string]

const SENSITIVE_LOG_KEYS = new Set(
  [
    ...BUILT_IN_SENSITIVE_PARAMETERS,
    'session',
    'session_id',
    'cookie',
    'set_cookie',
    'credential',
    'credentials',
    'private_key',
  ].map(normalizeKey)
)
const SENSITIVE_KEY_PART =
  /(^|_)(?:password|passwd|pwd|passphrase|token|secret|auth|authorization|api_key|credential|credentials|session|cookie|signature|otp|private_key|code)(_|$)/
const SENSITIVE_TEXT_KEY = new RegExp(
  `\\b(${BUILT_IN_SENSITIVE_PARAMETERS.map(escapeRegExp).join('|')})\\b(\\s*[:=]\\s*)(?:(?:Bearer|Basic)\\s+)?(?:"[^"]*"|'[^']*'|[^\\s,;]+)`,
  'gi'
)

const SEVERITIES: Record<number, NonNullable<PostHogLogRecord['level']>> = {
  10: 'trace',
  20: 'debug',
  30: 'info',
  40: 'warn',
  50: 'error',
  60: 'fatal',
}
const SEVERITY_NAMES = new Set(['trace', 'debug', 'info', 'warn', 'error', 'fatal'])
const LEVEL_KEYS = ['level', 'severity', 'severityText', 'severity_text'] as const

function normalizeKey(key: string): string {
  return key
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function isSensitiveKey(key: string): boolean {
  const normalized = normalizeKey(key)
  return SENSITIVE_LOG_KEYS.has(normalized) || SENSITIVE_KEY_PART.test(normalized)
}

function sanitizeValue(value: unknown): PostHogLogAttribute {
  if (typeof value === 'string') return sanitizeBody(value)
  if (Array.isArray(value)) return value.map(sanitizeValue)
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, nested]) => [
        key,
        isSensitiveKey(key) ? '[Redacted]' : sanitizeValue(nested),
      ])
    )
  }
  return value as PostHogLogAttribute
}

function sanitizeBody(body: string): string {
  let sanitized = body
  try {
    const parsed = JSON.parse(body) as unknown
    if (parsed !== null && typeof parsed === 'object') {
      sanitized = JSON.stringify(sanitizeValue(parsed)) ?? body
    }
  } catch {
    // Ordinary text is handled by the key=value filter below.
  }
  return sanitized.replace(SENSITIVE_TEXT_KEY, '$1$2[Redacted]')
}

function captureRecord(
  line: string,
  messageKey: string,
  levelKeys: readonly string[],
  captureLog: (record: PostHogLogRecord) => void
): void {
  try {
    const record = JSON.parse(line) as Record<string, unknown>
    const levelKey = levelKeys.find((key) => key in record)
    const levelValue = levelKey ? record[levelKey] : undefined
    const level =
      typeof levelValue === 'number'
        ? SEVERITIES[levelValue]
        : typeof levelValue === 'string'
          ? SEVERITY_NAMES.has(levelValue.toLowerCase())
            ? (levelValue.toLowerCase() as PostHogLogRecord['level'])
            : undefined
          : undefined
    const message = record[messageKey]
    if (!level) return

    const attributes = Object.fromEntries(
      Object.entries(record)
        .filter(([key]) => ![messageKey, levelKey, 'time', 'pid', 'hostname'].includes(key))
        .map(([key, value]) => [key, isSensitiveKey(key) ? '[Redacted]' : sanitizeValue(value)])
    )
    const rawBody = isSensitiveKey(messageKey)
      ? '[Redacted]'
      : typeof message === 'string'
        ? message
        : message === undefined
          ? ''
          : JSON.stringify(message)
    const body = sanitizeBody(rawBody ?? '')
    captureLog({
      body: body || JSON.stringify(attributes) || '{}',
      level,
      ...(Object.keys(attributes).length > 0
        ? { attributes: attributes as PostHogLogRecord['attributes'] }
        : {}),
    })
  } catch {
    // PostHog capture must never change Payload's native logging behavior.
  }
}

function observedOptions(
  options: NonNullable<Extract<Config['logger'], { options: unknown }>['options']>,
  captureLog: (record: PostHogLogRecord) => void
) {
  const streamWrite = options.hooks?.streamWrite
  const levelFormatter = options.formatters?.level
  const messageKey = options.messageKey ?? 'msg'
  let formattedLevelKeys: string[] = []
  const formatters = levelFormatter
    ? {
        ...options.formatters,
        level(label: string, number: number) {
          const formatted = levelFormatter.call(this, label, number)
          formattedLevelKeys = Object.entries(formatted)
            .filter(
              ([, value]) =>
                value === label ||
                value === number ||
                (typeof value === 'string' && value.toLowerCase() === label)
            )
            .map(([key]) => key)
          return formatted
        },
      }
    : options.formatters

  return {
    ...options,
    ...(formatters ? { formatters } : {}),
    hooks: {
      ...options.hooks,
      streamWrite(line: string) {
        const output = streamWrite ? streamWrite.call(this, line) : line
        captureRecord(output, messageKey, [...formattedLevelKeys, ...LEVEL_KEYS], captureLog)
        return output
      },
    },
  }
}

export function withPayloadLogCapture(
  config: Config,
  captureLog: (record: PostHogLogRecord) => void
): Config {
  const logger = config.logger

  if (!logger) {
    return {
      ...config,
      logger: pino(
        {
          hooks: {
            streamWrite(line) {
              captureRecord(line, 'msg', LEVEL_KEYS, captureLog)
              return line
            },
          },
        },
        defaultLoggerOptions
      ),
    }
  }

  if (logger === 'sync' || !('options' in logger)) return config

  return {
    ...config,
    logger: {
      ...logger,
      options: observedOptions(logger.options, captureLog),
    },
  }
}

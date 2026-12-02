import type { EventMessage } from 'posthog-node'

const safePropertyNames = new Set([
  '$exception_level',
  '$exception_list',
  '$http_method',
  '$request_method',
  '$session_id',
  '$window_id',
  'collection',
  'nextjs_error_digest',
  'nextjs_revalidate_reason',
  'nextjs_render_source',
  'nextjs_route_type',
  'nextjs_router_kind',
  'source',
  'status_code',
])

const safeIdentifier = /^[\w.$<>[\]#-]{1,128}$/
const safeHttpMethod = /^[A-Z]{1,16}$/
const MAX_EXCEPTION_METADATA_LENGTH = 2_048

function safeExceptionMetadata(value: unknown): string | undefined {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > MAX_EXCEPTION_METADATA_LENGTH
  ) {
    return undefined
  }
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code < 0x20 || code === 0x7f) return undefined
  }
  return value
}

function safeSourceLocation(value: unknown): string | undefined {
  const metadata = safeExceptionMetadata(value)
  if (!metadata) return undefined

  // Script URLs can carry credentials in user-info, query parameters, or fragments.
  // Keep the path and build metadata PostHog needs for symbolication.
  return metadata.replace(/^([a-z][a-z\d+.-]*:)?\/\/[^/@\s]+@/i, '$1//').split(/[?#]/, 1)[0]
}

export function sanitizeExceptionProperties(
  properties: Record<string | number, unknown>
): Record<string | number, unknown> {
  const safe: Record<string | number, unknown> = {}
  for (const [key, value] of Object.entries(properties)) {
    if (!safePropertyNames.has(key)) continue
    if (key === '$exception_list') {
      safe[key] = Array.isArray(value) ? value.slice(0, 50).map(sanitizeException) : []
    } else if (key === '$exception_level') {
      safe[key] = value === 'fatal' ? 'fatal' : 'error'
    } else if (key === 'source') {
      if (value === 'payload') safe[key] = value
    } else if (key === 'status_code') {
      if (typeof value === 'number' && Number.isInteger(value) && value >= 100 && value <= 599) {
        safe[key] = value
      }
    } else if (key === 'collection') {
      if (typeof value === 'string' && safeIdentifier.test(value)) safe[key] = value
    } else if (key === '$http_method' || key === '$request_method') {
      if (typeof value === 'string' && safeHttpMethod.test(value)) safe[key] = value
    } else if (typeof value === 'string' && safeIdentifier.test(value)) {
      safe[key] = value
    }
  }
  return safe
}

/** Appends the exception sanitizer to host handlers, preserving their order. */
type BeforeSendHandler<T, K extends 'beforeSend' | 'before_send'> = K extends keyof T
  ? NonNullable<T[K]> extends infer Value
    ? Value extends (infer Handler)[]
      ? Handler
      : Value
    : never
  : never

export function withSanitizedBeforeSend<T extends object, K extends 'beforeSend' | 'before_send'>(
  options: T | undefined,
  key: K
): Omit<T, K> & Record<K, BeforeSendHandler<T, K>[]> {
  const handlers = (options as (Record<K, unknown> & T) | undefined)?.[key]
  const host = handlers ? (Array.isArray(handlers) ? handlers : [handlers]) : []
  return { ...options, [key]: [...host, sanitizeExceptionEvent] } as Omit<T, K> &
    Record<K, BeforeSendHandler<T, K>[]>
}

export function sanitizeExceptionEvent(event: EventMessage): EventMessage | null {
  if (event.event !== '$exception') return event
  return {
    ...event,
    properties: sanitizeExceptionProperties(event.properties ?? {}),
  }
}

function sanitizeException(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object')
    return { type: 'Error', value: 'Exception details redacted' }
  const exception = value as Record<string, unknown>
  const type =
    typeof exception.type === 'string' && safeIdentifier.test(exception.type)
      ? exception.type
      : 'Error'
  const safe: Record<string, unknown> = {
    type,
    value: 'Exception details redacted',
  }
  if (exception.mechanism && typeof exception.mechanism === 'object') {
    const mechanism = exception.mechanism as Record<string, unknown>
    safe.mechanism = {
      ...(typeof mechanism.type === 'string' && safeIdentifier.test(mechanism.type)
        ? { type: mechanism.type }
        : {}),
      ...(typeof mechanism.source === 'string' && safeIdentifier.test(mechanism.source)
        ? { source: mechanism.source }
        : {}),
      ...(typeof mechanism.handled === 'boolean' ? { handled: mechanism.handled } : {}),
      ...(typeof mechanism.synthetic === 'boolean' ? { synthetic: mechanism.synthetic } : {}),
      ...(Number.isSafeInteger(mechanism.exception_id) && (mechanism.exception_id as number) >= 0
        ? { exception_id: mechanism.exception_id }
        : {}),
      ...(Number.isSafeInteger(mechanism.parent_id) && (mechanism.parent_id as number) >= 0
        ? { parent_id: mechanism.parent_id }
        : {}),
    }
  }
  if (typeof exception.module === 'string') {
    const module = safeExceptionMetadata(exception.module)
    if (module) safe.module = module
  }
  if (typeof exception.thread_id === 'number' && Number.isSafeInteger(exception.thread_id)) {
    safe.thread_id = exception.thread_id
  }
  if (exception.stacktrace && typeof exception.stacktrace === 'object') {
    const stacktrace = exception.stacktrace as Record<string, unknown>
    const frames = Array.isArray(stacktrace.frames)
      ? stacktrace.frames.slice(0, 100).flatMap((frame) => {
          if (!frame || typeof frame !== 'object') return []
          const item = frame as Record<string, unknown>
          const sanitized: Record<string, unknown> = {}
          if (item.platform === 'node:javascript' || item.platform === 'web:javascript') {
            sanitized.platform = item.platform
          }
          for (const key of [
            'filename',
            'function',
            'module',
            'abs_path',
            'instruction_addr',
            'addr_mode',
            'chunk_id',
          ]) {
            const metadata =
              key === 'filename' || key === 'abs_path'
                ? safeSourceLocation(item[key])
                : safeExceptionMetadata(item[key])
            if (metadata) sanitized[key] = metadata
          }
          for (const key of ['lineno', 'colno']) {
            if (typeof item[key] === 'number' && Number.isSafeInteger(item[key]) && item[key] > 0) {
              sanitized[key] = item[key]
            }
          }
          if (typeof item.in_app === 'boolean') sanitized.in_app = item.in_app
          return [sanitized]
        })
      : []
    safe.stacktrace = {
      ...(stacktrace.type === 'raw' ? { type: 'raw' } : {}),
      frames,
    }
  }
  return safe
}

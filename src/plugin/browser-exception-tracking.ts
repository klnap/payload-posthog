import type { ExceptionAutoCaptureConfig } from 'posthog-js'

type CaptureExceptions = false | true | ExceptionAutoCaptureConfig | undefined

/** An explicit plugin value overrides native options; otherwise PostHog retains project control. */
export function resolveBrowserExceptionCapture(
  nativeConfig: CaptureExceptions,
  pluginConfig: CaptureExceptions
): CaptureExceptions {
  return pluginConfig === undefined ? nativeConfig : pluginConfig
}

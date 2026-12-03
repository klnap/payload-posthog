import type { ExceptionAutoCaptureConfig } from 'posthog-js'

type CaptureExceptions = false | true | ExceptionAutoCaptureConfig | undefined

const DEFAULT_BROWSER_EXCEPTION_CAPTURE: ExceptionAutoCaptureConfig = {
  capture_unhandled_errors: true,
  capture_unhandled_rejections: true,
  capture_console_errors: true,
}

/** Payload overrides native options; partial object settings override the package defaults. */
export function resolveBrowserExceptionCapture(
  nativeConfig: CaptureExceptions,
  pluginConfig: CaptureExceptions
): CaptureExceptions {
  if (pluginConfig !== undefined) {
    if (pluginConfig === false) return false
    if (pluginConfig === true) return { ...DEFAULT_BROWSER_EXCEPTION_CAPTURE }

    return { ...DEFAULT_BROWSER_EXCEPTION_CAPTURE, ...pluginConfig }
  }

  if (nativeConfig === undefined || nativeConfig === false || nativeConfig === true) {
    return nativeConfig ?? { ...DEFAULT_BROWSER_EXCEPTION_CAPTURE }
  }

  return { ...DEFAULT_BROWSER_EXCEPTION_CAPTURE, ...nativeConfig }
}

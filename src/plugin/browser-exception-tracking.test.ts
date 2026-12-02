import { describe, expect, it } from 'bun:test'
import { resolveBrowserExceptionCapture } from './browser-exception-tracking'

describe('browser exception tracking', () => {
  it('leaves an unset native and project setting unset', () => {
    expect(resolveBrowserExceptionCapture(undefined, undefined)).toBeUndefined()
  })

  it('preserves native capture settings when the plugin has no override', () => {
    const controls = {
      capture_unhandled_errors: true,
      capture_unhandled_rejections: true,
      capture_console_errors: false,
    }
    expect(resolveBrowserExceptionCapture(controls, undefined)).toBe(controls)
    expect(resolveBrowserExceptionCapture(false, undefined)).toBe(false)
  })

  it('lets an explicit plugin setting override native client settings', () => {
    const controls = { capture_unhandled_errors: true }
    expect(resolveBrowserExceptionCapture(false, controls)).toBe(controls)
    expect(resolveBrowserExceptionCapture(true, false)).toBe(false)
  })
})

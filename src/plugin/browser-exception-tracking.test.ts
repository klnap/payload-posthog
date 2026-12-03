import { describe, expect, it } from 'bun:test'
import { resolveBrowserExceptionCapture } from './browser-exception-tracking'

describe('browser exception tracking', () => {
  it('enables all native browser exception sources by default', () => {
    expect(resolveBrowserExceptionCapture(undefined, undefined)).toEqual({
      capture_unhandled_errors: true,
      capture_unhandled_rejections: true,
      capture_console_errors: true,
    })
  })

  it('merges native partial settings over defaults and preserves boolean semantics', () => {
    const controls = {
      capture_console_errors: false,
    }
    expect(resolveBrowserExceptionCapture(controls, undefined)).toEqual({
      capture_unhandled_errors: true,
      capture_unhandled_rejections: true,
      capture_console_errors: false,
    })
    expect(resolveBrowserExceptionCapture(true, undefined)).toBe(true)
    expect(resolveBrowserExceptionCapture(false, undefined)).toBe(false)
  })

  it('uses plugin settings over native options and merges partial overrides', () => {
    expect(resolveBrowserExceptionCapture(false, { capture_console_errors: false })).toEqual({
      capture_unhandled_errors: true,
      capture_unhandled_rejections: true,
      capture_console_errors: false,
    })
    expect(resolveBrowserExceptionCapture(true, true)).toEqual({
      capture_unhandled_errors: true,
      capture_unhandled_rejections: true,
      capture_console_errors: true,
    })
    expect(resolveBrowserExceptionCapture(true, false)).toBe(false)
  })
})

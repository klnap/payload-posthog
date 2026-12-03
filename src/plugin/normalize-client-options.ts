import type { PostHogConfig } from 'posthog-js'
import { mergeSensitiveParameters } from '../redaction/sensitive-parameters'
import { resolveBrowserExceptionCapture } from './browser-exception-tracking'

/**
 * Applies the plugin's native defaults. PostHog keeps ownership of initialization, pageviews,
 * autocapture, Replay, consent, and remote configuration; explicit host values win unless the
 * Payload-specific browser exception option explicitly overrides capture_exceptions.
 */
export function normalizeClientOptions(
  clientOptions: Partial<PostHogConfig> = {},
  conversationsEnabled: boolean,
  browserExceptionCapture?: PostHogConfig['capture_exceptions']
): Partial<PostHogConfig> {
  const captureExceptions = resolveBrowserExceptionCapture(
    clientOptions.capture_exceptions,
    browserExceptionCapture
  )
  return {
    ...clientOptions,
    ...(captureExceptions === undefined ? {} : { capture_exceptions: captureExceptions }),
    // Pageviews have one owner: the PostHogPageView mounted by the plugin, unless the host sets this.
    capture_pageview: clientOptions.capture_pageview ?? false,
    // Referrers can carry a previous page's query values; campaign values persist across events.
    save_referrer: clientOptions.save_referrer ?? false,
    save_campaign_params: clientOptions.save_campaign_params ?? false,
    // Keep ordinary inputs visible while retaining PostHog's native password masking.
    session_recording: {
      ...clientOptions.session_recording,
      maskAllInputs: clientOptions.session_recording?.maskAllInputs ?? false,
      maskInputOptions: {
        password: true,
        ...clientOptions.session_recording?.maskInputOptions,
      },
    },
    // Keeps URL hashes, which can hold tokens, out of captured URLs.
    disable_capture_url_hashes: clientOptions.disable_capture_url_hashes ?? true,
    // Native persisted attribution masks these parameter names (exact, case-sensitive match).
    mask_personal_data_properties: clientOptions.mask_personal_data_properties ?? true,
    custom_personal_data_properties: mergeSensitiveParameters(
      clientOptions.custom_personal_data_properties
    ),
    // Conversations stays off unless configured: its launcher is gated only when the plugin manages it.
    disable_conversations: conversationsEnabled
      ? (clientOptions.disable_conversations ?? false)
      : true,
  }
}

'use client'

import { useAuth } from '@payloadcms/ui'
import { PostHogPageView, usePostHog } from '@posthog/next'
import { useEffect, useRef } from 'react'
import { installNativeUrlRedaction } from '../../../../src/redaction/install'

export function DirectPostHogClientTools() {
  const posthog = usePostHog()
  if (posthog && typeof window !== 'undefined') {
    // The isolated consumer intentionally uses posthog-js 1.454.x while the workspace uses 1.455.x.
    installNativeUrlRedaction(
      posthog as unknown as Parameters<typeof installNativeUrlRedaction>[0],
      { adminRoute: '/admin', resetRoute: '/reset' }
    )
  }
  const { user } = useAuth()
  const previous = useRef<string | null>(null)
  const collection = (user as { collection?: string } | null)?.collection
  const payloadUser = user as { email?: string; id?: string | number; name?: string; collection?: string } | null
  const allowedIdentity = posthog?.is_capturing() && !posthog.has_opted_out_capturing()
  const distinctId = allowedIdentity && payloadUser?.id != null && collection ? `${collection}:${payloadUser.id}` : null
  const personProperties = JSON.stringify({ email: payloadUser?.email, name: payloadUser?.name })

  useEffect(() => {
    if (!posthog) return
    Object.assign(window, { __payloadPosthogProbe: posthog })
    const current = posthog.get_distinct_id()
    const stale = current.includes(':') && current !== distinctId
    if ((previous.current !== null && previous.current !== distinctId) || stale) posthog.reset()
    if (distinctId) posthog.identify(distinctId, JSON.parse(personProperties))
    previous.current = distinctId
  }, [distinctId, personProperties, posthog])

  return <PostHogPageView captureRouteTemplate />
}

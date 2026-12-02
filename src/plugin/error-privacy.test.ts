import { describe, expect, it } from 'bun:test'
import type { EventMessage } from 'posthog-node'
import {
  sanitizeExceptionEvent,
  sanitizeExceptionProperties,
  withSanitizedBeforeSend,
} from './error-privacy'

describe('exception privacy', () => {
  it('preserves host handlers for both PostHog Node option spellings', () => {
    const hostHandler = (event: EventMessage): EventMessage | null => event
    const current = withSanitizedBeforeSend({ beforeSend: hostHandler }, 'beforeSend')
    const legacy = withSanitizedBeforeSend({ before_send: hostHandler }, 'before_send')

    expect(current.beforeSend).toEqual([hostHandler, sanitizeExceptionEvent])
    expect(legacy.before_send).toEqual([hostHandler, sanitizeExceptionEvent])
  })

  it('keeps safe metadata and strips arbitrary properties and exception messages', () => {
    expect(
      sanitizeExceptionProperties({
        source: 'payload',
        collection: 'posts',
        status_code: 500,
        $http_method: 'POST',
        $exception_level: 'error',
        $exception_list: [
          {
            type: 'TypeError',
            value: 'secret@example.test',
            stacktrace: {
              type: 'raw',
              frames: [
                {
                  filename: '/srv/app/users/alice/server.ts',
                  function: 'loadUser',
                  lineno: 12,
                  colno: 3,
                  in_app: true,
                },
              ],
            },
          },
        ],
        $current_url: 'https://example.test/reset?token=secret',
        nextjs_route_path: '/api/users/private-account-name',
        token: 'secret',
      })
    ).toEqual({
      source: 'payload',
      collection: 'posts',
      status_code: 500,
      $http_method: 'POST',
      $exception_level: 'error',
      $exception_list: [
        {
          type: 'TypeError',
          value: 'Exception details redacted',
          stacktrace: {
            type: 'raw',
            frames: [
              {
                filename: '/srv/app/users/alice/server.ts',
                function: 'loadUser',
                lineno: 12,
                colno: 3,
                in_app: true,
              },
            ],
          },
        },
      ],
    })
  })

  it('preserves native exception relationship and source-map metadata while redacting messages', () => {
    expect(
      sanitizeExceptionProperties({
        $exception_list: [
          {
            type: 'TypeError',
            value: 'synthetic-password-canary',
            mechanism: {
              type: 'chained',
              source: 'cause',
              handled: true,
              synthetic: false,
              exception_id: 1,
              parent_id: 0,
            },
            stacktrace: {
              type: 'raw',
              frames: [
                {
                  platform: 'node:javascript',
                  filename: 'webpack-internal:///./src/server/thrower.ts',
                  module: 'src/server/thrower.ts',
                  function: 'throwError',
                  lineno: 23,
                  colno: 7,
                  in_app: true,
                  chunk_id: 'server-chunk-123',
                },
              ],
            },
          },
        ],
      })
    ).toEqual({
      $exception_list: [
        {
          type: 'TypeError',
          value: 'Exception details redacted',
          mechanism: {
            type: 'chained',
            source: 'cause',
            handled: true,
            synthetic: false,
            exception_id: 1,
            parent_id: 0,
          },
          stacktrace: {
            type: 'raw',
            frames: [
              {
                platform: 'node:javascript',
                filename: 'webpack-internal:///./src/server/thrower.ts',
                module: 'src/server/thrower.ts',
                function: 'throwError',
                lineno: 23,
                colno: 7,
                in_app: true,
                chunk_id: 'server-chunk-123',
              },
            ],
          },
        },
      ],
    })
  })

  it('removes credentials from URL-shaped stack locations while retaining source paths', () => {
    expect(
      sanitizeExceptionProperties({
        $exception_list: [
          {
            type: 'Error',
            value: 'synthetic exception',
            stacktrace: {
              type: 'raw',
              frames: [
                {
                  filename:
                    'https://user:pass@cdn.example.test/app.js?token=synthetic-secret#chunk',
                  abs_path: 'https://cdn.example.test/app.js?api_key=synthetic-secret#source',
                  lineno: 8,
                  colno: 4,
                },
                {
                  filename: '//user:pass@cdn.example.test/app.js?token=synthetic-secret#chunk',
                  lineno: 9,
                  colno: 2,
                },
              ],
            },
          },
        ],
      })
    ).toEqual({
      $exception_list: [
        {
          type: 'Error',
          value: 'Exception details redacted',
          stacktrace: {
            type: 'raw',
            frames: [
              {
                filename: 'https://cdn.example.test/app.js',
                abs_path: 'https://cdn.example.test/app.js',
                lineno: 8,
                colno: 4,
              },
              {
                filename: '//cdn.example.test/app.js',
                lineno: 9,
                colno: 2,
              },
            ],
          },
        },
      ],
    })
  })

  it('sanitizes only exception events', () => {
    const event = {
      event: '$exception',
      properties: { $exception_list: [{ type: 'Error', value: 'private' }] },
    } as EventMessage
    const sanitized = sanitizeExceptionEvent(event)

    expect(sanitized?.properties).toEqual({
      $exception_list: [{ type: 'Error', value: 'Exception details redacted' }],
    })
    expect(sanitizeExceptionEvent({ ...event, event: 'manual_event' })).toMatchObject({
      event: 'manual_event',
      properties: { $exception_list: [{ type: 'Error', value: 'private' }] },
    })
  })
})

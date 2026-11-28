import { describe, expect, it } from 'bun:test'
import { createServer } from 'node:http'
import type { Config } from 'payload'
import { pino } from 'pino'
import type { PostHog } from 'posthog-node'
import { withPayloadLogCapture } from './payload-logs'
import { createPayloadPostHogClient } from './posthog-client'

type PostHogLogRecord = Parameters<PostHog['captureLog']>[0]

describe('Payload log forwarding', () => {
  it('captures redacted structured records without changing the destination output', () => {
    const output: string[] = []
    const captured: PostHogLogRecord[] = []
    const config = {
      logger: {
        options: { level: 'trace', redact: ['password'] },
        destination: { write: (line: string) => output.push(line) },
      },
    } as unknown as Config
    const observed = withPayloadLogCapture(config, (record) => captured.push(record))
    const loggerConfig = observed.logger as Extract<Config['logger'], { options: unknown }>
    const logger = pino(loggerConfig.options, loggerConfig.destination)

    logger.error({ requestId: 'req-1', password: 'synthetic-secret' }, 'save failed')

    expect(captured).toEqual([
      {
        body: 'save failed',
        level: 'error',
        attributes: { requestId: 'req-1', password: '[Redacted]' },
      },
    ])
    expect(JSON.parse(output[0]!)).toMatchObject({
      msg: 'save failed',
      requestId: 'req-1',
      password: '[Redacted]',
    })
  })

  it('keeps existing Pino streamWrite hooks in the destination path', () => {
    const output: string[] = []
    const captured: PostHogLogRecord[] = []
    const config = {
      logger: {
        options: {
          level: 'info',
          hooks: {
            streamWrite: (line: string) => line.replace('"msg":"original"', '"msg":"changed"'),
          },
        },
        destination: { write: (line: string) => output.push(line) },
      },
    } as unknown as Config
    const observed = withPayloadLogCapture(config, (record) => captured.push(record))
    const loggerConfig = observed.logger as Extract<Config['logger'], { options: unknown }>
    pino(loggerConfig.options, loggerConfig.destination).info('original')

    expect(captured[0]?.body).toBe('changed')
    expect(JSON.parse(output[0]!).msg).toBe('changed')
  })

  it('forwards structured-only records with a JSON body', () => {
    const captured: PostHogLogRecord[] = []
    const config = {
      logger: {
        options: { level: 'info' },
        destination: { write: () => {} },
      },
    } as unknown as Config
    const observed = withPayloadLogCapture(config, (record) => captured.push(record))
    const loggerConfig = observed.logger as Extract<Config['logger'], { options: unknown }>

    pino(loggerConfig.options, loggerConfig.destination).info({ order_id: 'ord-1' })

    expect(captured).toEqual([
      { body: '{"order_id":"ord-1"}', level: 'info', attributes: { order_id: 'ord-1' } },
    ])
  })

  it('redacts common credential keys in PostHog copies without changing local output', () => {
    const output: string[] = []
    const captured: PostHogLogRecord[] = []
    const config = {
      logger: {
        options: { level: 'info' },
        destination: { write: (line: string) => output.push(line) },
      },
    } as unknown as Config
    const observed = withPayloadLogCapture(config, (record) => captured.push(record))
    const loggerConfig = observed.logger as Extract<Config['logger'], { options: unknown }>
    const logger = pino(loggerConfig.options, loggerConfig.destination)

    logger.info(
      {
        token: 'synthetic-token',
        nested: {
          sessionId: 'synthetic-session',
          headers: { 'x-api-key': 'synthetic-api-key' },
          detail: 'token=synthetic-structured-token',
          label: 'safe',
        },
      },
      'request token=synthetic-token'
    )

    expect(captured[0]).toMatchObject({
      body: 'request token=[Redacted]',
      attributes: {
        token: '[Redacted]',
        nested: {
          sessionId: '[Redacted]',
          headers: { 'x-api-key': '[Redacted]' },
          detail: 'token=[Redacted]',
          label: 'safe',
        },
      },
    })
    expect(output[0]).toContain('synthetic-token')
    expect(output[0]).toContain('synthetic-api-key')
    expect(output[0]).toContain('synthetic-structured-token')
  })

  it('redacts credential keys in JSON-encoded message bodies', () => {
    const captured: PostHogLogRecord[] = []
    const config = {
      logger: {
        options: { level: 'info' },
        destination: { write: () => {} },
      },
    } as unknown as Config
    const observed = withPayloadLogCapture(config, (record) => captured.push(record))
    const loggerConfig = observed.logger as Extract<Config['logger'], { options: unknown }>
    const body = JSON.stringify({ password: 'synthetic-json-secret', note: 'safe' })

    pino(loggerConfig.options, loggerConfig.destination).info(body)

    expect(captured[0]?.body).toBe('{"password":"[Redacted]","note":"safe"}')
  })

  it('redacts plain-text credential values under a custom message key', () => {
    const captured: PostHogLogRecord[] = []
    const config = {
      logger: {
        options: { level: 'info', messageKey: 'password' },
        destination: { write: () => {} },
      },
    } as unknown as Config
    const observed = withPayloadLogCapture(config, (record) => captured.push(record))
    const loggerConfig = observed.logger as Extract<Config['logger'], { options: unknown }>

    pino(loggerConfig.options, loggerConfig.destination).info('synthetic-message-secret')

    expect(captured[0]?.body).toBe('[Redacted]')
  })

  it('maps a formatter-renamed severity field', () => {
    const captured: PostHogLogRecord[] = []
    const config = {
      logger: {
        options: {
          level: 'info',
          formatters: { level: (label: string) => ({ priority: label.toUpperCase() }) },
        },
        destination: { write: () => {} },
      },
    } as unknown as Config
    const observed = withPayloadLogCapture(config, (record) => captured.push(record))
    const loggerConfig = observed.logger as Extract<Config['logger'], { options: unknown }>

    pino(loggerConfig.options, loggerConfig.destination).warn('formatted level')

    expect(captured).toEqual([{ body: 'formatted level', level: 'warn' }])
  })

  it('redacts hyphenated and camel-case credential keys in plain text', () => {
    const captured: PostHogLogRecord[] = []
    const config = {
      logger: {
        options: { level: 'info' },
        destination: { write: () => {} },
      },
    } as unknown as Config
    const observed = withPayloadLogCapture(config, (record) => captured.push(record))
    const loggerConfig = observed.logger as Extract<Config['logger'], { options: unknown }>

    pino(loggerConfig.options, loggerConfig.destination).info(
      'x-api-key=synthetic-key apiKey=synthetic-camel-key'
    )

    expect(captured[0]?.body).toBe('x-api-key=[Redacted] apiKey=[Redacted]')
  })

  it('redacts credentials in serialized exception metadata', () => {
    const captured: PostHogLogRecord[] = []
    const config = {
      logger: {
        options: { level: 'error' },
        destination: { write: () => {} },
      },
    } as unknown as Config
    const observed = withPayloadLogCapture(config, (record) => captured.push(record))
    const loggerConfig = observed.logger as Extract<Config['logger'], { options: unknown }>
    const error = Object.assign(new Error('request token=synthetic-error-token'), {
      apiKey: 'synthetic-error-key',
    })

    pino(loggerConfig.options, loggerConfig.destination).error({ err: error }, 'request failed')

    const outbound = JSON.stringify(captured[0])
    expect(outbound).not.toContain('synthetic-error-token')
    expect(outbound).not.toContain('synthetic-error-key')
    expect(outbound).toContain('[Redacted]')
  })

  it('maps every standard Pino severity to the matching PostHog level', () => {
    const captured: PostHogLogRecord[] = []
    const config = {
      logger: {
        options: { level: 'trace' },
        destination: { write: () => {} },
      },
    } as unknown as Config
    const observed = withPayloadLogCapture(config, (record) => captured.push(record))
    const loggerConfig = observed.logger as Extract<Config['logger'], { options: unknown }>
    const logger = pino(loggerConfig.options, loggerConfig.destination)

    logger.trace('trace')
    logger.debug('debug')
    logger.info('info')
    logger.warn('warn')
    logger.error('error')
    logger.fatal('fatal')

    expect(captured.map(({ level }) => level)).toEqual([
      'trace',
      'debug',
      'info',
      'warn',
      'error',
      'fatal',
    ])
  })

  it('leaves sync and prebuilt logger configurations untouched', () => {
    const syncConfig = { logger: 'sync' } as Config
    const customLogger = pino({ enabled: false })
    const instanceConfig = { logger: customLogger } as Config
    const capture = () => {}

    expect(withPayloadLogCapture(syncConfig, capture)).toBe(syncConfig)
    expect(withPayloadLogCapture(instanceConfig, capture)).toBe(instanceConfig)
  })

  it('does not let capture failures alter the native log write', () => {
    const output: string[] = []
    const config = {
      logger: {
        options: { level: 'info' },
        destination: { write: (line: string) => output.push(line) },
      },
    } as unknown as Config
    const observed = withPayloadLogCapture(config, () => {
      throw new Error('synthetic PostHog failure')
    })
    const loggerConfig = observed.logger as Extract<Config['logger'], { options: unknown }>

    expect(() =>
      pino(loggerConfig.options, loggerConfig.destination).info('still logged')
    ).not.toThrow()
    expect(JSON.parse(output[0]!).msg).toBe('still logged')
  })

  it('uses the host waitUntil hook to deliver a serverless log batch', async () => {
    const server = createServer()
    let resolveReceived!: (value: {
      url: string | undefined
      body: {
        resourceLogs: {
          scopeLogs: {
            logRecords: {
              body: { stringValue: string }
              severityText: string
            }[]
          }[]
        }[]
      }
    }) => void
    const received = new Promise<{
      url: string | undefined
      body: {
        resourceLogs: {
          scopeLogs: {
            logRecords: {
              body: { stringValue: string }
              severityText: string
            }[]
          }[]
        }[]
      }
    }>((resolve) => {
      resolveReceived = resolve
    })
    server.on('request', async (request, response) => {
      const chunks: Buffer[] = []
      for await (const chunk of request) chunks.push(Buffer.from(chunk))
      response.writeHead(200, { 'content-type': 'application/json' }).end('{}')
      resolveReceived({
        url: request.url,
        body: JSON.parse(Buffer.concat(chunks).toString()),
      })
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('Missing local server port')

    const waitUntilPromises: Promise<unknown>[] = []
    const getClient = createPayloadPostHogClient(
      'phc_synthetic',
      {
        host: `http://127.0.0.1:${address.port}`,
        disableCompression: true,
        logs: { maxBufferSize: 1 },
        requestTimeout: 2_000,
      },
      (promise) => waitUntilPromises.push(promise)
    )
    const config = {
      logger: {
        options: { level: 'info' },
        destination: { write: () => {} },
      },
    } as unknown as Config
    const observed = withPayloadLogCapture(config, (record) => getClient().captureLog(record))
    const loggerConfig = observed.logger as Extract<Config['logger'], { options: unknown }>
    pino(loggerConfig.options, loggerConfig.destination).info({ order_id: 'ord-1' })

    let timeoutHandle: ReturnType<typeof setTimeout> | undefined
    try {
      expect(waitUntilPromises.length).toBeGreaterThan(0)
      const timeout = new Promise<never>((_, reject) => {
        timeoutHandle = setTimeout(
          () => reject(new Error('PostHog Logs waitUntil did not flush')),
          5_000
        )
      })
      const result = await Promise.race([received, timeout])
      await Promise.all(waitUntilPromises)

      expect(result.url).toMatch(/^\/i\/v1\/logs\?token=phc_synthetic$/)
      const record = result.body.resourceLogs[0].scopeLogs[0].logRecords[0]
      expect(record.body.stringValue).toBe('{"order_id":"ord-1"}')
      expect(record.severityText).toBe('INFO')
    } finally {
      if (timeoutHandle) clearTimeout(timeoutHandle)
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve()))
      )
    }
  })
})

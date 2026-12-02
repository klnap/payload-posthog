import { appendFile, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { request as requestTLS } from 'node:https'
import { gunzipSync } from 'node:zlib'

const port = Number(process.env.PORT ?? 4179)
const upstream = new URL(process.env.POSTHOG_UPSTREAM ?? 'https://eu.i.posthog.com')
const logPath = process.env.PH_EVENTS_LOG
if (upstream.protocol !== 'https:' || !logPath) {
  throw new Error('Set an HTTPS POSTHOG_UPSTREAM and a PH_EVENTS_LOG path.')
}
await writeFile(logPath, '')

function summarizeEvents(body) {
  const events = Array.isArray(body?.batch)
    ? body.batch
    : Array.isArray(body?.events)
      ? body.events
      : body?.event
        ? [body]
        : []
  return events.map((event) => {
    const properties = event.properties ?? {}
    const exception = properties.$exception_list?.[0]
    return {
      distinctId: event.distinct_id ?? null,
      event: event.event ?? null,
      exceptionMessage: exception?.exception_message ?? exception?.value ?? null,
      exceptionType: exception?.exception_type ?? null,
      propertyKeys: Object.keys(properties).sort(),
      runId: properties.run_id ?? null,
      source: properties.source ?? null,
      statusCode: properties.status_code ?? null,
      sessionId: properties.$session_id ?? null,
      windowId: properties.$window_id ?? null,
    }
  })
}

const server = createServer((incoming, outgoing) => {
  if (incoming.url === '/health') {
    outgoing.writeHead(200, { 'content-type': 'text/plain' }).end('ok')
    return
  }
  const chunks = []
  incoming.on('data', (chunk) => chunks.push(chunk))
  incoming.on('end', () => {
    const bytes = Buffer.concat(chunks)
    const encoding = incoming.headers['content-encoding']
    let summaries = []
    try {
      const decoded = encoding === 'gzip' ? gunzipSync(bytes) : bytes
      summaries = summarizeEvents(JSON.parse(decoded.toString('utf8')))
    } catch {}

    const headers = { ...incoming.headers, host: upstream.host, 'content-length': bytes.length }
    delete headers['transfer-encoding']
    const remote = requestTLS(
      {
        hostname: upstream.hostname,
        port: upstream.port || 443,
        method: incoming.method,
        path: incoming.url,
        headers,
      },
      (response) => {
        const responseChunks = []
        response.on('data', (chunk) => responseChunks.push(chunk))
        response.on('end', async () => {
          const responseBytes = Buffer.concat(responseChunks)
          const line = JSON.stringify({
            path: incoming.url,
            upstreamStatus: response.statusCode,
            events: summaries,
          })
          await appendFile(logPath, `${line}\n`)
          outgoing.writeHead(response.statusCode ?? 502, response.headers).end(responseBytes)
        })
      }
    )
    remote.on('error', () => outgoing.writeHead(502).end())
    remote.end(bytes)
  })
})

server.listen(port, '127.0.0.1')
process.on('SIGTERM', () => server.close(() => process.exit(0)))
process.on('SIGINT', () => server.close(() => process.exit(0)))

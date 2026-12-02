export default function Home() {
  const configured = Boolean(process.env.NEXT_PUBLIC_POSTHOG_KEY)
  return (
    <main>
      <h1>PostHog and Next.js</h1>
      <p>Uses the package's Next.js instrumentation and native PostHog error integration.</p>
      <dl>
        <dt>Project key</dt>
        <dd>{configured ? 'Configured locally' : 'Not configured; no telemetry is sent'}</dd>
        <dt>Source-map uploads</dt>
        <dd>Disabled</dd>
      </dl>
      <a href='/api/diagnostics/error'>Trigger a local server error</a>
      <p>
        <a href='http://localhost:3500/admin'>Open the Payload Admin playground</a>
      </p>
    </main>
  )
}

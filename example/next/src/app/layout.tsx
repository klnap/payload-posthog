import type { Metadata } from 'next'
import './style.css'

export const metadata: Metadata = {
  title: 'Payload PostHog playground',
  description: 'Local integration example',
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang='en'>
      <body>{children}</body>
    </html>
  )
}

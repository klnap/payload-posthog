export async function GET(): Promise<never> {
  throw new Error('Intentional PostHog playground request error')
}

import 'server-only'

import crypto from 'node:crypto'
import { cookies } from 'next/headers'

export const TEST_UNLOCK_COOKIE = 'ai_tutor_test_unlock'

function getSigningSecret(): string {
  return (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.GEMINI_API_KEY ||
    'ai-tutor-local-test-unlock-secret'
  )
}

export function signTestUnlockToken(userId: string): string {
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(`test-unlock:${userId}`)
    .digest('hex')
  return `${userId}.${sig}`
}

export function verifyTestUnlockToken(token: string | undefined, userId: string): boolean {
  if (!token || !userId) return false
  const expected = signTestUnlockToken(userId)
  const a = Buffer.from(token)
  const b = Buffer.from(expected)
  if (a.length !== b.length) return false
  return crypto.timingSafeEqual(a, b)
}

export async function hasValidTestUnlockCookie(userId: string): Promise<boolean> {
  try {
    const store = await cookies()
    const raw = store.get(TEST_UNLOCK_COOKIE)?.value
    return verifyTestUnlockToken(raw, userId)
  } catch {
    return false
  }
}

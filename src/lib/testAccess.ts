import 'server-only'

import { createClient } from '@/utils/supabase/server'
import { hasValidTestUnlockCookie } from '@/lib/testUnlock'

/**
 * Test-only gate: outside production any signed-in user passes; in production the signed test-unlock
 * cookie (set from /test) is also required. Returns the user, or null when access is denied.
 */
export async function getTestAccessUser() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return null
  if (process.env.NODE_ENV !== 'production') return user
  return (await hasValidTestUnlockCookie(user.id)) ? user : null
}

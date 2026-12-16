import 'server-only'

import { cache } from 'react'
import type { SupabaseClient, User } from '@supabase/supabase-js'

export interface FastAuthUser {
  id: string
  email?: string
  user_metadata: Record<string, any>
  app_metadata: Record<string, any>
  created_at?: string
  last_sign_in_at?: string
}

/**
 * Verifies the user locally via JWT `getClaims()` (<1ms, zero network round-trip)
 * and falls back to `auth.getUser()` only if claims are unavailable. Memoized per request.
 */
export const getFastServerUser = cache(
  async (
    supabase: SupabaseClient<any, any, any>,
    opts?: { requireTimestamps?: boolean }
  ): Promise<FastAuthUser | null> => {
    try {
      if (!opts?.requireTimestamps && typeof supabase.auth.getClaims === 'function') {
        const { data, error } = await supabase.auth.getClaims()
        const claims = data?.claims as Record<string, any> | undefined
        if (!error && claims && typeof claims.sub === 'string' && claims.sub) {
          return {
            id: claims.sub,
            email: typeof claims.email === 'string' ? claims.email : undefined,
            user_metadata:
              claims.user_metadata && typeof claims.user_metadata === 'object'
                ? claims.user_metadata
                : {},
            app_metadata:
              claims.app_metadata && typeof claims.app_metadata === 'object'
                ? claims.app_metadata
                : {},
          }
        }
      }
    } catch {
      // Fall through cleanly to authoritative auth.getUser()
    }

    const {
      data: { user },
      error,
    } = await supabase.auth.getUser()

    if (error || !user) return null
    return {
      id: user.id,
      email: user.email,
      user_metadata: (user.user_metadata || {}) as Record<string, any>,
      app_metadata: (user.app_metadata || {}) as Record<string, any>,
      created_at: (user as User).created_at,
      last_sign_in_at: (user as User).last_sign_in_at,
    }
  }
)

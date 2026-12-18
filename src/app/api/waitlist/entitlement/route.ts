import { NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'
import { getWaitlistEntitlementForEmail, emptyEntitlement } from '@/lib/waitlistEntitlement'
import { getCachedUserProfile } from '@/lib/cache/dataCache'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const supabase = await createClient()
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser()

    if (error || !user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const [waitlistEntitlement, profile] = await Promise.all([
      getWaitlistEntitlementForEmail(user.email),
      getCachedUserProfile(supabase, user.id),
    ])

    const profileHasCrash =
      typeof profile?.subscription_tier === 'string' &&
      /^(crash_course|crash9|crash10|crash11|crash12)$/i.test(profile.subscription_tier.trim())
    const profileUnlimited =
      String(profile?.limit_type || '').toLowerCase() === 'unlimited' &&
      typeof profile?.max_requests === 'number' &&
      profile.max_requests >= 999999

    const entitlement = {
      ...waitlistEntitlement,
      hasCrashCourse: Boolean(waitlistEntitlement.hasCrashCourse || profileHasCrash),
      unlockAllCrashDays: Boolean(waitlistEntitlement.unlockAllCrashDays || waitlistEntitlement.unlimitedAccess || profileUnlimited),
      unlimitedAccess: Boolean(waitlistEntitlement.unlimitedAccess || waitlistEntitlement.unlockAllCrashDays || profileUnlimited),
    }

    return NextResponse.json({
      success: true,
      entitlement,
    })
  } catch (err: any) {
    console.warn('[Waitlist Entitlement API] Error:', err?.message || err)
    return NextResponse.json({
      success: false,
      entitlement: emptyEntitlement(''),
    })
  }
}

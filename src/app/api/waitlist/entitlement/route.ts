import { NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'
import { getWaitlistEntitlementForEmail, emptyEntitlement } from '@/lib/waitlistEntitlement'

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

    const entitlement = await getWaitlistEntitlementForEmail(user.email)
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

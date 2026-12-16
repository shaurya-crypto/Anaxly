import React from 'react'
import { createClient } from '@/utils/supabase/server'
import { getCachedUserProfile } from '@/lib/cache/dataCache'
import { getWaitlistEntitlementForEmail } from '@/lib/waitlistEntitlement'
import { SiteShell } from '@/site/SiteShell'
import { metaFor } from '@/site/meta'
import { JsonLd } from '@/site/JsonLd'
import { PricingPageClient } from '@/components/pricing/PricingPageClient'

export const dynamic = 'force-dynamic'

export const metadata = metaFor('/pricing')

export default async function PricingPage() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return (
      <SiteShell>
        <JsonLd path="/pricing" />
        <PricingPageClient />
      </SiteShell>
    )
  }

  const [profile, entitlement] = await Promise.all([
    getCachedUserProfile(supabase, user.id),
    getWaitlistEntitlementForEmail(user.email),
  ])

  return (
    <SiteShell>
      <JsonLd path="/pricing" />
      <PricingPageClient
        userId={user.id}
        userEmail={user.email || null}
        studentName={profile?.full_name || user.email?.split('@')[0] || 'Student'}
        studentClassLevel={entitlement.lockedClassLevel || profile?.class_level || null}
        hasCrashCourse={entitlement.hasCrashCourse}
        crashCoursePlan={entitlement.crashCoursePlan}
      />
    </SiteShell>
  )
}

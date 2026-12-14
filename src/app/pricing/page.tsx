import React from 'react'
import type { Metadata } from 'next'
import { createClient } from '@/utils/supabase/server'
import { getCachedUserProfile } from '@/lib/cache/dataCache'
import { getWaitlistEntitlementForEmail } from '@/lib/waitlistEntitlement'
import { LandingNav } from '@/components/landing/LandingNav'
import { LandingFooter } from '@/components/landing/LandingFooter'
import { PricingPageClient } from '@/components/pricing/PricingPageClient'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Pricing · Anaxly 1-on-1 AI Tutor',
  description:
    'Anaxly Crash Course (Classes 9–12) and annual/monthly tutoring plans with 100% free interactive chalkboard, diagrams, and graphs.',
}

export default async function PricingPage() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return (
      <div className="landing-paper-bg min-h-screen flex flex-col font-sans selection:bg-coral-soft selection:text-ink-primary">
        <LandingNav />
        <main className="flex-1">
          <PricingPageClient />
        </main>
        <LandingFooter />
      </div>
    )
  }

  const [profile, entitlement] = await Promise.all([
    getCachedUserProfile(supabase, user.id),
    getWaitlistEntitlementForEmail(user.email),
  ])

  return (
    <div className="landing-paper-bg min-h-screen flex flex-col font-sans selection:bg-coral-soft selection:text-ink-primary">
      <LandingNav />
      <main className="flex-1">
        <PricingPageClient
          userId={user.id}
          userEmail={user.email || null}
          studentName={profile?.full_name || user.email?.split('@')[0] || 'Student'}
          studentClassLevel={entitlement.lockedClassLevel || profile?.class_level || null}
          hasCrashCourse={entitlement.hasCrashCourse}
          crashCoursePlan={entitlement.crashCoursePlan}
        />
      </main>
      <LandingFooter />
    </div>
  )
}

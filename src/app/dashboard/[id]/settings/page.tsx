import React, { Suspense } from 'react'
import { createClient } from '@/utils/supabase/server'
import { redirect } from 'next/navigation'
import { SettingsView } from '@/components/settings/SettingsView'
import { getCachedUserProfile, getCachedActiveStudyPlan } from '@/lib/cache/dataCache'
import { getFastServerUser } from '@/lib/auth/serverAuth'
import { getWaitlistEntitlementForEmail } from '@/lib/waitlistEntitlement'

export const dynamic = 'force-dynamic'

export default async function SettingsPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const [resolvedParams, supabase] = await Promise.all([params, createClient()])
  const user = await getFastServerUser(supabase)

  if (!user || user.id !== resolvedParams.id) {
    redirect('/login')
  }

  // Fetch cached student profile, study plan, and waitlist entitlement in parallel
  const [profile, studyPlan, entitlement] = await Promise.all([
    getCachedUserProfile(supabase, user.id),
    getCachedActiveStudyPlan(supabase, user.id),
    getWaitlistEntitlementForEmail(user.email),
  ])

  return (
    <Suspense fallback={<div className="min-h-screen bg-canvas flex items-center justify-center font-serif text-[#555852]">Loading settings...</div>}>
      <SettingsView
        user={{
          id: user.id,
          email: user.email,
          createdAt: user.created_at,
          lastSignIn: user.last_sign_in_at,
          provider: user.app_metadata?.provider,
        }}
        profile={profile || {}}
        studyPlan={studyPlan}
        lockedClassLevel={entitlement.lockedClassLevel}
      />
    </Suspense>
  )
}

import { Suspense } from 'react'
import { createClient } from '@/utils/supabase/server'
import { getFastServerUser } from '@/lib/auth/serverAuth'
import { getCachedUserProfile } from '@/lib/cache/dataCache'
import { getWaitlistEntitlementForEmail } from '@/lib/waitlistEntitlement'
import CrashCourse from '@/site/pages/CrashCourse'

export async function CrashCourseWithAuth({ forClass }: { forClass?: number }) {
  let userId: string | null = null
  let userEmail: string | null = null
  let studentName: string | null = null
  let studentClassLevel: string | null = null
  let hasCrashCourse = false
  let crashCoursePlan: string | null = null

  try {
    const supabase = await createClient()
    const user = await getFastServerUser(supabase)
    if (user?.id) {
      userId = user.id
      userEmail = user.email || null
      const [profile, entitlement] = await Promise.all([
        getCachedUserProfile(supabase, user.id),
        getWaitlistEntitlementForEmail(user.email),
      ])
      studentName = profile?.full_name || user.email?.split('@')[0] || 'Student'
      studentClassLevel = entitlement.lockedClassLevel || profile?.class_level || null
      hasCrashCourse = entitlement.hasCrashCourse
      crashCoursePlan = entitlement.crashCoursePlan
    }
  } catch {
    // Public fallback if session lookup fails
  }

  return (
    <Suspense fallback={null}>
      <CrashCourse
        forClass={forClass}
        userId={userId}
        userEmail={userEmail}
        studentName={studentName}
        studentClassLevel={studentClassLevel}
        hasCrashCourse={hasCrashCourse}
        crashCoursePlan={crashCoursePlan}
      />
    </Suspense>
  )
}

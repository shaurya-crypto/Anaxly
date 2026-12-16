'use server'

import { revalidatePath } from 'next/cache'
import { cookies } from 'next/headers'
import { createClient } from '@/utils/supabase/server'
import {
  invalidateUserProfileCache,
  invalidateUserEnrollmentsCache,
  invalidateUserProgressCache,
  rememberUserScope,
} from '@/lib/cache/dataCache'
import { getWaitlistEntitlementForEmail } from '@/lib/waitlistEntitlement'
import {
  buildOnboardingProfilePayload,
  extractMissingProfileColumn,
  type Phase4OnboardingInput,
} from '@/lib/onboardingProfile'

export type Phase4OnboardingData = Phase4OnboardingInput

export async function completeOnboardingAction(data: Phase4OnboardingData): Promise<{
  ok?: boolean
  redirectTo?: string
  error?: string
}> {
  const supabase = await createClient()

  // 1. Authentication Check
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser()

  if (authError || !user) {
    return { error: 'Authentication required. Please sign in again.' }
  }

  // 2. Build Validated Profile Payload (Schema-Aligned & Upsert-Ready)
  const waitlistEntitlement = await getWaitlistEntitlementForEmail(user.email)
  const built = buildOnboardingProfilePayload({
    userId: user.id,
    userEmail: user.email,
    userMetaFullName: user.user_metadata?.full_name,
    lockedClassLevel: waitlistEntitlement.lockedClassLevel,
    data,
  })

  if (built.error || !built.payload) {
    return { error: built.error || 'Invalid onboarding details provided.' }
  }

  const profilePayload: Record<string, any> = { ...built.payload }
  const classLevel = built.classLevel!
  const targetBoard = built.targetBoard!
  const streamOption = built.streamOption ?? null

  // 3. Upsert to Supabase Profiles (handles both existing & missing profile rows cleanly)
  let { error: upsertError } = await supabase
    .from('profiles')
    .upsert(profilePayload, { onConflict: 'id' })

  // Dynamic fallback if any optional schema column is absent in an older remote schema cache
  for (let attempt = 0; attempt < 3 && upsertError; attempt++) {
    const isMissingColumn =
      upsertError.code === '42703' ||
      upsertError.code === 'PGRST204' ||
      /column|schema cache/i.test(upsertError.message || '')
    if (!isMissingColumn) break

    const missingCol = extractMissingProfileColumn(upsertError.message)
    if (missingCol && missingCol !== 'id' && missingCol !== 'email' && missingCol in profilePayload) {
      delete profilePayload[missingCol]
    } else if ('study_medium' in profilePayload || 'stream' in profilePayload) {
      delete profilePayload.study_medium
      delete profilePayload.stream
    } else {
      break
    }

    const retry = await supabase
      .from('profiles')
      .upsert(profilePayload, { onConflict: 'id' })
    upsertError = retry.error
  }

  if (upsertError) {
    console.error('[completeOnboardingAction] Database error:', upsertError)
    return { error: 'Unable to save your learning profile. Please try again.' }
  }

  // 4. Auto-enroll student into the first chapter capsule for their class, stream, and board
  try {
    // Candidate lookups run in parallel (they used to run one after another, each a
    // round trip on the signup -> dashboard path). Priority order is unchanged:
    // crash course for board+stream, crash course for stream on any board,
    // any course for the board, then any course for the class.
    const streamSubjects = streamOption?.subjects?.length ? streamOption.subjects : null
    const published = () =>
      supabase
        .from('curriculums')
        .select('id, title')
        .eq('class_level', classLevel)
        .eq('is_published', true)

    let crashBoardQuery = published().eq('board', targetBoard).eq('course_mode', 'crash_course')
    if (streamSubjects) crashBoardQuery = crashBoardQuery.in('category', streamSubjects)

    const candidates = await Promise.all([
      crashBoardQuery.limit(1),
      streamSubjects
        ? published().eq('course_mode', 'crash_course').in('category', streamSubjects).limit(1)
        : Promise.resolve({ data: null }),
      published().eq('board', targetBoard).limit(1),
      published().limit(1),
    ])

    const matchedCurriculum = candidates.map((r) => r.data?.[0]).find(Boolean) ?? null

    if (matchedCurriculum) {
      const [, { data: firstModule }] = await Promise.all([
        supabase
          .from('enrollments')
          .upsert(
            {
              user_id: user.id,
              curriculum_id: matchedCurriculum.id,
              status: 'active',
            },
            { onConflict: 'user_id,curriculum_id' }
          ),
        supabase
          .from('syllabus_modules')
          .select('id')
          .eq('curriculum_id', matchedCurriculum.id)
          .order('order_index', { ascending: true })
          .limit(1)
          .maybeSingle(),
      ])

      if (firstModule) {
        await supabase
          .from('user_progress')
          .upsert(
            {
              user_id: user.id,
              module_id: firstModule.id,
              status: 'in_progress',
              completed_concepts: [],
            },
            { onConflict: 'user_id,module_id' }
          )
      }
    }
  } catch (enrollErr) {
    // Non-fatal: dashboard loads even if auto-enrollment cannot pre-seed
    console.error('[completeOnboardingAction] Auto-enrollment error:', enrollErr)
  }

  invalidateUserProfileCache(user.id)
  invalidateUserEnrollmentsCache(user.id)
  invalidateUserProgressCache(user.id)
  // Lets the dashboard's first render load courses in its first batch.
  rememberUserScope(user.id, classLevel, targetBoard)

  // Same cookie the middleware sets once it sees onboarding is done; setting it here
  // spares the first dashboard request a profile lookup in middleware.
  ;(await cookies()).set('anx_onboarded', user.id, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 60 * 60 * 24 * 30,
  })

  revalidatePath('/', 'layout')

  return { ok: true, redirectTo: `/dashboard/${user.id}` }
}

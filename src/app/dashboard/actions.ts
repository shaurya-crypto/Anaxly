'use server'

import crypto from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { createClient } from '@/utils/supabase/server'
import {
  getCachedSyllabusModule,
  getCachedSiblingModules,
  getCachedCurriculumModuleCounts,
  invalidateUserProfileCache,
  invalidateUserProgressCache,
  invalidateUserEnrollmentsCache,
  invalidateStudyPlanCache,
} from '@/lib/cache/dataCache'
import { isSchemaError } from '@/lib/utils'
import {
  isValidEmail,
  notifyParentOfScore,
  sendMockParentReportEmail,
  type ParentAlertMode,
} from '@/lib/parent/parentNotifications'
import { sendEmail } from '@/lib/email/sendEmail'
import { generateOtpEmailHtml } from '@/lib/email/otpEmailTemplate'
import { getWaitlistEntitlementForEmail } from '@/lib/waitlistEntitlement'
import { createAdminClient } from '@/utils/supabase/admin'
import { recordFocusEvent, toISTDateString } from '@/lib/focus/focusPointsEngine'
import { getCrashCourseDayByDate } from '@/lib/schedule/crashCourseSchedule'
import { getStreamOption, inferStreamFromSubjects, isSeniorSecondaryClass, normalizeStreamId } from '@/lib/streams'

export async function signOutAction() {
  const supabase = await createClient()
  await supabase.auth.signOut()
  revalidatePath('/', 'layout')
  redirect('/login')
}

export async function updatePreferencesAction(formData: FormData) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) {
    return { error: 'Unauthorized' }
  }

  const learning_style = formData.get('learning_style') as string
  const preferred_pacing = formData.get('preferred_pacing') as string
  const preferred_teacher_voice = formData.get('preferred_teacher_voice') as string
  const class_level = formData.get('class_level') as string

  const waitlistEntitlement = await getWaitlistEntitlementForEmail(user.email)
  const effectiveClassLevel = waitlistEntitlement.lockedClassLevel || class_level

  const updatePayload: Record<string, any> = {
    learning_style,
    preferred_pacing,
    preferred_teacher_voice,
    updated_at: new Date().toISOString()
  }

  if (effectiveClassLevel) {
    updatePayload.class_level = effectiveClassLevel
  }

  const { error } = await supabase
    .from('profiles')
    .update(updatePayload)
    .eq('id', user.id)

  if (error) {
    return { error: error.message }
  }

  invalidateUserProfileCache(user.id)
  revalidatePath(`/dashboard/${user.id}`)
  return { success: true }
}

export async function enrollCurriculumAction(curriculumId: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) {
    return { error: 'Unauthorized' }
  }

  const { error } = await supabase
    .from('enrollments')
    .upsert({
      user_id: user.id,
      curriculum_id: curriculumId,
      status: 'active',
      enrolled_at: new Date().toISOString()
    }, { onConflict: 'user_id,curriculum_id' })

  if (error) {
    return { error: error.message }
  }

  invalidateUserEnrollmentsCache(user.id)
  revalidatePath(`/dashboard/${user.id}`)
  return { success: true }
}

export async function completeCapsuleAction(payload: {
  moduleId: string
  score: number
  durationMinutes?: number
}) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return { error: 'Unauthorized' }
  }

  const { moduleId, score, durationMinutes = 15 } = payload

  // 1. Mark current module as completed
  const { error: progressError } = await supabase
    .from('user_progress')
    .upsert(
      {
        user_id: user.id,
        syllabus_module_id: moduleId,
        status: 'completed',
        score: Math.round(score),
        completed_at: new Date().toISOString(),
      },
      { onConflict: 'user_id,syllabus_module_id' }
    )

  if (progressError) {
    console.error('[Actions] Error completing module:', progressError)
    return { error: progressError.message }
  }

  // 2. Unlock & set the NEXT module in this curriculum to 'in_progress' (using high-speed cache)
  const currentMod = await getCachedSyllabusModule(supabase, moduleId)

  let nextModuleId: string | null = null

  if (currentMod) {
    const siblingMods = await getCachedSiblingModules(supabase, currentMod.curriculum_id)
    const nextMod = siblingMods.find((m: any) => m.order_index > (currentMod.order_index ?? 0))

    if (nextMod) {
      nextModuleId = nextMod.id
      await supabase
        .from('user_progress')
        .upsert(
          {
            user_id: user.id,
            syllabus_module_id: nextMod.id,
            status: 'in_progress',
            started_at: new Date().toISOString(),
          },
          { onConflict: 'user_id,syllabus_module_id' }
        )
    }
  }

  // 3. Update student stats (minutes, lessons, streak) & track completed chapters
  const { data: profile } = await supabase
    .from('profiles')
    .select('total_learning_minutes, total_classes_taken, current_streak, last_active_date, completed_chapters_count, class_level, stream, strong_subjects')
    .eq('id', user.id)
    .single()

  const todayStr = new Date().toISOString().split('T')[0]
  const currentStreak = Math.max(1, profile?.current_streak || 1)

  // Check if chapter is completed
  let totalDoneChapters = profile?.completed_chapters_count || 0
  let completedChapterIds: string[] = []
  if (currentMod?.curriculum_id) {
    const siblingMods = await getCachedSiblingModules(supabase, currentMod.curriculum_id)
    const siblingIds = (siblingMods || []).map((m: any) => m.id)
    if (siblingIds.length > 0) {
      const { data: completedSiblings } = await supabase
        .from('user_progress')
        .select('syllabus_module_id')
        .eq('user_id', user.id)
        .in('syllabus_module_id', siblingIds)
        .or('status.eq.completed,completed_at.not.is.null')

      const completedIds = new Set((completedSiblings || []).map((p: any) => p.syllabus_module_id))
      completedIds.add(moduleId)

      if (completedIds.size >= siblingIds.length) {
        // Recalculate total completed chapters with cached curriculum module counts
        const { data: allUserProgress } = await supabase
          .from('user_progress')
          .select('syllabus_module_id')
          .eq('user_id', user.id)
          .or('status.eq.completed,completed_at.not.is.null')

        const allDone = new Set((allUserProgress || []).map((p: any) => p.syllabus_module_id))
        allDone.add(moduleId)

        const cCounts = await getCachedCurriculumModuleCounts(supabase)
        const doneModuleIds = Array.from(allDone)
        const cDoneCounts = new Map<string, number>()

        if (doneModuleIds.length > 0) {
          const { data: userDoneMods } = await supabase
            .from('syllabus_modules')
            .select('id, curriculum_id')
            .in('id', doneModuleIds)

          ;(userDoneMods || []).forEach((m: any) => {
            if (m.curriculum_id) {
              cDoneCounts.set(m.curriculum_id, (cDoneCounts.get(m.curriculum_id) || 0) + 1)
            }
          })
        }

        let calculatedDone = 0
        const doneChapterIds: string[] = []
        cCounts.forEach((total, cId) => {
          const done = cDoneCounts.get(cId) || 0
          if (total > 0 && done >= total) {
            calculatedDone += 1
            doneChapterIds.push(cId)
          }
        })
        totalDoneChapters = calculatedDone
        completedChapterIds = doneChapterIds
      }
    }
  }

  const profileUpdate: Record<string, any> = {
    total_learning_minutes: (profile?.total_learning_minutes || 0) + durationMinutes,
    total_classes_taken: (profile?.total_classes_taken || 0) + 1,
    current_streak: currentStreak,
    last_active_date: todayStr,
    last_class_date: new Date().toISOString(),
    completed_chapters_count: totalDoneChapters,
    ...(completedChapterIds.length > 0 ? { completed_chapter_ids: completedChapterIds } : {}),
    updated_at: new Date().toISOString(),
  }

  const { error: profErr } = await supabase
    .from('profiles')
    .update(profileUpdate)
    .eq('id', user.id)

  if (profErr && isSchemaError(profErr)) {
    delete profileUpdate.completed_chapter_ids
    const { error: secondErr } = await supabase.from('profiles').update(profileUpdate).eq('id', user.id)
    if (secondErr && isSchemaError(secondErr)) {
      delete profileUpdate.completed_chapters_count
      await supabase.from('profiles').update(profileUpdate).eq('id', user.id)
    }
  }

  // 4. Parent / guardian score email (if the student turned it on in Settings → Parent updates).
  let parentNotified: 'sent' | 'failed' | 'skipped' = 'skipped'
  try {
    const { data: parentProfile } = await supabase
      .from('profiles')
      .select('full_name, parent_name, parent_email, parent_alert_mode, parent_low_score_threshold')
      .eq('id', user.id)
      .single()
    if (parentProfile?.parent_email && parentProfile.parent_alert_mode && parentProfile.parent_alert_mode !== 'off') {
      parentNotified = await notifyParentOfScore({
        userId: user.id,
        studentName: parentProfile.full_name?.trim()?.split(' ')[0] || 'Your child',
        settings: parentProfile,
        moduleId,
        moduleTitle: currentMod?.title || 'Mastery quiz',
        score: Math.round(score),
      })
    }
  } catch (e: any) {
    // Columns missing (migration not applied) or mail failure must never block progress.
    console.warn('[Actions] Parent notification skipped:', e?.message || e)
  }

  // 4b. Focus Points: module completion (+25), same-day Crash Course bonus (+10), streak bonus (+10),
  // Recovery Quest (+10 if catching up a missed lecture within 48h with >= 75%), or -5 schedule drift.
  try {
    const istDate = toISTDateString()
    const cleanScore = Math.round(score)
    const modTitle = currentMod?.title || 'Crash Course module'

    await recordFocusEvent({
      userId: user.id,
      delta: 25,
      category: 'study',
      reasonCode: 'module_completed',
      title: `Completed ${modTitle} (${cleanScore}% mastery quiz)`,
      moduleId,
      metadata: { score: cleanScore },
      idempotencyKey: `mod_complete:${user.id}:${moduleId}:${istDate}`,
      istDate,
    })

    await recordFocusEvent({
      userId: user.id,
      delta: cleanScore >= 80 ? 15 : 8,
      category: 'practice',
      reasonCode: 'mastery_quiz',
      title: `Mastery quiz on ${modTitle}: ${cleanScore}%${cleanScore >= 80 ? ' (80%+ bonus)' : ''}`,
      moduleId,
      metadata: { score: cleanScore },
      idempotencyKey: `mastery_quiz:${user.id}:${moduleId}:${istDate}`,
      istDate,
    })

    const effectiveStreak = currentStreak
    if (effectiveStreak >= 3) {
      await recordFocusEvent({
        userId: user.id,
        delta: 10,
        category: 'streak',
        reasonCode: 'daily_streak_bonus',
        title: `${effectiveStreak}-day active study streak bonus`,
        moduleId,
        metadata: { streak: effectiveStreak },
        idempotencyKey: `streak_bonus:${user.id}:${istDate}`,
        istDate,
      })
    }

    const studentStream =
      profile?.stream ||
      (isSeniorSecondaryClass(profile?.class_level)
        ? inferStreamFromSubjects(profile?.strong_subjects)
        : null)
    const daySpec = getCrashCourseDayByDate(istDate, profile?.class_level || 'Class 9', studentStream)
    if (daySpec && daySpec.type === 'class' && daySpec.sessions.length > 0) {
      const modLower = `${modTitle} ${currentMod?.chapter_title || ''}`.toLowerCase()
      const matchesToday = daySpec.sessions.some((s) => {
        const subj = s.subject.toLowerCase().slice(0, 4)
        const ch = s.chapterLabel.replace(/^ch\s*\d+\s*:\s*/i, '').trim().toLowerCase().slice(0, 12)
        return (ch && modLower.includes(ch)) || (subj && modLower.includes(subj))
      })

      if (matchesToday) {
        await recordFocusEvent({
          userId: user.id,
          delta: 10,
          category: 'schedule',
          reasonCode: 'same_day_schedule_match',
          title: `Completed today's scheduled ${modTitle} on time (+10 FP)`,
          moduleId,
          metadata: { dayNumber: daySpec.dayNumber },
          idempotencyKey: `schedule_match:${user.id}:${istDate}`,
          istDate,
        })
      } else {
        await recordFocusEvent({
          userId: user.id,
          delta: -5,
          category: 'schedule',
          reasonCode: 'schedule_drift',
          title: `Studied off-schedule before finishing today's planned session (-5 FP)`,
          moduleId,
          metadata: { dayNumber: daySpec.dayNumber },
          idempotencyKey: `schedule_drift:${user.id}:${istDate}`,
          istDate,
        })
      }
    }

    // Check Recovery Quest: missed_scheduled_lecture within last 48h IST & >= 75% quiz score
    if (cleanScore >= 75) {
      const admin = createAdminClient()
      const twoDaysAgo = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString()
      const { data: recentMissed } = await admin
        .from('focus_point_events')
        .select('id, ist_date, title')
        .eq('user_id', user.id)
        .eq('reason_code', 'missed_scheduled_lecture')
        .gte('created_at', twoDaysAgo)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle()

      if (recentMissed) {
        await recordFocusEvent({
          userId: user.id,
          delta: 10,
          category: 'recovery',
          reasonCode: 'recovery_quest_bonus',
          title: `Recovery Quest cleared on ${modTitle} (${cleanScore}%)`,
          moduleId,
          metadata: { recoveredFromDate: recentMissed.ist_date },
          idempotencyKey: `recovery:${user.id}:${recentMissed.ist_date}`,
          istDate,
        })
      }
    }
  } catch (fpErr) {
    console.warn('[Actions] Focus Points award skipped:', fpErr)
  }

  invalidateUserProgressCache(user.id)
  invalidateUserProfileCache(user.id)
  revalidatePath(`/dashboard/${user.id}`)
  revalidatePath(`/dashboard/${user.id}/progress`)
  return { success: true, nextModuleId, completedChaptersCount: totalDoneChapters, parentNotified }
}

export async function saveBoardNotesAction(payload: {
  moduleId: string
  notesText?: string
  roughText?: string
  fullSummary?: string
  visualProgress?: any
  status?: 'in_progress' | 'completed'
}) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return { error: 'Unauthorized' }
  }

  const { moduleId, notesText, fullSummary, visualProgress, status } = payload
  const notesContent = (fullSummary || notesText || '').trim()

  const updateData: Record<string, any> = {
    user_id: user.id,
    syllabus_module_id: moduleId,
  }

  if (notesContent) {
    updateData.chapter_notes = notesContent
  }
  if (visualProgress) {
    updateData.visual_progress = visualProgress
  }
  if (status) {
    updateData.status = status
    if (status === 'completed') {
      updateData.completed_at = new Date().toISOString()
    }
  }

  const { error } = await supabase
    .from('user_progress')
    .upsert(updateData, { onConflict: 'user_id,syllabus_module_id' })

  if (error) {
    if (isSchemaError(error) && updateData.visual_progress) {
      delete updateData.visual_progress
      await supabase.from('user_progress').upsert(updateData, { onConflict: 'user_id,syllabus_module_id' })
    } else {
      return { error: error.message }
    }
  }

  invalidateUserProgressCache(user.id, moduleId)
  return { success: true }
}

export async function updateStudyPlanAction(payload: {
  targetExamDate: string
  dailyStudyMinutes: number
  targetCurriculumIds?: string[]
}) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return { error: 'Unauthorized' }
  }

  const { targetExamDate, dailyStudyMinutes, targetCurriculumIds = [] } = payload

  // Check if an active plan exists (preserve `plan_metadata.schedule` when updating goals)
  const { data: existingPlan } = await supabase
    .from('student_study_plans')
    .select('*')
    .eq('user_id', user.id)
    .eq('is_active', true)
    .maybeSingle()

  const clampedMinutes = Math.min(360, Math.max(15, Math.round(Number(dailyStudyMinutes) || 45)))
  const existingMeta =
    existingPlan?.plan_metadata && typeof existingPlan.plan_metadata === 'object'
      ? { ...existingPlan.plan_metadata }
      : {}
  if (existingMeta.schedule && typeof existingMeta.schedule === 'object') {
    const prevExams = Array.isArray(existingMeta.schedule.exams) ? [...existingMeta.schedule.exams] : []
    const nextExams =
      prevExams.length === 0
        ? [{ id: 'plan-target-exam', name: 'Board exam', date: targetExamDate.slice(0, 10) }]
        : prevExams.map((ex: any, i: number) =>
            ex.id === 'plan-target-exam' || (prevExams.length === 1 && i === 0)
              ? { ...ex, date: targetExamDate.slice(0, 10) }
              : ex
          )
    existingMeta.schedule = {
      ...existingMeta.schedule,
      exams: nextExams,
      dailyMinutes: clampedMinutes,
      updatedAt: new Date().toISOString(),
    }
  }

  if (existingPlan) {
    const { error } = await supabase
      .from('student_study_plans')
      .update({
        target_exam_date: targetExamDate,
        daily_study_minutes: clampedMinutes,
        ...(targetCurriculumIds.length > 0 ? { target_curriculum_ids: targetCurriculumIds } : {}),
        plan_metadata: existingMeta,
        updated_at: new Date().toISOString(),
      })
      .eq('id', existingPlan.id)

    if (error) return { error: error.message }
  } else {
    const { error } = await supabase
      .from('student_study_plans')
      .insert({
        user_id: user.id,
        target_exam_date: targetExamDate,
        daily_study_minutes: clampedMinutes,
        target_curriculum_ids: targetCurriculumIds,
        plan_metadata: existingMeta,
        is_active: true,
      })

    if (error) return { error: error.message }
  }

  invalidateStudyPlanCache(user.id)
  revalidatePath(`/dashboard/${user.id}`)
  return { success: true }
}



export async function updateAccountAction(payload: {
  fullName: string
  classLevel?: string
  targetBoard?: string
  stream?: string
}) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return { error: 'Unauthorized' }
  }

  const waitlistEntitlement = await getWaitlistEntitlementForEmail(user.email)
  const effectiveClassLevel = waitlistEntitlement.lockedClassLevel || payload.classLevel

  const updateData: Record<string, any> = {
    full_name: payload.fullName,
    updated_at: new Date().toISOString(),
  }

  if (effectiveClassLevel) {
    updateData.class_level = effectiveClassLevel
  }

  if (payload.targetBoard) {
    updateData.target_board = payload.targetBoard
  }

  if (effectiveClassLevel && isSeniorSecondaryClass(effectiveClassLevel)) {
    const streamId = normalizeStreamId(payload.stream)
    const streamOpt = streamId ? getStreamOption(streamId) : null
    if (streamId && streamOpt) {
      updateData.stream = streamId
      updateData.strong_subjects = streamOpt.subjects
      updateData.favorite_subject = streamOpt.primarySubject
    }
  } else if (effectiveClassLevel) {
    updateData.stream = null
  }

  const { error } = await supabase.from('profiles').update(updateData).eq('id', user.id)

  if (error) {
    return { error: error.message }
  }

  invalidateUserProfileCache(user.id)
  revalidatePath(`/dashboard/${user.id}`)
  revalidatePath(`/dashboard/${user.id}/settings`)
  return { success: true }
}

export async function updateTeachingStyleAction(payload: {
  learningStyle: string
  preferredPacing: string
}) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return { error: 'Unauthorized' }
  }

  const { error } = await supabase
    .from('profiles')
    .update({
      learning_style: payload.learningStyle,
      preferred_pacing: payload.preferredPacing,
      updated_at: new Date().toISOString(),
    })
    .eq('id', user.id)

  if (error) {
    return { error: error.message }
  }

  invalidateUserProfileCache(user.id)
  revalidatePath(`/dashboard/${user.id}`)
  revalidatePath(`/dashboard/${user.id}/settings`)
  return { success: true }
}

export async function updateGeneralSettingsAction(payload: {
  preferredTeacherVoice?: string
  preferredLanguage?: string
}) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return { error: 'Unauthorized' }
  }

  const { error } = await supabase
    .from('profiles')
    .update({
      ...(payload.preferredTeacherVoice ? { preferred_teacher_voice: payload.preferredTeacherVoice } : {}),
      ...(payload.preferredLanguage && ['English', 'Hinglish', 'Hindi'].includes(payload.preferredLanguage)
        ? { preferred_language: payload.preferredLanguage }
        : {}),
      updated_at: new Date().toISOString(),
    })
    .eq('id', user.id)

  if (error) {
    return { error: error.message }
  }

  invalidateUserProfileCache(user.id)
  revalidatePath(`/dashboard/${user.id}`)
  revalidatePath(`/dashboard/${user.id}/settings`)
  return { success: true }
}

export async function updatePasswordAction(payload: {
  newPassword: string
}) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return { error: 'Unauthorized' }
  }

  if (!payload.newPassword || payload.newPassword.length < 6) {
    return { error: 'Password must be at least 6 characters long' }
  }

  const { error } = await supabase.auth.updateUser({
    password: payload.newPassword,
  })

  if (error) {
    return { error: error.message }
  }

  return { success: true }
}

export async function updateAvatarPreferenceAction(payload: {
  avatarId: string
  avatarUrl?: string
}) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return { error: 'Unauthorized' }
  }

  const updateData: Record<string, any> = {
    selected_avatar_id: payload.avatarId,
    updated_at: new Date().toISOString(),
  }

  if (payload.avatarUrl) {
    updateData.avatar_url = payload.avatarUrl
  }

  const { error } = await supabase.from('profiles').update(updateData).eq('id', user.id)

  if (error) {
    return { error: error.message }
  }

  invalidateUserProfileCache(user.id)
  revalidatePath(`/dashboard/${user.id}`)
  revalidatePath(`/dashboard/${user.id}/settings`)
  return { success: true }
}

/** Signs the user out of every device/browser by revoking all refresh tokens. */
export async function signOutEverywhereAction() {
  const supabase = await createClient()
  await supabase.auth.signOut({ scope: 'global' })
  revalidatePath('/', 'layout')
  redirect('/login')
}

/** Ends the current session and sends the user to login to pick another account. */
export async function switchAccountAction() {
  const supabase = await createClient()
  await supabase.auth.signOut({ scope: 'local' })
  revalidatePath('/', 'layout')
  redirect('/login?switch=1')
}

/** Returns a JSON-serialisable snapshot of the signed-in student's own data. */
export async function exportMyDataAction() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return { error: 'Unauthorized' }
  }

  const [profile, progress, plans, enrollments] = await Promise.all([
    supabase.from('profiles').select('*').eq('id', user.id).maybeSingle(),
    supabase.from('user_progress').select('*').eq('user_id', user.id),
    supabase.from('student_study_plans').select('*').eq('user_id', user.id),
    supabase.from('enrollments').select('*').eq('user_id', user.id),
  ])

  return {
    success: true,
    data: {
      exported_at: new Date().toISOString(),
      account: { id: user.id, email: user.email, created_at: user.created_at },
      profile: profile.data ?? null,
      progress: progress.data ?? [],
      study_plans: plans.data ?? [],
      enrollments: enrollments.data ?? [],
    },
  }
}

function hashParentOtp(userId: string, parentEmail: string, code: string): string {
  const secret =
    process.env.PARENT_UNSUBSCRIBE_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    'anaxly-parent-otp-fallback'
  return crypto
    .createHmac('sha256', secret)
    .update(`parent-otp:${userId}:${parentEmail}:${code}`)
    .digest('hex')
}

export async function sendParentOtpAction(payload: {
  parentName: string
  parentEmail: string
}) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { error: 'Unauthorized' }

  const parentEmail = (payload.parentEmail || '').trim().toLowerCase()
  if (!parentEmail || !isValidEmail(parentEmail)) {
    return { error: 'Enter a valid parent email address' }
  }
  if (user.email && parentEmail === user.email.toLowerCase()) {
    return { error: "Use your parent's email, not your own student email" }
  }

  const admin = createAdminClient()
  const otpKey = `parent:${user.id}:${parentEmail}`

  const { data: latestOtp } = await admin
    .from('waitlist_otps')
    .select('created_at')
    .eq('email', otpKey)
    .is('verified_at', null)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (latestOtp?.created_at) {
    const elapsedSec = (Date.now() - new Date(latestOtp.created_at).getTime()) / 1000
    if (elapsedSec < 45) {
      return { error: `Wait ${Math.ceil(45 - elapsedSec)}s before requesting another code.` }
    }
  }

  const code = String(crypto.randomInt(100000, 1000000))
  const otpHash = hashParentOtp(user.id, parentEmail, code)
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString()

  const { error: insertErr } = await admin.from('waitlist_otps').insert({
    email: otpKey,
    otp_hash: otpHash,
    attempts: 0,
    expires_at: expiresAt,
  })
  if (insertErr) {
    return { error: 'Could not prepare verification code. Please try again.' }
  }

  const html = generateOtpEmailHtml({
    code,
    email: parentEmail,
    expiresMinutes: 10,
    confirmationUrl: '',
  })

  const sent = await sendEmail({
    to: parentEmail,
    toName: (payload.parentName || '').trim() || undefined,
    subject: `Verify parent email for Anaxly (${code})`,
    html,
  })

  if (!sent) {
    return { error: 'Could not send OTP email. Check mail provider settings on the server.' }
  }

  return { success: true, email: parentEmail }
}

export async function verifyParentOtpAction(payload: {
  parentName: string
  parentEmail: string
  otpCode: string
}) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { error: 'Unauthorized' }

  const parentEmail = (payload.parentEmail || '').trim().toLowerCase()
  const cleanCode = (payload.otpCode || '').replace(/\D/g, '').trim()
  if (!parentEmail || !isValidEmail(parentEmail)) {
    return { error: 'Enter a valid parent email address' }
  }
  if (!/^\d{6}$/.test(cleanCode)) {
    return { error: 'Enter the 6-digit verification code sent to your parent email' }
  }

  const admin = createAdminClient()
  const otpKey = `parent:${user.id}:${parentEmail}`
  const { data: otpRow } = await admin
    .from('waitlist_otps')
    .select('id, otp_hash, attempts, expires_at')
    .eq('email', otpKey)
    .is('verified_at', null)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (!otpRow) {
    return { error: 'No active OTP found for this email. Request a new code.' }
  }
  if (new Date(otpRow.expires_at).getTime() < Date.now()) {
    return { error: 'This code expired. Request a new 6-digit code.' }
  }
  if (Number(otpRow.attempts || 0) >= 5) {
    return { error: 'Too many wrong attempts. Request a new 6-digit code.' }
  }

  const expectedHash = hashParentOtp(user.id, parentEmail, cleanCode)
  const a = Buffer.from(String(otpRow.otp_hash))
  const b = Buffer.from(expectedHash)
  const matches = a.length === b.length && crypto.timingSafeEqual(a, b)

  if (!matches) {
    await admin
      .from('waitlist_otps')
      .update({ attempts: Number(otpRow.attempts || 0) + 1 })
      .eq('id', otpRow.id)
    return { error: 'Incorrect verification code. Please check your parent inbox.' }
  }

  const nowIso = new Date().toISOString()
  await admin
    .from('waitlist_otps')
    .update({ verified_at: nowIso })
    .eq('id', otpRow.id)

  const { error } = await admin
    .from('profiles')
    .update({
      parent_name: (payload.parentName || '').trim().slice(0, 80) || null,
      parent_email: parentEmail,
      parent_alert_mode: 'every',
      daily_digest_enabled: true,
      updated_at: nowIso,
    })
    .eq('id', user.id)

  if (error) {
    return { error: isSchemaError(error) ? 'Parent updates are not set up on the database yet (migration pending)' : error.message }
  }

  invalidateUserProfileCache(user.id)
  revalidatePath(`/dashboard/${user.id}/settings`)
  return { success: true, parentEmail }
}

export async function updateVerifiedParentNameAction(payload: { parentName: string }) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { error: 'Unauthorized' }

  const { error } = await supabase
    .from('profiles')
    .update({
      parent_name: (payload.parentName || '').trim().slice(0, 80) || null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', user.id)

  if (error) return { error: error.message }
  invalidateUserProfileCache(user.id)
  revalidatePath(`/dashboard/${user.id}/settings`)
  return { success: true }
}

export async function updateParentSettingsAction(payload: {
  parentName: string
  parentEmail: string
  alertMode: ParentAlertMode
  lowScoreThreshold: number
  dailyDigestEnabled?: boolean
}) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { error: 'Unauthorized' }

  const parentEmail = (payload.parentEmail || '').trim().toLowerCase()
  const alertMode: ParentAlertMode = ['off', 'every', 'low'].includes(payload.alertMode) ? payload.alertMode : 'off'
  if (parentEmail && !isValidEmail(parentEmail)) return { error: 'Enter a valid parent email address' }
  if (alertMode !== 'off' && !parentEmail) return { error: "Add a parent's email to turn on score emails" }
  if (parentEmail && user.email && parentEmail === user.email.toLowerCase()) {
    return { error: "Use your parent's email, not your own" }
  }
  const threshold = Math.min(100, Math.max(1, Math.round(Number(payload.lowScoreThreshold) || 60)))

  const { error } = await supabase
    .from('profiles')
    .update({
      parent_name: (payload.parentName || '').trim().slice(0, 80) || null,
      parent_email: parentEmail || null,
      parent_alert_mode: alertMode,
      parent_low_score_threshold: threshold,
      ...(typeof payload.dailyDigestEnabled === 'boolean'
        ? { daily_digest_enabled: payload.dailyDigestEnabled }
        : {}),
      updated_at: new Date().toISOString(),
    })
    .eq('id', user.id)
  if (error) {
    return { error: isSchemaError(error) ? 'Parent updates are not set up on the database yet (migration pending)' : error.message }
  }
  invalidateUserProfileCache(user.id)
  revalidatePath(`/dashboard/${user.id}/settings`)
  return { success: true }
}

export async function sendParentTestEmailAction() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { error: 'Unauthorized' }

  const { data: p, error } = await supabase
    .from('profiles')
    .select('full_name, parent_name, parent_email, parent_alert_mode, parent_low_score_threshold')
    .eq('id', user.id)
    .single()
  if (error || !p?.parent_email) return { error: "Save a parent's email first" }

  const status = await notifyParentOfScore({
    userId: user.id,
    studentName: p.full_name?.trim()?.split(' ')[0] || 'Your child',
    settings: p,
    moduleTitle: 'Sample quiz (test email)',
    score: 80,
    isTest: true,
  })
  if (status !== 'sent') return { error: 'Email could not be sent. Check the mail provider settings on the server.' }
  return { success: true }
}

export async function sendParentMockEmailAction() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { error: 'Unauthorized' }

  const { data: p, error } = await supabase
    .from('profiles')
    .select('full_name, parent_name, parent_email, class_level, target_board')
    .eq('id', user.id)
    .single()
  if (error || !p?.parent_email) {
    return { error: "Verify and save a parent's email first" }
  }

  const status = await sendMockParentReportEmail({
    userId: user.id,
    studentName: p.full_name?.trim()?.split(' ')[0] || 'Your child',
    parentName: p.parent_name,
    parentEmail: p.parent_email,
    classLevel: p.class_level,
    board: p.target_board,
  })
  if (status !== 'sent') {
    return { error: 'Mock email could not be sent. Check the mail provider settings on the server.' }
  }
  return { success: true, email: p.parent_email }
}

export async function sendDailyParentReportPreviewAction() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { error: 'Unauthorized' }

  const { buildAndSendDailyParentReport } = await import('@/lib/parent/dailyParentReport')
  const res = await buildAndSendDailyParentReport({
    userId: user.id,
    isPreview: true,
  })
  if (res.status === 'skipped') {
    return { error: "Save a parent's email first" }
  }
  if (res.status !== 'sent') {
    return { error: 'Could not send daily report preview. Check mail provider settings on the server.' }
  }
  return { success: true }
}

export async function getParentNotificationLogAction() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { error: 'Unauthorized', items: [] as any[] }
  const { data, error } = await supabase
    .from('parent_notifications')
    .select('id, kind, module_title, score, sent_to, status, created_at')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false })
    .limit(10)
  if (error) return { items: [] as any[] }
  return { items: data || [] }
}

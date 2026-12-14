'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { createClient } from '@/utils/supabase/server'
import {
  invalidateUserProfileCache,
  invalidateUserEnrollmentsCache,
  invalidateUserProgressCache,
} from '@/lib/cache/dataCache'
import { getWaitlistEntitlementForEmail } from '@/lib/waitlistEntitlement'
import { getStreamOption, isSeniorSecondaryClass, normalizeStreamId } from '@/lib/streams'

// Strictly Classes 6 to 12 only (CBSE, ICSE, IB)
const VALID_CLASSES = [
  'Class 6', 'Class 7', 'Class 8', 'Class 9', 
  'Class 10', 'Class 11', 'Class 12'
]
const VALID_BOARDS = ['CBSE', 'ICSE', 'IB']
const VALID_LANGUAGES = ['English', 'Hinglish', 'Hindi', 'Spanish', 'French', 'German']
const VALID_STUDY_MEDIUMS = ['English', 'Hindi', 'Other']
const VALID_PACING = ['fast_and_curious', 'steady_and_balanced', 'slow_deep_intuitive']
const VALID_STYLES = ['socratic', 'visual', 'board_numerical', 'storytelling']
const VALID_VOICES = ['Leda', 'Puck', 'Aoede', 'Charon', 'Kore', 'Fenrir']

export interface Phase4OnboardingData {
  fullName: string
  preferredLanguage?: string
  studyMedium?: string
  age?: number | null
  classLevel: string
  stream?: string
  targetBoard: string
  careerAspiration?: string
  learningPace: string
  favoriteSubject?: string
  weakArea?: string
  learningStyle?: string
  preferredVoice?: string
  customVoiceKey?: string
}

export async function completeOnboardingAction(data: Phase4OnboardingData) {
  const supabase = await createClient()

  // 1. Authentication Check
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser()

  if (authError || !user) {
    return { error: 'Authentication required. Please sign in again.' }
  }

  // 2. Validate and Sanitize Inputs
  const fullName = typeof data.fullName === 'string' && data.fullName.trim().length > 0
    ? data.fullName.trim().slice(0, 80)
    : user.user_metadata?.full_name || 'Student'

  const preferredLanguage = typeof data.preferredLanguage === 'string' && VALID_LANGUAGES.includes(data.preferredLanguage)
    ? data.preferredLanguage
    : 'English'

  const studyMedium = typeof data.studyMedium === 'string' && VALID_STUDY_MEDIUMS.includes(data.studyMedium)
    ? data.studyMedium
    : 'English'

  const age = typeof data.age === 'number' && Number.isInteger(data.age) && data.age >= 9 && data.age <= 22
    ? data.age
    : null

  const waitlistEntitlement = await getWaitlistEntitlementForEmail(user.email)
  const requestedClass = VALID_CLASSES.includes(data.classLevel) ? data.classLevel : 'Class 10'
  // Purchased waitlist Crash Course plan (crash9..crash12) fixes grade permanently.
  const classLevel = waitlistEntitlement.lockedClassLevel || requestedClass
  const targetBoard = VALID_BOARDS.includes(data.targetBoard) ? data.targetBoard : 'CBSE'

  const streamId = isSeniorSecondaryClass(classLevel) ? normalizeStreamId(data.stream) : null
  if (isSeniorSecondaryClass(classLevel) && !streamId) {
    return { error: 'Please choose your Class 11/12 stream before continuing.' }
  }
  const streamOption = streamId ? getStreamOption(streamId) : null
  
  const careerAspiration = typeof data.careerAspiration === 'string'
    ? data.careerAspiration.trim().slice(0, 100)
    : ''

  const learningPace = VALID_PACING.includes(data.learningPace) ? data.learningPace : 'steady_and_balanced'
  const favoriteSubject = streamOption
    ? streamOption.primarySubject
    : typeof data.favoriteSubject === 'string' && data.favoriteSubject.trim().length > 0
      ? data.favoriteSubject.trim().slice(0, 50)
      : 'Physics'

  const weakArea = typeof data.weakArea === 'string' && data.weakArea.trim().length > 0
    ? data.weakArea.trim().slice(0, 60)
    : 'Derivations'

  const learningStyle = VALID_STYLES.includes(data.learningStyle || '') ? data.learningStyle! : 'socratic'
  const preferredVoice = VALID_VOICES.includes(data.preferredVoice || '') ? data.preferredVoice! : 'Charon'

  // 3. Persist to Supabase Profiles
  const profilePayload: Record<string, any> = {
    full_name: fullName,
    preferred_language: preferredLanguage,
    study_medium: studyMedium,
    age: age,
    class_level: classLevel,
    stream: streamId,
    target_board: targetBoard,
    career_aspiration: careerAspiration,
    learning_pace: learningPace,
    favorite_subject: favoriteSubject,
    strong_subjects: streamOption ? streamOption.subjects : [favoriteSubject],
    weak_subjects: [weakArea],
    learning_style: learningStyle,
    preferred_teacher_voice: preferredVoice,
    ...(data.customVoiceKey ? { custom_voice_key: data.customVoiceKey } : {}),
    onboarding_completed: true,
    updated_at: new Date().toISOString(),
  }

  let { error: updateError } = await supabase
    .from('profiles')
    .update(profilePayload)
    .eq('id', user.id)

  // Resilient fallback: If study_medium or stream column has not yet been applied to remote DB
  if (
    updateError &&
    (updateError.message?.toLowerCase().includes('study_medium') ||
      updateError.message?.toLowerCase().includes('stream') ||
      updateError.code === '42703' ||
      updateError.code === 'PGRST204')
  ) {
    console.warn('[completeOnboardingAction] optional column missing in profiles, retrying without study_medium/stream')
    delete profilePayload.study_medium
    delete profilePayload.stream
    const retry = await supabase
      .from('profiles')
      .update(profilePayload)
      .eq('id', user.id)
    updateError = retry.error
  }

  if (updateError) {
    console.error('[completeOnboardingAction] Database error:', updateError)
    return { error: 'Unable to save your learning profile. Please try again.' }
  }

  // 4. Auto-enroll student into the first chapter capsule for their class, stream, and board
  try {
    // Prefer Crash Course module for auto-enrollment during Crash Course launch
    let crashQuery = supabase
      .from('curriculums')
      .select('id, title')
      .eq('class_level', classLevel)
      .eq('is_published', true)
      .eq('board', targetBoard)
      .eq('course_mode', 'crash_course')

    if (streamOption?.subjects?.length) {
      crashQuery = crashQuery.in('category', streamOption.subjects)
    }

    const { data: crashCurriculums } = await crashQuery.limit(1)

    let matchedCurriculum =
      crashCurriculums && crashCurriculums.length > 0 ? crashCurriculums[0] : null

    if (!matchedCurriculum && streamOption?.subjects?.length) {
      const { data: streamCrashAny } = await supabase
        .from('curriculums')
        .select('id, title')
        .eq('class_level', classLevel)
        .eq('is_published', true)
        .eq('course_mode', 'crash_course')
        .in('category', streamOption.subjects)
        .limit(1)
      matchedCurriculum = streamCrashAny && streamCrashAny.length > 0 ? streamCrashAny[0] : null
    }

    if (!matchedCurriculum) {
      const query = supabase
        .from('curriculums')
        .select('id, title')
        .eq('class_level', classLevel)
        .eq('is_published', true)

      const { data: boardCurriculums } = await query.eq('board', targetBoard).limit(1)
      matchedCurriculum =
        boardCurriculums && boardCurriculums.length > 0 ? boardCurriculums[0] : null
    }

    // Fallback to any published curriculum for this class level
    if (!matchedCurriculum) {
      const { data: fallbackCurriculums } = await supabase
        .from('curriculums')
        .select('id, title')
        .eq('class_level', classLevel)
        .eq('is_published', true)
        .limit(1)
      if (fallbackCurriculums && fallbackCurriculums.length > 0) {
        matchedCurriculum = fallbackCurriculums[0]
      }
    }

    if (matchedCurriculum) {
      await supabase
        .from('enrollments')
        .upsert(
          {
            user_id: user.id,
            curriculum_id: matchedCurriculum.id,
            status: 'active',
          },
          { onConflict: 'user_id,curriculum_id' }
        )

      // Find first module for this curriculum
      const { data: firstModule } = await supabase
        .from('syllabus_modules')
        .select('id')
        .eq('curriculum_id', matchedCurriculum.id)
        .order('order_index', { ascending: true })
        .limit(1)
        .single()

      if (firstModule) {
        await supabase
          .from('user_progress')
          .upsert(
            {
              user_id: user.id,
              syllabus_module_id: firstModule.id,
              status: 'in_progress',
            },
            { onConflict: 'user_id,syllabus_module_id' }
          )
      }
    }
  } catch (enrollErr) {
    console.error('[completeOnboardingAction] Auto-enrollment error:', enrollErr)
  }

  invalidateUserProfileCache(user.id)
  invalidateUserEnrollmentsCache(user.id)
  invalidateUserProgressCache(user.id)
  revalidatePath('/', 'layout')
  redirect(`/dashboard/${user.id}`)
}

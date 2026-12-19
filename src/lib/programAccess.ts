import {
  getCrashCourseDays,
  matchModuleForCrashSession,
  ModuleCandidate,
} from '@/lib/schedule/crashCourseSchedule'
import { isSeniorSecondaryClass } from '@/lib/streams'

export type CourseMode = 'full_syllabus' | 'crash_course'

export type AccessDeniedReason =
  | 'ok'
  | 'main_coming_soon'
  | 'crash_before_date'
  | 'crash_upgrade_required'
  | 'class_mismatch'
  | 'not_scheduled'

export interface ProgramEntitlementSummary {
  hasCrashCourse: boolean
  lockedClassLevel?: string | null
  crashCoursePlan?: string | null
  hasMainPaidPlan?: boolean
  mainPlan?: string | null
  unlockAllCrashDays?: boolean
  unlimitedAccess?: boolean
  unlockedCurriculumIds?: string[]
  testUnlockAll?: boolean
}

export interface ModuleAccessResult {
  allowed: boolean
  reason: AccessDeniedReason
  courseMode: CourseMode
  scheduledDate?: string
  dayNumber?: number
  isFreeDay1?: boolean
  message: string
}

export function isCurriculumExplicitlyUnlocked(
  entitlement?: ProgramEntitlementSummary | null,
  curriculumId?: string | null
): boolean {
  if (!curriculumId || !Array.isArray(entitlement?.unlockedCurriculumIds)) {
    return false
  }
  return entitlement.unlockedCurriculumIds.includes(curriculumId)
}

export function hasUnlimitedCurriculumAccess(
  entitlement?: ProgramEntitlementSummary | null,
  profile?: { limit_type?: string | null; max_requests?: number | null } | null
): boolean {
  if (entitlement?.unlimitedAccess || entitlement?.unlockAllCrashDays) {
    return true
  }
  return (
    String(profile?.limit_type || '').toLowerCase() === 'unlimited' &&
    typeof profile?.max_requests === 'number' &&
    profile.max_requests >= 999999
  )
}

/**
 * Single environment toggle controlling Main Full-Year Syllabus availability.
 * Flipping `NEXT_PUBLIC_MAIN_SYLLABUS_LAUNCHED=true` unlocks the full syllabus
 * across the entire dashboard, classroom, and APIs with zero code changes.
 */
export function isMainCourseLaunched(overrideFlag?: string): boolean {
  const val =
    overrideFlag !== undefined
      ? overrideFlag
      : process.env.NEXT_PUBLIC_MAIN_SYLLABUS_LAUNCHED
  return val === 'true'
}

/** Location-agnostic current YYYY-MM-DD calendar date in Asia/Kolkata (IST). */
export function todayIST(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)
}

export function formatShortISTDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  if (!y || !m || !d) return isoDate
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0))
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(dt)
}

export function getCurriculumCourseMode(curriculum: any, module?: any): CourseMode {
  if (curriculum?.course_mode === 'crash_course' || module?.course_mode === 'crash_course') {
    return 'crash_course'
  }
  if (curriculum?.course_mode === 'full_syllabus') {
    return 'full_syllabus'
  }
  const probe = `${curriculum?.title || ''} ${curriculum?.description || ''} ${module?.title || ''}`.toLowerCase()
  if (probe.includes('crash course') || /\bsession\s+\d+\s+of\s+\d+\b/i.test(probe)) {
    return 'crash_course'
  }
  return 'full_syllabus'
}

export function normalizeClassLevelLabel(val?: string | null): string | null {
  if (!val) return null
  const m = val.match(/\b(6|7|8|9|10|11|12)\b/)
  return m ? `Class ${m[1]}` : null
}

/**
 * Resolves Crash Course day-by-day drip status:
 * - Locked strictly BEFORE `scheduledDate` (`todayIST < date`).
 * - Open ON and AFTER `scheduledDate` ("opens on exact day but still accessible for later").
 * - Day 1 (`2026-12-16`) is FREE for everyone once `todayIST >= '2026-12-16'`.
 */
export function evaluateCrashDayUnlock(opts: {
  dayNumber: number
  date: string
  hasCrashCourse: boolean
  purchasedClassLevel?: string | null
  targetClassLevel?: string | null
  todayIso?: string
  unlockAllCrashDays?: boolean
}): { unlocked: boolean; reason: AccessDeniedReason; isFreeDay1: boolean; message: string } {
  const todayIso = opts.todayIso || todayIST()
  const isFreeDay1 = opts.dayNumber === 1

  if (opts.unlockAllCrashDays) {
    return {
      unlocked: true,
      reason: 'ok',
      isFreeDay1,
      message: 'Test mode: all crash course classes unlocked',
    }
  }

  if (todayIso < opts.date) {
    return {
      unlocked: false,
      reason: 'crash_before_date',
      isFreeDay1,
      message: `Unlocks on ${formatShortISTDate(opts.date)}`,
    }
  }

  if (isFreeDay1) {
    return {
      unlocked: true,
      reason: 'ok',
      isFreeDay1: true,
      message: 'Free Day 1 session unlocked',
    }
  }

  const purchasedNorm = normalizeClassLevelLabel(opts.purchasedClassLevel)
  const targetNorm = normalizeClassLevelLabel(opts.targetClassLevel)
  if (opts.hasCrashCourse && purchasedNorm && targetNorm && purchasedNorm !== targetNorm) {
    return {
      unlocked: false,
      reason: 'class_mismatch',
      isFreeDay1: false,
      message: `Included pass is for ${purchasedNorm} only.`,
    }
  }

  if (!opts.hasCrashCourse) {
    return {
      unlocked: false,
      reason: 'crash_upgrade_required',
      isFreeDay1: false,
      message: `Day 1 is free for everyone. Upgrade to Crash Course to unlock Day ${opts.dayNumber}.`,
    }
  }

  return {
    unlocked: true,
    reason: 'ok',
    isFreeDay1: false,
    message: 'Unlocked',
  }
}

/**
 * Finds the scheduled Crash Course day for a given moduleId using sibling Crash Course candidates
 * (or embedded `scheduled_date` metadata if present).
 */
export function resolveCrashScheduleForModule(opts: {
  moduleId: string
  classLevel?: string | null
  stream?: string | null
  subjectCategory?: string | null
  candidates: ModuleCandidate[]
  moduleMeta?: any
}): { dayNumber: number; date: string } | null {
  let effectiveStream = opts.stream || null
  if (!effectiveStream && isSeniorSecondaryClass(opts.classLevel) && opts.subjectCategory) {
    const cat = opts.subjectCategory.toLowerCase()
    if (/account|business|econ/.test(cat)) effectiveStream = 'commerce_maths'
    else if (/bio/.test(cat)) effectiveStream = 'pcb'
  }

  const rawExplicitDate =
    opts.moduleMeta?.scheduled_date ||
    opts.moduleMeta?.visual_lesson_plan?.scheduled_date
  const explicitDate =
    typeof rawExplicitDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rawExplicitDate)
      ? rawExplicitDate
      : null

  const days = getCrashCourseDays(opts.classLevel, effectiveStream)

  // Authoritative schedule-day lookup first so ScheduleView and server/client access gates always agree
  if (opts.candidates.length > 0) {
    for (const day of days) {
      if (day.type !== 'class') continue
      for (const sess of day.sessions) {
        const matchedId = matchModuleForCrashSession(sess, opts.candidates)
        if (matchedId === opts.moduleId) {
          return { dayNumber: day.dayNumber, date: day.date }
        }
      }
    }
  }

  if (explicitDate) {
    const matchedDay = days.find((d) => d.date === explicitDate)
    if (matchedDay) return { dayNumber: matchedDay.dayNumber, date: matchedDay.date }
  }

  return null
}

/**
 * Unified server & client access gate for launching any module in `/class/[moduleId]`.
 */
export function evaluateModuleClassAccess(opts: {
  module: any
  curriculum?: any
  entitlement?: ProgramEntitlementSummary | null
  crashCandidates?: ModuleCandidate[]
  studentClassLevel?: string | null
  studentStream?: string | null
  todayIso?: string
  mainLaunchedOverride?: boolean
}): ModuleAccessResult {
  const mainLaunched =
    opts.mainLaunchedOverride !== undefined
      ? opts.mainLaunchedOverride
      : isMainCourseLaunched() || hasUnlimitedCurriculumAccess(opts.entitlement)

  const curr = opts.curriculum || (Array.isArray(opts.module?.curriculums) ? opts.module.curriculums[0] : opts.module?.curriculums)
  const courseMode = getCurriculumCourseMode(curr, opts.module)
  const todayIso = opts.todayIso || todayIST()
  const targetCurriculumId = curr?.id || opts.module?.curriculum_id || null

  if (isCurriculumExplicitlyUnlocked(opts.entitlement, targetCurriculumId)) {
    return {
      allowed: true,
      reason: 'ok',
      courseMode,
      message: 'Chapter unlocked for your account.',
    }
  }

  if (courseMode === 'full_syllabus') {
    if (!mainLaunched) {
      return {
        allowed: false,
        reason: 'main_coming_soon',
        courseMode,
        message: 'Full-Year Syllabus launches next academic year. Crash Course and Study Tools are open now.',
      }
    }
    return {
      allowed: true,
      reason: 'ok',
      courseMode,
      message: 'Full-Year Syllabus session available.',
    }
  }

  const effectiveClass = opts.studentClassLevel || curr?.class_level || opts.module?.class_level
  const sched = resolveCrashScheduleForModule({
    moduleId: opts.module?.id,
    classLevel: effectiveClass,
    stream: opts.studentStream,
    subjectCategory: curr?.category || opts.module?.subject || null,
    candidates: opts.crashCandidates || [],
    moduleMeta: opts.module,
  })

  const dayNumber = sched?.dayNumber ?? 1
  const scheduledDate = sched?.date ?? '2026-12-16'

  const dayStatus = evaluateCrashDayUnlock({
    dayNumber,
    date: scheduledDate,
    hasCrashCourse: Boolean(opts.entitlement?.hasCrashCourse),
    purchasedClassLevel: opts.entitlement?.lockedClassLevel,
    targetClassLevel: effectiveClass,
    todayIso,
    unlockAllCrashDays: Boolean(opts.entitlement?.unlockAllCrashDays || opts.entitlement?.testUnlockAll),
  })

  return {
    allowed: dayStatus.unlocked,
    reason: dayStatus.reason,
    courseMode,
    scheduledDate,
    dayNumber,
    isFreeDay1: dayStatus.isFreeDay1,
    message: dayStatus.message,
  }
}

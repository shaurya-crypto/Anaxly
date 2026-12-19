import 'server-only'

import type { SupabaseClient, User } from '@supabase/supabase-js'
import {
  getCachedUserProfile,
  getCachedSyllabusModule,
  getCachedCurriculums,
  getCachedCurriculumModules,
} from '@/lib/cache/dataCache'
import { getWaitlistEntitlementForEmail, WaitlistEntitlement } from '@/lib/waitlistEntitlement'
import {
  evaluateModuleClassAccess,
  getCurriculumCourseMode,
  ModuleAccessResult,
} from '@/lib/programAccess'
import { resolveCanonicalToolSlug } from '@/lib/tools/toolsCatalog'
import { ensureAndGetUserWallet } from '@/lib/tokens/serverTokenWallet'
import {
  evaluateLiveClassLimits,
  type LiveSessionLimitsEvaluation,
} from '@/lib/abuseAndSessionLimits'
import type { ModuleCandidate } from '@/lib/schedule/crashCourseSchedule'
import { inferStreamFromSubjects, isSeniorSecondaryClass } from '@/lib/streams'

export interface ServerModuleAccessResponse extends Omit<ModuleAccessResult, 'reason'> {
  reason: ModuleAccessResult['reason'] | 'abuse_blocked' | 'daily_class_limit_reached' | 'rate_limited'
  entitlement: WaitlistEntitlement
  moduleTitle?: string
  tokenBalance?: number
  sessionLimits?: LiveSessionLimitsEvaluation
}

/**
 * Authoritative server-side classroom access evaluator.
 * Combines IST server clock, Main launch gate (`NEXT_PUBLIC_MAIN_SYLLABUS_LAUNCHED`),
 * waitlist Crash Course entitlement, Crash Course schedule date mapping,
 * live session limits, conduct/abuse blocking, and Study Tool studio bypass.
 */
export async function checkServerModuleAccess(
  supabase: SupabaseClient<any, any, any>,
  user: User,
  moduleId: string,
  opts?: { toolSlug?: string | null; recordSessionStart?: boolean; isReconnect?: boolean }
): Promise<ServerModuleAccessResponse> {
  const canonicalTool = resolveCanonicalToolSlug(opts?.toolSlug)
  const isUuidModule = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    moduleId
  )

  const [profile, mod, waitlistEntitlement, wallet] = await Promise.all([
    getCachedUserProfile(supabase, user.id),
    isUuidModule ? getCachedSyllabusModule(supabase, moduleId) : Promise.resolve(null),
    getWaitlistEntitlementForEmail(user.email),
    ensureAndGetUserWallet(user),
  ])
  const profileHasCrash =
    typeof profile?.subscription_tier === 'string' &&
    /^(crash_course|crash9|crash10|crash11|crash12)$/i.test(profile.subscription_tier.trim())
  const hasUnlimitedGrant = Boolean(
    waitlistEntitlement.unlimitedAccess ||
      waitlistEntitlement.unlockAllCrashDays ||
      (String(profile?.limit_type || '').toLowerCase() === 'unlimited' &&
        typeof profile?.max_requests === 'number' &&
        profile.max_requests >= 999999)
  )

  const entitlement: WaitlistEntitlement = {
    ...waitlistEntitlement,
    hasCrashCourse: Boolean(waitlistEntitlement.hasCrashCourse || profileHasCrash),
    unlockAllCrashDays: Boolean(waitlistEntitlement.unlockAllCrashDays || hasUnlimitedGrant),
    unlimitedAccess: Boolean(waitlistEntitlement.unlimitedAccess || hasUnlimitedGrant),
    testUnlockAll: false,
  }

  const limits = await evaluateLiveClassLimits({
    userId: user.id,
    hasCrashCourse: Boolean(entitlement.hasCrashCourse),
    isTestUser: false,
    unlimitedAccess: hasUnlimitedGrant,
    isToolSession: Boolean(canonicalTool),
    profile,
    isReconnect: Boolean(opts?.isReconnect),
    recordStart: Boolean(opts?.recordSessionStart),
  })

  if (!limits.allowed) {
    return {
      allowed: false,
      reason: limits.reason,
      courseMode: mod ? getCurriculumCourseMode(Array.isArray(mod.curriculums) ? mod.curriculums[0] : mod.curriculums, mod) : 'crash_course',
      message: limits.message,
      entitlement,
      moduleTitle: mod?.title || canonicalTool || 'Live Classroom',
      tokenBalance: wallet.balance,
      sessionLimits: limits,
    }
  }

  if (canonicalTool) {
    return {
      allowed: true,
      reason: 'ok',
      courseMode: mod ? getCurriculumCourseMode(Array.isArray(mod.curriculums) ? mod.curriculums[0] : mod.curriculums, mod) : 'crash_course',
      message: `Study tool live studio (${canonicalTool}) open`,
      entitlement,
      moduleTitle: mod?.title || canonicalTool,
      tokenBalance: wallet.balance,
      sessionLimits: limits,
    }
  }

  if (!mod) {
    return {
      allowed: false,
      reason: 'not_scheduled',
      courseMode: 'full_syllabus',
      message: 'Lesson not found.',
      entitlement,
      tokenBalance: wallet.balance,
      sessionLimits: limits,
    }
  }

  const curr = Array.isArray(mod.curriculums) ? mod.curriculums[0] : mod.curriculums
  const effectiveClass = entitlement.lockedClassLevel || profile?.class_level || curr?.class_level || mod.class_level
  const mode = getCurriculumCourseMode(curr, mod)

  let crashCandidates: ModuleCandidate[] = []
  if (mode === 'crash_course') {
    const currs = await getCachedCurriculums(supabase, {
      classLevel: effectiveClass,
      isPublished: true,
    })
    const crashCurrIds = currs
      .filter((c: any) => getCurriculumCourseMode(c) === 'crash_course')
      .map((c: any) => c.id)
      .filter(Boolean)

    const targetIds = crashCurrIds.length > 0 ? crashCurrIds : curr?.id ? [curr.id] : []
    if (targetIds.length > 0) {
      const mods = await getCachedCurriculumModules(supabase, targetIds)
      const currById = new Map(currs.map((c: any) => [c.id, c]))
      crashCandidates = mods.map((m: any) => {
        const c = currById.get(m.curriculum_id)
        return {
          moduleId: m.id,
          curriculumId: c?.id,
          title: m.title,
          category: c?.category || '',
          subject: `${c?.category || ''} ${c?.title || ''}`.trim() || m.subject || curr?.category || curr?.title || '',
          chapterTitle: c?.title || curr?.title || '',
          orderIndex: m.order_index,
          completed: false,
          courseMode: 'crash_course' as const,
        }
      })
    }
  }

  const inferredStream =
    profile?.stream ||
    (isSeniorSecondaryClass(effectiveClass) ? inferStreamFromSubjects(profile?.strong_subjects) : null)

  const result = evaluateModuleClassAccess({
    module: mod,
    curriculum: curr,
    entitlement,
    crashCandidates,
    studentClassLevel: effectiveClass,
    studentStream: inferredStream,
  })

  return {
    ...result,
    entitlement,
    moduleTitle: mod.title,
    tokenBalance: wallet.balance,
    sessionLimits: limits,
  }
}

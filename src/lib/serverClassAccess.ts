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
import { hasValidTestUnlockCookie } from '@/lib/testUnlock'
import type { ModuleCandidate } from '@/lib/schedule/crashCourseSchedule'

export interface ServerModuleAccessResponse extends ModuleAccessResult {
  entitlement: WaitlistEntitlement
  moduleTitle?: string
  tokenBalance?: number
}

/**
 * Authoritative server-side classroom access evaluator.
 * Combines IST server clock, Main launch gate (`NEXT_PUBLIC_MAIN_SYLLABUS_LAUNCHED`),
 * waitlist Crash Course entitlement, Crash Course schedule date mapping, and Study Tool studio bypass.
 */
export async function checkServerModuleAccess(
  supabase: SupabaseClient<any, any, any>,
  user: User,
  moduleId: string,
  opts?: { toolSlug?: string | null }
): Promise<ServerModuleAccessResponse> {
  const [profile, mod, waitlistEntitlement, wallet, testUnlockAll] = await Promise.all([
    getCachedUserProfile(supabase, user.id),
    getCachedSyllabusModule(supabase, moduleId),
    getWaitlistEntitlementForEmail(user.email),
    ensureAndGetUserWallet(user),
    hasValidTestUnlockCookie(user.id),
  ])
  const entitlement: WaitlistEntitlement = testUnlockAll
    ? { ...waitlistEntitlement, hasCrashCourse: true, testUnlockAll: true }
    : waitlistEntitlement

  const canonicalTool = resolveCanonicalToolSlug(opts?.toolSlug)
  if (canonicalTool) {
    return {
      allowed: true,
      reason: 'ok',
      courseMode: mod ? getCurriculumCourseMode(Array.isArray(mod.curriculums) ? mod.curriculums[0] : mod.curriculums, mod) : 'crash_course',
      message: `Study tool live studio (${canonicalTool}) open`,
      entitlement,
      moduleTitle: mod?.title || canonicalTool,
      tokenBalance: wallet.balance,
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
      const currTitleById = new Map(currs.map((c: any) => [c.id, `${c.category || ''} ${c.title || ''}`.trim()]))
      const currChapterById = new Map(currs.map((c: any) => [c.id, c.title || '']))
      crashCandidates = mods.map((m: any) => ({
        moduleId: m.id,
        title: m.title,
        subject: currTitleById.get(m.curriculum_id) || m.subject || curr?.category || curr?.title || '',
        chapterTitle: currChapterById.get(m.curriculum_id) || curr?.title || '',
        orderIndex: m.order_index,
        completed: false,
      }))
    }
  }

  const result = evaluateModuleClassAccess({
    module: mod,
    curriculum: curr,
    entitlement,
    crashCandidates,
    studentClassLevel: effectiveClass,
  })

  return {
    ...result,
    entitlement,
    moduleTitle: mod.title,
    tokenBalance: wallet.balance,
  }
}

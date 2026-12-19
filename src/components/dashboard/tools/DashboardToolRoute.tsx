import React from 'react'
import { notFound, redirect } from 'next/navigation'
import { createClient } from '@/utils/supabase/server'
import {
  getCachedCurriculumModules,
  getCachedCurriculums,
  getCachedUserProfile,
  getCachedUserProgressList,
  peekScopeCurriculumIds,
  peekUserScope,
  rememberScopeCurriculumIds,
  rememberUserScope,
} from '@/lib/cache/dataCache'
import { getFastServerUser } from '@/lib/auth/serverAuth'
import { resolveCanonicalToolSlug } from '@/lib/tools/toolsCatalog'
import { getCurriculumCourseMode, hasUnlimitedCurriculumAccess, isCurriculumExplicitlyUnlocked, isMainCourseLaunched } from '@/lib/programAccess'
import { getWaitlistEntitlementForEmail } from '@/lib/waitlistEntitlement'
import { ensureAndGetUserWallet } from '@/lib/tokens/serverTokenWallet'
import { doesSubjectMatchStream, inferStreamFromSubjects, isSeniorSecondaryClass } from '@/lib/streams'
import { ToolChapterOption, ToolWorkspaceClient } from './ToolWorkspaceClient'

export async function DashboardToolRoute({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; toolSlug: string; artifactId?: string }>
  searchParams?: Promise<Record<string, string | string[] | undefined>>
}) {
  const [{ id, toolSlug, artifactId }, rawQuery, supabase] = await Promise.all([
    params,
    searchParams ? searchParams : Promise.resolve({}),
    createClient(),
  ])

  const canonical = resolveCanonicalToolSlug(toolSlug)
  if (!canonical) {
    notFound()
  }

  const user = await getFastServerUser(supabase)

  if (!user || user.id !== id) {
    redirect('/login')
  }

  const scopeHint = peekUserScope(user.id)
  const hintCurrIds = scopeHint?.classLevel
    ? peekScopeCurriculumIds(scopeHint.classLevel, scopeHint.board)
    : null
  const entitlementPromise = getWaitlistEntitlementForEmail(user.email)

  const [profile, progressData, entitlement, wallet, prewarmedCurriculums, prewarmedModules] = await Promise.all([
    getCachedUserProfile(supabase, user.id),
    getCachedUserProgressList(supabase, user.id, { excludeVisualProgress: false }),
    entitlementPromise,
    entitlementPromise.then((ent) => ensureAndGetUserWallet(user, ent)),
    scopeHint?.classLevel
      ? getCachedCurriculums(supabase, {
          classLevel: scopeHint.classLevel,
          board: scopeHint.board || undefined,
          isPublished: true,
        })
      : Promise.resolve(null),
    hintCurrIds && hintCurrIds.length > 0
      ? getCachedCurriculumModules(supabase, hintCurrIds)
      : Promise.resolve(null),
  ])

  const resolvedBoard = profile?.target_board || profile?.board || null
  if (profile?.class_level) {
    rememberUserScope(user.id, profile.class_level, resolvedBoard)
  }

  const rawCurriculums =
    prewarmedCurriculums &&
    scopeHint?.classLevel === profile?.class_level &&
    (scopeHint?.board || null) === resolvedBoard
      ? prewarmedCurriculums
      : await getCachedCurriculums(supabase, {
          classLevel: profile?.class_level,
          board: resolvedBoard || undefined,
          isPublished: true,
        })

  const studentStream =
    profile?.stream ||
    (isSeniorSecondaryClass(profile?.class_level)
      ? inferStreamFromSubjects(profile?.strong_subjects)
      : null)

  const hasUnlimitedAccess = hasUnlimitedCurriculumAccess(entitlement, profile)
  const hasExplicitChapterUnlocks = Boolean(entitlement?.unlockedCurriculumIds?.length)
  const mainLaunched = isMainCourseLaunched() || hasUnlimitedAccess
  const streamFiltered = (rawCurriculums || []).filter((c: any) =>
    doesSubjectMatchStream(c?.category, studentStream, profile?.class_level)
  )
  const crashCategoriesSet = new Set(
    streamFiltered
      .filter((c: any) => getCurriculumCourseMode(c) === 'crash_course')
      .map((c: any) => String(c?.category || '').toLowerCase())
      .filter(Boolean)
  )
  const crashCurrs = streamFiltered.filter((c: any) => {
    if (getCurriculumCourseMode(c) === 'crash_course') return true
    if (isCurriculumExplicitlyUnlocked(entitlement, c?.id)) return true
    const catLower = String(c?.category || '').toLowerCase()
    return Boolean(studentStream && catLower && !crashCategoriesSet.has(catLower))
  })
  const prioritizedCurriculums = mainLaunched
    ? [...streamFiltered].sort((a: any, b: any) => {
        const ac = getCurriculumCourseMode(a) === 'crash_course' ? 0 : 1
        const bc = getCurriculumCourseMode(b) === 'crash_course' ? 0 : 1
        return ac - bc
      })
    : crashCurrs

  const curriculumIds = prioritizedCurriculums.map((c: any) => c.id).filter(Boolean)
  rememberScopeCurriculumIds(profile?.class_level, resolvedBoard, curriculumIds)
  const hintSet = hintCurrIds ? new Set(hintCurrIds) : null
  const allModules =
    prewarmedModules &&
    hintSet &&
    curriculumIds.length > 0 &&
    curriculumIds.every((id: string) => hintSet.has(id))
      ? prewarmedModules
      : curriculumIds.length > 0
      ? await getCachedCurriculumModules(supabase, curriculumIds)
      : []

  const notesByModuleId = new Map<string, string>()
  for (const p of progressData || []) {
    if (p?.syllabus_module_id && typeof p.chapter_notes === 'string' && p.chapter_notes.trim()) {
      notesByModuleId.set(p.syllabus_module_id, p.chapter_notes.trim())
    }
  }

  const chapterOptions: ToolChapterOption[] = prioritizedCurriculums.map((curr: any) => {
    const mods = (allModules || []).filter((m: any) => m.curriculum_id === curr.id)
    const primaryMod = mods[0] || null
    const combinedNotes = mods
      .map((m: any) => notesByModuleId.get(m.id) || m.chapter_notes || '')
      .filter(Boolean)
      .join('\n\n')
      .slice(0, 2400)

    return {
      id: curr.id,
      subject: curr.category || 'Science',
      title: curr.title || 'Core Chapter',
      moduleId: primaryMod?.id || null,
      studentNotes: combinedNotes,
      modules: mods.slice(0, 12).map((m: any) => ({
        title: String(m.title || '').trim(),
        summary: String(m.description || m.concept_in_brief || '').trim().slice(0, 160),
      })).filter((m: any) => m.title),
    }
  })

  const normalizedQuery: Record<string, string | undefined> = {}
  for (const [k, v] of Object.entries(rawQuery || {})) {
    normalizedQuery[k] = Array.isArray(v) ? v[0] : v
  }

  return (
    <ToolWorkspaceClient
      userId={user.id}
      toolSlug={canonical}
      generatedId={artifactId ? decodeURIComponent(artifactId) : null}
      classLevel={profile?.class_level || 'Class 9'}
      stream={studentStream}
      initialTokenBalance={wallet.balance}
      chapterOptions={chapterOptions}
      initialQuery={normalizedQuery}
      mainUnlocked={mainLaunched || hasExplicitChapterUnlocks}
      unlockComingSoon={hasUnlimitedAccess}
    />
  )
}

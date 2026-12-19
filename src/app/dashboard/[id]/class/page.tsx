'use client'

import React, { useEffect, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import Link from 'next/link'
import { createClient } from '@/utils/supabase/client'
import {
  getCachedUserProfile,
  getCachedUserProgressList,
  getCachedUserEnrollments,
  getCachedCurriculums,
  getCachedCurriculumModules,
} from '@/lib/cache/dataCache'
import {
  isMainCourseLaunched,
  hasUnlimitedCurriculumAccess,
  isCurriculumExplicitlyUnlocked,
  getCurriculumCourseMode,
  evaluateCrashDayUnlock,
  evaluateModuleClassAccess,
  todayIST,
} from '@/lib/programAccess'
import {
  buildCrashCourseTasks,
  defaultCrashCourseSelectedDate,
  getCrashCourseDays,
  type ModuleCandidate,
} from '@/lib/schedule/crashCourseSchedule'
import {
  doesSubjectMatchStream,
  inferStreamFromSubjects,
  isSeniorSecondaryClass,
} from '@/lib/streams'
import { resolveLiveModeFromSearch } from '@/lib/livePromptModes'

export const dynamic = 'force-dynamic'

export default function ClassRedirectPage() {
  const router = useRouter()
  const params = useParams()
  const userId = params.id as string
  const [blockState, setBlockState] = useState<{
    message: string
    reason: string
  } | null>(null)

  useEffect(() => {
    const supabase = createClient()
    const querySuffix = typeof window !== 'undefined' ? window.location.search : ''

    async function routeToActiveModule() {
      try {
        if (querySuffix && resolveLiveModeFromSearch(querySuffix).kind === 'tool') {
          router.replace(`/dashboard/${userId}/class/tool-session${querySuffix}`)
          return
        }

        const sp = new URLSearchParams(querySuffix)
        const requestedDayRaw = sp.get('day')
        const requestedDayNum = requestedDayRaw ? Number(requestedDayRaw) : null
        const requestedSubject = sp.get('subject')?.trim().toLowerCase() || ''

        const [profile, allProgress, enrollments, entRes] = await Promise.all([
          getCachedUserProfile(supabase, userId),
          getCachedUserProgressList(supabase, userId, { excludeVisualProgress: true }),
          getCachedUserEnrollments(supabase, userId),
          fetch('/api/waitlist/entitlement')
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null),
        ])

        const entData = entRes?.entitlement || entRes || null
        const effectiveClass = entData?.lockedClassLevel || profile?.class_level || 'Class 9'
        const effectiveStream =
          profile?.stream ||
          (isSeniorSecondaryClass(effectiveClass)
            ? inferStreamFromSubjects(profile?.strong_subjects)
            : null)

        const profileHasCrash =
          typeof profile?.subscription_tier === 'string' &&
          /^(crash_course|crash9|crash10|crash11|crash12)$/i.test(profile.subscription_tier.trim())
        const profileUnlimited =
          String(profile?.limit_type || '').toLowerCase() === 'unlimited' &&
          typeof profile?.max_requests === 'number' &&
          profile.max_requests >= 999999
        const entitlement = {
          hasCrashCourse: Boolean(entData?.hasCrashCourse || profileHasCrash),
          lockedClassLevel: entData?.lockedClassLevel || null,
          crashCoursePlan: entData?.crashCoursePlan || null,
          hasMainPaidPlan: Boolean(entData?.hasMainPaidPlan),
          mainPlan: entData?.mainPlan || null,
          unlockAllCrashDays: Boolean(entData?.unlockAllCrashDays || entData?.unlimitedAccess || profileUnlimited),
          unlimitedAccess: Boolean(entData?.unlimitedAccess || profileUnlimited),
          unlockedCurriculumIds: Array.isArray(entData?.unlockedCurriculumIds) ? entData.unlockedCurriculumIds : [],
          testUnlockAll: false,
        }

        const mainLaunched =
          isMainCourseLaunched() || hasUnlimitedCurriculumAccess(entitlement, profile)
        const currs = await getCachedCurriculums(supabase, {
          classLevel: effectiveClass,
          isPublished: true,
        })

        const streamCurrs = currs.filter((c: any) =>
          doesSubjectMatchStream(c?.category, effectiveStream, effectiveClass)
        )
        const scopedCurrs = streamCurrs.length > 0 ? streamCurrs : currs
        const allowedCurrs = mainLaunched
          ? scopedCurrs
          : scopedCurrs.filter(
              (c: any) =>
                getCurriculumCourseMode(c) === 'crash_course' ||
                isCurriculumExplicitlyUnlocked(entitlement, c?.id)
            )
        const currById = new Map<string, any>(allowedCurrs.map((c: any) => [c.id, c]))
        const targetCurrIds = allowedCurrs.map((c: any) => c.id).filter(Boolean)

        const allMods =
          targetCurrIds.length > 0
            ? await getCachedCurriculumModules(supabase, targetCurrIds)
            : []

        const completedSet = new Set(
          (allProgress || [])
            .filter((p: any) => p.status === 'completed' || Boolean(p.completed_at))
            .map((p: any) => p.syllabus_module_id)
        )

        const candidates: ModuleCandidate[] = allMods
          .slice()
          .sort((a: any, b: any) => {
            const ca = currById.get(a.curriculum_id)?.order_index ?? 99
            const cb = currById.get(b.curriculum_id)?.order_index ?? 99
            if (ca !== cb) return ca - cb
            return (a.order_index ?? 0) - (b.order_index ?? 0)
          })
          .map((m: any) => {
            const c = currById.get(m.curriculum_id)
            return {
              moduleId: m.id,
              curriculumId: c?.id,
              title: m.title,
              category: c?.category || '',
              subject: `${c?.category || ''} ${c?.title || ''}`.trim(),
              chapterTitle: c?.title || '',
              orderIndex: m.order_index,
              completed: completedSet.has(m.id),
            }
          })
        const moduleCurrMap = new Map<string, string>()
        for (const cand of candidates) {
          if (cand.moduleId && cand.curriculumId) moduleCurrMap.set(cand.moduleId, cand.curriculumId)
        }

        const todayIso = todayIST()
        const focusDate = defaultCrashCourseSelectedDate(todayIso)
        const crashDays = getCrashCourseDays(effectiveClass, effectiveStream)
        const targetDayObj =
          (requestedDayNum && Number.isFinite(requestedDayNum)
            ? crashDays.find((d) => d.dayNumber === requestedDayNum)
            : null) || crashDays.find((d) => d.date === focusDate)
        const targetDate = targetDayObj?.date || focusDate

        const crashTasks = buildCrashCourseTasks({
          classLevel: effectiveClass,
          stream: effectiveStream,
          candidates,
        })

        const matchesSubjectFilter = (t: { subject?: string; title?: string }) =>
          !requestedSubject ||
          `${t.subject || ''} ${t.title || ''}`.toLowerCase().includes(requestedSubject)

        const isTaskUnlocked = (t: { date: string; moduleId?: string | null }) => {
          if (t.moduleId && isCurriculumExplicitlyUnlocked(entitlement, moduleCurrMap.get(t.moduleId))) {
            return true
          }
          const dayMeta = crashDays.find((d) => d.date === t.date)
          return evaluateCrashDayUnlock({
            dayNumber: dayMeta?.dayNumber ?? 1,
            date: t.date,
            hasCrashCourse: entitlement.hasCrashCourse,
            purchasedClassLevel: entitlement.lockedClassLevel,
            targetClassLevel: effectiveClass,
            todayIso,
            unlockAllCrashDays: Boolean(entitlement.unlockAllCrashDays),
          }).unlocked
        }

        const lessonTasks = crashTasks.filter((t) => t.kind === 'lesson' && t.moduleId)

        // Priority 1: Requested day / Today's focus date unlocked uncompleted lesson matching subject filter
        let chosenModuleId: string | null =
          lessonTasks.find(
            (t) => t.date === targetDate && !t.done && matchesSubjectFilter(t) && isTaskUnlocked(t)
          )?.moduleId || null

        // Priority 2: Requested day / Today's unlocked lesson even if completed (for review)
        if (!chosenModuleId) {
          chosenModuleId =
            lessonTasks.find(
              (t) => t.date === targetDate && matchesSubjectFilter(t) && isTaskUnlocked(t)
            )?.moduleId || null
        }

        // Priority 3: In-progress module matching stream and allowed today
        if (!chosenModuleId) {
          const inProgRec = (allProgress || []).find(
            (p: any) => p.status === 'in_progress' && !p.completed_at && p.syllabus_module_id
          )
          const inProgMod = inProgRec
            ? allMods.find((m: any) => m.id === inProgRec.syllabus_module_id)
            : null
          if (inProgMod) {
            const acc = evaluateModuleClassAccess({
              module: inProgMod,
              curriculum: currById.get(inProgMod.curriculum_id),
              entitlement,
              crashCandidates: candidates,
              studentClassLevel: effectiveClass,
              studentStream: effectiveStream,
              todayIso,
              mainLaunchedOverride: mainLaunched,
            })
            if (acc.allowed) chosenModuleId = inProgMod.id
          }
        }

        // Priority 4: Any unlocked uncompleted lesson task (e.g. earlier missed day or Free Day 1)
        if (!chosenModuleId) {
          chosenModuleId =
            lessonTasks.find((t) => !t.done && matchesSubjectFilter(t) && isTaskUnlocked(t))
              ?.moduleId ||
            lessonTasks.find((t) => !t.done && isTaskUnlocked(t))?.moduleId ||
            lessonTasks.find((t) => isTaskUnlocked(t))?.moduleId ||
            null
        }

        // Priority 5: Enrolled or stream curriculum fallback validated locally without request loops
        if (!chosenModuleId) {
          const enrolledSet = new Set((enrollments || []).map((e: any) => e.curriculum_id))
          const sortedMods = [...allMods].sort((a: any, b: any) => {
            const ea = enrolledSet.has(a.curriculum_id) ? 0 : 1
            const eb = enrolledSet.has(b.curriculum_id) ? 0 : 1
            if (ea !== eb) return ea - eb
            return (a.order_index ?? 0) - (b.order_index ?? 0)
          })
          for (const m of sortedMods) {
            if (completedSet.has(m.id)) continue
            const acc = evaluateModuleClassAccess({
              module: m,
              curriculum: currById.get(m.curriculum_id),
              entitlement,
              crashCandidates: candidates,
              studentClassLevel: effectiveClass,
              studentStream: effectiveStream,
              todayIso,
              mainLaunchedOverride: mainLaunched,
            })
            if (acc.allowed) {
              chosenModuleId = m.id
              break
            }
          }
        }

        if (chosenModuleId) {
          const checkRes = await fetch(
            `/api/class/access?moduleId=${encodeURIComponent(chosenModuleId)}`
          )
          const checkJson = checkRes.ok ? await checkRes.json().catch(() => null) : null
          if (checkJson?.allowed !== false) {
            router.replace(`/dashboard/${userId}/class/${chosenModuleId}${querySuffix}`)
            return
          }
          setBlockState({
            reason: checkJson?.reason || 'blocked',
            message:
              checkJson?.message ||
              'Today’s class is currently locked. Check your Crash Course schedule.',
          })
          return
        }

        setBlockState({
          reason: 'crash_upgrade_required',
          message: entitlement.hasCrashCourse
            ? 'No unlocked Crash Course sessions found for today yet. View your 45-day schedule.'
            : 'Day 1 is free for everyone. Upgrade to the Crash Course pass to unlock upcoming classes.',
        })
      } catch (err) {
        console.error('Error routing to module class:', err)
        router.replace(`/dashboard/${userId}`)
      }
    }

    if (userId) {
      routeToActiveModule()
    }
  }, [userId, router])

  if (blockState) {
    return (
      <div className="min-h-[100dvh] flex flex-col items-center justify-center bg-[#FAF8F4] px-6 text-center text-ink-primary">
        <div className="max-w-md rounded-2xl border border-border-subtle bg-surface p-8 shadow-xs space-y-4">
          <h1 className="font-editorial text-2xl text-ink-primary">
            {blockState.reason === 'crash_upgrade_required'
              ? 'Crash Course pass required'
              : 'Class unavailable right now'}
          </h1>
          <p className="text-sm leading-relaxed text-ink-secondary">{blockState.message}</p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <Link
              href={`/dashboard/${userId}/schedule`}
              className="inline-flex min-h-10 items-center justify-center rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-accent-hover"
            >
              Open schedule
            </Link>
            {blockState.reason === 'crash_upgrade_required' && (
              <Link
                href="/pricing#crash-course"
                className="inline-flex min-h-10 items-center justify-center rounded-lg border border-border-subtle bg-surface px-4 py-2 text-sm font-semibold text-ink-primary hover:bg-canvas-soft"
              >
                Buy Crash Course
              </Link>
            )}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-[100dvh] flex flex-col items-center justify-center bg-[#FAF8F4] text-ink-primary">
      <div className="w-9 h-9 border-2 border-primary border-t-transparent rounded-full animate-spin mb-4" />
      <p className="font-editorial text-xl text-ink-primary">Opening your lesson...</p>
    </div>
  )
}

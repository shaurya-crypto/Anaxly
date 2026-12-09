'use client'

import React, { useEffect } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { createClient } from '@/utils/supabase/client'
import {
  getCachedUserProfile,
  getCachedUserProgressList,
  getCachedUserEnrollments,
  getCachedCurriculums,
  getCachedCurriculumModules,
} from '@/lib/cache/dataCache'
import { isMainCourseLaunched, getCurriculumCourseMode } from '@/lib/programAccess'

export const dynamic = 'force-dynamic'

export default function ClassRedirectPage() {
  const router = useRouter()
  const params = useParams()
  const userId = params.id as string

  useEffect(() => {
    const supabase = createClient()
    const querySuffix = typeof window !== 'undefined' ? window.location.search : ''

    async function routeToActiveModule() {
      try {
        // Parallel cached reads for profile, slim progress, and enrollments
        const [profile, allProgress, enrollments] = await Promise.all([
          getCachedUserProfile(supabase, userId),
          getCachedUserProgressList(supabase, userId, { excludeVisualProgress: true }),
          getCachedUserEnrollments(supabase, userId),
        ])

        const completedList = (allProgress || []).filter(
          (p: any) => p.status === 'completed' || Boolean(p.completed_at)
        )

        const mainLaunched = isMainCourseLaunched()

        const currs = await getCachedCurriculums(supabase, {
          classLevel: profile?.class_level,
          isPublished: true,
        })
        const allowedCurrs = mainLaunched
          ? currs
          : currs.filter((c: any) => getCurriculumCourseMode(c) === 'crash_course')
        const allowedCurrIds = new Set(allowedCurrs.map((c: any) => c.id))

        const inProgRec = (allProgress || []).find(
          (p: any) => p.status === 'in_progress' && !p.completed_at && p.syllabus_module_id
        )
        if (inProgRec?.syllabus_module_id) {
          const checkRes = await fetch(`/api/class/access?moduleId=${encodeURIComponent(inProgRec.syllabus_module_id)}`)
          const checkJson = checkRes.ok ? await checkRes.json().catch(() => null) : null
          if (checkJson?.allowed) {
            router.replace(`/dashboard/${userId}/class/${inProgRec.syllabus_module_id}${querySuffix}`)
            return
          }
        }

        const completedSet = new Set(completedList.map((p: any) => p.syllabus_module_id))
        const enrolledCurriculumIds = (enrollments || [])
          .map((e: any) => e.curriculum_id)
          .filter((cid: string) => Boolean(cid) && (mainLaunched || allowedCurrIds.has(cid)))

        const targetCurrIds =
          enrolledCurriculumIds.length > 0
            ? enrolledCurriculumIds
            : allowedCurrs.map((c: any) => c.id).filter(Boolean)

        const candidateMods =
          targetCurrIds.length > 0
            ? await getCachedCurriculumModules(supabase, targetCurrIds)
            : []

        for (const m of candidateMods) {
          if (completedSet.has(m.id)) continue
          const checkRes = await fetch(`/api/class/access?moduleId=${encodeURIComponent(m.id)}`)
          const checkJson = checkRes.ok ? await checkRes.json().catch(() => null) : null
          if (checkJson?.allowed) {
            router.replace(`/dashboard/${userId}/class/${m.id}${querySuffix}`)
            return
          }
        }

        router.replace(`/dashboard/${userId}/schedule`)
      } catch (err) {
        console.error('Error routing to module class:', err)
        router.replace(`/dashboard/${userId}`)
      }
    }

    if (userId) {
      routeToActiveModule()
    }
  }, [userId, router])

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-[#0d1611] text-emerald-200">
      <div className="w-10 h-10 border-2 border-emerald-400 border-t-transparent rounded-full animate-spin mb-4" />
      <p className="font-serif text-lg text-emerald-100">Entering Spoken Classroom...</p>
      <p className="text-xs text-emerald-400/60 font-mono mt-1">Calibrating Green Chalkboard &amp; Neural Tutor</p>
    </div>
  )
}

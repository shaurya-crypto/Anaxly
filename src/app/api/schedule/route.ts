import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'
import { enforceApiRateLimit } from '@/lib/rateLimit'
import {
  getCachedActiveStudyPlan,
  studyPlanCacheStore,
} from '@/lib/cache/dataCache'
import {
  addDays,
  normalizeScheduleState,
  todayISO,
} from '@/lib/schedule/scheduleStore'

export const dynamic = 'force-dynamic'

/**
 * GET /api/schedule
 * Reads the student's active study plan + schedule from multi-tier server cache (`student_study_plans`).
 */
export async function GET(req: NextRequest) {
  try {
    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const limited = await enforceApiRateLimit({
      req,
      routeKey: 'schedule_get',
      userId: user.id,
      ipLimit: 90,
      userLimit: 60,
      windowSeconds: 60,
    })
    if (limited) return limited

    const plan = await getCachedActiveStudyPlan(supabase, user.id)
    return NextResponse.json(
      {
        success: true,
        schedule: plan?.plan_metadata?.schedule || null,
        targetExamDate: plan?.target_exam_date || null,
        dailyStudyMinutes: plan?.daily_study_minutes || null,
      },
      {
        status: 200,
        headers: {
          'Cache-Control': 'private, max-age=15, stale-while-revalidate=60',
        },
      }
    )
  } catch (err: any) {
    console.error('[API Schedule GET] Failed reading schedule:', err)
    return NextResponse.json({ error: err?.message || 'Failed reading schedule' }, { status: 500 })
  }
}

/**
 * POST /api/schedule
 * Persists `ScheduleState` into `public.student_study_plans.plan_metadata.schedule`
 * while keeping `target_exam_date` and `daily_study_minutes` (15..360) synchronized,
 * and writes through into `studyPlanCacheStore` for 0ms subsequent reads.
 */
export async function POST(req: NextRequest) {
  try {
    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const limited = await enforceApiRateLimit({
      req,
      routeKey: 'schedule_post',
      userId: user.id,
      ipLimit: 40,
      userLimit: 25,
      windowSeconds: 60,
    })
    if (limited) return limited

    let body: any = {}
    const contentType = req.headers.get('content-type') || ''
    if (contentType.includes('application/json')) {
      body = await req.json()
    } else {
      const raw = await req.text()
      body = raw ? JSON.parse(raw) : {}
    }

    const normalized = normalizeScheduleState(body?.schedule)
    if (!normalized) {
      return NextResponse.json({ error: 'Invalid schedule payload' }, { status: 400 })
    }

    const stamped = {
      ...normalized,
      updatedAt: normalized.updatedAt && Date.parse(normalized.updatedAt) > 0
        ? normalized.updatedAt
        : new Date().toISOString(),
    }

    const existingPlan = await getCachedActiveStudyPlan(supabase, user.id)
    const today = todayISO()
    const sortedFutureExams = [...stamped.exams]
      .filter((e) => e.date >= today)
      .sort((a, b) => a.date.localeCompare(b.date))
    const latestAnyExam = [...stamped.exams].sort((a, b) => b.date.localeCompare(a.date))[0]

    const targetExamDate =
      sortedFutureExams[0]?.date ||
      latestAnyExam?.date ||
      existingPlan?.target_exam_date ||
      addDays(today, 60)

    const rawDaily = Number(stamped.dailyMinutes || existingPlan?.daily_study_minutes || 60)
    // Respect `CONSTRAINT valid_daily_minutes CHECK (daily_study_minutes >= 15 AND daily_study_minutes <= 360)`
    const clampedDailyMinutes = Math.min(360, Math.max(15, Math.round(rawDaily)))

    const mergedMetadata = {
      ...(existingPlan?.plan_metadata && typeof existingPlan.plan_metadata === 'object'
        ? existingPlan.plan_metadata
        : {}),
      schedule: stamped,
    }

    const nowIso = new Date().toISOString()
    let savedRow: any = null

    if (existingPlan?.id) {
      const { data, error } = await supabase
        .from('student_study_plans')
        .update({
          target_exam_date: targetExamDate,
          daily_study_minutes: clampedDailyMinutes,
          plan_metadata: mergedMetadata,
          updated_at: nowIso,
        })
        .eq('id', existingPlan.id)
        .eq('user_id', user.id)
        .select('*')
        .maybeSingle()

      if (error) {
        console.error('[API Schedule POST] Update error:', error.message)
        return NextResponse.json({ error: error.message }, { status: 500 })
      }
      savedRow = data
    } else {
      const { data, error } = await supabase
        .from('student_study_plans')
        .insert({
          user_id: user.id,
          target_exam_date: targetExamDate,
          daily_study_minutes: clampedDailyMinutes,
          target_curriculum_ids: [],
          plan_metadata: mergedMetadata,
          is_active: true,
        })
        .select('*')
        .maybeSingle()

      if (error) {
        console.error('[API Schedule POST] Insert error:', error.message)
        return NextResponse.json({ error: error.message }, { status: 500 })
      }
      savedRow = data
    }

    // Write-through cache update so the next SSR / API read hits memory in 0ms
    if (savedRow) {
      studyPlanCacheStore.set(`study_plan_${user.id}`, savedRow)
    } else {
      studyPlanCacheStore.delete(`study_plan_${user.id}`)
    }

    return NextResponse.json({
      success: true,
      schedule: stamped,
      targetExamDate,
      dailyStudyMinutes: clampedDailyMinutes,
    })
  } catch (err: any) {
    console.error('[API Schedule POST] Unhandled error:', err)
    return NextResponse.json({ error: err?.message || 'Failed saving schedule' }, { status: 500 })
  }
}

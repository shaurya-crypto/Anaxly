import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'
import { createAdminClient } from '@/utils/supabase/admin'
import { enforceApiRateLimit } from '@/lib/rateLimit'
import {
  getCachedUserProfile,
  getCachedUserEnrollments,
  invalidateUserWeeklyTestsCache,
  weeklyTestsCacheStore,
} from '@/lib/cache/dataCache'
import { getWaitlistEntitlementForEmail } from '@/lib/waitlistEntitlement'
import { inferStreamFromSubjects, isSeniorSecondaryClass } from '@/lib/streams'
import { hasUnlimitedCurriculumAccess, todayIST } from '@/lib/programAccess'
import {
  getScheduledWeeklyTestDays,
  getWeekChaptersForTestDay,
  normalizeCohortStream,
} from '@/lib/schedule/crashCourseSchedule'
import { ensureWeeklyTestPaper } from '@/lib/exam/weeklyTestGenerator'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const limited = await enforceApiRateLimit({
    req,
    routeKey: 'practice_weekly_tests_get',
    userId: user.id,
    ipLimit: 60,
    userLimit: 40,
    windowSeconds: 60,
  })
  if (limited) return limited

  const [profile, entitlement, enrollments] = await Promise.all([
    getCachedUserProfile(supabase, user.id),
    getWaitlistEntitlementForEmail(user.email),
    getCachedUserEnrollments(supabase, user.id),
  ])

  const classLevel =
    entitlement.lockedClassLevel || profile?.class_level || 'Class 9'
  const enrolledSubjects = (enrollments || [])
    .map((e: any) => {
      const c = Array.isArray(e?.curriculums) ? e.curriculums[0] : e?.curriculums
      return c?.category || ''
    })
    .filter(Boolean)
  const inferredStream = isSeniorSecondaryClass(classLevel)
    ? profile?.stream || inferStreamFromSubjects(enrolledSubjects) || 'pcm'
    : 'general'
  const cohortStream = normalizeCohortStream(classLevel, inferredStream)
  const today = todayIST()

  const scheduledDays = getScheduledWeeklyTestDays(classLevel, cohortStream, enrolledSubjects)
  const unlockAllDays = hasUnlimitedCurriculumAccess(entitlement, profile)
  const unlockedDays = unlockAllDays ? scheduledDays : scheduledDays.filter((d) => d.date <= today)
  const upcomingDay = unlockAllDays ? null : scheduledDays.find((d) => d.date > today) || null

  const ensureKey = req.nextUrl.searchParams.get('ensureKey')?.trim() || ''
  if (ensureKey) {
    const matchDay = unlockedDays.find((d) => {
      const info = getWeekChaptersForTestDay(classLevel, cohortStream, d.dayNumber, enrolledSubjects)
      return info?.examKey === ensureKey
    })
    if (matchDay) {
      await ensureWeeklyTestPaper({
        classLevel,
        stream: cohortStream,
        dayNumber: matchDay.dayNumber,
        enrolledSubjects,
      })
      invalidateUserWeeklyTestsCache(user.id)
    }
  }

  const buildResponsePayload = async () => {
    const unlockedInfos = unlockedDays
      .map((d) => getWeekChaptersForTestDay(classLevel, cohortStream, d.dayNumber, enrolledSubjects))
      .filter((x): x is NonNullable<typeof x> => Boolean(x))

    const admin = createAdminClient()
    const unlockedKeys = unlockedInfos.map((i) => i.examKey)

    const [testsRes, attemptsRes] = await Promise.all([
      unlockedKeys.length > 0
        ? admin
            .from('weekly_crash_tests')
            .select(
              'exam_key, class_level, stream, day_number, week_number, scheduled_date, title, subjects, chapters, total_questions, total_marks, duration_minutes, status, generated_at'
            )
            .in('exam_key', unlockedKeys)
        : Promise.resolve({ data: [] as any[] }),
      unlockedKeys.length > 0
        ? supabase
            .from('mock_exam_attempts')
            .select('exam_key, status, score_percent, earned_marks, submitted_at, remaining_seconds')
            .eq('user_id', user.id)
            .in('exam_key', unlockedKeys)
        : Promise.resolve({ data: [] as any[] }),
    ])

    const rowByKey = new Map<string, any>(
      (testsRes.data || []).map((r: any) => [String(r.exam_key), r])
    )
    const attemptByKey = new Map<string, any>(
      (attemptsRes.data || []).map((a: any) => [String(a.exam_key), a])
    )

    const tests = unlockedInfos
      .map((info) => {
        const dbRow = rowByKey.get(info.examKey)
        const attempt = attemptByKey.get(info.examKey)
        return {
          examKey: info.examKey,
          weekNumber: info.weekNumber,
          dayNumber: info.dayNumber,
          scheduledDate: info.scheduledDate,
          isFinalMock: info.isFinalMock,
          isSubjectMock: info.isSubjectMock,
          targetSubject: info.targetSubject,
          title:
            dbRow?.title ||
            (info.isSubjectMock
              ? `${info.targetSubject || info.subjects[0]} — 80-Mark Full Mock Exam`
              : `Sunday Weekly Test — Week ${info.weekNumber}`),
          subjects: dbRow?.subjects?.length ? dbRow.subjects : info.subjects,
          chapters: dbRow?.chapters?.length ? dbRow.chapters : info.chapters,
          totalQuestions: dbRow?.total_questions ?? (info.isSubjectMock ? 34 : 22),
          totalMarks: dbRow?.total_marks ?? (info.isSubjectMock ? 80 : 50),
          durationMinutes: dbRow?.duration_minutes ?? (info.isSubjectMock ? 180 : 60),
          ready: dbRow?.status === 'ready',
          status: dbRow?.status || 'pending',
          solved: attempt?.status === 'submitted',
          inProgress: attempt?.status === 'in_progress',
          scorePercent: typeof attempt?.score_percent === 'number' ? attempt.score_percent : null,
          earnedMarks: typeof attempt?.earned_marks === 'number' ? Number(attempt.earned_marks) : null,
          submittedAt: attempt?.submitted_at || null,
        }
      })
      .sort((a, b) => b.scheduledDate.localeCompare(a.scheduledDate))

    const upcomingInfo = upcomingDay
      ? getWeekChaptersForTestDay(classLevel, cohortStream, upcomingDay.dayNumber, enrolledSubjects)
      : null

    return {
      today,
      classLevel,
      stream: cohortStream,
      tests,
      upcomingTest: upcomingInfo
        ? {
            examKey: upcomingInfo.examKey,
            weekNumber: upcomingInfo.weekNumber,
            dayNumber: upcomingInfo.dayNumber,
            scheduledDate: upcomingInfo.scheduledDate,
            isFinalMock: upcomingInfo.isFinalMock,
            isSubjectMock: upcomingInfo.isSubjectMock,
            targetSubject: upcomingInfo.targetSubject,
            subjects: upcomingInfo.subjects,
            chapters: upcomingInfo.chapters,
            totalQuestions: upcomingInfo.isSubjectMock ? 38 : 22,
            durationMinutes: upcomingInfo.isSubjectMock ? 180 : 60,
          }
        : null,
    }
  }

  const cacheKey = `wtests_${user.id}_${today}`
  let payload: Awaited<ReturnType<typeof buildResponsePayload>>
  if (ensureKey) {
    payload = await buildResponsePayload()
    weeklyTestsCacheStore.set(cacheKey, payload)
  } else {
    payload = await weeklyTestsCacheStore.getOrSet(cacheKey, buildResponsePayload)
  }

  return NextResponse.json(payload, { headers: { 'Cache-Control': 'no-store' } })
}

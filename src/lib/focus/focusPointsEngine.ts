import 'server-only'

import { createAdminClient } from '@/utils/supabase/admin'
import { invalidateUserProfileCache } from '@/lib/cache/dataCache'
import { getCrashCourseDayByDate } from '@/lib/schedule/crashCourseSchedule'
import { inferStreamFromSubjects, isSeniorSecondaryClass } from '@/lib/streams'
import {
  applyFocusConsistencyMultiplier,
  computeSessionFocusEvaluation,
  computeUpdatedRollingRating,
  getISTBoundsUtc,
  scoreFromTutorRating,
  toISTDateString,
  type FocusEventCategory,
  type SessionFocusEvaluation,
} from './focusScoring'

export * from './focusScoring'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export interface RecordFocusEventInput {
  userId: string
  delta: number
  category: FocusEventCategory
  reasonCode: string
  title: string
  moduleId?: string | null
  metadata?: Record<string, any>
  idempotencyKey: string
  istDate?: string
}

export async function recordFocusEvent(input: RecordFocusEventInput): Promise<{
  applied: boolean
  delta: number
  focusPoints: number
  weeklyFocusPoints: number
}> {
  const admin = createAdminClient()
  const istDate = input.istDate || toISTDateString()

  const { data: prof } = await admin
    .from('profiles')
    .select('focus_points, weekly_focus_points, avg_tutor_rating')
    .eq('id', input.userId)
    .maybeSingle()

  const currentFp = Number(prof?.focus_points ?? 100)
  const currentWeekly = Number(prof?.weekly_focus_points ?? 0)
  const effectiveDelta =
    input.category === 'study'
      ? applyFocusConsistencyMultiplier(input.delta, prof?.avg_tutor_rating)
      : Math.round(input.delta)

  const { data: insertedRows, error: insertErr } = await admin
    .from('focus_point_events')
    .upsert(
      {
        user_id: input.userId,
        ist_date: istDate,
        delta: effectiveDelta,
        category: input.category,
        reason_code: input.reasonCode,
        title: input.title.slice(0, 180),
        module_id: input.moduleId && UUID_RE.test(input.moduleId) ? input.moduleId : null,
        metadata: input.metadata || {},
        idempotency_key: input.idempotencyKey,
      },
      { onConflict: 'idempotency_key', ignoreDuplicates: true }
    )
    .select('id')

  if (insertErr) {
    console.warn('[FocusEngine] Failed recording focus event:', insertErr.message)
    return {
      applied: false,
      delta: 0,
      focusPoints: currentFp,
      weeklyFocusPoints: currentWeekly,
    }
  }

  if (!Array.isArray(insertedRows) || insertedRows.length === 0) {
    return {
      applied: false,
      delta: 0,
      focusPoints: currentFp,
      weeklyFocusPoints: currentWeekly,
    }
  }

  const nextFp = Math.max(0, currentFp + effectiveDelta)
  const nextWeekly = Math.max(0, currentWeekly + effectiveDelta)

  await admin
    .from('profiles')
    .update({
      focus_points: nextFp,
      weekly_focus_points: nextWeekly,
      updated_at: new Date().toISOString(),
    })
    .eq('id', input.userId)

  invalidateUserProfileCache(input.userId)
  return {
    applied: true,
    delta: effectiveDelta,
    focusPoints: nextFp,
    weeklyFocusPoints: nextWeekly,
  }
}

export async function recordTutorSessionRemark(input: {
  userId: string
  moduleId?: string | null
  moduleTitle?: string
  tutorRating: number
  tutorRemark: string
  strengths?: string[]
  improvements?: string[]
  activeSeconds?: number
  conductFlags?: number
  tokensUsed?: number
  completedInSession?: boolean
  completedConceptsCount?: number
  totalConcepts?: number
  conceptsStudied?: string[]
  conceptsLeft?: string[]
  studentTurnCount?: number
  sessionIdKey: string
}): Promise<{
  rating: number
  avgRating: number
  focusDelta: number
  focusPoints: number
  studyMinutesDelta: number
  awardBonusToken: boolean
  evalResult: SessionFocusEvaluation
}> {
  const admin = createAdminClient()
  const istDate = toISTDateString()
  const rating = Math.min(10, Math.max(1, Math.round(input.tutorRating)))
  const cleanRemark = String(input.tutorRemark || '').trim().slice(0, 600)
  const validModuleId =
    input.moduleId && UUID_RE.test(input.moduleId) ? input.moduleId : null
  const strengths = (input.strengths || []).map((s) => String(s).trim()).filter(Boolean).slice(0, 4)
  const improvements = (input.improvements || []).map((s) => String(s).trim()).filter(Boolean).slice(0, 4)
  const activeSeconds = Math.max(0, Math.round(input.activeSeconds || 0))
  const conductFlags = Math.max(0, Math.round(input.conductFlags || 0))
  const conceptsStudied = (input.conceptsStudied || []).map((s) => String(s).trim()).filter(Boolean).slice(0, 12)
  const conceptsLeft = (input.conceptsLeft || []).map((s) => String(s).trim()).filter(Boolean).slice(0, 12)

  const evalResult = computeSessionFocusEvaluation({
    tutorRating: rating,
    activeSeconds,
    completedInSession: input.completedInSession,
    completedConceptsCount: input.completedConceptsCount,
    totalConcepts: input.totalConcepts,
    conceptsStudied,
    conceptsLeft,
    studentTurnCount: input.studentTurnCount,
    conductFlags,
  })

  const sessionMeta = {
    durationMinutes: evalResult.durationMinutes,
    activeSeconds,
    conceptsCompleted: evalResult.conceptsCompleted,
    totalConcepts: evalResult.totalConcepts,
    completionPercent: evalResult.completionPercent,
    conceptsStudied,
    conceptsLeft,
    studentTurnCount: Math.max(0, Math.round(input.studentTurnCount || 0)),
    completedInSession: Boolean(input.completedInSession),
    performanceTier: evalResult.performanceTier,
    reasonSummary: evalResult.reasonSummary,
  }

  // Save in study_session_logs (reuse existing table, zero duplication)
  await admin.from('study_session_logs').insert({
    user_id: input.userId,
    syllabus_module_id: validModuleId,
    scheduled_date: istDate,
    status: input.completedInSession ? 'completed' : 'partial',
    duration_minutes: evalResult.durationMinutes,
    completed_at: new Date().toISOString(),
    notes: cleanRemark || input.moduleTitle || 'Live session',
    tutor_rating: rating,
    tutor_remark: cleanRemark,
    strengths,
    improvements,
    conduct_flags: conductFlags,
    active_seconds: activeSeconds,
    tokens_used: Math.max(0, Math.round(input.tokensUsed || 0)),
    metadata: sessionMeta,
  })

  // Sync latest remark & rating onto user_progress when moduleId is a syllabus_modules UUID
  if (validModuleId) {
    await admin
      .from('user_progress')
      .update({
        ai_feedback_summary: cleanRemark,
        tutor_rating: rating,
        ...(improvements.length > 0 ? { struggle_areas: improvements } : {}),
      })
      .eq('user_id', input.userId)
      .eq('syllabus_module_id', validModuleId)
  }

  // Update rolling Tutor Rating average on profiles
  const { data: prof } = await admin
    .from('profiles')
    .select('avg_tutor_rating, tutor_ratings_count, focus_points')
    .eq('id', input.userId)
    .maybeSingle()

  const cumulative = computeUpdatedRollingRating(
    prof?.avg_tutor_rating != null ? Number(prof.avg_tutor_rating) : null,
    prof?.tutor_ratings_count ?? 0,
    rating
  )
  // 7-day rolling average (includes the session just inserted); falls back to cumulative when sparse.
  const { data: weekLogs } = await admin
    .from('study_session_logs')
    .select('tutor_rating')
    .eq('user_id', input.userId)
    .not('tutor_rating', 'is', null)
    .gte('completed_at', new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString())
  const weekRatings = (weekLogs || []).map((l: any) => Number(l.tutor_rating)).filter((n) => n > 0)
  const nextAvg = {
    count: cumulative.count,
    avg:
      weekRatings.length > 0
        ? Number((weekRatings.reduce((a, b) => a + b, 0) / weekRatings.length).toFixed(1))
        : cumulative.avg,
  }

  await admin
    .from('profiles')
    .update({
      avg_tutor_rating: nextAvg.avg,
      tutor_ratings_count: nextAvg.count,
      updated_at: new Date().toISOString(),
    })
    .eq('id', input.userId)

  const res = await recordFocusEvent({
    userId: input.userId,
    delta: evalResult.tutorDelta,
    category: 'tutor_remark',
    reasonCode: 'tutor_session_remark',
    title: `${input.moduleTitle ? `${input.moduleTitle}: ` : ''}Tutor rating ${rating}/10 (${evalResult.label})`,
    moduleId: validModuleId,
    metadata: {
      rating,
      remark: cleanRemark,
      strengths,
      improvements,
      rollingAvg: nextAvg.avg,
      ...sessionMeta,
    },
    idempotencyKey: `tutor_remark:${input.userId}:${input.sessionIdKey}`,
    istDate,
  })

  return {
    rating,
    avgRating: nextAvg.avg,
    focusDelta: res.delta,
    focusPoints: res.focusPoints,
    studyMinutesDelta: evalResult.studyMinutesDelta,
    awardBonusToken: evalResult.awardBonusToken,
    evalResult,
  }
}

export async function checkAndRecordTokenWaste(userId: string): Promise<{
  flagged: boolean
  focusPoints?: number
}> {
  const admin = createAdminClient()
  const istDate = toISTDateString()
  const fiveMinAgo = new Date(Date.now() - 5 * 60 * 1000).toISOString()

  const { data: recentTx } = await admin
    .from('waitlist_token_transactions')
    .select('id, amount, metadata, created_at')
    .eq('user_id', userId)
    .lt('amount', 0)
    .gte('created_at', fiveMinAgo)

  const rapidToolGens = (recentTx || []).filter(
    (tx: any) => tx?.metadata?.reason === 'tool_generate'
  )

  if (rapidToolGens.length < 3) {
    return { flagged: false }
  }

  // Check if student actually opened exam attempts / kept active artifacts today
  const { startIso } = getISTBoundsUtc(istDate)
  const { count: submittedAttempts } = await admin
    .from('mock_exam_attempts')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .gte('updated_at', startIso)

  if ((submittedAttempts || 0) >= 2) {
    return { flagged: false }
  }

  const res = await recordFocusEvent({
    userId,
    delta: -10,
    category: 'token_hygiene',
    reasonCode: 'rapid_unopened_tool_spam',
    title: 'Rapid repeated tool generation without studying (-10 FP)',
    metadata: { recentGenerationsIn5m: rapidToolGens.length },
    idempotencyKey: `token_waste:${userId}:${istDate}`,
    istDate,
  })

  return { flagged: res.applied, focusPoints: res.focusPoints }
}

export async function evaluateMissedScheduledSessionsForDate(
  userId: string,
  classLevel: string,
  istDate: string = toISTDateString(),
  stream?: string | null
): Promise<{ missedSubjects: string[]; penaltyApplied: number }> {
  if (istDate > toISTDateString()) {
    return { missedSubjects: [], penaltyApplied: 0 }
  }

  const admin = createAdminClient()
  let resolvedStream = stream ?? null
  if (!resolvedStream && isSeniorSecondaryClass(classLevel)) {
    const { data: prof } = await admin
      .from('profiles')
      .select('stream, strong_subjects')
      .eq('id', userId)
      .maybeSingle()
    resolvedStream = prof?.stream || inferStreamFromSubjects(prof?.strong_subjects)
  }

  const daySpec = getCrashCourseDayByDate(istDate, classLevel, resolvedStream)
  if (!daySpec || daySpec.type !== 'class' || !daySpec.sessions?.length) {
    return { missedSubjects: [], penaltyApplied: 0 }
  }

  const { startIso, endIso } = getISTBoundsUtc(istDate)

  const [{ data: logsToday }, { data: progressToday }] = await Promise.all([
    admin
      .from('study_session_logs')
      .select('id, notes, syllabus_module_id, scheduled_date')
      .eq('user_id', userId)
      .neq('status', 'skipped')
      .eq('scheduled_date', istDate),
    admin
      .from('user_progress')
      .select('syllabus_module_id, status, completed_at, started_at')
      .eq('user_id', userId)
      .or(`and(completed_at.gte.${startIso},completed_at.lte.${endIso}),and(started_at.gte.${startIso},started_at.lte.${endIso})`),
  ])

  const hadAnyStudyToday = (logsToday?.length || 0) > 0 || (progressToday?.length || 0) > 0

  // Resolve module titles when progress rows exist to match per-subject sessions
  const progModIds = (progressToday || []).map((p: any) => p.syllabus_module_id).filter(Boolean)
  let touchedSubjectTitles = (logsToday || []).map((l: any) => String(l.notes || '').toLowerCase())
  if (progModIds.length > 0) {
    const { data: mods } = await admin
      .from('syllabus_modules')
      .select('id, title, curriculums(category, title)')
      .in('id', progModIds)
    touchedSubjectTitles.push(
      ...(mods || []).map((m: any) => {
        const c = Array.isArray(m.curriculums) ? m.curriculums[0] : m.curriculums
        return `${c?.category || ''} ${c?.title || ''} ${m.title || ''}`.toLowerCase()
      })
    )
  }

  const missedSubjects: string[] = []
  let penaltyApplied = 0

  for (const s of daySpec.sessions) {
    const subjLower = s.subject.toLowerCase()
    const keyToken = subjLower.includes('math') ? 'math' : subjLower.includes('sci') ? 'sci' : subjLower.slice(0, 4)
    const matched = touchedSubjectTitles.some((t) => t.includes(keyToken))
    if (!matched && !hadAnyStudyToday) {
      // Clear miss: no sessions touched on a scheduled weekday
      missedSubjects.push(`${s.subject} — ${s.chapterLabel}`)
      const res = await recordFocusEvent({
        userId,
        delta: -15,
        category: 'schedule',
        reasonCode: 'missed_scheduled_lecture',
        title: `Missed scheduled class: ${s.subject} (${s.chapterLabel})`,
        metadata: { dayNumber: daySpec.dayNumber, subject: s.subject, chapterLabel: s.chapterLabel },
        idempotencyKey: `missed_session:${userId}:${istDate}:${s.subject.toLowerCase()}`,
        istDate,
      })
      penaltyApplied += Math.abs(res.delta)
    } else if (!matched && hadAnyStudyToday) {
      missedSubjects.push(`${s.subject} — ${s.chapterLabel}`)
      const res = await recordFocusEvent({
        userId,
        delta: -10,
        category: 'schedule',
        reasonCode: 'missed_scheduled_lecture',
        title: `Scheduled ${s.subject} session incomplete (${s.chapterLabel})`,
        metadata: { dayNumber: daySpec.dayNumber, subject: s.subject, chapterLabel: s.chapterLabel },
        idempotencyKey: `missed_session:${userId}:${istDate}:${s.subject.toLowerCase()}`,
        istDate,
      })
      penaltyApplied += Math.abs(res.delta)
    }
  }

  return { missedSubjects, penaltyApplied }
}

/**
 * Abandoned quiz/paper: an in-progress attempt that ran > 3 min and has been idle for 2+ hours
 * costs -5 FP once per attempt. Safe to call repeatedly (idempotent per attempt).
 */
export async function evaluateAbandonedAttempts(userId: string): Promise<number> {
  const admin = createAdminClient()
  const idleCutoff = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString()
  const { data: attempts } = await admin
    .from('mock_exam_attempts')
    .select('id, exam_title, exam_key, started_at, updated_at')
    .eq('user_id', userId)
    .eq('status', 'in_progress')
    .lt('updated_at', idleCutoff)
    .limit(10)

  let applied = 0
  for (const a of attempts || []) {
    const ranMs = new Date(a.updated_at).getTime() - new Date(a.started_at || a.updated_at).getTime()
    if (ranMs < 3 * 60 * 1000) continue
    const res = await recordFocusEvent({
      userId,
      delta: -5,
      category: 'practice',
      reasonCode: 'abandoned_attempt',
      title: `Left ${a.exam_title || 'a paper'} unfinished (-5 FP)`,
      metadata: { examKey: a.exam_key },
      idempotencyKey: `abandon:${userId}:${a.id}`,
      istDate: toISTDateString(new Date(a.updated_at)),
    })
    if (res.applied) applied++
  }
  return applied
}

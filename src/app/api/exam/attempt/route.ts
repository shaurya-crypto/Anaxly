import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'
import { createAdminClient } from '@/utils/supabase/admin'
import { notifyParentOfScore, type ExamProctoringTelemetry } from '@/lib/parent/parentNotifications'
import { recordFocusEvent, toISTDateString } from '@/lib/focus/focusPointsEngine'
import { enforceApiRateLimit } from '@/lib/rateLimit'
import {
  invalidateFocusCaches,
  invalidateUserToolArtifactsCache,
  invalidateUserWeeklyTestsCache,
} from '@/lib/cache/dataCache'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

function sanitizeExamKey(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '')
}

export async function GET(req: NextRequest) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const limitedGet = await enforceApiRateLimit({
    req,
    routeKey: 'exam_attempt_get',
    userId: user.id,
    ipLimit: 45,
    userLimit: 30,
    windowSeconds: 60,
  })
  if (limitedGet) return limitedGet

  const rawKey = req.nextUrl.searchParams.get('examKey')?.trim() || ''
  const examKey = sanitizeExamKey(rawKey)
  if (!examKey) {
    return NextResponse.json({ error: 'examKey is required' }, { status: 400 })
  }

  const { data: attempt, error } = await supabase
    .from('mock_exam_attempts')
    .select('*')
    .eq('user_id', user.id)
    .eq('exam_key', examKey)
    .maybeSingle()

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  return NextResponse.json({ attempt: attempt || null, paper: null })
}

export async function POST(req: NextRequest) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const limitedPost = await enforceApiRateLimit({
    req,
    routeKey: 'exam_attempt_post',
    userId: user.id,
    ipLimit: 45,
    userLimit: 25,
    windowSeconds: 60,
  })
  if (limitedPost) return limitedPost

  let body: any = {}
  const ct = req.headers.get('content-type') || ''
  if (ct.includes('application/json')) {
    body = await req.json().catch(() => ({}))
  } else {
    const raw = await req.text().catch(() => '')
    try {
      body = JSON.parse(raw)
    } catch {
      body = {}
    }
  }

  const examKey = sanitizeExamKey(String(body.examKey || ''))
  if (!examKey) {
    return NextResponse.json({ error: 'examKey is required' }, { status: 400 })
  }

  const status = body.status === 'submitted' ? 'submitted' : 'in_progress'
  const durationSeconds = Math.max(0, Number(body.durationSeconds ?? 10800) || 10800)
  const remainingSeconds = Math.max(0, Math.min(durationSeconds, Number(body.remainingSeconds ?? durationSeconds)))
  const now = new Date().toISOString()

  const answersObj = body.answers && typeof body.answers === 'object' ? { ...body.answers } : {}
  const rawProctor = body.proctoring && typeof body.proctoring === 'object' ? body.proctoring : null
  const proctoring: ExamProctoringTelemetry | null = rawProctor
    ? {
        tabSwitches: Math.max(0, Math.min(999, Number(rawProctor.tabSwitches ?? 0) || 0)),
        focusLosses: Math.max(0, Math.min(999, Number(rawProctor.focusLosses ?? 0) || 0)),
        fullscreenExits: Math.max(0, Math.min(999, Number(rawProctor.fullscreenExits ?? 0) || 0)),
        extensionDetections: Math.max(0, Math.min(999, Number(rawProctor.extensionDetections ?? 0) || 0)),
        clipboardAttempts: Math.max(0, Math.min(999, Number(rawProctor.clipboardAttempts ?? 0) || 0)),
        integrityScore: Math.max(0, Math.min(100, Number(rawProctor.integrityScore ?? 100))),
        events: Array.isArray(rawProctor.events)
          ? rawProctor.events.slice(-40).map((e: any) => ({
              type: String(e?.type || 'event').slice(0, 40),
              at: String(e?.at || now).slice(0, 40),
              detail: e?.detail ? String(e.detail).slice(0, 140) : undefined,
            }))
          : [],
      }
    : null
  if (proctoring) {
    answersObj.__proctoring_telemetry = proctoring
  }
  let scorePercent: number | null =
    typeof body.scorePercent === 'number' ? Math.round(body.scorePercent) : null
  let earnedMarks: number | null =
    typeof body.earnedMarks === 'number' ? Number(body.earnedMarks) : null

  if (status === 'submitted' && scorePercent === null) {
    let rawQuestions: any[] = Array.isArray(body.questions) ? body.questions : []
    if (rawQuestions.length === 0 && examKey.startsWith('paper-')) {
      try {
        const { data: art } = await supabase
          .from('user_tool_artifacts')
          .select('payload')
          .eq('user_id', user.id)
          .eq('id', examKey)
          .maybeSingle()
        const sections = Array.isArray((art?.payload as any)?.sections) ? (art!.payload as any).sections : []
        rawQuestions = sections.flatMap((sec: any) => (Array.isArray(sec?.questions) ? sec.questions : []))
      } catch {}
    } else if (rawQuestions.length === 0) {
      try {
        const admin = createAdminClient()
        const { data: weekly } = await admin
          .from('weekly_crash_tests')
          .select('paper_payload')
          .eq('exam_key', examKey)
          .maybeSingle()
        const sections = Array.isArray((weekly?.paper_payload as any)?.sections)
          ? (weekly!.paper_payload as any).sections
          : []
        rawQuestions = sections.flatMap((sec: any) => (Array.isArray(sec?.questions) ? sec.questions : []))
      } catch {}
    }
    if (rawQuestions.length > 0) {
      let totalObjective = 0
      let earned = 0
      let attemptedCount = 0
      const normOpt = (s: string) => s.toLowerCase().replace(/^[a-d][\)\.\:\s]+/i, '').replace(/\s+/g, ' ').trim()
      for (let i = 0; i < rawQuestions.length; i++) {
        const q = rawQuestions[i]
        const qKey = String(q.id || q.questionId || i)
        const given = String(answersObj[qKey] ?? answersObj[String(i)] ?? '').trim()
        if (given) attemptedCount++
        const marks = Math.max(1, Number(q.marks ?? 1) || 1)
        const expected = String(q.correctAnswer ?? q.correct_answer ?? q.answer ?? '').trim()
        if (Array.isArray(q.options) && q.options.length > 0 && expected) {
          totalObjective += marks
          const gNorm = normOpt(given)
          const eNorm = normOpt(expected)
          if (given && (gNorm === eNorm || (eNorm.length >= 2 && (gNorm.includes(eNorm) || eNorm.includes(gNorm))))) {
            earned += marks
          }
        } else if (expected) {
          totalObjective += marks
          if (given.length >= 12) earned += Math.round(marks * 0.7)
        }
      }
      if (totalObjective > 0) {
        earnedMarks = earned
        scorePercent = Math.round((earned / totalObjective) * 100)
      } else {
        scorePercent = Math.round((attemptedCount / rawQuestions.length) * 100)
      }
    }
  }

  const payload: Record<string, any> = {
    user_id: user.id,
    exam_key: examKey,
    exam_title: String(body.examTitle || examKey).slice(0, 240),
    subject: String(body.subject || 'All Subjects').slice(0, 80),
    class_level: String(body.classLevel || 'Class 9').slice(0, 40),
    mode: body.mode === 'practice' ? 'practice' : 'exam',
    duration_seconds: durationSeconds,
    remaining_seconds: remainingSeconds,
    answers: answersObj,
    marked_for_review: Array.isArray(body.markedForReview) ? body.markedForReview : [],
    current_question_index: Math.max(0, Number(body.currentQuestionIndex ?? 0) || 0),
    ...(scorePercent !== null ? { score_percent: scorePercent } : {}),
    ...(earnedMarks !== null ? { earned_marks: earnedMarks } : {}),
    ...(proctoring
      ? {
          proctoring_summary: proctoring,
          tab_switches: proctoring.tabSwitches,
          focus_losses: proctoring.focusLosses,
          fullscreen_exits: proctoring.fullscreenExits,
          extension_detections: proctoring.extensionDetections,
          clipboard_attempts: proctoring.clipboardAttempts,
        }
      : {}),
    status,
    submitted_at: status === 'submitted' ? now : null,
    updated_at: now,
  }

  let wasAlreadySubmitted = false
  if (status === 'submitted') {
    const { data: existingAttempt } = await supabase
      .from('mock_exam_attempts')
      .select('status')
      .eq('user_id', user.id)
      .eq('exam_key', examKey)
      .maybeSingle()
    wasAlreadySubmitted = existingAttempt?.status === 'submitted'
  }

  let { data, error } = await supabase
    .from('mock_exam_attempts')
    .upsert(payload, { onConflict: 'user_id,exam_key' })
    .select('*')
    .single()

  // Graceful fallback if proctoring columns are not yet present in Supabase schema cache
  if (error && (error.code === 'PGRST204' || /proctoring|tab_switches|fullscreen_exits/i.test(error.message || ''))) {
    const fallbackPayload = { ...payload }
    delete fallbackPayload.proctoring_summary
    delete fallbackPayload.tab_switches
    delete fallbackPayload.focus_losses
    delete fallbackPayload.fullscreen_exits
    delete fallbackPayload.extension_detections
    delete fallbackPayload.clipboard_attempts
    const retryRes = await supabase
      .from('mock_exam_attempts')
      .upsert(fallbackPayload, { onConflict: 'user_id,exam_key' })
      .select('*')
      .single()
    data = retryRes.data
    error = retryRes.error
  }

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  let focusAward: { delta: number; focusPoints: number } | null = null
  if (status === 'submitted') {
    invalidateUserToolArtifactsCache(user.id)
    invalidateUserWeeklyTestsCache(user.id)
    invalidateFocusCaches(user.id)
    const pct = scorePercent ?? 70
    const delta = pct >= 80 ? 15 : 8
    const istDate = toISTDateString()
    try {
      const fpRes = await recordFocusEvent({
        userId: user.id,
        delta,
        category: 'practice',
        reasonCode: payload.mode === 'exam' ? 'mock_exam_submitted' : 'practice_paper_submitted',
        title: `Submitted ${payload.exam_title} (${pct}%)`,
        metadata: { examKey, mode: payload.mode, scorePercent: pct, earnedMarks },
        idempotencyKey: `exam_submit:${user.id}:${examKey}:${istDate}`,
        istDate,
      })
      focusAward = { delta: fpRes.delta, focusPoints: fpRes.focusPoints }

      const admin = createAdminClient()
      const totalProctorFlags = proctoring
        ? proctoring.tabSwitches +
          proctoring.focusLosses +
          proctoring.fullscreenExits +
          proctoring.extensionDetections +
          proctoring.clipboardAttempts
        : 0

      if (payload.mode === 'exam' && totalProctorFlags >= 3 && !wasAlreadySubmitted) {
        const penalty = -Math.min(8, Math.max(3, Math.floor(totalProctorFlags / 2) + 2))
        await recordFocusEvent({
          userId: user.id,
          delta: penalty,
          category: 'conduct',
          reasonCode: 'exam_proctoring_flags',
          title: `Exam focus alert (${totalProctorFlags} proctoring flags on ${payload.exam_title})`,
          metadata: { examKey, totalProctorFlags, proctoring },
          idempotencyKey: `exam_conduct:${user.id}:${examKey}:${istDate}`,
          istDate,
        }).catch(() => {})
      }

      const { data: prof } = await admin
        .from('profiles')
        .select('full_name, parent_name, parent_email, parent_alert_mode, parent_low_score_threshold')
        .eq('id', user.id)
        .maybeSingle()

      if (prof?.parent_email && !wasAlreadySubmitted) {
        await notifyParentOfScore({
          userId: user.id,
          studentName: prof.full_name || 'Student',
          settings: {
            parent_name: prof.parent_name,
            parent_email: prof.parent_email,
            parent_alert_mode: prof.parent_alert_mode,
            parent_low_score_threshold: prof.parent_low_score_threshold,
          },
          moduleTitle: payload.exam_title,
          score: pct,
          isProctoredExam: payload.mode === 'exam',
          proctoring,
        })
      }
    } catch (fpErr) {
      console.warn('[ExamAttempt] Focus/Parent post-submit skipped:', fpErr)
    }
  }

  return NextResponse.json({
    success: true,
    attempt: data,
    scorePercent,
    earnedMarks,
    focusAward,
  })
}

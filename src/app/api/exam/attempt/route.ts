import { NextRequest, NextResponse } from 'next/server'
import fs from 'node:fs'
import path from 'node:path'
import { createClient } from '@/utils/supabase/server'
import { createAdminClient } from '@/utils/supabase/admin'
import { notifyParentOfScore } from '@/lib/parent/parentNotifications'
import { recordFocusEvent, toISTDateString } from '@/lib/focus/focusPointsEngine'

export const dynamic = 'force-dynamic'

function sanitizeExamKey(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '')
}

function loadPaperFromDisk(examKey: string): any | null {
  const safe = sanitizeExamKey(examKey)
  if (!safe) return null
  const filePath = path.join(process.cwd(), 'public', 'mock_papers', `${safe}.json`)
  if (!fs.existsSync(filePath)) return null
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'))
  } catch {
    return null
  }
}

export async function GET(req: NextRequest) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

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

  const paper = loadPaperFromDisk(examKey)
  return NextResponse.json({ attempt: attempt || null, paper })
}

export async function POST(req: NextRequest) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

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

  const answersObj = body.answers && typeof body.answers === 'object' ? body.answers : {}
  let scorePercent: number | null =
    typeof body.scorePercent === 'number' ? Math.round(body.scorePercent) : null
  let earnedMarks: number | null =
    typeof body.earnedMarks === 'number' ? Number(body.earnedMarks) : null

  if (status === 'submitted' && scorePercent === null) {
    const diskPaper = loadPaperFromDisk(examKey)
    const rawQuestions: any[] = Array.isArray(diskPaper?.questions)
      ? diskPaper.questions
      : Array.isArray(body.questions)
        ? body.questions
        : []
    if (rawQuestions.length > 0) {
      let totalObjective = 0
      let earned = 0
      let attemptedCount = 0
      for (let i = 0; i < rawQuestions.length; i++) {
        const q = rawQuestions[i]
        const qKey = String(q.id || q.questionId || i)
        const given = String(answersObj[qKey] ?? answersObj[String(i)] ?? '').trim()
        if (given) attemptedCount++
        const marks = Math.max(1, Number(q.marks ?? 1) || 1)
        const expected = String(q.correctAnswer ?? q.correct_answer ?? q.answer ?? '').trim()
        if (Array.isArray(q.options) && q.options.length > 0 && expected) {
          totalObjective += marks
          if (given && given.toLowerCase() === expected.toLowerCase()) {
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

  const { data, error } = await supabase
    .from('mock_exam_attempts')
    .upsert(payload, { onConflict: 'user_id,exam_key' })
    .select('*')
    .single()

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  let focusAward: { delta: number; focusPoints: number } | null = null
  if (status === 'submitted') {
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

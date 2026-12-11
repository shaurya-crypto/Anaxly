import { NextRequest, NextResponse } from 'next/server'
import fs from 'node:fs'
import path from 'node:path'
import { createClient } from '@/utils/supabase/server'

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

  const payload = {
    user_id: user.id,
    exam_key: examKey,
    exam_title: String(body.examTitle || examKey).slice(0, 240),
    subject: String(body.subject || 'All Subjects').slice(0, 80),
    class_level: String(body.classLevel || 'Class 9').slice(0, 40),
    mode: body.mode === 'practice' ? 'practice' : 'exam',
    duration_seconds: durationSeconds,
    remaining_seconds: remainingSeconds,
    answers: body.answers && typeof body.answers === 'object' ? body.answers : {},
    marked_for_review: Array.isArray(body.markedForReview) ? body.markedForReview : [],
    current_question_index: Math.max(0, Number(body.currentQuestionIndex ?? 0) || 0),
    status,
    submitted_at: status === 'submitted' ? now : null,
    updated_at: now,
  }

  const { data, error } = await supabase
    .from('mock_exam_attempts')
    .upsert(payload, { onConflict: 'user_id,exam_key' })
    .select('*')
    .single()

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  return NextResponse.json({ success: true, attempt: data })
}

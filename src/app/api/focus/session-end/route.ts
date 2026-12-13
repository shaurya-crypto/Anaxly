import { NextRequest, NextResponse } from 'next/server'
import { GoogleGenAI, Type } from '@google/genai'
import { createClient } from '@/utils/supabase/server'
import { createAdminClient } from '@/utils/supabase/admin'
import { resilientGenerateContent } from '@/lib/geminiResilientGenerate'
import {
  recordFocusEvent,
  recordTutorSessionRemark,
  toISTDateString,
} from '@/lib/focus/focusPointsEngine'

export const dynamic = 'force-dynamic'

const SESSION_REMARK_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    tutorRating: {
      type: Type.INTEGER,
      description: 'Integer 1 to 10 rating the student focus, responsiveness, and concept grasp during class.',
    },
    tutorRemark: {
      type: Type.STRING,
      description: '2 concise, warm, honest sentences addressed to the parent summarizing today’s progress.',
    },
    studentStrength: {
      type: Type.STRING,
      description: 'One concrete strength observed in this session.',
    },
    focusAreaToImprove: {
      type: Type.STRING,
      description: 'One specific area or habit for the student to sharpen next.',
    },
  },
  required: ['tutorRating', 'tutorRemark', 'studentStrength', 'focusAreaToImprove'],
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
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const sessionKey = String(body.sessionKey || `${toISTDateString()}:${body.moduleId || 'class'}`).slice(0, 120)
  const moduleId = typeof body.moduleId === 'string' ? body.moduleId : null
  const moduleTitle = String(body.moduleTitle || 'Live Classroom Session').slice(0, 160)
  const activeSeconds = Math.max(0, Math.round(Number(body.activeSeconds || 0)))
  const conductFlags = Math.max(0, Math.round(Number(body.conductFlags || 0)))
  const completedInSession = Boolean(body.completedInSession)
  const transcriptSnippet = Array.isArray(body.transcript)
    ? body.transcript
        .slice(-16)
        .map((m: any) => `${m?.sender === 'student' ? 'Student' : 'Tutor'}: ${String(m?.text || '').slice(0, 220)}`)
        .join('\n')
    : ''
  const boardSummary = String(body.boardSummary || '').slice(0, 1200)

  // Short, unfinished sessions (< 3 min) get no tutor remark. Quitting 3+ live sessions in < 60s costs -10 FP.
  if (!completedInSession && !body.tutorRemark && activeSeconds < 180) {
    const admin = createAdminClient()
    const istDate = toISTDateString()
    const uuidOk = moduleId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(moduleId)
    await admin.from('study_session_logs').insert({
      user_id: user.id,
      syllabus_module_id: uuidOk ? moduleId : null,
      scheduled_date: istDate,
      status: 'skipped',
      duration_minutes: 0,
      notes: moduleTitle,
      active_seconds: activeSeconds,
      conduct_flags: conductFlags,
    })
    let quitFocusPoints: number | undefined
    if (activeSeconds < 60) {
      const { count } = await admin
        .from('study_session_logs')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', user.id)
        .eq('scheduled_date', istDate)
        .eq('status', 'skipped')
        .lt('active_seconds', 60)
      if ((count || 0) >= 3) {
        const res = await recordFocusEvent({
          userId: user.id,
          delta: -10,
          category: 'token_hygiene',
          reasonCode: 'rapid_session_quits',
          title: 'Quit 3 live classes within a minute of starting (-10 FP)',
          metadata: { quitsToday: count },
          idempotencyKey: `rapid_quits:${user.id}:${istDate}`,
          istDate,
        })
        if (res.applied) quitFocusPoints = res.focusPoints
      }
    }
    return NextResponse.json({ ok: true, short: true, focusPoints: quitFocusPoints })
  }

  let tutorRating = typeof body.tutorRating === 'number' ? body.tutorRating : Number(body.tutorRating || 0)
  let tutorRemark = typeof body.tutorRemark === 'string' ? body.tutorRemark.trim() : ''
  let strengths = Array.isArray(body.strengths) ? body.strengths.filter(Boolean).map(String) : []
  let improvements = Array.isArray(body.improvements) ? body.improvements.filter(Boolean).map(String) : []

  // Generate grounded fallback remark only when the live tutor tool didn't supply one
  if ((!tutorRating || !tutorRemark) && (activeSeconds >= 30 || transcriptSnippet.length >= 20 || completedInSession)) {
    const apiKey = process.env.GEMINI_API_KEY
    if (apiKey) {
      try {
        const ai = new GoogleGenAI({ apiKey })
        const prompt = [
          `Module taught: ${moduleTitle}`,
          `Active class time: ${Math.round(activeSeconds / 60)} min (${activeSeconds}s)`,
          `Module completed: ${completedInSession ? 'Yes' : 'In progress'}`,
          `Conduct flags raised during session: ${conductFlags}`,
          transcriptSnippet ? `\nRecent classroom transcript:\n${transcriptSnippet}` : '',
          boardSummary ? `\nWhiteboard notes covered:\n${boardSummary}` : '',
          `\nWrite an honest 1-10 student engagement/comprehension rating and a parent-facing 2-sentence remark grounded strictly in the transcript/notes above.`,
        ]
          .filter(Boolean)
          .join('\n')

        const result = await resilientGenerateContent(ai, {
          contents: prompt,
          preferredModels: ['gemini-3.5-flash-lite', 'gemini-2.5-flash-lite', 'gemini-3.5-flash'],
          maxRounds: 1,
          timeoutMs: 12000,
          label: 'FocusSessionRemark',
          config: {
            responseMimeType: 'application/json',
            responseSchema: SESSION_REMARK_SCHEMA,
            temperature: 0.25,
            maxOutputTokens: 320,
            systemInstruction:
              'You are a CBSE/ICSE senior academic mentor writing a brief, honest end-of-class evaluation for a student and their parent. Score 8-10 only when transcript shows active dialogue or completed mastery; score 4-6 for very brief/passive sessions; lower if conductFlags > 0.',
          },
        })

        const parsed = JSON.parse(result.text || '{}')
        if (typeof parsed.tutorRating === 'number') {
          tutorRating = Math.min(10, Math.max(1, Math.round(parsed.tutorRating)))
        }
        if (typeof parsed.tutorRemark === 'string' && parsed.tutorRemark.trim()) {
          tutorRemark = parsed.tutorRemark.trim()
        }
        if (typeof parsed.studentStrength === 'string' && parsed.studentStrength.trim()) {
          strengths = [parsed.studentStrength.trim()]
        }
        if (typeof parsed.focusAreaToImprove === 'string' && parsed.focusAreaToImprove.trim()) {
          improvements = [parsed.focusAreaToImprove.trim()]
        }
      } catch (err) {
        console.warn('[FocusSessionEnd] Gemini remark fallback skipped:', err)
      }
    }
  }

  // Heuristic deterministic fallback if Gemini was unavailable or class ended cleanly
  if (!tutorRating || !tutorRemark) {
    if (conductFlags > 0) {
      tutorRating = Math.max(3, 6 - conductFlags * 2)
      tutorRemark = `Student attended ${moduleTitle} for ${Math.max(1, Math.round(activeSeconds / 60))} min with ${conductFlags} classroom conduct warning(s). Needs calmer focus and consistent step-by-step practice.`
    } else if (completedInSession) {
      tutorRating = 8
      tutorRemark = `Completed ${moduleTitle} smoothly and covered the key concepts on the chalkboard. Review the saved notes once before attempting the next practice set.`
    } else {
      tutorRating = activeSeconds >= 180 ? 7 : 6
      tutorRemark = `Practiced ${moduleTitle} for ${Math.max(1, Math.round(activeSeconds / 60))} min and paused mid-lesson. Resume the remaining chalkboard steps to lock in the concept.`
    }
  }

  // Record tutor remark + rolling rating + tutor_remark Focus Points
  const remarkRes = await recordTutorSessionRemark({
    userId: user.id,
    moduleId,
    moduleTitle,
    tutorRating,
    tutorRemark,
    strengths,
    improvements,
    activeSeconds,
    conductFlags,
    sessionIdKey: sessionKey,
  })

  // Award active interactive class time Focus Points (+1 per 5 min, capped at +15/day)
  const istDate = toISTDateString()
  let latestFocusPoints = remarkRes.focusPoints
  const minutesBlocks = Math.floor(activeSeconds / 300)
  if (minutesBlocks > 0) {
    const admin = createAdminClient()
    const { data: todayStudyEvents } = await admin
      .from('focus_point_events')
      .select('delta')
      .eq('user_id', user.id)
      .eq('ist_date', istDate)
      .eq('reason_code', 'active_class_minutes')

    const earnedToday = (todayStudyEvents || []).reduce((acc, r) => acc + Math.max(0, Number(r.delta || 0)), 0)
    const remainingCap = Math.max(0, 15 - earnedToday)
    const minuteDelta = Math.min(remainingCap, minutesBlocks)
    if (minuteDelta > 0) {
      const studyRes = await recordFocusEvent({
        userId: user.id,
        delta: minuteDelta,
        category: 'study',
        reasonCode: 'active_class_minutes',
        title: `Focused interactive study (${Math.round(activeSeconds / 60)} min on ${moduleTitle})`,
        moduleId,
        metadata: { activeSeconds, blocks: minuteDelta },
        idempotencyKey: `study_mins:${user.id}:${sessionKey}`,
        istDate,
      })
      latestFocusPoints = studyRes.focusPoints
    }
  }

  // Check rapid exit (< 45s without completing) combined with conduct flags or repeated skips
  if (!completedInSession && activeSeconds > 0 && activeSeconds < 45 && conductFlags > 0) {
    const abortRes = await recordFocusEvent({
      userId: user.id,
      delta: -5,
      category: 'token_hygiene',
      reasonCode: 'rapid_session_abandon',
      title: `Abrupt exit from ${moduleTitle} after ${activeSeconds}s`,
      moduleId,
      metadata: { activeSeconds },
      idempotencyKey: `rapid_abort:${user.id}:${sessionKey}`,
      istDate,
    })
    latestFocusPoints = abortRes.focusPoints
  }

  return NextResponse.json({
    ok: true,
    tutorRating: remarkRes.rating,
    avgTutorRating: remarkRes.avgRating,
    tutorRemark,
    strengths,
    improvements,
    focusDelta: remarkRes.focusDelta,
    focusPoints: latestFocusPoints,
  })
}

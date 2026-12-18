import { NextRequest, NextResponse } from 'next/server'
import { GoogleGenAI, Type } from '@google/genai'
import { createClient } from '@/utils/supabase/server'
import { createAdminClient } from '@/utils/supabase/admin'
import { resilientGenerateContent, resilientJsonParse } from '@/lib/geminiResilientGenerate'
import { enforceApiRateLimit } from '@/lib/rateLimit'
import {
  recordFocusEvent,
  recordTutorSessionRemark,
  toISTDateString,
} from '@/lib/focus/focusPointsEngine'
import { grantDailyStreakTokens } from '@/lib/tokens/serverTokenWallet'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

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

  const limited = await enforceApiRateLimit({
    req,
    routeKey: 'focus_session_end',
    userId: user.id,
    ipLimit: 30,
    userLimit: 15,
    windowSeconds: 60,
  })
  if (limited) return limited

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
  const totalConcepts = Math.max(1, Math.round(Number(body.totalConcepts || 1)))
  const completedConceptsCount = completedInSession
    ? totalConcepts
    : Math.min(totalConcepts, Math.max(0, Math.round(Number(body.completedConceptsCount || 0))))
  const conceptsStudied = Array.isArray(body.conceptsStudied)
    ? body.conceptsStudied.map((c: any) => String(c || '').trim()).filter(Boolean).slice(0, 12)
    : []
  const conceptsLeft = Array.isArray(body.conceptsLeft)
    ? body.conceptsLeft.map((c: any) => String(c || '').trim()).filter(Boolean).slice(0, 12)
    : []
  const studentTurnCount = Math.max(
    0,
    Math.round(
      typeof body.studentTurnCount === 'number'
        ? body.studentTurnCount
        : Array.isArray(body.transcript)
          ? body.transcript.filter((m: any) => m?.sender === 'student' && String(m?.text || '').trim().length > 0).length
          : 0
    )
  )
  const transcriptSnippet = Array.isArray(body.transcript)
    ? body.transcript
        .slice(-16)
        .map((m: any) => `${m?.sender === 'student' ? 'Student' : 'Tutor'}: ${String(m?.text || '').slice(0, 220)}`)
        .join('\n')
    : ''
  const boardSummary = String(body.boardSummary || '').slice(0, 1200)

  const hasRealEngagement =
    studentTurnCount >= 1 || transcriptSnippet.length >= 30 || completedConceptsCount >= 1

  // Short, unfinished sessions with zero real engagement: penalize early walkouts (>= 45s) & repeated < 60s quits.
  if (!completedInSession && !body.tutorRemark && (activeSeconds < 45 || (!hasRealEngagement && activeSeconds < 90))) {
    const admin = createAdminClient()
    const istDate = toISTDateString()
    const uuidOk = moduleId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(moduleId)
    const durationMinutes = Math.max(0, Math.round(activeSeconds / 60))
    const shortMeta = {
      durationMinutes: Math.max(1, durationMinutes),
      activeSeconds,
      conceptsCompleted: completedConceptsCount,
      totalConcepts,
      completionPercent: Math.round((completedConceptsCount / totalConcepts) * 100),
      conceptsStudied,
      conceptsLeft,
      studentTurnCount,
      completedInSession: false,
      performanceTier: 'early_exit',
    }
    await admin.from('study_session_logs').insert({
      user_id: user.id,
      syllabus_module_id: uuidOk ? moduleId : null,
      scheduled_date: istDate,
      status: 'skipped',
      duration_minutes: durationMinutes,
      notes: moduleTitle,
      active_seconds: activeSeconds,
      conduct_flags: conductFlags,
      metadata: shortMeta,
    })
    let quitFocusPoints: number | undefined
    if (activeSeconds >= 45 && completedConceptsCount === 0) {
      const walkoutRes = await recordFocusEvent({
        userId: user.id,
        delta: -4,
        category: 'study',
        reasonCode: 'early_class_walkout',
        title: `Left ${moduleTitle} early (${durationMinutes} min, 0/${totalConcepts} concepts done)`,
        moduleId,
        metadata: shortMeta,
        idempotencyKey: `early_walkout:${user.id}:${sessionKey}`,
        istDate,
      })
      quitFocusPoints = walkoutRes.focusPoints
    }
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
          metadata: { quitsToday: count, ...shortMeta },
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
          `Active class time: ${Math.max(1, Math.round(activeSeconds / 60))} min (${activeSeconds}s)`,
          `Concepts completed: ${completedConceptsCount} of ${totalConcepts} (${Math.round((completedConceptsCount / totalConcepts) * 100)}%)`,
          conceptsStudied.length > 0 ? `Concepts studied: ${conceptsStudied.join(', ')}` : 'Concepts studied: Introductory/none finished',
          conceptsLeft.length > 0 ? `Concepts remaining/left: ${conceptsLeft.join(', ')}` : 'Concepts remaining/left: None (all done)',
          `Student active spoken/text replies: ${studentTurnCount}`,
          `Module completed: ${completedInSession ? 'Yes' : 'No (paused/exited early)'}`,
          `Conduct flags raised during session: ${conductFlags}`,
          transcriptSnippet ? `\nRecent classroom transcript:\n${transcriptSnippet}` : '',
          boardSummary ? `\nWhiteboard notes covered:\n${boardSummary}` : '',
          `\nWrite an honest 1-10 student engagement/comprehension rating and a parent-facing 2-sentence remark grounded strictly in concepts done vs left, class duration, participation, and transcript above.`,
        ]
          .filter(Boolean)
          .join('\n')

        const result = await resilientGenerateContent(ai, {
          contents: prompt,
          preferredModels: ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash', 'gemini-flash-lite-latest'],
          maxRounds: 1,
          firstModelTimeoutMs: 50000,
          timeoutMs: 25000,
          label: 'FocusSessionRemark',
          config: {
            responseMimeType: 'application/json',
            responseSchema: SESSION_REMARK_SCHEMA,
            temperature: 0.25,
            maxOutputTokens: 1024,
            thinkingConfig: { thinkingLevel: 'MINIMAL' },
            systemInstruction:
              'You are a CBSE/ICSE senior academic mentor writing a brief, honest end-of-class evaluation for a student and their parent. Score 8-10 ONLY when concepts were completed with active student dialogue; score 4-6 when 0 concepts finished or the student remained passive; score lower if conductFlags > 0.',
          },
        })

        const parsed = resilientJsonParse<Record<string, any>>(result.text || '{}', 'FocusSessionRemark')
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
    const mins = Math.max(1, Math.round(activeSeconds / 60))
    if (conductFlags > 0) {
      tutorRating = Math.max(3, 6 - conductFlags * 2)
      tutorRemark = `Student attended ${moduleTitle} for ${mins} min with ${conductFlags} classroom conduct warning(s) (${completedConceptsCount}/${totalConcepts} concepts done). Needs calmer focus and consistent step-by-step practice.`
    } else if (completedInSession) {
      tutorRating = studentTurnCount >= 2 ? 9 : 8
      tutorRemark = `Completed all ${totalConcepts} concepts of ${moduleTitle} smoothly in ${mins} min and covered the key notes on the chalkboard. Review the saved notes before practicing.`
    } else if (completedConceptsCount === 0) {
      tutorRating = studentTurnCount >= 2 ? 5 : 4
      tutorRemark = `Attended ${moduleTitle} for ${mins} min without finishing a concept (${completedConceptsCount}/${totalConcepts} done). Actively answer checkpoints and finish the remaining topics next session.`
    } else {
      tutorRating = studentTurnCount >= 2 ? 7 : 6
      tutorRemark = `Covered ${completedConceptsCount} of ${totalConcepts} concepts in ${moduleTitle} over ${mins} min. Resume the remaining ${Math.max(0, totalConcepts - completedConceptsCount)} concept(s) soon.`
    }
  }

  // Record tutor remark + rolling rating + holistic multi-factor Focus Points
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
    completedInSession,
    completedConceptsCount,
    totalConcepts,
    conceptsStudied,
    conceptsLeft,
    studentTurnCount,
    sessionIdKey: sessionKey,
  })

  // Award active interactive class time Focus Points ONLY when student genuinely participated and progressed
  const istDate = toISTDateString()
  let latestFocusPoints = remarkRes.focusPoints
  let bonusTokenAwarded = false
  if (remarkRes.studyMinutesDelta > 0) {
    const admin = createAdminClient()
    const { data: todayStudyEvents } = await admin
      .from('focus_point_events')
      .select('delta')
      .eq('user_id', user.id)
      .eq('ist_date', istDate)
      .eq('reason_code', 'active_class_minutes')

    const earnedToday = (todayStudyEvents || []).reduce((acc, r) => acc + Math.max(0, Number(r.delta || 0)), 0)
    const remainingCap = Math.max(0, 15 - earnedToday)
    const minuteDelta = Math.min(remainingCap, remarkRes.studyMinutesDelta)
    if (minuteDelta > 0) {
      const studyRes = await recordFocusEvent({
        userId: user.id,
        delta: minuteDelta,
        category: 'study',
        reasonCode: 'active_class_minutes',
        title: `Focused interactive study (${Math.max(1, Math.round(activeSeconds / 60))} min on ${moduleTitle})`,
        moduleId,
        metadata: {
          activeSeconds,
          durationMinutes: remarkRes.evalResult.durationMinutes,
          blocks: minuteDelta,
          rating: remarkRes.rating,
          conceptsCompleted: completedConceptsCount,
          totalConcepts,
          conceptsStudied,
          conceptsLeft,
        },
        idempotencyKey: `study_mins:${user.id}:${sessionKey}`,
        istDate,
      })
      latestFocusPoints = studyRes.focusPoints
    }
  }

  // Reward +1 Study Token on exemplary full-module mastery (9-10/10, completed, zero conduct warnings)
  if (remarkRes.awardBonusToken) {
    const email = (user.email || '').trim().toLowerCase()
    const tokRes = await grantDailyStreakTokens({
      userId: user.id,
      email,
      tokens: 1,
      sourceKey: `exemplary_session:${user.id}:${istDate}`,
      metadata: {
        reason: 'exemplary_class_mastery',
        moduleTitle,
        rating: remarkRes.rating,
        conceptsCompleted: completedConceptsCount,
        totalConcepts,
      },
    }).catch(() => ({ granted: false }))
    bonusTokenAwarded = Boolean(tokRes?.granted)
  }

  // Check rapid exit (< 45s without completing) combined with conduct flags
  if (!completedInSession && activeSeconds > 0 && activeSeconds < 45 && conductFlags > 0) {
    const abortRes = await recordFocusEvent({
      userId: user.id,
      delta: -5,
      category: 'token_hygiene',
      reasonCode: 'rapid_session_abandon',
      title: `Abrupt exit from ${moduleTitle} after ${activeSeconds}s`,
      moduleId,
      metadata: {
        activeSeconds,
        conceptsCompleted: completedConceptsCount,
        totalConcepts,
        conceptsLeft,
      },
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
    bonusTokenAwarded,
  })
}

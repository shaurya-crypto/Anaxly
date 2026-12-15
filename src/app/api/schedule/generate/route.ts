import { NextRequest, NextResponse } from 'next/server'
import { GoogleGenAI } from '@google/genai'
import { createClient } from '@/utils/supabase/server'
import { enforceApiRateLimit } from '@/lib/rateLimit'
import { checkAndRecordPayloadAbuse } from '@/lib/abuseAndSessionLimits'
import { resilientGenerateContent, resilientJsonParse } from '@/lib/geminiResilientGenerate'
import { getCachedUserProfile } from '@/lib/cache/dataCache'
import {
  ExamEntry,
  GeneratorInput,
  KIND_META,
  ScheduleState,
  ScheduleTask,
  TaskKind,
  addDays,
  daysBetween,
  fromISODate,
  generateLocalPlan,
  sortTasks,
  todayISO,
  uid,
} from '@/lib/schedule/scheduleStore'

export const dynamic = 'force-dynamic'

const PLANNER_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.8-flash',
  'gemini-3.5-flash',
]

/**
 * POST /api/schedule/generate
 * Server-side Gemini AI study plan builder for Classes 9–12 (CBSE / ICSE / IB).
 * Strictly keeps GEMINI_API_KEY on the server and falls back cleanly to `generateLocalPlan`
 * if the upstream LLM times out or returns unparseable output.
 */
export async function POST(req: NextRequest) {
  let fallbackInput: GeneratorInput | null = null
  const today = todayISO()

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
      routeKey: 'schedule_generate',
      userId: user.id,
      ipLimit: 20,
      userLimit: 8,
      windowSeconds: 60,
      errorMessage: 'Too many plan requests. Please wait a moment and try again.',
    })
    if (limited) return limited

    const body = await req.json()
    const prompt = typeof body?.prompt === 'string' ? body.prompt.trim().slice(0, 800) : ''
    const abuseGuard = await checkAndRecordPayloadAbuse({
      userId: user.id,
      text: prompt,
      source: 'schedule-generate',
    })
    if (!abuseGuard.allowed) {
      return NextResponse.json(
        { error: abuseGuard.message, code: abuseGuard.reason },
        { status: abuseGuard.status }
      )
    }
    const dailyMinutes = Math.min(600, Math.max(15, Math.round(Number(body?.dailyMinutes) || 90)))
    const startTime =
      typeof body?.startTime === 'string' && /^\d{2}:\d{2}$/.test(body.startTime)
        ? body.startTime
        : '17:00'
    const offDays: number[] = Array.isArray(body?.offDays)
      ? Array.from(
          new Set(body.offDays.map(Number).filter((d: number) => Number.isInteger(d) && d >= 0 && d <= 6))
        )
      : []

    const exams: ExamEntry[] = Array.isArray(body?.exams)
      ? body.exams
          .filter((e: any) => e && typeof e.name === 'string' && e.name.trim() && typeof e.date === 'string' && e.date)
          .map((e: any) => ({
            id: typeof e.id === 'string' && e.id ? e.id : uid(),
            name: String(e.name).trim().slice(0, 80),
            date: String(e.date).slice(0, 10),
            ...(typeof e.subject === 'string' && e.subject.trim() ? { subject: e.subject.trim().slice(0, 60) } : {}),
          }))
          .sort((a: ExamEntry, b: ExamEntry) => a.date.localeCompare(b.date))
      : []

    const chapters: GeneratorInput['chapters'] = Array.isArray(body?.chapters)
      ? body.chapters
          .filter((c: any) => c && typeof c.title === 'string' && c.title.trim())
          .slice(0, 80)
          .map((c: any) => ({
            title: String(c.title).trim().slice(0, 120),
            subject: typeof c.subject === 'string' && c.subject.trim() ? c.subject.trim().slice(0, 80) : undefined,
            moduleId: typeof c.moduleId === 'string' && c.moduleId ? c.moduleId : null,
            weak: Boolean(c.weak),
          }))
      : []

    const clientToday =
      typeof body?.today === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.today) ? body.today : today

    fallbackInput = {
      prompt,
      exams,
      chapters,
      dailyMinutes,
      startTime,
      offDays,
    }

    const apiKey = process.env.GEMINI_API_KEY
    if (!apiKey || chapters.length === 0) {
      const localPlan = generateLocalPlan(fallbackInput, clientToday)
      return NextResponse.json({ success: true, schedule: localPlan, source: 'deterministic' })
    }

    const profile = await getCachedUserProfile(supabase, user.id)
    const classLevel = profile?.class_level || 'Class 10'
    const board = profile?.board || profile?.target_board || 'CBSE'
    const pacing = profile?.preferred_pacing || 'standard'

    const lastExamDate = exams[exams.length - 1]?.date || addDays(clientToday, 28)
    // Cap LLM generation window to 45 days so structured JSON stays crisp & fast; if exam is further out,
    // deterministic tail fills remaining revision/mock cadence seamlessly.
    const maxAiEnd = daysBetween(clientToday, lastExamDate) > 45 ? addDays(clientToday, 45) : lastExamDate

    const chapterCatalog = chapters.map((c, idx) => ({
      idx,
      moduleId: c.moduleId || null,
      title: c.title,
      subject: c.subject || '',
      weak: Boolean(c.weak),
    }))
    const validModuleIds = new Set(chapters.map((c) => c.moduleId).filter(Boolean) as string[])
    const chapterByIdx = new Map(chapterCatalog.map((c) => [c.idx, c]))

    const systemInstruction = `You are an expert academic study planner for school students in Classes 9 to 12 (${board} board, ${classLevel}, pacing: ${pacing}).
Never mention competitive entrance exams (JEE, NEET, CUET) or college courses.
Build a realistic, motivating day-by-day study schedule in strict JSON format.`

    const userPrompt = `Generate a day-by-day study schedule from ${clientToday} through ${maxAiEnd}.

STUDENT GOAL & PREFERENCES:
- Goal note: ${prompt || 'Finish all selected lessons with thorough practice and board-style revision before exams.'}
- Daily study budget: ${dailyMinutes} minutes/day, starting around ${startTime} (24-hour HH:MM)
- Off days (0=Sun, 1=Mon, ..., 6=Sat — DO NOT schedule tasks on these weekday numbers): ${JSON.stringify(offDays)}
- Upcoming exams: ${JSON.stringify(exams.map((e) => ({ name: e.name, date: e.date, subject: e.subject || '' })))}

CHAPTER / LESSON CATALOG (use exact idx when scheduling a lesson or chapter practice):
${JSON.stringify(chapterCatalog)}

SCHEDULING RULES:
1. Respect offDays strictly (zero tasks on off-day weekdays) and keep each day's total non-break minutes near ${dailyMinutes} min.
2. Cover every item in the catalog in logical order; give "weak": true items extra practice and spaced revision (1, 3, or 7 days later).
3. On the 2 days immediately before any exam date, schedule ONLY "revision", "flashcards", and "mock" tasks (no new lessons).
4. Space start times cleanly on each day starting at ${startTime} with 10-minute gaps between tasks.
5. Task "kind" MUST be one of: "lesson", "practice", "revision", "flashcards", "mock", "break".

Return ONLY valid JSON matching this exact schema:
{
  "tasks": [
    {
      "date": "YYYY-MM-DD",
      "start": "HH:MM",
      "durationMin": 35,
      "title": "Concise task title",
      "subject": "Subject or chapter name",
      "kind": "lesson",
      "chapterIdx": 0
    }
  ]
}`

    const ai = new GoogleGenAI({ apiKey })
    const { text, modelUsed } = await resilientGenerateContent(ai, {
      contents: userPrompt,
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        temperature: 0.3,
        maxOutputTokens: 8192,
        thinkingConfig: { thinkingBudget: 512 },
      },
      preferredModels: PLANNER_MODELS,
      maxRounds: 1,
      timeoutMs: 12000,
      label: 'ScheduleAI',
    })

    const parsed = resilientJsonParse<{ tasks?: any[] }>(text, 'ScheduleAI')
    const rawTasks = Array.isArray(parsed?.tasks) ? parsed.tasks : []

    const sanitizedTasks: ScheduleTask[] = rawTasks
      .filter((t: any) => t && typeof t.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(t.date) && typeof t.title === 'string' && t.title.trim())
      .filter((t: any) => {
        if (t.date < clientToday) return false
        const wd = fromISODate(t.date).getDay()
        return !offDays.includes(wd)
      })
      .map((t: any) => {
        const matchedChapter =
          typeof t.chapterIdx === 'number' && chapterByIdx.has(t.chapterIdx)
            ? chapterByIdx.get(t.chapterIdx)!
            : null
        const candidateModId =
          matchedChapter?.moduleId ||
          (typeof t.moduleId === 'string' && validModuleIds.has(t.moduleId) ? t.moduleId : null)
        const kind: TaskKind = t.kind in KIND_META ? t.kind : 'lesson'

        return {
          id: uid(),
          date: t.date,
          start: typeof t.start === 'string' && /^\d{2}:\d{2}$/.test(t.start) ? t.start : startTime,
          durationMin: Math.max(10, Math.min(180, Math.round(Number(t.durationMin) || 30))),
          title: String(t.title).trim().slice(0, 140),
          subject:
            (typeof t.subject === 'string' && t.subject.trim()
              ? t.subject.trim().slice(0, 80)
              : matchedChapter?.subject) || undefined,
          kind,
          moduleId: kind === 'lesson' || kind === 'practice' ? candidateModId : null,
          done: false,
        }
      })

    if (sanitizedTasks.length === 0) {
      const localPlan = generateLocalPlan(fallbackInput, clientToday)
      return NextResponse.json({ success: true, schedule: localPlan, source: 'deterministic-fallback' })
    }

    const schedule: ScheduleState = {
      tasks: sortTasks(sanitizedTasks),
      exams,
      offDays,
      dailyMinutes,
      startTime,
      updatedAt: new Date().toISOString(),
    }

    return NextResponse.json({
      success: true,
      schedule,
      source: 'gemini',
      modelUsed,
    })
  } catch (err: any) {
    console.warn('[API Schedule Generate] Falling back to deterministic planner:', err?.message || err)
    if (fallbackInput) {
      const localPlan = generateLocalPlan(fallbackInput, today)
      return NextResponse.json({
        success: true,
        schedule: localPlan,
        source: 'deterministic-fallback',
      })
    }
    return NextResponse.json({ error: err?.message || 'Failed generating study plan' }, { status: 500 })
  }
}

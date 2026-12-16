import 'server-only'

import { createPartFromUri, GoogleGenAI, Type } from '@google/genai'
import { createAdminClient } from '@/utils/supabase/admin'
import { resilientGenerateContent } from '@/lib/geminiResilientGenerate'
import { getOrCreateChapterPdfContext } from '@/lib/gemini/ncertPdfCache'
import {
  ALL_CRASH_COHORTS,
  CohortStreamKey,
  getCrashCourseDays,
  getWeekChaptersForTestDay,
  normalizeCohortStream,
  type WeekTestChapterSpec,
} from '@/lib/schedule/crashCourseSchedule'
import type { ExamPaperData, ExamPaperQuestion } from '@/app/dashboard/[id]/exam/[examKey]/ExamPaperClient'
import { buildCbseWeeklyExamFormatPrompt, type CbseFormatSpec } from '@/lib/exam/cbseWeeklyFormat'

export { buildCbseWeeklyExamFormatPrompt, type CbseFormatSpec }

export interface WeeklyCrashTestRecord {
  exam_key: string
  class_level: string
  stream: string
  day_number: number
  week_number: number
  scheduled_date: string
  title: string
  subjects: string[]
  chapters: WeekTestChapterSpec[]
  pdf_filenames: string[]
  total_questions: number
  total_marks: number
  duration_minutes: number
  paper_payload: ExamPaperData
  status: 'generating' | 'ready' | 'failed'
  generated_at: string
}

const WEEKLY_TEST_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    title: { type: Type.STRING },
    generalInstructions: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    sections: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING },
          title: { type: Type.STRING },
          instructions: { type: Type.STRING },
          questions: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                q_no: { type: Type.INTEGER },
                subject: { type: Type.STRING },
                chapter: { type: Type.STRING },
                type: {
                  type: Type.STRING,
                  enum: ['mcq', 'assertion_reason', 'vsa', 'sa', 'la', 'case_study'],
                },
                marks: { type: Type.INTEGER },
                prompt: { type: Type.STRING },
                options: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                answer: { type: Type.STRING },
                solution: { type: Type.STRING },
                markingScheme: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      step: { type: Type.STRING },
                      marks: { type: Type.NUMBER },
                    },
                    required: ['step', 'marks'],
                  },
                },
              },
              required: ['q_no', 'subject', 'chapter', 'type', 'marks', 'prompt', 'answer', 'solution'],
            },
          },
        },
        required: ['id', 'title', 'questions'],
      },
    },
  },
  required: ['title', 'generalInstructions', 'sections'],
}

function cleanUnicodeText(raw: string): string {
  if (!raw || typeof raw !== 'string') return ''
  return raw
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/\^2\b/g, '²')
    .replace(/\^3\b/g, '³')
    .replace(/\^-1\b/g, '⁻¹')
    .trim()
}

function normalizePaper(
  raw: any,
  meta: {
    classLevel: string
    subjects: string[]
    weekNumber: number
    isFinalMock: boolean
    spec: CbseFormatSpec
  }
): ExamPaperData {
  let num = 1
  let computedMarks = 0
  const sections = (Array.isArray(raw?.sections) ? raw.sections : []).map((sec: any, sIdx: number) => {
    const secId = cleanUnicodeText(String(sec?.id || String.fromCharCode(65 + sIdx)))
    const questions: ExamPaperQuestion[] = (Array.isArray(sec?.questions) ? sec.questions : []).map(
      (q: any, qIdx: number) => {
        const marks = Math.max(1, Math.min(6, Number(q?.marks) || 1))
        computedMarks += marks
        const opts = Array.isArray(q?.options)
          ? q.options.map((o: any) => cleanUnicodeText(String(o))).filter(Boolean)
          : undefined
        const chapterTag = cleanUnicodeText(String(q?.chapter || ''))
        const subjectTag = cleanUnicodeText(String(q?.subject || ''))
        const rawPrompt = cleanUnicodeText(String(q?.prompt || ''))
        const prefixedPrompt =
          subjectTag || chapterTag
            ? `[${[subjectTag, chapterTag].filter(Boolean).join(' · ')}] ${rawPrompt}`
            : rawPrompt

        return {
          id: `wk${meta.weekNumber}-s${secId}-q${q?.q_no || qIdx + 1}`,
          number: num++,
          section: secId,
          type: (q?.type || 'sa') as ExamPaperQuestion['type'],
          marks,
          prompt: prefixedPrompt,
          options: opts && opts.length >= 2 ? opts : undefined,
          answer: q?.answer ? cleanUnicodeText(String(q.answer)) : undefined,
          solution: q?.solution ? cleanUnicodeText(String(q.solution)) : undefined,
          markingScheme: Array.isArray(q?.markingScheme)
            ? q.markingScheme.map((m: any) => ({
                step: cleanUnicodeText(String(m?.step || '')),
                marks: Number(m?.marks || 0),
              }))
            : undefined,
        }
      }
    )

    return {
      id: secId,
      title: cleanUnicodeText(String(sec?.title || `Section ${secId}`)),
      instructions: sec?.instructions ? cleanUnicodeText(String(sec.instructions)) : undefined,
      questions,
    }
  })

  return {
    title: cleanUnicodeText(
      String(
        raw?.title ||
          `${meta.classLevel} Weekly Combined Test — Week ${meta.weekNumber}`
      )
    ),
    subject: meta.subjects.join(', ') || 'All Subjects',
    classLevel: meta.classLevel,
    totalMarks: computedMarks || meta.spec.totalMarks,
    durationMinutes: meta.spec.durationMinutes,
    generalInstructions: Array.isArray(raw?.generalInstructions) && raw.generalInstructions.length > 0
      ? raw.generalInstructions.map((s: any) => cleanUnicodeText(String(s)))
      : [
          `Covers all chapters taught in Week ${meta.weekNumber} (${meta.subjects.join(', ')}).`,
          'Follow official CBSE step-marking conventions and show SI units in every numerical.',
          'Responses and timer progress auto-save to your account.',
        ],
    sections,
  }
}

const inFlightWeeklyGen = new Map<string, Promise<WeeklyCrashTestRecord | null>>()

export async function ensureWeeklyTestPaper(params: {
  classLevel: string
  stream?: string | null
  dayNumber: number
}): Promise<WeeklyCrashTestRecord | null> {
  const cohortStream = normalizeCohortStream(params.classLevel, params.stream)
  const scheduleInfo = getWeekChaptersForTestDay(params.classLevel, cohortStream, params.dayNumber)
  if (!scheduleInfo) return null

  const admin = createAdminClient()
  const { data: existing } = await admin
    .from('weekly_crash_tests')
    .select('*')
    .eq('exam_key', scheduleInfo.examKey)
    .maybeSingle()

  if (existing?.status === 'ready' && Array.isArray(existing?.paper_payload?.sections) && existing.paper_payload.sections.length > 0) {
    return existing as WeeklyCrashTestRecord
  }

  const running = inFlightWeeklyGen.get(scheduleInfo.examKey)
  if (running) return running

  const task = (async (): Promise<WeeklyCrashTestRecord | null> => {
    try {
      const apiKey = process.env.GEMINI_API_KEY
      if (!apiKey) {
        console.error('[WeeklyTestGen] Missing GEMINI_API_KEY')
        return null
      }

      // Fallback if a final mock day immediately follows another Sunday without weekday classes
      let chaptersToCover = scheduleInfo.chapters
      if (chaptersToCover.length === 0) {
        const allClassDays = getCrashCourseDays(params.classLevel, cohortStream).filter((d) => d.type === 'class')
        const seen = new Set<string>()
        chaptersToCover = []
        for (const d of allClassDays) {
          for (const s of d.sessions) {
            const k = `${s.subject}::${s.chapterLabel}`
            if (seen.has(k)) continue
            seen.add(k)
            const m = s.chapterLabel.match(/ch\.?\s*(\d+)/i)
            chaptersToCover.push({
              subject: s.subject,
              chapterLabel: s.chapterLabel,
              chapterNumber: m ? parseInt(m[1], 10) : 1,
            })
          }
        }
      }

      const ai = new GoogleGenAI({ apiKey })

      // Gather NCERT chapter PDFs for every chapter taught during the week (bounded concurrency of 3)
      const pdfParts: any[] = []
      const pdfFilenames: string[] = []
      const chaptersForPdf = chaptersToCover.slice(0, 8)
      for (let i = 0; i < chaptersForPdf.length; i += 3) {
        const chunk = chaptersForPdf.slice(i, i + 3)
        const settled = await Promise.allSettled(
          chunk.map((ch) =>
            getOrCreateChapterPdfContext({
              ai,
              chapterRef: {
                classLevel: scheduleInfo.classLevel,
                subject: ch.subject,
                chapterTitle: ch.chapterLabel,
                chapterOrderIndex: ch.chapterNumber,
              },
            })
          )
        )
        for (const res of settled) {
          if (res.status === 'fulfilled' && res.value.fileUri) {
            pdfParts.push(createPartFromUri(res.value.fileUri, 'application/pdf'))
            if (res.value.filename) pdfFilenames.push(res.value.filename)
          }
        }
      }

      const formatSpec = buildCbseWeeklyExamFormatPrompt({
        classLevel: scheduleInfo.classLevel,
        stream: cohortStream,
        weekNumber: scheduleInfo.weekNumber,
        isFinalMock: scheduleInfo.isFinalMock,
        chapters: chaptersToCover,
      })

      await admin.from('weekly_crash_tests').upsert(
        {
          exam_key: scheduleInfo.examKey,
          class_level: scheduleInfo.classLevel,
          stream: cohortStream,
          day_number: scheduleInfo.dayNumber,
          week_number: scheduleInfo.weekNumber,
          scheduled_date: scheduleInfo.scheduledDate,
          title: scheduleInfo.isFinalMock
            ? `${scheduleInfo.classLevel} Final Weekly Mock Test (Week ${scheduleInfo.weekNumber})`
            : `${scheduleInfo.classLevel} Weekly Combined Test — Week ${scheduleInfo.weekNumber}`,
          subjects: scheduleInfo.subjects,
          chapters: chaptersToCover,
          pdf_filenames: pdfFilenames,
          total_questions: formatSpec.questionCount,
          total_marks: formatSpec.totalMarks,
          duration_minutes: formatSpec.durationMinutes,
          paper_payload: { sections: [] },
          status: 'generating',
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'exam_key' }
      )

      const prompt = `You are a CBSE Board Paper Setter for ${scheduleInfo.classLevel} (${cohortStream.toUpperCase()}).
Using ALL ${pdfParts.length} attached NCERT chapter PDF(s) covered this week, create ONE combined Week ${scheduleInfo.weekNumber} examination paper.

${formatSpec.blueprintText}

STRICT QUALITY & OUTPUT RULES:
1. Every question MUST be grounded strictly in the attached NCERT chapters taught this week (Classes 9–12 CBSE scope only — zero JEE/NEET/CUET college questions).
2. Mix questions across EVERY chapter and subject listed above so the student revises the entire week in one unified test.
3. For MCQ and assertion_reason questions, provide exactly 4 distinct plausible options in "options". For assertion_reason, include both Assertion (A) and Reason (R) cleanly in "prompt".
4. Every constructed/numerical question MUST include a complete step-by-step "solution" AND CBSE step-wise "markingScheme" breakdown adding up to "marks".
5. Use pure Unicode math and chemistry ONLY (x², x³, √, θ, Δ, π, →, ⇌, ×, ÷, ≤, ≥, ≠, ±, °, H₂O, CO₂, ₹). NEVER output raw *, **, ^, or $ LaTeX fences.
6. Total question count MUST be ${formatSpec.questionCount} (strictly between 20 and 30 questions).`

      const contents = pdfParts.length > 0 ? [...pdfParts, prompt] : prompt

      const genRes = await resilientGenerateContent(ai, {
        contents,
        preferredModels: ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-3.6-flash'],
        maxRounds: 2,
        timeoutMs: 140000,
        label: `WeeklyTestGen(${scheduleInfo.examKey})`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: WEEKLY_TEST_RESPONSE_SCHEMA,
          temperature: 0.3,
        },
      })

      const parsed = JSON.parse(genRes.text)
      const normalizedPaper = normalizePaper(parsed, {
        classLevel: scheduleInfo.classLevel,
        subjects: scheduleInfo.subjects,
        weekNumber: scheduleInfo.weekNumber,
        isFinalMock: scheduleInfo.isFinalMock,
        spec: formatSpec,
      })

      const totalQuestions = normalizedPaper.sections.reduce(
        (acc, sec) => acc + sec.questions.length,
        0
      )
      if (totalQuestions < 10) {
        throw new Error(`Weekly test generation returned too few questions (${totalQuestions})`)
      }

      const recordPayload = {
        exam_key: scheduleInfo.examKey,
        class_level: scheduleInfo.classLevel,
        stream: cohortStream,
        day_number: scheduleInfo.dayNumber,
        week_number: scheduleInfo.weekNumber,
        scheduled_date: scheduleInfo.scheduledDate,
        title: normalizedPaper.title,
        subjects: scheduleInfo.subjects,
        chapters: chaptersToCover,
        pdf_filenames: pdfFilenames,
        total_questions: totalQuestions,
        total_marks: normalizedPaper.totalMarks,
        duration_minutes: normalizedPaper.durationMinutes,
        paper_payload: normalizedPaper,
        status: 'ready' as const,
        generated_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }

      const { data: saved, error: saveErr } = await admin
        .from('weekly_crash_tests')
        .upsert(recordPayload, { onConflict: 'exam_key' })
        .select('*')
        .single()

      if (saveErr) throw saveErr
      return saved as WeeklyCrashTestRecord
    } catch (err: any) {
      console.error(`[WeeklyTestGen] Failed for ${scheduleInfo.examKey}:`, err?.message || err)
      await admin
        .from('weekly_crash_tests')
        .update({ status: 'failed', updated_at: new Date().toISOString() })
        .eq('exam_key', scheduleInfo.examKey)
      return null
    } finally {
      inFlightWeeklyGen.delete(scheduleInfo.examKey)
    }
  })()

  inFlightWeeklyGen.set(scheduleInfo.examKey, task)
  return task
}

export interface WeeklyCronTarget {
  classLevel: string
  stream: CohortStreamKey
  dayNumber: number
  examKey: string
}

export function findDueWeeklyTestCohortsForDate(
  istDate: string,
  filter?: { classLevel?: string | null; stream?: string | null }
): WeeklyCronTarget[] {
  const targets: WeeklyCronTarget[] = []
  for (const cohort of ALL_CRASH_COHORTS) {
    if (filter?.classLevel && cohort.classLevel.toLowerCase() !== filter.classLevel.toLowerCase()) {
      continue
    }
    if (filter?.stream && cohort.stream !== filter.stream) {
      continue
    }
    const day = getCrashCourseDays(cohort.classLevel, cohort.stream).find(
      (d) => d.date === istDate && (d.type === 'sunday_practice' || d.type === 'mock')
    )
    if (!day) continue
    const info = getWeekChaptersForTestDay(cohort.classLevel, cohort.stream, day.dayNumber)
    if (!info) continue
    targets.push({
      classLevel: cohort.classLevel,
      stream: cohort.stream,
      dayNumber: day.dayNumber,
      examKey: info.examKey,
    })
  }
  return targets
}

export async function runWeeklyTestCohortBatch(targets: WeeklyCronTarget[]) {
  let generated = 0
  let failed = 0
  // Concurrency 2 keeps Gemini RPM and memory bounded
  for (let i = 0; i < targets.length; i += 2) {
    const chunk = targets.slice(i, i + 2)
    const results = await Promise.allSettled(
      chunk.map((t) =>
        ensureWeeklyTestPaper({
          classLevel: t.classLevel,
          stream: t.stream,
          dayNumber: t.dayNumber,
        })
      )
    )
    for (const r of results) {
      if (r.status === 'fulfilled' && r.value?.status === 'ready') {
        generated++
      } else {
        failed++
      }
    }
  }
  return { total: targets.length, generated, failed }
}

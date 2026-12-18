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
import {
  formatAnaxlyPracticePoolForPrompt,
  getOrCreateSamplePaperPdfContexts,
  loadAnaxlyPracticeSetPool,
} from '@/lib/exam/samplePaperAndPracticeLoader'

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

const gWeekly = globalThis as typeof globalThis & {
  __anaxlyInFlightWeeklyGen?: Map<string, Promise<WeeklyCrashTestRecord | null>>
}
const inFlightWeeklyGen = (gWeekly.__anaxlyInFlightWeeklyGen ??= new Map<string, Promise<WeeklyCrashTestRecord | null>>())

export async function ensureWeeklyTestPaper(params: {
  classLevel: string
  stream?: string | null
  dayNumber: number
  enrolledSubjects?: string[] | null
}): Promise<WeeklyCrashTestRecord | null> {
  const cohortStream = normalizeCohortStream(params.classLevel, params.stream)
  const scheduleInfo = getWeekChaptersForTestDay(
    params.classLevel,
    cohortStream,
    params.dayNumber,
    params.enrolledSubjects
  )
  if (!scheduleInfo) return null

  const running = inFlightWeeklyGen.get(scheduleInfo.examKey)
  if (running) return running

  const admin = createAdminClient()
  const { data: existing } = await admin
    .from('weekly_crash_tests')
    .select('*')
    .eq('exam_key', scheduleInfo.examKey)
    .maybeSingle()

  if (existing?.status === 'ready' && Array.isArray(existing?.paper_payload?.sections) && existing.paper_payload.sections.length > 0) {
    return existing as WeeklyCrashTestRecord
  }

  // If another request/worker recently claimed generation (< 3.5 min ago), wait briefly for DB completion
  if (existing?.status === 'generating' && existing?.updated_at) {
    const ageMs = Date.now() - new Date(existing.updated_at).getTime()
    if (Number.isFinite(ageMs) && ageMs >= 0 && ageMs < 210_000) {
      const deadline = Date.now() + 36_000
      while (Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 2000))
        const { data: latest } = await admin
          .from('weekly_crash_tests')
          .select('*')
          .eq('exam_key', scheduleInfo.examKey)
          .maybeSingle()
        if (latest?.status === 'ready' && Array.isArray(latest?.paper_payload?.sections) && latest.paper_payload.sections.length > 0) {
          return latest as WeeklyCrashTestRecord
        }
        if (latest?.status === 'failed') break
      }
      const { data: afterWait } = await admin
        .from('weekly_crash_tests')
        .select('*')
        .eq('exam_key', scheduleInfo.examKey)
        .maybeSingle()
      if (afterWait?.status === 'ready' && Array.isArray(afterWait?.paper_payload?.sections) && afterWait.paper_payload.sections.length > 0) {
        return afterWait as WeeklyCrashTestRecord
      }
      if (afterWait?.status === 'generating') {
        return null
      }
    }
  }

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

      const formatSpec = buildCbseWeeklyExamFormatPrompt({
        classLevel: scheduleInfo.classLevel,
        stream: cohortStream,
        weekNumber: scheduleInfo.weekNumber,
        isFinalMock: scheduleInfo.isFinalMock,
        isSubjectMock: scheduleInfo.isSubjectMock,
        targetSubject: scheduleInfo.targetSubject,
        chapters: chaptersToCover,
      })

      // Claim generation lock in DB BEFORE uploading PDFs so concurrent navigations/prefetches wait instead of duplicating
      await admin.from('weekly_crash_tests').upsert(
        {
          exam_key: scheduleInfo.examKey,
          class_level: scheduleInfo.classLevel,
          stream: cohortStream,
          day_number: scheduleInfo.dayNumber,
          week_number: scheduleInfo.weekNumber,
          scheduled_date: scheduleInfo.scheduledDate,
          title: scheduleInfo.isSubjectMock
            ? `${scheduleInfo.classLevel} ${scheduleInfo.targetSubject || scheduleInfo.subjects[0]} — 80-Mark Full Mock Exam`
            : `${scheduleInfo.classLevel} Sunday Combined Test — Week ${scheduleInfo.weekNumber}`,
          subjects: scheduleInfo.subjects,
          chapters: chaptersToCover,
          pdf_filenames: [],
          total_questions: formatSpec.questionCount,
          total_marks: formatSpec.totalMarks,
          duration_minutes: formatSpec.durationMinutes,
          paper_payload: { sections: [] },
          status: 'generating',
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'exam_key' }
      )

      const ai = new GoogleGenAI({ apiKey })

      // Gather Official Sample Paper PDF(s), Anaxly Practice Set Pool, and NCERT chapter PDFs in parallel
      const [samplePdfContexts, anaxlyPracticePool] = await Promise.all([
        getOrCreateSamplePaperPdfContexts({
          ai,
          classLevel: scheduleInfo.classLevel,
          subjects: scheduleInfo.subjects,
        }),
        loadAnaxlyPracticeSetPool({
          classLevel: scheduleInfo.classLevel,
          chapters: chaptersToCover,
          maxItems: scheduleInfo.isSubjectMock ? 34 : 26,
        }),
      ])

      const samplePdfParts = samplePdfContexts.map((sp) =>
        createPartFromUri(sp.fileUri, 'application/pdf')
      )
      const practicePoolBlock = formatAnaxlyPracticePoolForPrompt(anaxlyPracticePool)

      // Gather NCERT chapter PDFs via Files API (skip redundant single-PDF explicit caches since multiple PDFs attach directly)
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
              skipExplicitCache: true,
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

      const samplePdfDirective =
        samplePdfContexts.length > 0
          ? `ATTACHED OFFICIAL SAMPLE PAPER PDF(s) (${samplePdfContexts.map((s) => s.filename).join(', ')}):
Inspect the attached Official Sample Paper PDF(s) FIRST and MIRROR their EXACT section layout, question craft (conceptual MCQs, Assertion-Reason traps, observation/data tables, peer-debate case studies, multi-step proofs/numericals), mark depth, and MODERATE-TO-HARD standard.`
          : `Follow exact Official CBSE 2026-27 Board Sample Paper rigor (Moderate-to-Hard competency, data tables, Assertion-Reason traps, multi-step numericals/proofs).`

      const prompt = scheduleInfo.isSubjectMock
        ? `You are a CBSE Board Paper Setter for ${scheduleInfo.classLevel} ${scheduleInfo.targetSubject || scheduleInfo.subjects[0]} (${cohortStream.toUpperCase()}).
Using the attached Official Sample Paper PDF(s) + ALL ${pdfParts.length} attached NCERT chapter PDF(s), create ONE complete 3-hour, 80-mark full-syllabus board mock examination paper for ${scheduleInfo.targetSubject || scheduleInfo.subjects[0]}.

${samplePdfDirective}

${formatSpec.blueprintText}

${practicePoolBlock}

STRICT QUALITY & OUTPUT RULES:
1. Every question MUST be grounded strictly in NCERT Class 9–12 curriculum for ${scheduleInfo.targetSubject || scheduleInfo.subjects[0]} (zero JEE/NEET/college out-of-syllabus questions).
2. Difficulty MUST be MODERATE TO HARD matching the attached Sample Paper PDF: prioritize ANAXLY PRACTICE SET questions above so MOST (>=60–70%) items come from or directly adapt Anaxly's practice sets into full Sample-Paper board rigor.
3. For MCQ and assertion_reason questions, provide exactly 4 distinct plausible options in "options". For assertion_reason, include both Assertion (A) and Reason (R) cleanly in "prompt".
4. Every constructed/numerical question MUST include a concise step-by-step "solution" (Given -> Formula -> Key Steps -> Final Answer) AND compact CBSE "markingScheme" (2-3 steps summing to "marks") to keep JSON crisp.
5. Use pure Unicode math and chemistry ONLY (x², x³, √, θ, Δ, π, →, ⇌, ×, ÷, ≤, ≥, ≠, ±, °, H₂O, CO₂, ₹). NEVER output raw *, **, ^, or $ LaTeX fences.
6. Total question count MUST be ${formatSpec.questionCount} and total marks across all questions MUST sum strictly to 80.`
        : `You are a CBSE Board Paper Setter for ${scheduleInfo.classLevel} (${cohortStream.toUpperCase()}).
Using the attached Official Sample Paper PDF(s) + ALL ${pdfParts.length} attached NCERT chapter PDF(s) covered this week, create ONE combined Week ${scheduleInfo.weekNumber} 1-hour examination paper.

${samplePdfDirective}

${formatSpec.blueprintText}

${practicePoolBlock}

STRICT QUALITY & OUTPUT RULES:
1. Every question MUST be grounded strictly in the attached NCERT chapters taught this week (Classes 9–12 CBSE scope only — zero JEE/NEET/CUET college questions).
2. Difficulty MUST be MODERATE TO HARD matching the attached Sample Paper PDF: prioritize ANAXLY PRACTICE SET questions above so MOST (>=60–70%) items come from or directly adapt Anaxly's practice sets into Sample-Paper board rigor.
3. Mix questions across EVERY chapter and subject listed above so the student revises the entire week in one unified 60-minute test.
4. For MCQ and assertion_reason questions, provide exactly 4 distinct plausible options in "options". For assertion_reason, include both Assertion (A) and Reason (R) cleanly in "prompt".
5. Every constructed/numerical question MUST include a concise step-by-step "solution" AND compact 2-3 step CBSE "markingScheme" summing to "marks" to keep output tokens lean.
6. Use pure Unicode math and chemistry ONLY (x², x³, √, θ, Δ, π, →, ⇌, ×, ÷, ≤, ≥, ≠, ±, °, H₂O, CO₂, ₹). NEVER output raw *, **, ^, or $ LaTeX fences.
7. Total question count MUST be ${formatSpec.questionCount}.`

      const allPdfParts = [...samplePdfParts, ...pdfParts]
      const contents = allPdfParts.length > 0 ? [...allPdfParts, prompt] : prompt

      const genRes = await resilientGenerateContent(ai, {
        contents,
        preferredModels: ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-3.6-flash'],
        maxRounds: 2,
        timeoutMs: scheduleInfo.isSubjectMock ? 180000 : 140000,
        label: `WeeklyTestGen(${scheduleInfo.examKey})`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: WEEKLY_TEST_RESPONSE_SCHEMA,
          temperature: 0.3,
          ...(scheduleInfo.isSubjectMock ? { maxOutputTokens: 16384 } : {}),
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

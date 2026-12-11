import fs from 'node:fs'
import path from 'node:path'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/utils/supabase/server'
import { getCachedUserProfile } from '@/lib/cache/dataCache'
import { getWaitlistEntitlementForEmail } from '@/lib/waitlistEntitlement'
import { evaluateCrashDayUnlock } from '@/lib/programAccess'
import { hasValidTestUnlockCookie } from '@/lib/testUnlock'
import { getCrashCourseDays } from '@/lib/schedule/crashCourseSchedule'
import { ExamPaperClient, type ExamPaperData, type ExamPaperQuestion } from './ExamPaperClient'

export const dynamic = 'force-dynamic'

function sanitizeExamKey(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '')
}

function loadPaperFromDisk(examKey: string): ExamPaperData | null {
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

function normalizeArtifactToExamPaper(artifactRow: any): ExamPaperData | null {
  const p = artifactRow?.payload
  if (!p || typeof p !== 'object' || !Array.isArray(p.sections)) return null

  let runningNum = 1
  const mapType = (rawType: string): ExamPaperQuestion['type'] => {
    const t = String(rawType || '').toLowerCase()
    if (t.includes('assertion')) return 'assertion_reason'
    if (t === 'mcq') return 'mcq'
    if (t === 'vsa') return 'vsa'
    if (t === 'sa') return 'sa'
    if (t === 'la') return 'la'
    if (t.includes('case')) return 'case_study'
    return 'sa'
  }

  return {
    title: String(p.title || artifactRow.title || 'Chapter Practice Paper'),
    subject: String(p.subject || artifactRow.subject || 'Mathematics'),
    classLevel: String(p.classLevel || artifactRow.class_level || 'Class 9'),
    totalMarks: Number(p.total_marks || p.totalMarks || 40),
    durationMinutes: 0,
    generalInstructions: Array.isArray(p.general_instructions)
      ? p.general_instructions
      : Array.isArray(p.generalInstructions)
      ? p.generalInstructions
      : [
          'Untimed CBSE chapter practice paper grounded in NCERT textbook material.',
          'All responses auto-save to your account so you can pause and return anytime.',
        ],
    sections: p.sections.map((sec: any, sIdx: number) => ({
      id: String(sec.id || String.fromCharCode(65 + sIdx)),
      title: String(sec.title || sec.name || `Section ${String.fromCharCode(65 + sIdx)}`),
      instructions: sec.instructions ? String(sec.instructions) : undefined,
      questions: (Array.isArray(sec.questions) ? sec.questions : []).map((q: any, qIdx: number) => ({
        id: String(q.id || `${artifactRow.id}-q-${sIdx}-${qIdx}`),
        number: Number(q.q_no || q.number || runningNum++),
        section: String(sec.id || String.fromCharCode(65 + sIdx)),
        type: mapType(q.type),
        marks: Number(q.marks || 1),
        prompt: String(q.question || q.prompt || ''),
        options: Array.isArray(q.options) && q.options.length > 0 ? q.options : undefined,
        answer: q.answer ? String(q.answer) : undefined,
        solution: q.solution ? String(q.solution) : undefined,
        markingScheme: q.marking_scheme ?? q.markingScheme,
        pageReference: q.page_reference ? String(q.page_reference) : undefined,
      })),
    })),
  }
}

export default async function ExamPaperPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; examKey: string }>
  searchParams?: Promise<Record<string, string | string[] | undefined>>
}) {
  const [{ id, examKey: rawKey }, sp, supabase] = await Promise.all([
    params,
    searchParams ? searchParams : Promise.resolve({} as Record<string, string | string[] | undefined>),
    createClient(),
  ])
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user || user.id !== id) {
    redirect('/login')
  }

  const examKey = sanitizeExamKey(decodeURIComponent(rawKey))
  const sourceParam = typeof sp?.source === 'string' ? sp.source : ''
  const isChapterPracticeArtifact = examKey.startsWith('paper-') || sourceParam === 'practice-paper'

  const [profile, entitlement, testUnlockAll, attemptRes, artifactRes] = await Promise.all([
    getCachedUserProfile(supabase, user.id),
    getWaitlistEntitlementForEmail(user.email),
    hasValidTestUnlockCookie(user.id),
    supabase
      .from('mock_exam_attempts')
      .select('*')
      .eq('user_id', user.id)
      .eq('exam_key', examKey)
      .maybeSingle(),
    isChapterPracticeArtifact
      ? supabase
          .from('user_tool_artifacts')
          .select('*')
          .eq('id', examKey)
          .eq('user_id', user.id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ])

  const classLevel = entitlement.lockedClassLevel || profile?.class_level || 'Class 9'
  const dayMatch = examKey.match(/-d(\d{2})-/i)
  const dayNumber = dayMatch ? Number(dayMatch[1]) : 41
  const crashDay = getCrashCourseDays(classLevel).find((d) => d.dayNumber === dayNumber)
  const scheduledDate = crashDay?.date || '2027-01-24'
  const isPracticeMode = isChapterPracticeArtifact || examKey.includes('sunday-practice')

  if (!isChapterPracticeArtifact) {
    const access = evaluateCrashDayUnlock({
      dayNumber,
      date: scheduledDate,
      hasCrashCourse: Boolean(entitlement.hasCrashCourse || testUnlockAll),
      purchasedClassLevel: entitlement.lockedClassLevel,
      targetClassLevel: classLevel,
      unlockAllCrashDays: testUnlockAll,
    })

    if (!access.unlocked) {
      return (
        <main className="mx-auto max-w-2xl px-4 py-16 sm:px-6">
          <div className="space-y-4 rounded-2xl border border-border-subtle bg-surface p-8">
            <p className="text-xs font-medium text-ink-muted">{classLevel} · Crash Course</p>
            <h1 className="font-editorial text-2xl text-ink-primary">Exam not unlocked yet</h1>
            <p className="text-sm text-ink-secondary">{access.message}</p>
            <Link
              href={`/dashboard/${user.id}/schedule`}
              className="inline-flex min-h-10 items-center rounded-lg bg-primary px-4 text-sm font-medium text-white hover:bg-accent-hover"
            >
              Back to schedule
            </Link>
          </div>
        </main>
      )
    }
  }

  const paper = artifactRes.data
    ? normalizeArtifactToExamPaper(artifactRes.data)
    : loadPaperFromDisk(examKey)
  const examTitle =
    paper?.title ||
    (isPracticeMode
      ? `Practice Paper (${crashDay?.mockScope || 'Selected Chapter'})`
      : `3-Hour Final Mock Exam (${crashDay?.mockScope || 'Full Syllabus'})`)

  return (
    <ExamPaperClient
      userId={user.id}
      examKey={examKey}
      examTitle={examTitle}
      subject={paper?.subject || 'All Subjects'}
      classLevel={paper?.classLevel || classLevel}
      mode={isPracticeMode ? 'practice' : 'exam'}
      paper={paper}
      initialAttempt={(attemptRes.data as any) || null}
    />
  )
}

import { NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'
import {
  findMatchingCrashCourseJson,
  type CrashCourseChapterJson,
} from '@/lib/crashCourseData'
import { getCrashCourseDays } from '@/lib/schedule/crashCourseSchedule'
import { InMemoryTTLStore } from '@/lib/cache/dataCache'
import { enforceApiRateLimit } from '@/lib/rateLimit'
import { inferStreamFromSubjects, isSeniorSecondaryClass } from '@/lib/streams'

export const dynamic = 'force-dynamic'

const crashCourseContextStore = new InMemoryTTLStore(10 * 60 * 1000, {
  ttlMs: 10 * 60 * 1000,
  swrMs: 20 * 60 * 1000,
  prefix: 'cc_ctx_',
  persistToSessionStorage: false,
})

function normalizeDbCategory(subject: string): string {
  const s = String(subject || '').trim().toLowerCase()
  if (s.includes('math')) return 'Mathematics'
  if (s.includes('sci')) return 'Science'
  if (s.includes('phys')) return 'Physics'
  if (s.includes('chem')) return 'Chemistry'
  if (s.includes('bio')) return 'Biology'
  if (s.includes('account')) return 'Accountancy'
  if (s.includes('business')) return 'Business Studies'
  if (s.includes('econ')) return 'Economics'
  return subject
}

function parseJsonArray(val: unknown): any[] {
  if (Array.isArray(val)) return val
  if (typeof val === 'string') {
    try {
      const parsed = JSON.parse(val)
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  }
  return []
}

async function fetchCrashCourseChapterFromDb(
  supabase: any,
  params: {
    classLevel: string
    subject: string
    chapterToMatch: string
    curriculumId?: string | null
  }
): Promise<CrashCourseChapterJson | null> {
  try {
    const category = normalizeDbCategory(params.subject)
    let matchedCurr: any = null

    if (params.curriculumId) {
      const { data } = await supabase
        .from('curriculums')
        .select('*')
        .eq('id', params.curriculumId)
        .eq('course_mode', 'crash_course')
        .maybeSingle()
      if (data) matchedCurr = data
    }

    if (!matchedCurr) {
      let query = supabase
        .from('curriculums')
        .select('*')
        .eq('course_mode', 'crash_course')
        .eq('class_level', params.classLevel)

      if (category) {
        query = query.eq('category', category)
      }

      const { data: candidates } = await query.order('order_index', { ascending: true })
      const list = Array.isArray(candidates) ? candidates : []
      if (list.length === 0) return null

      const chNumMatch = String(params.chapterToMatch || '').match(/\bch(?:apter)?\.?\s*(\d+)\b/i)
      const targetOrder = chNumMatch ? Number(chNumMatch[1]) : null
      const norm = (s: string) =>
        String(s || '')
          .toLowerCase()
          .replace(/^ch(?:apter)?\.?\s*\d+[:.\-\s]*/i, '')
          .replace(/[^a-z0-9]+/g, ' ')
          .trim()
      const targetNorm = norm(params.chapterToMatch)

      matchedCurr =
        (targetOrder != null ? list.find((c: any) => Number(c.order_index) === targetOrder) : null) ||
        list.find((c: any) => {
          const ct = norm(c.title)
          return targetNorm && ct && (ct.includes(targetNorm) || targetNorm.includes(ct))
        }) ||
        null
    }

    if (!matchedCurr) return null

    const { data: dbMods } = await supabase
      .from('syllabus_modules')
      .select('*')
      .eq('curriculum_id', matchedCurr.id)
      .order('order_index', { ascending: true })

    if (!Array.isArray(dbMods) || dbMods.length === 0) return null

    const firstPlan = (dbMods[0]?.visual_lesson_plan || {}) as Record<string, any>
    const ccMeta = firstPlan.crash_course_meta || null

    const modules = dbMods.map((m: any) => {
      const plan = (m.visual_lesson_plan || {}) as Record<string, any>
      return {
        order_index: m.order_index,
        session_label: plan.session_label || `Session ${m.order_index} of ${dbMods.length}`,
        scheduled_date: plan.scheduled_date || '',
        title: m.title,
        description: m.description || '',
        subtopics: parseJsonArray(m.subtopics),
        key_concepts: Array.isArray(m.key_concepts) ? m.key_concepts : [],
        success_criteria: m.success_criteria || '',
        common_misconceptions: Array.isArray(m.common_misconceptions) ? m.common_misconceptions : [],
        textbook_definitions: Array.isArray(plan.textbook_definitions) ? plan.textbook_definitions : [],
        worked_examples: parseJsonArray(m.worked_examples),
        concept_questions: Array.isArray(plan.concept_questions)
          ? plan.concept_questions
          : parseJsonArray(m.quiz_questions),
        concept_visuals: Array.isArray(plan.concept_visuals) ? plan.concept_visuals : [],
        easy_intuition: plan.easy_intuition || null,
      }
    })

    const chTitleClean = String(
      firstPlan.chapter_title ||
        String(matchedCurr.title || '').replace(/^Chapter\s*\d+\s*:\s*/i, '')
    )

    return {
      course_mode: 'crash_course',
      board: matchedCurr.board || 'CBSE',
      class_level: matchedCurr.class_level || params.classLevel,
      subject: matchedCurr.category || category,
      term: firstPlan.term || 'Final-Term',
      chapter_number: Number(firstPlan.chapter_number || matchedCurr.order_index || 1),
      chapter_title: chTitleClean,
      session_count: modules.length,
      ncert_pdf_filename:
        firstPlan.ncert_pdf_filename || matchedCurr.notes_source_filename || '',
      crash_course_meta: ccMeta || {
        scheduled_dates: modules.map((m: any) => m.scheduled_date).filter(Boolean),
        summary_60s: String(matchedCurr.notes_summary || '')
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
      },
      modules,
    }
  } catch (err: any) {
    console.warn('[CrashCourse Context API] DB lookup fallback to local JSON:', err?.message || err)
    return null
  }
}

export async function GET(req: Request) {
  try {
    const supabase = await createClient()
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser()

    if (error || !user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const limited = await enforceApiRateLimit({
      req,
      routeKey: 'crash_course_context',
      userId: user.id,
      ipLimit: 60,
      userLimit: 30,
      windowSeconds: 60,
    })
    if (limited) return limited

    const { data: userProf } = await supabase
      .from('profiles')
      .select('stream, strong_subjects')
      .eq('id', user.id)
      .maybeSingle()

    const url = new URL(req.url)
    const classLevel = url.searchParams.get('classLevel')?.trim() || 'Class 9'
    const subject = url.searchParams.get('subject')?.trim() || 'Mathematics'
    const chapter = url.searchParams.get('chapter')?.trim() || ''
    const curriculumId = url.searchParams.get('curriculumId')?.trim() || null
    const dayRaw = url.searchParams.get('day')
    const dayNum = dayRaw ? Number(dayRaw) : null

    const effectiveStream =
      userProf?.stream ||
      (isSeniorSecondaryClass(classLevel) ? inferStreamFromSubjects(userProf?.strong_subjects) : null)
    const days = getCrashCourseDays(classLevel, effectiveStream)
    const daySpec =
      (dayNum && Number.isFinite(dayNum) ? days.find((d) => d.dayNumber === dayNum) : null) || null

    const chapterToMatch =
      chapter ||
      daySpec?.sessions?.find((s) =>
        s.subject.toLowerCase().includes(subject.toLowerCase().slice(0, 4))
      )?.chapterLabel ||
      daySpec?.sessions?.[0]?.chapterLabel ||
      ''

    let chapterData: CrashCourseChapterJson | null = null
    if (curriculumId || chapterToMatch) {
      const cacheKey = `${classLevel}::${normalizeDbCategory(subject)}::${chapterToMatch.toLowerCase()}::${curriculumId || ''}`
      chapterData = await crashCourseContextStore.getOrSet(cacheKey, () =>
        fetchCrashCourseChapterFromDb(supabase, {
          classLevel,
          subject,
          chapterToMatch,
          curriculumId,
        })
      )
    }

    if (!chapterData && chapterToMatch) {
      chapterData = findMatchingCrashCourseJson(classLevel, subject, chapterToMatch)
    }

    return NextResponse.json(
      {
        success: true,
        source: chapterData ? (curriculumId || chapterToMatch ? 'db_or_json' : 'json') : 'none',
        daySpec,
        chapterData,
      },
      {
        headers: {
          'Cache-Control': 'private, max-age=120, stale-while-revalidate=300',
        },
      }
    )
  } catch (err: any) {
    console.warn('[CrashCourse Context API] Error:', err?.message || err)
    return NextResponse.json({ success: false, daySpec: null, chapterData: null }, { status: 500 })
  }
}

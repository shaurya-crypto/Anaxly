import fs from 'node:fs'
import path from 'node:path'

export interface CrashCourseChapterJson {
  course_mode?: string
  board?: string
  class_level?: string
  subject?: string
  term?: string
  chapter_number?: number
  chapter_title?: string
  session_count?: number
  ncert_pdf_filename?: string
  crash_course_meta?: {
    scheduled_dates?: string[]
    board_weightage_marks?: number
    high_yield_tags?: string[]
    summary_60s?: string[]
    flashcards?: Array<{ front: string; back: string; tag?: string }>
    exam_blitz_questions?: Array<{
      question: string
      answer: string
      time_limit_sec?: number
      marking_key?: string[]
    }>
  }
  modules?: Array<{
    order_index?: number
    session_label?: string
    scheduled_date?: string
    title?: string
    description?: string
    subtopics?: string[]
    key_concepts?: string[]
    success_criteria?: string
    common_misconceptions?: string[]
    textbook_definitions?: Array<{ concept: string; definition: string; si_units?: string }>
    worked_examples?: Array<{
      source?: string
      pdf_page?: number
      exact_heading?: string
      problem: string
      given?: string
      formula?: string
      substitution?: string
      calculation?: string
      finalAnswer?: string
      unit?: string
    }>
    concept_questions?: Array<{
      concept_index?: number
      concept_title?: string
      questions?: Array<{
        source?: string
        pdf_page?: number
        type?: string
        question: string
      }>
    }>
    concept_visuals?: Array<{
      concept_title?: string
      diagram_title?: string
      preferred_tool?: string
      search_image_query?: string
      search_video_query?: string
      diagram_type?: string
      mermaid_kind?: string
      what_to_make?: string
      what_to_explain?: string
      timing_and_cue?: string
      easy_analogy?: string
      why_needed?: string
      mafs_graph_config?: any
      interactive_math_formula?: string | null
    }>
    easy_intuition?: {
      everyday_hook?: string
      simple_rule_of_thumb?: string
      board_flow?: string
    } | null
  }>
}

function getCrashCourseSubdirs(classFolder: string): string[] {
  const baseDir = path.join(process.cwd(), 'public', 'crash_course', classFolder)
  if (!fs.existsSync(baseDir)) return []
  return fs
    .readdirSync(baseDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
}

function readCrashCourseFilesInDir(folderPath: string): string[] {
  const allJson: string[] = []
  function walk(dir: string) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        walk(full)
      } else if (entry.isFile() && entry.name.endsWith('.json')) {
        allJson.push(path.relative(folderPath, full).replace(/\\/g, '/'))
      }
    }
  }
  walk(folderPath)
  const bundleRe = /all_chapters|all_\d+_chapters|Complete_CrashCourse|combined|^part_[ab]_(?:introductory|indian_economic)/i
  const individual = allJson.filter((rel) => !bundleRe.test(path.posix.basename(rel)))
  // Prefer individual chapter JSONs to avoid scanning large combined bundles when per-chapter files exist
  return individual.length > 0 ? individual.sort() : allJson.sort()
}

function normalizeEconomicsPartBChapterNumber(ch: CrashCourseChapterJson, classFolder: string): CrashCourseChapterJson {
  const chNum = typeof ch.chapter_number === 'number' ? ch.chapter_number : 0
  const subj = (ch.subject || '').toLowerCase()
  const pdf = (ch.ncert_pdf_filename || '').toLowerCase()
  const c11Match = pdf.match(/^leec20([1-5])\.pdf$/i)
  if (c11Match) {
    const target = Number(c11Match[1]) + 8
    return chNum === target ? ch : { ...ch, chapter_number: target }
  }
  if ((classFolder === '11' || /11/.test(ch.class_level || '')) && subj.includes('microeconomics') && chNum >= 1 && chNum <= 5) {
    return { ...ch, chapter_number: chNum + 8 }
  }
  const c12Match = pdf.match(/^keec10([1-8])\.pdf$/i)
  if (c12Match) {
    const target = Number(c12Match[1]) + 6
    return chNum === target ? ch : { ...ch, chapter_number: target }
  }
  if ((classFolder === '12' || /12/.test(ch.class_level || '')) && subj.includes('indian economic development') && chNum >= 1 && chNum <= 8) {
    return { ...ch, chapter_number: chNum + 6 }
  }
  return ch
}

const crashCourseIndexCache = new Map<
  string,
  Array<{ sub: string; file: string; isCombined: boolean; ch: CrashCourseChapterJson }>
>()
const crashCourseMatchCache = new Map<string, CrashCourseChapterJson | null>()

function loadCrashCourseClassIndex(classFolder: string) {
  const cached = crashCourseIndexCache.get(classFolder)
  if (cached) return cached

  const baseDir = path.join(process.cwd(), 'public', 'crash_course', classFolder)
  const subDirs = getCrashCourseSubdirs(classFolder)
  const entries: Array<{ sub: string; file: string; isCombined: boolean; ch: CrashCourseChapterJson }> = []

  for (const sub of subDirs) {
    const folderPath = path.join(baseDir, sub)
    const files = readCrashCourseFilesInDir(folderPath)
    for (const f of files) {
      try {
        const parsed = JSON.parse(fs.readFileSync(path.join(folderPath, f), 'utf8'))
        const isCombined = Array.isArray(parsed?.chapters)
        const chapterList: CrashCourseChapterJson[] = isCombined
          ? parsed.chapters
          : parsed
          ? [parsed]
          : []
        for (const rawCh of chapterList) {
          if (rawCh) {
            const ch = normalizeEconomicsPartBChapterNumber(rawCh, classFolder)
            entries.push({ sub, file: f, isCombined, ch })
          }
        }
      } catch {}
    }
  }

  crashCourseIndexCache.set(classFolder, entries)
  return entries
}

export function findMatchingCrashCourseJson(
  classLevel: string,
  subject: string,
  chapterTitle: string
): CrashCourseChapterJson | null {
  try {
    const classNumMatch = (classLevel || '').match(/\d+/)
    const classFolder = classNumMatch ? classNumMatch[0] : '9'
    const normalizedSubj = (subject || '').toLowerCase()
    const matchKey = `${classFolder}::${normalizedSubj}::${(chapterTitle || '').toLowerCase().trim()}`
    if (crashCourseMatchCache.has(matchKey)) {
      return crashCourseMatchCache.get(matchKey) ?? null
    }

    const index = loadCrashCourseClassIndex(classFolder)
    if (!index.length) {
      crashCourseMatchCache.set(matchKey, null)
      return null
    }

    const targetTokens = `${subject} ${chapterTitle}`
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length > 2 && !['the', 'and', 'for', 'chapter', 'class', 'part', 'session'].includes(t))

    const chNumMatch = chapterTitle.match(/ch(?:apter)?\s*0?(\d+)/i)
    const targetChNum = chNumMatch ? Number(chNumMatch[1]) : null

    const isRequestedMath = normalizedSubj.includes('math') || normalizedSubj.includes('ganit')
    const isRequestedSci =
      normalizedSubj.includes('sci') ||
      normalizedSubj.includes('phys') ||
      normalizedSubj.includes('chem') ||
      normalizedSubj.includes('bio')

    let bestDoc: CrashCourseChapterJson | null = null
    let bestScore = 0

    for (const { sub, file: f, isCombined, ch } of index) {
      const chSubj = (ch.subject || sub || '').toLowerCase()
      const chIsMath = chSubj.includes('math') || chSubj.includes('ganit')
      const chIsSci =
        chSubj.includes('sci') ||
        chSubj.includes('phys') ||
        chSubj.includes('chem') ||
        chSubj.includes('bio')

      if (isRequestedMath && chIsSci) continue
      if (isRequestedSci && chIsMath) continue
      if (targetChNum !== null && typeof ch.chapter_number === 'number' && ch.chapter_number !== targetChNum) {
        continue
      }

      const moduleHay = (ch.modules || [])
        .map((m) => `${m.title || ''} ${(m.subtopics || []).join(' ')}`)
        .join(' ')
      const hay = `${ch.subject || sub} ${ch.chapter_title || ''} ${moduleHay}`.toLowerCase()
      let chapterScore = 0
      for (const tok of targetTokens) {
        if (tok === normalizedSubj || tok.startsWith(normalizedSubj.slice(0, 4))) continue
        if (hay.includes(tok)) chapterScore += 3
      }
      if (targetChNum !== null && ch.chapter_number === targetChNum) chapterScore += 8
      if (chapterScore < 3) continue

      let score = chapterScore
      if (subject && `${ch.subject || sub} ${ch.chapter_title || ''}`.toLowerCase().includes(normalizedSubj.slice(0, 4))) score += 4
      if (!isCombined && f.toLowerCase().includes('ch')) score += 1

      if (score > bestScore) {
        bestScore = score
        bestDoc = ch
      }
    }

    const result = bestScore >= 4 ? bestDoc : null
    crashCourseMatchCache.set(matchKey, result)
    return result
  } catch {
    return null
  }
}

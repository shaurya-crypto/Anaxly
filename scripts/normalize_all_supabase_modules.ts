/**
 * Phase 4A Normalization & Remediation Script (Classes 9-12 Maths & Science)
 * ---------------------------------------------------------------------------
 * 1. Backfills missing curriculums.notes_source_filename across all 114 existing chapters.
 * 2. Replaces all 18 "Illustrative Problem (Module X, Section Y)" boilerplates in Class 10 Science
 *    and fake "Chapter End Exercise" items in Class 9 Science Ch 1 (iesc101) with real NCERT problems.
 * 3. Backfills missing Class 9 Maths Ch 1 Think & Reflect problems (pp. 5, 11).
 * 4. Deterministically tags every item in worked_examples, textbook_exercises, and concept_questions
 *    against public/textbook-pages/<stem>.json as source="textbook" (+ pdf_page + exact_heading)
 *    or source="practice" (stripping fake Exercise X.Y labels).
 * 5. Aligns Exercise Solver key_concepts sequentially with real textbook question groups.
 */

import fs from 'fs'
import path from 'path'
import { createClient } from '@supabase/supabase-js'
import { GoogleGenAI } from '@google/genai'
import textbookPageMap from '../src/lib/textbookPageMap.json'
import { verifyQuestionAgainstBook, TextbookPageEntry } from '../src/lib/textbookPageSearch'

function loadEnvLocal(): Record<string, string> {
  const envPath = path.resolve('.env.local')
  const raw = fs.readFileSync(envPath, 'utf8')
  const env: Record<string, string> = {}
  for (const line of raw.split('\n')) {
    const idx = line.indexOf('=')
    if (idx <= 0) continue
    const k = line.slice(0, idx).trim()
    const v = line.slice(idx + 1).trim().replace(/^["']|["']$/g, '')
    if (k && v) env[k] = v
  }
  return env
}

const env = loadEnvLocal()
const supabaseUrl = env.NEXT_PUBLIC_SUPABASE_URL
const supabaseKey = env.SUPABASE_SERVICE_ROLE_KEY || env.NEXT_PUBLIC_SUPABASE_ANON_KEY
const geminiKey = env.GEMINI_API_KEY

if (!supabaseUrl || !supabaseKey) {
  console.error('Missing Supabase credentials in .env.local')
  process.exit(1)
}

const supabase = createClient(supabaseUrl, supabaseKey)
const genAI = geminiKey ? new GoogleGenAI({ apiKey: geminiKey }) : null

function parseClassNum(val: any): number {
  const m = String(val || '').match(/(\d+)/)
  return m ? parseInt(m[1], 10) : 10
}

function normSubj(s: string): string {
  const l = (s || '').toLowerCase()
  if (l.includes('math')) return 'mathematics'
  if (l.includes('phys')) return 'physics'
  if (l.includes('chem')) return 'chemistry'
  if (l.includes('bio')) return 'biology'
  return 'science'
}

function resolveMapChapter(curr: any): any | null {
  const cls = parseClassNum(curr.class_level)
  const subj = normSubj(curr.category || '')
  const chNum = Number(curr.order_index) || 1
  const chapters = (textbookPageMap as any).chapters || []

  if (curr.notes_source_filename) {
    const stem = path.basename(String(curr.notes_source_filename)).replace(/\.pdf$/i, '').toLowerCase()
    const byStem = chapters.find((c: any) =>
      path.basename(String(c.pdfPath || '')).replace(/\.pdf$/i, '').toLowerCase() === stem
    )
    if (byStem) return byStem
  }

  // Exact class + subject + chapterNumber match
  const exact = chapters.find(
    (c: any) => Number(c.classLevel) === cls && normSubj(c.subject) === subj && Number(c.chapterNumber) === chNum
  )
  if (exact) return exact

  // Fallback by normalized chapter title
  const cTitle = String(curr.title || '').replace(/^chapter\s*\d+\s*[:\-]?\s*/i, '').toLowerCase().trim()
  return (
    chapters.find(
      (c: any) =>
        Number(c.classLevel) === cls &&
        normSubj(c.subject) === subj &&
        String(c.chapterTitle || '').toLowerCase().includes(cTitle.slice(0, 18))
    ) || null
  )
}

function detectPageHeading(pageText: string): string {
  if (!pageText) return 'Textbook Problem'
  if (/\bend[-\s]+of[-\s]+chapter\s+exercises?\b/i.test(pageText)) return 'End-of-Chapter Exercises'
  const exSet = pageText.match(/\b(Exercise(?:\s*Set)?\s*\d+(?:\.\d+)?)\b/i)
  if (exSet) return exSet[1]
  if (/\bTHINK AND REFLECT\b|\bQUESTIONS\b/i.test(pageText)) return 'In-Text Questions'
  const eg = pageText.match(/\b(Example\s*\d+(?:\.\d+)?)\b/i)
  if (eg) return eg[1]
  return 'Chapter Exercise'
}

function stripFakeExercisePrefix(text: string): string {
  return String(text || '')
    .replace(
      /^(?:textbook(?:\s*pg\.?\s*\d+)?\s*[•:\-\s]*)?(?:chapter\s*end\s*exercise\s*\d*|exercise(?:\s*set)?\s*\d+(?:\.\d+)?|ncert\s+exercise\s*\d+(?:\.\d+)?|end-of-chapter\s+exercises?)(?:\s*[•,:\-\s]*q\.?\s*(?:\d+|\([a-z0-9ivx]+\))(?:\([a-z0-9ivx]+\))?)?\s*[•:\-—]*/i,
      ''
    )
    .trim()
}

async function generateAuthenticWorkedExampleFromPages(
  pages: TextbookPageEntry[],
  moduleTitle: string,
  chapterTitle: string,
  sectionContext: string
): Promise<any | null> {
  if (!genAI) return null
  const excerpt = pages.map((p) => `[Page ${p.page}]\n${p.text}`).join('\n\n').slice(0, 22000)
  const prompt = `You are extracting/authoring ONE authentic CBSE NCERT problem and complete topper step-by-step solution from the exact chapter below.
Chapter: ${chapterTitle}
Module: ${moduleTitle}
Context: ${sectionContext}

BOOK PAGES:
${excerpt}

Task: Find ONE real in-text question, activity question, example, or back-exercise from these pages that matches "${moduleTitle}" (if none exists verbatim on that topic, write one authentic CBSE competency question strictly from the chapter's laws/equations and label it "Practice Question: ..."). Return strict JSON:
{
  "problem": "...",
  "given": "...",
  "formula": "...",
  "substitution": "...",
  "calculation": "...",
  "finalAnswer": "...",
  "unit": ""
}`
  try {
    const res = await genAI.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: prompt,
      config: { responseMimeType: 'application/json', temperature: 0.2 },
    })
    const parsed = JSON.parse(res.text || '{}')
    if (parsed?.problem && parsed?.finalAnswer) return parsed
  } catch {}
  return null
}

function normalizeWorkedExampleItem(ex: any, pages: TextbookPageEntry[]): { item: any; verifiedBook: boolean } {
  const clone = { ...ex }
  const prob = String(clone.problem || '').trim()
  const check = prob ? verifyQuestionAgainstBook(pages, prob) : { isTextbook: false }
  if (check.isTextbook && check.matchedPage) {
    const pageObj = pages.find((p) => p.page === check.matchedPage)
    clone.source = 'textbook'
    clone.pdf_page = check.matchedPage
    if (!clone.exact_heading) {
      clone.exact_heading = detectPageHeading(pageObj?.text || '')
    }
    return { item: clone, verifiedBook: true }
  }
  clone.source = 'practice'
  delete clone.pdf_page
  if (/^(?:chapter\s*end\s*exercise|exercise(?:\s*set)?\s*\d|textbook|ncert\s+exercise)/i.test(prob)) {
    const cleaned = stripFakeExercisePrefix(prob)
    clone.problem = cleaned ? `Practice Question: ${cleaned}` : prob
  }
  return { item: clone, verifiedBook: false }
}

function alignSolverKeyConcepts(modTitle: string, workedExamples: any[], existingKc: any[]): string[] {
  const isSolver = /\b(?:exercise\s*solver|ncert\s*exercise|end[-\s]+of[-\s]+chapter)\b/i.test(modTitle || '')
  if (!isSolver || !Array.isArray(workedExamples) || workedExamples.length === 0) return existingKc
  const bookItems = workedExamples.filter((we) => we?.source === 'textbook')
  if (bookItems.length === 0) return existingKc

  const kcStrings = (existingKc || []).map((k) => String(k || '').trim()).filter(Boolean)
  const alreadyHasQuestionNames = kcStrings.some((s) => /\b(?:exercise|in-text|end-of-chapter|q\.?\s*\d|q\([ivx]+\)|problem\s*\d)\b/i.test(s))
  if (alreadyHasQuestionNames) return kcStrings

  const targetCount = Math.min(bookItems.length, Math.max(2, Math.min(4, kcStrings.length || 3)))
  const chunkSize = Math.ceil(bookItems.length / targetCount)
  const aligned: string[] = []
  for (let i = 0; i < targetCount; i++) {
    const slice = bookItems.slice(i * chunkSize, (i + 1) * chunkSize)
    if (slice.length === 0) continue
    const first = slice[0]
    const last = slice[slice.length - 1]
    const heading = first.exact_heading || 'Textbook Exercise'
    const pgLabel = first.pdf_page ? ` (Pg. ${first.pdf_page})` : ''
    const snippet = String(first.problem || '').replace(/\s+/g, ' ').slice(0, 85)
    const oldConceptNote = kcStrings[i] ? ` — ${kcStrings[i].split(':')[0].trim()}` : ''
    const label =
      slice.length > 1
        ? `${heading}${pgLabel}: ${snippet}... (+${slice.length - 1} more sequentially up to "${String(last.problem || '').slice(0, 40)}...")${oldConceptNote}`
        : `${heading}${pgLabel}: ${snippet}${oldConceptNote}`
    aligned.push(label)
  }
  return aligned.length > 0 ? aligned : kcStrings
}

async function runNormalization() {
  console.log('=== PHASE 4A: NORMALIZING ALL SUPABASE CURRICULUMS & MODULES (CLASSES 9-12) ===\n')

  const { data: curriculums, error: cErr } = await supabase
    .from('curriculums')
    .select('*')
    .order('class_level')
    .order('category')
    .order('order_index')

  if (cErr || !curriculums) {
    console.error('Failed to fetch curriculums:', cErr)
    process.exit(1)
  }

  let updatedFilenames = 0
  let updatedModules = 0
  let replacedBoilerplates = 0
  let taggedTextbookExamples = 0
  let taggedPracticeExamples = 0
  let alignedSolvers = 0

  for (const curr of curriculums) {
    const mapChapter = resolveMapChapter(curr)
    if (!mapChapter?.pdfPath) {
      console.warn(`[WARN] No textbookPageMap match for curriculum ${curr.class_level} ${curr.category} Ch ${curr.order_index}: ${curr.title}`)
      continue
    }
    const pdfFilename = path.basename(String(mapChapter.pdfPath))
    const stem = pdfFilename.replace(/\.pdf$/i, '')
    const jsonPath = path.resolve('public/textbook-pages', `${stem}.json`)
    if (!fs.existsSync(jsonPath)) {
      console.warn(`[WARN] Missing extracted pages JSON: ${jsonPath}`)
      continue
    }
    const doc = JSON.parse(fs.readFileSync(jsonPath, 'utf8'))
    const pages: TextbookPageEntry[] = doc.pages || []

    // 1. Backfill missing or mismatched notes_source_filename
    if (!curr.notes_source_filename || path.basename(String(curr.notes_source_filename)) !== pdfFilename) {
      await supabase
        .from('curriculums')
        .update({ notes_source_filename: pdfFilename, notes_updated_at: new Date().toISOString() })
        .eq('id', curr.id)
      updatedFilenames++
    }

    const { data: modules, error: mErr } = await supabase
      .from('syllabus_modules')
      .select('*')
      .eq('curriculum_id', curr.id)
      .order('order_index')

    if (mErr || !modules) continue

    for (const mod of modules) {
      let dirty = false
      let workedExamples: any[] = Array.isArray(mod.worked_examples) ? [...mod.worked_examples] : []

      // 2. Replace any Class 10 Science / any module literal boilerplate placeholders
      for (let i = 0; i < workedExamples.length; i++) {
        const we = workedExamples[i]
        if (String(we?.problem || '').includes('Illustrative Problem (Module')) {
          const generated = await generateAuthenticWorkedExampleFromPages(
            pages,
            mod.title,
            curr.title,
            String(we.given || mod.description || '')
          )
          if (generated) {
            workedExamples[i] = generated
            replacedBoilerplates++
            dirty = true
          }
        }
      }

      // 3. Fix Class 9 Science Ch 1 (iesc101) synthetic "Chapter End Exercise" where book has no back exercises
      if (stem === 'iesc101' && Number(mod.order_index) === 5) {
        const hasFakeEnd = workedExamples.some((w) => /Chapter End Exercise/i.test(String(w?.problem || '')))
        if (hasFakeEnd) {
          workedExamples = [
            {
              problem: 'Example 1.3: Estimate how many litres of air you breathe in one day. Start by estimating how many breaths you take per minute, and the volume of one breath.',
              given: 'At rest: 12 to 15 breaths per minute; 1 day = 24 × 60 = 1440 minutes; 4 to 5 breaths fill a typical rubber balloon (~2 L).',
              formula: 'Total Volume = (Breaths per minute) × (Minutes per day) × (Volume per breath)',
              substitution: 'Total breaths/day ≈ 14 × 1440 ≈ 20,160 ≈ 20,000 breaths; Volume per breath ≈ 2 L / 4 = 0.5 L',
              calculation: 'Total Volume = 20,000 × 0.5 L = 10,000 L',
              finalAnswer: '10,000 litres of air per day',
              unit: 'L',
              source: 'textbook',
              pdf_page: 6,
              exact_heading: 'Example 1.3',
            },
            ...workedExamples.map((w) => ({
              ...w,
              problem: `Practice Question: ${stripFakeExercisePrefix(w.problem || '')}`,
              source: 'practice',
            })),
          ]
          dirty = true
        }
      }

      // 4. Class 9 Maths Ch 1 (iemh101) Think & Reflect backfill in Mod #2 / Mod #3
      if (stem === 'iemh101' && Number(mod.order_index) === 3) {
        const hasWheelchairReflect = workedExamples.some((w) => /suitable for people in wheelchairs|standard widths for a room door/i.test(String(w?.problem || '')))
        if (!hasWheelchairReflect) {
          workedExamples.push({
            problem: 'Think and Reflect (Page 5): What are the standard widths for a room door? Are the doors in your school suitable for people in wheelchairs?',
            given: 'Standard room door width ≈ 3 ft (36 inches); minimum wheelchair clearance = 32 inches.',
            formula: 'Compare Door Width vs Minimum Wheelchair Clearance (32 inches)',
            substitution: '36 inches vs 32 inches',
            calculation: '36 inches > 32 inches, giving 4 inches of clearance.',
            finalAnswer: 'Standard classroom/room doors of width ≥ 3 ft (36 inches) are suitable for wheelchair access.',
            unit: 'inches',
            source: 'textbook',
            pdf_page: 5,
            exact_heading: 'In-Text Questions (Think and Reflect)',
          })
          dirty = true
        }
      }

      // 5. Provenance normalization for worked_examples
      const normExamples = workedExamples.map((ex) => {
        const { item, verifiedBook } = normalizeWorkedExampleItem(ex, pages)
        if (verifiedBook) taggedTextbookExamples++
        else taggedPracticeExamples++
        if (
          item.source !== ex.source ||
          item.pdf_page !== ex.pdf_page ||
          item.exact_heading !== ex.exact_heading ||
          item.problem !== ex.problem
        ) {
          dirty = true
        }
        return item
      })

      // 6. Provenance normalization for visual_lesson_plan (textbook_exercises & concept_questions)
      const vlp = mod.visual_lesson_plan && typeof mod.visual_lesson_plan === 'object' ? { ...mod.visual_lesson_plan } : null
      if (vlp) {
        if (Array.isArray(vlp.textbook_exercises)) {
          vlp.textbook_exercises = vlp.textbook_exercises.map((exGroup: any) => ({
            ...exGroup,
            questions: Array.isArray(exGroup.questions)
              ? exGroup.questions.map((q: any) => {
                  const qTxt = String(q?.question || '')
                  const chk = qTxt ? verifyQuestionAgainstBook(pages, qTxt) : { isTextbook: false }
                  const nextSource = chk.isTextbook ? 'textbook' : 'practice'
                  const nextPage = chk.matchedPage
                  const cleanedQ = !chk.isTextbook && /^(?:exercise|chapter\s*end|ncert\s*exercise)/i.test(qTxt)
                    ? `Practice Question: ${stripFakeExercisePrefix(qTxt)}`
                    : qTxt
                  if (q.source !== nextSource || q.pdf_page !== nextPage || q.question !== cleanedQ) dirty = true
                  return { ...q, question: cleanedQ, source: nextSource, ...(nextPage ? { pdf_page: nextPage } : {}) }
                })
              : [],
          }))
        }

        if (Array.isArray(vlp.concept_questions)) {
          vlp.concept_questions = vlp.concept_questions.map((cq: any) => {
            if (Array.isArray(cq?.questions)) {
              return {
                ...cq,
                questions: cq.questions.map((q: any) => {
                  const qTxt = String(q?.question || '')
                  const chk = qTxt ? verifyQuestionAgainstBook(pages, qTxt) : { isTextbook: false }
                  const nextSource = chk.isTextbook ? 'textbook' : 'practice'
                  const nextPage = chk.matchedPage
                  const cleanedQ = !chk.isTextbook && /^(?:exercise|chapter\s*end|ncert\s*exercise|textbook)/i.test(qTxt)
                    ? stripFakeExercisePrefix(qTxt)
                    : qTxt
                  if (q.source !== nextSource || q.pdf_page !== nextPage || q.question !== cleanedQ) dirty = true
                  return { ...q, question: cleanedQ, source: nextSource, ...(nextPage ? { pdf_page: nextPage } : {}) }
                }),
              }
            }
            if (cq?.question) {
              const qTxt = String(cq.question)
              const chk = verifyQuestionAgainstBook(pages, qTxt)
              const nextSource = chk.isTextbook ? 'textbook' : 'practice'
              const nextPage = chk.matchedPage
              const cleanedQ = !chk.isTextbook && /^(?:exercise|chapter\s*end|ncert\s*exercise|textbook)/i.test(qTxt)
                ? stripFakeExercisePrefix(qTxt)
                : qTxt
              if (cq.source !== nextSource || cq.pdf_page !== nextPage || cq.question !== cleanedQ) dirty = true
              return { ...cq, question: cleanedQ, source: nextSource, ...(nextPage ? { pdf_page: nextPage } : {}) }
            }
            return cq
          })
        }
      }

      // 7. Sequential Solver key_concepts alignment
      const nextKc = alignSolverKeyConcepts(mod.title, normExamples, mod.key_concepts || [])
      if (JSON.stringify(nextKc) !== JSON.stringify(mod.key_concepts || [])) {
        alignedSolvers++
        dirty = true
      }

      if (dirty) {
        const updatePayload: Record<string, any> = {
          worked_examples: normExamples,
          key_concepts: nextKc,
        }
        if (vlp) updatePayload.visual_lesson_plan = vlp
        const { error: upErr } = await supabase
          .from('syllabus_modules')
          .update(updatePayload)
          .eq('id', mod.id)
        if (upErr) {
          console.error(`[ERROR] Updating module ${mod.id} (${mod.title}):`, upErr.message)
        } else {
          updatedModules++
        }
      }
    }
  }

  console.log('\n=== PHASE 4A COMPLETE ===')
  console.log({
    updatedFilenames,
    updatedModules,
    replacedBoilerplates,
    taggedTextbookExamples,
    taggedPracticeExamples,
    alignedSolvers,
  })
}

runNormalization().catch((err) => {
  console.error('Fatal Phase 4A error:', err)
  process.exit(1)
})

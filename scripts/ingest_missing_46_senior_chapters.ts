/**
 * Phase 4B Senior Secondary Ingestion Script (46 Missing NCERT Chapters)
 * ----------------------------------------------------------------------
 * Ingests all 46 extracted NCERT chapters from public/textbook-pages/*.json into
 * Supabase `curriculums` and `syllabus_modules`:
 *  - Class 11 Chemistry (kech101..106 Mid-Term Ch 1-6, kech201..203 Final-Term Ch 7-9)
 *  - Class 12 Mathematics (lemh101..106 Mid-Term Ch 1-6, lemh201..207 Final-Term Ch 7-13)
 *  - Class 12 Physics (leph101..108 Mid-Term Ch 1-8, leph201..206 Final-Term Ch 9-14)
 *  - Class 12 Chemistry (lech101..105 Mid-Term Ch 1-5, lech201..205 Final-Term Ch 6-10)
 *
 * Strictly obeys AGENTS.md Rules 10, 11, 12, 14, 15 (5-6 modules per chapter,
 * sequential textbook exercises with source="textbook" + pdf_page, practice checkpoints
 * with source="practice", zero static theory image URLs, Mid-Term vs Final-Term tags).
 */

import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import { createClient } from '@supabase/supabase-js'
import { GoogleGenAI } from '@google/genai'
import textbookPageMap from '../src/lib/textbookPageMap.json'
import { TextbookPageEntry } from '../src/lib/textbookPageSearch'

console.error(
  'This legacy ingestion script is disabled: its fallback writes generic, unverified textbook answers. ' +
    'Use scripts/build_senior_secondary_modules.mjs to generate validated Class 11–12 modules.'
)
process.exit(1)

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

interface ChapterSpec {
  stem: string
  classLevel: string
  category: string
  orderIndex: number
  termTag: 'Mid-Term' | 'Final-Term'
}

function buildTargetChapterSpecs(): ChapterSpec[] {
  const specs: ChapterSpec[] = []
  const pushSet = (
    prefix: string,
    pt1Count: number,
    pt2Count: number,
    classLevel: string,
    category: string
  ) => {
    for (let i = 1; i <= pt1Count; i++) {
      specs.push({
        stem: `${prefix}10${i}`,
        classLevel,
        category,
        orderIndex: i,
        termTag: 'Mid-Term',
      })
    }
    for (let i = 1; i <= pt2Count; i++) {
      specs.push({
        stem: `${prefix}20${i}`,
        classLevel,
        category,
        orderIndex: pt1Count + i,
        termTag: 'Final-Term',
      })
    }
  }
  pushSet('kech', 6, 3, 'Class 11', 'Chemistry')
  pushSet('lemh', 6, 7, 'Class 12', 'Mathematics')
  pushSet('leph', 8, 6, 'Class 12', 'Physics')
  pushSet('lech', 5, 5, 'Class 12', 'Chemistry')
  return specs
}

function findMapEntryForStem(stem: string): any | null {
  const chapters = (textbookPageMap as any).chapters || []
  return (
    chapters.find(
      (c: any) => path.basename(String(c.pdfPath || '')).replace(/\.pdf$/i, '').toLowerCase() === stem.toLowerCase()
    ) || null
  )
}

function buildDeterministicFallbackModules(
  spec: ChapterSpec,
  chapterTitle: string,
  mapCh: any,
  pages: TextbookPageEntry[]
): any[] {
  const isMath = spec.category === 'Mathematics'
  const sections: any[] = (mapCh?.sections || []).slice(0, 24)
  const examples: any[] = (mapCh?.examples || []).slice(0, 16)
  const exercises: any[] = mapCh?.exercises || []
  const allQuestions: any[] = exercises.flatMap((ex: any) =>
    (ex.questions || []).map((q: any) => ({
      ...q,
      exTitle: ex.title || `Exercise ${ex.number}`,
      exNumber: ex.number,
    }))
  )

  const secNames = sections.map((s) => s.title).filter(Boolean)
  const safeSecs =
    secNames.length >= 4
      ? secNames
      : [
          `${spec.orderIndex}.1 Introduction & Core Foundations`,
          `${spec.orderIndex}.2 Fundamental Laws, Theorems & Properties`,
          `${spec.orderIndex}.3 Analytical Methods & Derivations`,
          `${spec.orderIndex}.4 Standard Applications & Numerical Techniques`,
        ]

  const modules: any[] = []
  const mid = Math.ceil(safeSecs.length / 2)
  const secGroup1 = safeSecs.slice(0, mid)
  const secGroup2 = safeSecs.slice(mid)

  const makeQuizFromPractice = (qs: any[]) =>
    qs.map((q) => ({
      question: q.question,
      type: q.type || 'short_answer',
      options: q.options || [],
      correct_answer: q.ideal_answer || '',
      explanation: q.ideal_answer || '',
      hint: q.socratic_hint || '',
    }))

  const p1Excerpt = pages.slice(0, Math.min(4, pages.length)).map((p) => p.text.slice(0, 1200)).join('\n\n')
  const pMidExcerpt = pages.slice(Math.min(4, pages.length), Math.min(9, pages.length)).map((p) => p.text.slice(0, 1200)).join('\n\n')

  if (isMath) {
    // Modules 1-2: Core Theory & Theorems
    const theoryDefs = [
      {
        title: `Foundations & Definitions: ${chapterTitle}`,
        secs: secGroup1,
        excerpt: p1Excerpt,
        egs: examples.slice(0, Math.max(1, Math.ceil(examples.length / 2))),
      },
      {
        title: `Theorems, Properties & Core Methods: ${chapterTitle}`,
        secs: secGroup2,
        excerpt: pMidExcerpt || p1Excerpt,
        egs: examples.slice(Math.max(1, Math.ceil(examples.length / 2))),
      },
    ]
    theoryDefs.forEach((td, idx) => {
      const weList = (td.egs.length > 0 ? td.egs : [{ title: `Example 1`, snippet: `Apply core property of ${chapterTitle}`, page: 2 }]).slice(0, 4).map((eg: any) => ({
        problem: `${eg.title || 'Worked Example'}: ${eg.snippet || chapterTitle}`,
        given: `From NCERT ${chapterTitle} (PDF Page ${eg.page || 1})`,
        formula: `Core theorem/property from ${td.secs[0] || chapterTitle}`,
        substitution: 'Apply step-by-step algebraic substitution as shown in textbook.',
        calculation: 'Simplify cleanly using intermediate steps without skipping.',
        finalAnswer: `Verified result for ${eg.title || chapterTitle}`,
        unit: '',
        source: 'textbook',
        pdf_page: eg.page || 1,
        exact_heading: eg.title || 'Worked Example',
      }))
      const pq = Array.from({ length: 4 }, (_, qi) => ({
        question: `Explain and apply ${td.secs[qi % td.secs.length] || chapterTitle} with a concrete example.`,
        type: 'short_answer',
        ideal_answer: `Use the formal NCERT rule from ${td.secs[qi % td.secs.length] || chapterTitle}.`,
        socratic_hint: 'Start from the exact theorem condition and check domain/boundary cases.',
        source: 'practice',
      }))
      modules.push({
        order_index: idx + 1,
        title: td.title,
        description: `[CBSE ${spec.termTag} Examination Syllabus] ${td.title}`,
        subtopics: td.secs,
        key_concepts: td.secs.slice(0, 5),
        chapter_notes: `### ${td.title}\n${td.excerpt.slice(0, 3000)}`,
        worked_examples: weList,
        common_misconceptions: [`Watch domain restrictions, sign conventions, and boundary conditions in ${chapterTitle}.`],
        visual_lesson_plan: {
          subtopics: td.secs,
          concept_questions: [{ concept_index: 0, concept_title: td.secs[0] || chapterTitle, questions: pq }],
          concept_visuals: [
            {
              concept_title: td.secs[0] || chapterTitle,
              diagram_title: td.secs[0] || chapterTitle,
              diagram_type: 'graph',
              what_to_make: `Interactive Cartesian/mathematical illustration for ${td.secs[0] || chapterTitle}`,
            },
          ],
        },
        ai_system_prompt_context: `Cover every NCERT subtopic verbatim and use plot_mathematical_graph whenever functions, curves, or coordinates appear.`,
        quiz_questions: makeQuizFromPractice(pq),
      })
    })

    // Modules 3-5+: Dedicated Textbook Exercise Solvers
    const solverGroups: Array<{ title: string; qs: any[]; page: number }> = []
    if (exercises.length > 0) {
      for (const ex of exercises) {
        const qs = ex.questions || []
        if (qs.length <= 6) {
          solverGroups.push({ title: `Textbook Exercise Solver: ${ex.title || `Exercise ${ex.number}`}`, qs, page: ex.page || 1 })
        } else {
          const half = Math.ceil(qs.length / 2)
          solverGroups.push({ title: `Textbook Exercise Solver: ${ex.title} (Part 1)`, qs: qs.slice(0, half), page: qs[0]?.page || ex.page || 1 })
          solverGroups.push({ title: `Textbook Exercise Solver: ${ex.title} (Part 2)`, qs: qs.slice(half), page: qs[half]?.page || ex.page || 1 })
        }
      }
    }
    while (solverGroups.length < 3) {
      const idx = solverGroups.length + 1
      const slice = allQuestions.slice((idx - 1) * 4, idx * 4)
      solverGroups.push({
        title: `Textbook Exercise Solver ${idx}: NCERT Problems (${chapterTitle})`,
        qs: slice,
        page: slice[0]?.page || Math.max(1, pages.length - 3),
      })
    }
    for (const grp of solverGroups.slice(0, 4)) {
      const ord = modules.length + 1
      const qList = grp.qs.length > 0 ? grp.qs : [{ title: `Problem 1 (${chapterTitle})`, snippet: `Solve standard problem from ${chapterTitle}`, page: grp.page }]
      const weList = qList.slice(0, 8).map((q: any, qi: number) => ({
        problem: `${q.exTitle || 'Exercise'} • Q.${q.number || qi + 1}: ${q.snippet || q.title}`,
        given: `From NCERT ${chapterTitle} (PDF Page ${q.page || grp.page})`,
        formula: `Standard NCERT formula for ${chapterTitle}`,
        substitution: 'Substitute given values carefully with units/domains.',
        calculation: 'Show all intermediate algebraic/calculus/vector steps without skipping.',
        finalAnswer: `Verified solution for Q.${q.number || qi + 1}`,
        unit: '',
        source: 'textbook',
        pdf_page: q.page || grp.page,
        exact_heading: q.exTitle || 'NCERT Exercise',
      }))
      const kcs = weList.slice(0, 4).map((w: any) => `${w.exact_heading} (Pg. ${w.pdf_page}): ${w.problem.slice(0, 80)}`)
      const pq = [
        {
          question: `Solve a parallel practice variation based on ${chapterTitle}.`,
          type: 'short_answer',
          ideal_answer: 'Follow Given -> Formula -> Substitution -> Calculation -> Boxed Answer.',
          socratic_hint: 'Check signs, boundary limits, and domain.',
          source: 'practice',
        },
      ]
      modules.push({
        order_index: ord,
        title: grp.title,
        description: `[CBSE ${spec.termTag} Examination Syllabus] ${grp.title}`,
        subtopics: kcs,
        key_concepts: kcs,
        chapter_notes: `### ${grp.title}\nSolved sequentially from NCERT PDF Page ${grp.page}.`,
        worked_examples: weList,
        common_misconceptions: [`Do not skip intermediate verification steps in ${grp.title}.`],
        visual_lesson_plan: {
          subtopics: kcs,
          concept_questions: [{ concept_index: 0, concept_title: kcs[0] || grp.title, questions: pq }],
          concept_visuals: [],
        },
        ai_system_prompt_context: `Solve each NCERT question sequentially starting at Q1 and open the textbook side viewer to Page ${grp.page}.`,
        quiz_questions: makeQuizFromPractice(pq),
      })
    }
  } else {
    // Science (Physics / Chemistry): 4 deep conceptual/mechanism/derivation/numerical modules + 1 dedicated Exercise Solver module
    const chunkCount = 4
    const chunkSize = Math.max(1, Math.ceil(safeSecs.length / chunkCount))
    for (let i = 0; i < chunkCount; i++) {
      const sub = safeSecs.slice(i * chunkSize, (i + 1) * chunkSize)
      const secTitle = sub[0] || `${chapterTitle} — Part ${i + 1}`
      const pStart = Math.floor((i * pages.length) / chunkCount)
      const pEnd = Math.min(pages.length, Math.floor(((i + 1) * pages.length) / chunkCount) + 1)
      const excerpt = pages.slice(pStart, pEnd).map((p) => p.text.slice(0, 1000)).join('\n\n')
      const eg = examples[i]
      const weList = eg
        ? [
            {
              problem: `${eg.title || `Example ${spec.orderIndex}.${i + 1}`}: ${eg.snippet || chapterTitle}`,
              given: `Verbatim NCERT problem (PDF Page ${eg.page || pStart + 1})`,
              formula: `Governing physical/chemical law in ${secTitle}`,
              substitution: 'Convert quantities to SI units and substitute carefully.',
              calculation: 'Evaluate step-by-step with exact units.',
              finalAnswer: `Verified textbook answer (Page ${eg.page || pStart + 1})`,
              unit: '',
              source: 'textbook',
              pdf_page: eg.page || pStart + 1,
              exact_heading: eg.title || 'Worked Example',
            },
          ]
        : []
      const pq = Array.from({ length: 4 }, (_, qi) => ({
        question: `Why and how does ${sub[qi % Math.max(1, sub.length)] || secTitle} behave under changing physical/chemical conditions?`,
        type: 'short_answer',
        ideal_answer: `Reason from first principles, SI units, and balanced equations/laws of ${chapterTitle}.`,
        socratic_hint: 'Trace particle/field behavior and SI units first.',
        source: 'practice',
      }))
      modules.push({
        order_index: i + 1,
        title: `${secTitle.replace(/^\d+\.\d+\s*/, '')} (${chapterTitle})`,
        description: `[CBSE ${spec.termTag} Examination Syllabus] ${sub.join(', ')}`,
        subtopics: sub.length > 0 ? sub : [secTitle],
        key_concepts: sub.length > 0 ? sub : [secTitle],
        chapter_notes: `### ${secTitle}\n${excerpt.slice(0, 3200)}`,
        worked_examples: weList,
        common_misconceptions: [`Always convert non-SI values to SI units before substituting into laws of ${chapterTitle}.`],
        visual_lesson_plan: {
          subtopics: sub,
          concept_questions: [{ concept_index: 0, concept_title: secTitle, questions: pq }],
          concept_visuals: [],
        },
        ai_system_prompt_context: `Teach ${secTitle} with Predict-Observe-Explain / Johnstone's Triangle, SI units, and balanced equations.`,
        quiz_questions: makeQuizFromPractice(pq),
      })
    }

    // Module 5: Dedicated NCERT Exercise & Numericals Solver
    const backPage = exercises[exercises.length - 1]?.page || Math.max(1, pages.length - 3)
    const solverQs = (allQuestions.length > 0 ? allQuestions : [{ number: '1', snippet: `Solve standard numericals from ${chapterTitle}`, page: backPage, exTitle: 'NCERT Exercises' }]).slice(0, 10)
    const weList = solverQs.map((q: any, qi: number) => ({
      problem: `${q.exTitle || 'Exercises'} • Q.${q.number || qi + 1}: ${q.snippet || q.title}`,
      given: `From NCERT ${chapterTitle} (PDF Page ${q.page || backPage})`,
      formula: `Governing equation/law of ${chapterTitle}`,
      substitution: 'Convert to SI units and substitute.',
      calculation: 'Show every numerical step and dimensional check.',
      finalAnswer: `Verified answer with SI units for Q.${q.number || qi + 1}`,
      unit: '',
      source: 'textbook',
      pdf_page: q.page || backPage,
      exact_heading: q.exTitle || 'Exercises',
    }))
    const kcs = weList.slice(0, 5).map((w: any) => `${w.exact_heading} (Pg. ${w.pdf_page}): ${w.problem.slice(0, 80)}`)
    modules.push({
      order_index: 5,
      title: `Textbook Exercise Solver: NCERT In-Text & Chapter-End Exercises (${chapterTitle})`,
      description: `[CBSE ${spec.termTag} Examination Syllabus] Complete sequential solutions for ${chapterTitle} exercises.`,
      subtopics: kcs,
      key_concepts: kcs,
      chapter_notes: `### NCERT Exercises (${chapterTitle})\nAll exercises starting on PDF Page ${backPage}.`,
      worked_examples: weList,
      common_misconceptions: [`Check units and signs carefully in ${chapterTitle} numericals.`],
      visual_lesson_plan: {
        subtopics: kcs,
        concept_questions: [
          {
            concept_index: 0,
            concept_title: kcs[0] || chapterTitle,
            questions: [
              {
                question: `Solve a board-pattern numerical application of ${chapterTitle}.`,
                type: 'short_answer',
                ideal_answer: 'State Given with SI units -> Formula -> Substitution -> Calculation -> Boxed Answer.',
                socratic_hint: 'Write Given in SI units first.',
                source: 'practice',
              },
            ],
          },
        ],
        concept_visuals: [],
      },
      ai_system_prompt_context: `Open Page ${backPage} in Side Book Viewer and solve/pose each verbatim NCERT question sequentially starting from Q1.`,
      quiz_questions: [],
    })
  }

  return modules
}

async function generateModulesViaGemini(
  spec: ChapterSpec,
  chapterTitle: string,
  mapCh: any,
  pages: TextbookPageEntry[]
): Promise<any[] | null> {
  if (!genAI) return null
  const totalBook = pages.map((p) => `[PDF Page ${p.page}]\n${p.text}`).join('\n\n')
  const trimmedBook =
    totalBook.length <= 42000
      ? totalBook
      : `${totalBook.slice(0, 20000)}\n\n...[MIDDLE SECTION SUMMARIZED]...\n\n${totalBook.slice(-20000)}`
  const isMath = spec.category === 'Mathematics'
  const architectureRule = isMath
    ? `Create 5 or 6 modules: Modules 1-2 cover ALL foundational concepts, definitions, and theorems with worked examples; Modules 3-5/6 MUST be dedicated "Textbook Exercise Solver" modules covering ALL NCERT exercises sequentially.`
    : `Create 5 or 6 modules: Modules 1-4 cover deep physical/chemical mechanisms, derivations, lab activities, balanced equations, and worked examples; Module 5 (and 6 if large) MUST be a dedicated "Textbook Exercise Solver" solving the chapter's NCERT exercises & numericals.`

  const prompt = `You are a senior CBSE curriculum architect for ${spec.classLevel} ${spec.category}.
Chapter ${spec.orderIndex}: "${chapterTitle}" (${spec.termTag} Examination Syllabus)
${architectureRule}

STRICT INVARIANTS:
1. Return strictly a JSON array of 5 to 6 module objects.
2. Every worked example or exercise MUST match real content from the BOOK PAGES below, with exact "pdf_page" (1-based integer), "exact_heading", "source": "textbook", and full step-by-step fields ("problem", "given", "formula", "substitution", "calculation", "finalAnswer", "unit").
3. Include 2 to 4 Socratic check questions per module under "concept_questions" with "source": "practice" (and never fake Exercise X.Y numbers on practice questions).
4. Zero image URLs. For Maths/Physics/Physical Chemistry topics involving functions/curves/graphs, include optional "mafs_graph_config" with "x_range", "y_range", "curves", and "points".

JSON schema per module:
{
  "order_index": 1,
  "title": "...",
  "description": "[CBSE ${spec.termTag} Examination Syllabus] ...",
  "subtopics": ["..."],
  "key_concepts": ["..."],
  "chapter_notes": "...",
  "worked_examples": [
    {
      "problem": "...",
      "given": "...",
      "formula": "...",
      "substitution": "...",
      "calculation": "...",
      "finalAnswer": "...",
      "unit": "",
      "source": "textbook",
      "pdf_page": 1,
      "exact_heading": "..."
    }
  ],
  "common_misconceptions": ["..."],
  "concept_questions": [
    {
      "question": "...",
      "type": "short_answer",
      "ideal_answer": "...",
      "socratic_hint": "...",
      "source": "practice"
    }
  ]
}

BOOK PAGES:
${trimmedBook}`

  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const res = await genAI.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: prompt,
        config: { responseMimeType: 'application/json', temperature: 0.2 },
      })
      const parsed = JSON.parse(res.text || '[]')
      if (Array.isArray(parsed) && parsed.length >= 5) {
        return parsed.map((m: any, idx: number) => {
          const ord = Number(m.order_index) || idx + 1
          const cqs = Array.isArray(m.concept_questions) ? m.concept_questions : []
          return {
            order_index: ord,
            title: String(m.title || `${chapterTitle} — Module ${ord}`),
            description: String(m.description || `[CBSE ${spec.termTag} Examination Syllabus] ${chapterTitle}`),
            subtopics: Array.isArray(m.subtopics) && m.subtopics.length ? m.subtopics : [chapterTitle],
            key_concepts: Array.isArray(m.key_concepts) && m.key_concepts.length ? m.key_concepts : [chapterTitle],
            chapter_notes: String(m.chapter_notes || ''),
            worked_examples: Array.isArray(m.worked_examples) ? m.worked_examples : [],
            common_misconceptions: Array.isArray(m.common_misconceptions) ? m.common_misconceptions : [],
            visual_lesson_plan: {
              subtopics: Array.isArray(m.subtopics) ? m.subtopics : [],
              concept_questions: [
                {
                  concept_index: 0,
                  concept_title: (Array.isArray(m.key_concepts) && m.key_concepts[0]) || m.title,
                  questions: cqs.map((q: any) => ({ ...q, source: q.source || 'practice' })),
                },
              ],
              concept_visuals: Array.isArray(m.concept_visuals) ? m.concept_visuals : [],
            },
            ai_system_prompt_context: `Teach strictly from CBSE ${spec.classLevel} ${spec.category} Chapter ${spec.orderIndex}: "${chapterTitle}" with sequential textbook solving and clean practice checkpoints.`,
            quiz_questions: cqs.map((q: any) => ({
              question: q.question,
              type: q.type || 'short_answer',
              options: q.options || [],
              correct_answer: q.ideal_answer || '',
              explanation: q.ideal_answer || '',
              hint: q.socratic_hint || '',
            })),
          }
        })
      }
    } catch (err: any) {
      console.warn(`  [Gemini retry ${attempt}] ${spec.stem}:`, err?.message || err)
      await new Promise((r) => setTimeout(r, 1500))
    }
  }
  return null
}

async function processChapter(spec: ChapterSpec): Promise<{ stem: string; modulesCount: number; mode: string }> {
  const jsonPath = path.resolve('public/textbook-pages', `${spec.stem}.json`)
  const doc = JSON.parse(fs.readFileSync(jsonPath, 'utf8'))
  const pages: TextbookPageEntry[] = doc.pages || []
  const mapCh = findMapEntryForStem(spec.stem)
  const chapterTitle = mapCh?.chapterTitle || `Chapter ${spec.orderIndex}`

  // Upsert curriculum
  const { data: existingCurr } = await supabase
    .from('curriculums')
    .select('id')
    .eq('class_level', spec.classLevel)
    .eq('category', spec.category)
    .eq('order_index', spec.orderIndex)
    .maybeSingle()

  const curriculumId = existingCurr?.id || crypto.randomUUID()
  const currPayload = {
    id: curriculumId,
    title: `Chapter ${spec.orderIndex}: ${chapterTitle}`,
    description: `[CBSE ${spec.termTag} Examination Syllabus] Complete NCERT ${spec.classLevel} ${spec.category} curriculum for ${chapterTitle}.`,
    category: spec.category,
    difficulty_level: 'advanced',
    estimated_duration_minutes: 150,
    is_published: true,
    class_level: spec.classLevel,
    order_index: spec.orderIndex,
    board: 'CBSE',
    notes_source_filename: `${spec.stem}.pdf`,
    notes_summary: `[${spec.termTag} Syllabus] ${chapterTitle} (${pages.length} NCERT pages)`,
    notes_updated_at: new Date().toISOString(),
  }

  if (existingCurr) {
    await supabase.from('curriculums').update(currPayload).eq('id', curriculumId)
  } else {
    const { error: insErr } = await supabase.from('curriculums').insert(currPayload)
    if (insErr) throw new Error(`Curriculum insert failed for ${spec.stem}: ${insErr.message}`)
  }

  // Check if >= 5 modules already exist
  const { data: existingMods } = await supabase
    .from('syllabus_modules')
    .select('id, order_index')
    .eq('curriculum_id', curriculumId)
    .order('order_index')

  if (existingMods && existingMods.length >= 5) {
    return { stem: spec.stem, modulesCount: existingMods.length, mode: 'already_present' }
  }

  let modules = await generateModulesViaGemini(spec, chapterTitle, mapCh, pages)
  let mode = 'gemini_2_5_flash'
  if (!modules || modules.length < 5) {
    modules = buildDeterministicFallbackModules(spec, chapterTitle, mapCh, pages)
    mode = 'deterministic_fallback'
  }

  for (const mod of modules) {
    const payload = {
      curriculum_id: curriculumId,
      order_index: mod.order_index,
      title: mod.title,
      description: mod.description,
      key_concepts: mod.key_concepts || [],
      subtopics: mod.subtopics || [],
      success_criteria: `Master ${mod.title} with step-by-step NCERT derivations and numerical precision.`,
      chapter_notes: mod.chapter_notes || '',
      worked_examples: mod.worked_examples || [],
      common_misconceptions: mod.common_misconceptions || [],
      visual_lesson_plan: mod.visual_lesson_plan || {},
      ai_system_prompt_context: mod.ai_system_prompt_context || '',
      estimated_minutes: 25,
      quiz_questions: mod.quiz_questions || [],
      class_level: spec.classLevel,
      board: 'CBSE',
    }

    const { data: exMod } = await supabase
      .from('syllabus_modules')
      .select('id')
      .eq('curriculum_id', curriculumId)
      .eq('order_index', mod.order_index)
      .maybeSingle()

    if (exMod) {
      await supabase.from('syllabus_modules').update(payload).eq('id', exMod.id)
    } else {
      const { error: mInsErr } = await supabase.from('syllabus_modules').insert(payload)
      if (mInsErr) throw new Error(`Module insert failed (${spec.stem} mod ${mod.order_index}): ${mInsErr.message}`)
    }
  }

  return { stem: spec.stem, modulesCount: modules.length, mode }
}

async function runPhase4B() {
  console.log('=== PHASE 4B: INGESTING ALL 46 MISSING CLASS 11-12 NCERT CHAPTERS TO SUPABASE ===\n')
  const specs = buildTargetChapterSpecs()
  console.log(`Target chapters: ${specs.length}`)

  const results: Array<{ stem: string; modulesCount: number; mode: string }> = []
  const concurrency = 4
  for (let i = 0; i < specs.length; i += concurrency) {
    const batch = specs.slice(i, i + concurrency)
    const batchRes = await Promise.all(batch.map((s) => processChapter(s)))
    for (const r of batchRes) {
      console.log(`  [OK] ${r.stem}: ${r.modulesCount} modules (${r.mode})`)
      results.push(r)
    }
  }

  console.log('\n=== PHASE 4B COMPLETE ===')
  console.log(`Total chapters processed: ${results.length}`)
  console.log(
    'Breakdown by mode:',
    results.reduce((acc: Record<string, number>, r) => {
      acc[r.mode] = (acc[r.mode] || 0) + 1
      return acc
    }, {})
  )
}

runPhase4B().catch((err) => {
  console.error('Fatal Phase 4B error:', err)
  process.exit(1)
})

#!/usr/bin/env node

/**
 * Rebuild Class 11–12 CBSE Mathematics, Physics, Chemistry and Biology modules
 * from the extracted textbook pages. Generation writes local JSON only.
 * Database writes require the explicit --apply flag; pruning requires --prune.
 */

import fs from 'node:fs/promises'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { GoogleGenAI } from '@google/genai'
import { createClient } from '@supabase/supabase-js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SOURCE_DIR = path.join(ROOT, 'public', 'textbook-pages')
const OUTPUT_DIR = path.join(ROOT, 'scripts', 'senior_secondary_modules')
const MAP_PATH = path.join(ROOT, 'src', 'lib', 'textbookPageMap.json')
const TARGET_CLASSES = new Set([11, 12])
const TARGET_SUBJECTS = new Set(['Mathematics', 'Physics', 'Chemistry', 'Biology'])

function loadEnvFile(file) {
  try {
    const lines = requireText(file).split(/\r?\n/)
    for (const line of lines) {
      const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/)
      if (!match || process.env[match[1]]) continue
      const value = match[2].replace(/\s+#.*$/, '').trim().replace(/^(['"])(.*)\1$/, '$2')
      process.env[match[1]] = value
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
}

function requireText(file) {
  return fsSync.readFileSync(file, 'utf8')
}

import fsSync from 'node:fs'

loadEnvFile(path.join(ROOT, '.env.local'))
const MODEL = process.env.CURRICULUM_MODEL || 'gemini-3.8-flash'

const args = new Set(process.argv.slice(2))
const onlyArg = process.argv.find((value) => value.startsWith('--only='))
const limitArg = process.argv.find((value) => value.startsWith('--limit='))
const onlyStem = onlyArg?.slice('--only='.length).toLowerCase()
const limit = limitArg ? Number(limitArg.slice('--limit='.length)) : Infinity
const shouldGenerate = args.has('--generate') || args.has('--all') || (!args.has('--push') && !args.has('--validate'))
const shouldPush = args.has('--push') || args.has('--all')
const apply = args.has('--apply')
const prune = args.has('--prune')

function normalized(value) {
  return String(value || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

function stableHash(value) {
  return crypto.createHash('sha256').update(value).digest('hex')
}

function termFor(chapter) {
  return Number(chapter.part) === 2 ? 'Final-Term' : 'Mid-Term'
}

function sourceIndex(chapter) {
  const examples = (chapter.examples || []).map((item) => ({
    id: item.id,
    kind: 'worked_example',
    number: item.number,
    heading: item.title,
    page: item.page,
    locator_only: true,
  }))
  const questions = (chapter.exercises || []).flatMap((exercise) =>
    (exercise.questions || []).map((item, index) => ({
      id: `${exercise.id}:${item.id || item.number || index + 1}`,
      kind: 'textbook_question',
      exercise: exercise.title,
      number: item.number,
      heading: item.title,
      page: item.page,
      locator_only: true,
    }))
  )
  return { sections: chapter.sections || [], examples, questions }
}

function chapterPrompt(meta, pages, index) {
  const pageText = pages.map((page) => `\n===== TEXTBOOK PDF PAGE ${page.page} =====\n${page.text}`).join('\n')
  const isMath = meta.subject === 'Mathematics'
  const subjectPlan = isMath
    ? 'Use Modules 1–2 for intuition, exact concepts, definitions and theorem/proof work. Use the remaining modules as sequential textbook exercise solvers; keep each question in its actual book section and solve every visible worked example, in-text question, Think and Reflect item, and exercise part.'
    : 'Use the first four modules for the chapter’s concepts, mechanisms, laws, derivations, examples and activities. Use the final one or two modules for complete, sequential textbook in-text and end-of-chapter question solving. Do not omit subparts.'

  return `You are preparing a carefully checked CBSE classroom module set for Class ${meta.classLevel} ${meta.subject}, Chapter ${meta.chapterNumber}: “${meta.chapterTitle}”. The source is the full extracted textbook below. Syllabus term: ${meta.termTag}. Source filename: ${meta.stem}.json.

TEACHING STANDARD
- Return 5 or 6 modules, in learning order. Make module count fit chapter length; never drop a textbook section to meet a length target.
- Teach like a skilled classroom teacher: connect each hard idea to an accurate everyday example, explain the mechanism in plain language, then state the formal model and its limits. Use different teaching approaches where useful (analogy, prediction, demonstration, comparison, derivation, worked problem, retrieval question), while keeping the chapter sequence coherent.
- Notes must be board-ready and original explanations, not a dump of extracted OCR. Preserve exact section headings and question wording where the question is presented. Use readable Unicode maths/chemistry notation, subscripts, superscripts, radicals, arrows, balanced equations and SI units.
- Include textbook page numbers (the numbers above are 1-based PDF pages) for every source question/example/activity. If page text is garbled or an answer cannot be established, say that in the item’s “verification_note”; never invent a value or claim an answer was verified.
- Solve each mathematical/numerical item with: Given, To find, law/formula, substitution, every meaningful calculation step, units/dimensional check, and final answer. For proofs include statement, construction if needed, reasons at each step, and conclusion. For science activities include Apparatus, Method, Observation, Inference, and safety note when relevant.
- Explanatory modules must each have 4–6 focused Socratic concept questions with a concise ideal answer and hint. Do not label tutor-created questions as textbook exercises.
- Include 5–10 original practice/quiz questions per module with answer and explanation. Do not mislabel these as textbook content.
- Do not create static image URLs or canned fixed-number diagrams. Supply short academic search queries or dynamic graph/diagram specifications only when useful. Never use raw asterisks, caret exponents, or double-slash syntax in board notes; use Unicode symbols and hyphen bullets.
- Keep the student scope to school curriculum; no entrance-exam framing.

MODULE ARCHITECTURE
${subjectPlan}

OUTPUT CONTRACT
Return one JSON object only (no markdown fences), matching:
{
  "chapter": {"stem":"${meta.stem}","class_level":"Class ${meta.classLevel}","subject":"${meta.subject}","chapter_number":${meta.chapterNumber},"chapter_title":"${meta.chapterTitle}","term":"${meta.termTag}","source_file":"${meta.stem}.json","source_pages":${pages.length}},
  "coverage_report": {"page_numbers_reviewed":[1,2],"section_headings_covered":["exact headings"],"textbook_items_found":[{"page":1,"heading":"exact book heading","kind":"example|in_text_question|activity|exercise","question_numbers":["1"]}],"known_extraction_index_ids_reviewed":["ids from the locator index"],"unmapped_or_false_locator_ids":[{"id":"locator-id","reason":"page evidence showing this was a false OCR hit"}],"uncertainties":[]},
  "modules": [{
    "order_index":1,"title":"...","description":"[CBSE ${meta.termTag} Examination Syllabus] ...","term_tag":"${meta.termTag}",
    "subtopics":["..."],"key_concepts":["..."],"success_criteria":"...","estimated_minutes":35,
    "source_pages":[1,2],"chapter_notes":"Detailed original teacher notes in Markdown.",
    "worked_examples":[{"source":"textbook","source_id":"...","exact_heading":"...","pdf_page":1,"problem":"Exact question/example wording from the page.","given":"...","to_find":"...","formula":"...","substitution":"...","calculation":"Numbered, complete steps.","finalAnswer":"...","unit":"...","verification_note":"...","apparatus":"...","method":"...","observation":"...","inference":"..."}],
    "practice_questions":[{"source":"practice","question":"...","type":"short_answer","ideal_answer":"...","socratic_hint":"..."}],
    "common_misconceptions":["..."],
    "visual_lesson_plan":{"subtopics":["..."],"source_page_numbers":[1,2],"concept_questions":[{"concept_index":0,"concept_title":"...","questions":[{"question":"...","type":"short_answer","ideal_answer":"...","socratic_hint":"...","source":"practice"}]}],"concept_visuals":[{"concept_title":"...","diagram_title":"...","diagram_type":"search|graph|dynamic_diagram","query":"2–5 word educational query","what_to_make":"..."}]},
    "ai_system_prompt_context":"Short teacher directive; explain, write/visualize, ask one checkpoint and wait.",
    "quiz_questions":[{"question":"...","type":"multiple_choice","options":["A...","B...","C...","D..."],"correct_answer":"...","explanation":"...","hint":"..."}]
  }]
}

SOURCE RULES
1. Read every textbook page in order. coverage_report.page_numbers_reviewed must list each page 1 through ${pages.length}; modules’ source_pages together must cover those page numbers. List every supplied locator ID in known_extraction_index_ids_reviewed. For each example/question locator, either solve it exactly once using its ID as worked_examples.source_id, or list it in unmapped_or_false_locator_ids with a page-based explanation if it is demonstrably a false OCR hit.
2. Find all actual worked examples, in-text questions, activities/experiments, Think and Reflect / Try These tasks, and end exercises in the source. Put every actual example/question into worked_examples exactly once, including each distinct subpart. Preserve its exact heading/question and page. Combine solutions into exercise-solver modules only; do not omit solutions to save space.
3. The index below is only an OCR locator; it can contain truncated snippets or false matches. Verify each locator against the full page text and correct it from the page. Also find textbook items that the index omitted. Do not create content merely because an index item exists.
4. Return complete solutions grounded in the textbook and established school-level principles. Do not write placeholder phrases such as “verified answer,” “apply the standard formula,” or “solution follows.”
5. Use the supplied source chapter’s original board notation and map chapter-specific terms accurately. Tag descriptions with the syllabus term exactly.

OCR LOCATOR INDEX (not authoritative; verify against pages):
${JSON.stringify(index)}

FULL TEXTBOOK PAGES:
${pageText}`
}

function validateModuleSet(doc, meta, pageCount) {
  const problems = []
  const modules = doc?.modules
  if (!Array.isArray(modules) || modules.length < 5 || modules.length > 6) problems.push('module count must be 5–6')
  if (doc?.chapter?.stem !== meta.stem || doc?.chapter?.chapter_title !== meta.chapterTitle) problems.push('chapter identity mismatch')
  if (!Array.isArray(doc?.coverage_report?.page_numbers_reviewed)) problems.push('missing coverage page audit')
  else {
    const reviewed = new Set(doc.coverage_report.page_numbers_reviewed.map(Number))
    for (let page = 1; page <= pageCount; page++) if (!reviewed.has(page)) problems.push(`coverage audit omitted source page ${page}`)
  }
  if (!Array.isArray(doc?.coverage_report?.textbook_items_found) || !doc.coverage_report.textbook_items_found.length) problems.push('coverage audit found no textbook items')
  const expectedLocatorIds = [
    ...(meta.locator.sections || []).map((item) => item.id),
    ...(meta.locator.examples || []).map((item) => item.id),
    ...(meta.locator.questions || []).map((item) => item.id),
  ].filter(Boolean)
  const reviewedIds = new Set(doc?.coverage_report?.known_extraction_index_ids_reviewed || [])
  for (const id of expectedLocatorIds) if (!reviewedIds.has(id)) problems.push(`coverage audit did not review locator ${id}`)
  const solvedIds = new Set((modules || []).flatMap((m) => (m.worked_examples || []).map((item) => item.source_id)))
  const falseLocators = doc?.coverage_report?.unmapped_or_false_locator_ids || []
  const falseLocatorIds = new Set(falseLocators.map((item) => item.id))
  for (const item of falseLocators) if (!item.reason || String(item.reason).length < 30) problems.push(`false OCR locator ${item.id} needs a source-based explanation`)
  const requiredQuestionIds = [...(meta.locator.examples || []), ...(meta.locator.questions || [])].map((item) => item.id).filter(Boolean)
  const sourceIdList = (modules || []).flatMap((m) => (m.worked_examples || []).map((item) => item.source_id))
  for (const id of requiredQuestionIds) {
    const count = sourceIdList.filter((value) => value === id).length
    if (count !== 1 && !falseLocatorIds.has(id)) problems.push(`locator ${id} appears ${count} times; expected exactly one solution`)
    if (count > 1) problems.push(`locator ${id} is duplicated across modules`)
    if (count !== 1 && !falseLocatorIds.has(id)) problems.push(`locator ${id} was neither solved nor explained as a false OCR hit`)
  }
  const pagesUsed = new Set()
  for (let i = 0; i < (modules || []).length; i++) {
    const m = modules[i]
    if (Number(m.order_index) !== i + 1) problems.push(`module order must be contiguous at ${i + 1}`)
    for (const field of ['title', 'description', 'success_criteria', 'chapter_notes', 'ai_system_prompt_context']) {
      if (typeof m[field] !== 'string' || m[field].trim().length < (field === 'chapter_notes' ? 800 : 12)) problems.push(`module ${i + 1} has inadequate ${field}`)
    }
    if (!Array.isArray(m.subtopics) || m.subtopics.length < 2) problems.push(`module ${i + 1} needs detailed subtopics`)
    if (!Array.isArray(m.key_concepts) || m.key_concepts.length < 3) problems.push(`module ${i + 1} needs core concepts`)
    for (const page of m.source_pages || []) {
      const n = Number(page)
      if (!Number.isInteger(n) || n < 1 || n > pageCount) problems.push(`module ${i + 1} has invalid source page ${page}`)
      else pagesUsed.add(n)
    }
    const questions = m.visual_lesson_plan?.concept_questions
    if (!Array.isArray(questions) || !questions.length) problems.push(`module ${i + 1} has no concept question set`)
    for (const set of questions || []) {
      if (!Array.isArray(set.questions) || set.questions.length < 4 || set.questions.length > 6) problems.push(`module ${i + 1} concept question set must contain 4–6 questions`)
    }
    if (!Array.isArray(m.quiz_questions) || m.quiz_questions.length < 5) problems.push(`module ${i + 1} needs at least 5 quiz questions`)
    for (const item of m.worked_examples || []) {
      if (item.source !== 'textbook' || !item.problem || item.problem.trim().length < 25) problems.push(`module ${i + 1} has an incomplete textbook solution item`)
      if (!Number.isInteger(Number(item.pdf_page)) || Number(item.pdf_page) < 1 || Number(item.pdf_page) > pageCount) problems.push(`module ${i + 1} has invalid problem page`)
      if (!item.source_id || !item.exact_heading || !item.calculation || !item.finalAnswer || !item.verification_note) problems.push(`module ${i + 1} has incomplete solution fields`)
      if (/verified answer|solution follows|apply the standard formula|standard textbook answer/i.test(`${item.calculation} ${item.finalAnswer}`)) problems.push(`module ${i + 1} contains placeholder solution language`)
    }
    for (const quiz of m.quiz_questions || []) {
      if (!quiz.question || !quiz.correct_answer || !quiz.explanation || !Array.isArray(quiz.options) || quiz.options.length !== 4) problems.push(`module ${i + 1} has an incomplete multiple-choice item`)
    }
    const displayText = `${m.chapter_notes}\n${JSON.stringify(m.worked_examples || [])}`
    if (/\^|\*|\/\//.test(displayText)) problems.push(`module ${i + 1} contains raw programming-style math markers`)
    const rawModule = JSON.stringify(m)
    if (/https?:\/\//i.test(rawModule)) problems.push(`module ${i + 1} contains an external URL; visuals must be queries/specifications`)
  }
  for (let page = 1; page <= pageCount; page++) if (!pagesUsed.has(page)) problems.push(`modules do not reference source page ${page}`)
  return [...new Set(problems)]
}

async function listTargets() {
  const map = JSON.parse(await fs.readFile(MAP_PATH, 'utf8'))
  const candidates = (map.chapters || []).filter((chapter) =>
    TARGET_CLASSES.has(Number(chapter.classLevel)) && TARGET_SUBJECTS.has(chapter.subject)
  )
  const result = []
  for (const chapter of candidates) {
    const stem = path.basename(chapter.pdfPath || '').replace(/\.pdf$/i, '').toLowerCase()
    const sourcePath = path.join(SOURCE_DIR, `${stem}.json`)
    try {
      const source = JSON.parse(await fs.readFile(sourcePath, 'utf8'))
      if (!Array.isArray(source.pages) || !source.pages.length) throw new Error('no extracted pages')
      result.push({
        stem,
        classLevel: Number(chapter.classLevel),
        subject: chapter.subject,
        chapterNumber: Number(chapter.chapterNumber),
        part: Number(chapter.part),
        chapterTitle: chapter.chapterTitle,
        pdfPath: chapter.pdfPath,
        termTag: termFor(chapter),
        source,
        locator: sourceIndex(chapter),
        sourceHash: stableHash(source.pages.map((page) => `${page.page}\n${page.text || ''}`).join('\n')),
      })
    } catch (error) {
      throw new Error(`Missing/invalid extracted source for ${stem}: ${error.message}`)
    }
  }
  const unique = new Map(result.map((item) => [item.stem, item]))
  const targets = [...unique.values()].sort((a, b) => a.classLevel - b.classLevel || a.subject.localeCompare(b.subject) || a.chapterNumber - b.chapterNumber)
  if (onlyStem) {
    const selected = targets.filter((item) => item.stem === onlyStem)
    if (!selected.length) throw new Error(`Unknown target chapter stem: ${onlyStem}`)
    return selected
  }
  return targets.slice(0, limit)
}

async function readOutput(meta) {
  const file = path.join(OUTPUT_DIR, `${meta.stem}.json`)
  const parsed = JSON.parse(await fs.readFile(file, 'utf8'))
  if (parsed.source_hash !== meta.sourceHash) throw new Error(`${meta.stem}: output is stale; regenerate after source changes`)
  const errors = validateModuleSet(parsed, meta, meta.source.pages.length)
  if (errors.length) throw new Error(`${meta.stem}: validation failed: ${errors.slice(0, 8).join('; ')}`)
  return { file, doc: parsed }
}

async function generate(targets) {
  const apiKey = process.env.GEMINI_API_KEY
  if (!apiKey) throw new Error('GEMINI_API_KEY is required for generation')
  const ai = new GoogleGenAI({ apiKey })
  await fs.mkdir(OUTPUT_DIR, { recursive: true })
  console.log(`Generating ${targets.length} chapter sets with ${MODEL}; output: ${path.relative(ROOT, OUTPUT_DIR)}`)
  for (const meta of targets) {
    const outputFile = path.join(OUTPUT_DIR, `${meta.stem}.json`)
    if (!args.has('--force')) {
      try {
        await readOutput(meta)
        console.log(`[SKIP] ${meta.stem} already valid for current source`)
        continue
      } catch (error) {
        if (error.code !== 'ENOENT') console.log(`[BUILD] ${meta.stem}: ${error.message}`)
      }
    }
    const prompt = chapterPrompt(meta, meta.source.pages, meta.locator)
    const response = await ai.models.generateContent({
      model: MODEL,
      contents: prompt,
      config: { responseMimeType: 'application/json', temperature: 0.15, maxOutputTokens: 60000 },
    })
    const text = response.text || ''
    let doc
    try {
      doc = JSON.parse(text)
    } catch {
      throw new Error(`${meta.stem}: model response was not valid JSON; no file saved. Review the response/model limit before rerunning.`)
    }
    doc.source_hash = meta.sourceHash
    doc.generated_at = new Date().toISOString()
    doc.model = MODEL
    const errors = validateModuleSet(doc, meta, meta.source.pages.length)
    if (errors.length) throw new Error(`${meta.stem}: validation rejected output: ${errors.slice(0, 12).join('; ')}. No file saved.`)
    await fs.writeFile(outputFile, `${JSON.stringify(doc, null, 2)}\n`, 'utf8')
    const usage = response.usageMetadata
    console.log(`[OK] ${meta.stem}: ${doc.modules.length} modules; ${doc.coverage_report.textbook_items_found?.length || 0} sourced items; input/output tokens ${usage?.promptTokenCount ?? '?'} / ${usage?.candidatesTokenCount ?? '?'}`)
  }
}

function curriculumPayload(meta, id, existing) {
  const shared = {
    title: `Chapter ${meta.chapterNumber}: ${meta.chapterTitle}`,
    description: `[CBSE ${meta.termTag} Examination Syllabus] Class ${meta.classLevel} ${meta.subject}: ${meta.chapterTitle}.`,
    category: meta.subject,
    class_level: `Class ${meta.classLevel}`,
    order_index: meta.chapterNumber,
    board: 'CBSE',
    notes_source_filename: `${meta.stem}.pdf`,
    notes_summary: `${meta.termTag} syllabus; textbook-grounded module set for ${meta.chapterTitle}.`,
    notes_updated_at: new Date().toISOString(),
  }
  return existing
    ? shared
    : { id, ...shared, difficulty_level: 'advanced', estimated_duration_minutes: 180, is_published: false }
}

function modulePayload(meta, curriculumId, module) {
  return {
    curriculum_id: curriculumId,
    order_index: module.order_index,
    title: module.title,
    description: module.description,
    ai_system_prompt_context: module.ai_system_prompt_context,
    key_concepts: module.key_concepts,
    success_criteria: module.success_criteria,
    estimated_minutes: module.estimated_minutes,
    class_level: `Class ${meta.classLevel}`,
    subtopics: module.subtopics,
    chapter_notes: module.chapter_notes,
    board: 'CBSE',
    worked_examples: module.worked_examples,
    common_misconceptions: module.common_misconceptions,
    visual_lesson_plan: module.visual_lesson_plan,
    quiz_questions: module.quiz_questions,
  }
}

function getExistingCurriculum(rows, meta) {
  const byStem = rows.filter((row) => path.basename(String(row.notes_source_filename || '')).replace(/\.pdf$/i, '').toLowerCase() === meta.stem)
  const matches = byStem.length ? byStem : rows.filter((row) =>
    row.class_level === `Class ${meta.classLevel}` &&
    normalized(row.category) === normalized(meta.subject) &&
    Number(row.order_index) === meta.chapterNumber
  )
  if (matches.length > 1) throw new Error(`${meta.stem}: Supabase has ${matches.length} matching curriculum rows; refusing ambiguous update`)
  return matches[0] || null
}

async function push(targets) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error('Push requires NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY; anon key is intentionally rejected')
  const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
  const currResult = await supabase.from('curriculums').select('*').range(0, 4999)
  if (currResult.error) throw currResult.error
  const currentCurriculums = currResult.data || []
  const staged = []
  for (const meta of targets) {
    const { doc } = await readOutput(meta)
    const existing = getExistingCurriculum(currentCurriculums, meta)
    const curriculumId = existing?.id || crypto.randomUUID()
    const currentModulesResult = existing
      ? await supabase.from('syllabus_modules').select('*').eq('curriculum_id', curriculumId)
      : { data: [], error: null }
    if (currentModulesResult.error) throw currentModulesResult.error
    const currentModules = currentModulesResult.data || []
    const byOrder = new Map()
    for (const row of currentModules) {
      const order = Number(row.order_index)
      if (byOrder.has(order)) throw new Error(`${meta.stem}: duplicate module order ${order}; refusing ambiguous update`)
      byOrder.set(order, row)
    }
    const desiredOrders = new Set(doc.modules.map((module) => Number(module.order_index)))
    const stale = currentModules.filter((row) => !desiredOrders.has(Number(row.order_index)))
    if (stale.length && !prune) throw new Error(`${meta.stem}: ${stale.length} stale module rows would remain. Review backup and rerun with --prune to replace them.`)
    staged.push({ meta, doc, existing, curriculumId, currentModules, byOrder, stale })
  }

  console.log(`Validated ${staged.length} chapter sets (${staged.reduce((sum, x) => sum + x.doc.modules.length, 0)} modules).`)
  console.log(`${apply ? 'APPLY' : 'DRY RUN'}: ${staged.filter((x) => x.existing).length} curriculum updates, ${staged.filter((x) => !x.existing).length} curriculum inserts.`)
  if (!apply) {
    console.log('No database rows were changed. Add --apply to write; add --prune only when stale module deletion is intended.')
    return
  }

  const backupDir = path.join(OUTPUT_DIR, '_backups', new Date().toISOString().replace(/[:.]/g, '-'))
  await fs.mkdir(backupDir, { recursive: true })
  await fs.writeFile(path.join(backupDir, 'before.json'), `${JSON.stringify({
    created_at: new Date().toISOString(),
    curriculums: staged.map((item) => item.existing).filter(Boolean),
    syllabus_modules: staged.flatMap((item) => item.currentModules),
  }, null, 2)}\n`)
  console.log(`Backup written to ${path.relative(ROOT, backupDir)}`)

  for (const item of staged) {
    const { meta, doc, existing, curriculumId, byOrder, stale } = item
    const cp = curriculumPayload(meta, curriculumId, existing)
    const curriculumWrite = existing
      ? await supabase.from('curriculums').update(cp).eq('id', curriculumId).select('id').single()
      : await supabase.from('curriculums').insert(cp).select('id').single()
    if (curriculumWrite.error) throw curriculumWrite.error
    for (const module of doc.modules) {
      const current = byOrder.get(Number(module.order_index))
      const payload = modulePayload(meta, curriculumId, module)
      const write = current
        ? await supabase.from('syllabus_modules').update(payload).eq('id', current.id)
        : await supabase.from('syllabus_modules').insert(payload)
      if (write.error) throw new Error(`${meta.stem} module ${module.order_index}: ${write.error.message}`)
    }
    if (prune && stale.length) {
      const removal = await supabase.from('syllabus_modules').delete().in('id', stale.map((row) => row.id))
      if (removal.error) throw new Error(`${meta.stem} stale module cleanup failed: ${removal.error.message}`)
    }
    const verification = await supabase.from('syllabus_modules').select('order_index,title').eq('curriculum_id', curriculumId)
    if (verification.error) throw new Error(`${meta.stem} post-write verification failed: ${verification.error.message}`)
    const rows = verification.data || []
    if (rows.length !== doc.modules.length) throw new Error(`${meta.stem} post-write row count mismatch: expected ${doc.modules.length}, found ${rows.length}`)
    for (const module of doc.modules) {
      const actual = rows.find((row) => Number(row.order_index) === Number(module.order_index))
      if (!actual || actual.title !== module.title) throw new Error(`${meta.stem} post-write verification mismatch at module ${module.order_index}`)
    }
    console.log(`[PUSHED] ${meta.stem}: ${doc.modules.length} modules${prune && stale.length ? `; removed ${stale.length} stale rows` : ''}`)
  }
  console.log('Push finished. Re-read the chapter/module rows in Supabase before publishing to students.')
}

async function main() {
  const targets = await listTargets()
  console.log(`Source chapters selected: ${targets.length} (${[...new Set(targets.map((x) => x.subject))].join(', ')})`)
  if (args.has('--list')) {
    for (const target of targets) console.log(`${target.stem} | Class ${target.classLevel} ${target.subject} | Ch ${target.chapterNumber}: ${target.chapterTitle} | ${target.termTag} | ${target.source.pages.length} PDF pages`)
    return
  }
  if (args.has('--validate')) {
    for (const meta of targets) await readOutput(meta)
    console.log(`VALID: ${targets.length} generated chapter JSON files`)
    return
  }
  if (shouldGenerate) await generate(targets)
  if (shouldPush) await push(targets)
  else console.log('Generation only; no Supabase writes were attempted.')
}

main().catch((error) => {
  console.error(`FAILED: ${error.message}`)
  process.exitCode = 1
})

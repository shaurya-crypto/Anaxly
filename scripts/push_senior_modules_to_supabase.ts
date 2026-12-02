/**
 * Validates and uploads all 46 agent-authored Senior Secondary chapter JSON files
 * from scripts/senior_modules/<stem>.json into Supabase `curriculums` & `syllabus_modules`.
 */

import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import { createClient } from '@supabase/supabase-js'
import textbookPageMap from '../src/lib/textbookPageMap.json'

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
if (!supabaseUrl || !supabaseKey) {
  console.error('Missing Supabase credentials in .env.local')
  process.exit(1)
}
const supabase = createClient(supabaseUrl, supabaseKey)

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
      specs.push({ stem: `${prefix}10${i}`, classLevel, category, orderIndex: i, termTag: 'Mid-Term' })
    }
    for (let i = 1; i <= pt2Count; i++) {
      specs.push({ stem: `${prefix}20${i}`, classLevel, category, orderIndex: pt1Count + i, termTag: 'Final-Term' })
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

async function runPush() {
  const specs = buildTargetChapterSpecs()
  console.log(`=== VALIDATING & PUSHING ${specs.length} SENIOR CHAPTER JSONS TO SUPABASE ===\n`)

  const missing: string[] = []
  const invalid: string[] = []
  const parsedByStem = new Map<string, any[]>()

  for (const spec of specs) {
    const jsonPath = path.resolve('scripts/senior_modules', `${spec.stem}.json`)
    if (!fs.existsSync(jsonPath)) {
      missing.push(spec.stem)
      continue
    }
    try {
      const mods = JSON.parse(fs.readFileSync(jsonPath, 'utf8'))
      if (!Array.isArray(mods) || mods.length < 5 || mods.length > 6) {
        invalid.push(`${spec.stem}: expected 5-6 modules, got ${Array.isArray(mods) ? mods.length : typeof mods}`)
        continue
      }
      for (const m of mods) {
        if (!m?.title || !m?.chapter_notes || !Array.isArray(m?.worked_examples) || m.worked_examples.length === 0) {
          invalid.push(`${spec.stem} mod ${m?.order_index}: missing title, chapter_notes, or worked_examples`)
          break
        }
        const vlp = m.visual_lesson_plan || {}
        if (!vlp.chapter_flowchart) {
          invalid.push(`${spec.stem} mod ${m?.order_index}: missing visual_lesson_plan.chapter_flowchart`)
          break
        }
        for (const cv of (vlp.concept_visuals || [])) {
          if (cv?.image_url && /^https?:\/\//i.test(String(cv.image_url))) {
            invalid.push(`${spec.stem} mod ${m?.order_index}: static http image_url forbidden in concept_visuals`)
            break
          }
        }
      }
      parsedByStem.set(spec.stem, mods)
    } catch (e: any) {
      invalid.push(`${spec.stem}: JSON parse error (${e?.message})`)
    }
  }

  if (missing.length > 0 || invalid.length > 0) {
    console.error('Validation failed!', { missing, invalid })
    process.exit(1)
  }

  let uploadedChapters = 0
  let uploadedModules = 0

  for (const spec of specs) {
    const mods = parsedByStem.get(spec.stem)!
    const mapCh = findMapEntryForStem(spec.stem)
    const chapterTitle = mapCh?.chapterTitle || `Chapter ${spec.orderIndex}`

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
      estimated_duration_minutes: mods.reduce((s: number, m: any) => s + (Number(m.estimated_minutes) || 40), 0),
      is_published: true,
      class_level: spec.classLevel,
      order_index: spec.orderIndex,
      board: 'CBSE',
      notes_source_filename: `${spec.stem}.pdf`,
      notes_summary: `[${spec.termTag} Syllabus] ${chapterTitle}`,
      notes_updated_at: new Date().toISOString(),
    }

    if (existingCurr) {
      const { error } = await supabase.from('curriculums').update(currPayload).eq('id', curriculumId)
      if (error) throw new Error(`Curriculum update failed (${spec.stem}): ${error.message}`)
    } else {
      const { error } = await supabase.from('curriculums').insert(currPayload)
      if (error) throw new Error(`Curriculum insert failed (${spec.stem}): ${error.message}`)
    }

    // Delete any stale modules with order_index > mods.length
    await supabase
      .from('syllabus_modules')
      .delete()
      .eq('curriculum_id', curriculumId)
      .gt('order_index', mods.length)

    for (let idx = 0; idx < mods.length; idx++) {
      const mod = mods[idx]
      const ord = Number(mod.order_index) || idx + 1
      const payload = {
        curriculum_id: curriculumId,
        order_index: ord,
        title: String(mod.title),
        description: String(mod.description || `[CBSE ${spec.termTag} Examination Syllabus] ${mod.title}`),
        key_concepts: Array.isArray(mod.key_concepts) ? mod.key_concepts : [],
        subtopics: Array.isArray(mod.subtopics) ? mod.subtopics : [],
        success_criteria: Array.isArray(mod.success_criteria)
          ? mod.success_criteria.join(' ')
          : String(mod.success_criteria || ''),
        chapter_notes: String(mod.chapter_notes || ''),
        worked_examples: Array.isArray(mod.worked_examples) ? mod.worked_examples : [],
        common_misconceptions: Array.isArray(mod.common_misconceptions) ? mod.common_misconceptions : [],
        visual_lesson_plan: mod.visual_lesson_plan || {},
        ai_system_prompt_context: String(mod.ai_system_prompt_context || ''),
        estimated_minutes: Number(mod.estimated_minutes) || 40,
        quiz_questions: Array.isArray(mod.quiz_questions) ? mod.quiz_questions : [],
        class_level: spec.classLevel,
        board: 'CBSE',
      }

      const { data: exMod } = await supabase
        .from('syllabus_modules')
        .select('id')
        .eq('curriculum_id', curriculumId)
        .eq('order_index', ord)
        .maybeSingle()

      if (exMod) {
        const { error } = await supabase.from('syllabus_modules').update(payload).eq('id', exMod.id)
        if (error) throw new Error(`Module update failed (${spec.stem} #${ord}): ${error.message}`)
      } else {
        const { error } = await supabase.from('syllabus_modules').insert(payload)
        if (error) throw new Error(`Module insert failed (${spec.stem} #${ord}): ${error.message}`)
      }
      uploadedModules++
    }
    uploadedChapters++
    console.log(`  [PUSHED] ${spec.stem} (${spec.classLevel} ${spec.category} Ch ${spec.orderIndex}): ${mods.length} modules`)
  }

  console.log(`\n=== PUSH COMPLETE: ${uploadedChapters} chapters, ${uploadedModules} modules ===`)
}

runPush().catch((err) => {
  console.error('Fatal push error:', err)
  process.exit(1)
})

import fs from 'fs'
import path from 'path'
import Module from 'module'
import ts from 'typescript'
import { createClient } from '@supabase/supabase-js'

function loadCrashCourseScheduleHelpers() {
  const req = Module.createRequire(import.meta.url)
  const origResolve = Module._resolveFilename
  const origTs = req.extensions?.['.ts']
  requireLike: {
    const ext = Module._extensions
    ext['.ts'] = function (mod, filename) {
      const src = fs.readFileSync(filename, 'utf8')
      const compiled = ts.transpileModule(src, {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
          esModuleInterop: true,
        },
      }).outputText
      return mod._compile(compiled, filename)
    }
    Module._resolveFilename = function (request, parent, isMain, options) {
      if (request.startsWith('@/')) {
        request = path.resolve(process.cwd(), 'src', request.slice(2))
      }
      return origResolve.call(this, request, parent, isMain, options)
    }
    try {
      const mod = req(path.resolve(process.cwd(), 'src/lib/schedule/crashCourseSchedule.ts'))
      return mod
    } finally {
      Module._resolveFilename = origResolve
      if (origTs) ext['.ts'] = origTs
      else delete ext['.ts']
    }
  }
}

function buildScheduleLookup() {
  const { getCrashCourseDays } = loadCrashCourseScheduleHelpers()
  const slotMap = new Map()
  const chapterDatesMap = new Map()

  const specs = [
    { cls: 'Class 9', streams: [null] },
    { cls: 'Class 10', streams: [null] },
    { cls: 'Class 11', streams: ['pcm', 'pcb', 'commerce_maths'] },
    { cls: 'Class 12', streams: ['pcm', 'pcb', 'commerce_maths'] },
  ]

  for (const { cls, streams } of specs) {
    for (const st of streams) {
      const days = getCrashCourseDays(cls, st)
      for (const d of days) {
        if (d.type !== 'class') continue
        for (const s of d.sessions) {
          const cat = normalizeCategory(s.subject)
          const chMatch = String(s.chapterLabel || '').match(/ch\.?\s*(\d+)/i)
          const chNum = chMatch ? Number(chMatch[1]) : null
          const sessMatch = String(s.sessionLabel || '').match(/session\s*(\d+)\s*of\s*(\d+)/i)
          const sessNum = sessMatch ? Number(sessMatch[1]) : 1
          if (chNum == null) continue

          const chKey = `${cls}::${cat}::${chNum}`
          if (!chapterDatesMap.has(chKey)) chapterDatesMap.set(chKey, [])
          const chDates = chapterDatesMap.get(chKey)
          if (!chDates.includes(d.date)) chDates.push(d.date)

          const modKey = `${chKey}::${sessNum}`
          if (!slotMap.has(modKey)) {
            slotMap.set(modKey, {
              date: d.date,
              sessionLabel: s.sessionLabel || `Session ${sessNum}`,
              dayNumber: d.dayNumber,
            })
          }
        }
      }
    }
  }

  return { slotMap, chapterDatesMap }
}

function loadEnvLocal(filePath) {
  if (!fs.existsSync(filePath)) return
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/)
  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq === -1) continue
    const key = trimmed.slice(0, eq).trim()
    let val = trimmed.slice(eq + 1).trim()
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1)
    }
    if (!process.env[key]) process.env[key] = val
  }
}

loadEnvLocal(path.resolve(process.cwd(), '.env.local'))

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY

if (!supabaseUrl || !serviceRoleKey) {
  console.error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local')
  process.exit(1)
}

const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
})

function normalizeCategory(subject) {
  const s = String(subject || '').trim().toLowerCase()
  if (s === 'maths' || s === 'mathematics' || s === 'math') return 'Mathematics'
  if (s === 'science') return 'Science'
  if (s === 'phy' || s === 'physics') return 'Physics'
  if (s === 'chem' || s === 'chemistry') return 'Chemistry'
  if (s === 'bio' || s === 'biology') return 'Biology'
  if (s.includes('account')) return 'Accountancy'
  if (s.includes('business')) return 'Business Studies'
  if (s.includes('econ')) return 'Economics'
  return subject
}

function toArray(val) {
  if (Array.isArray(val)) return val
  if (typeof val === 'string' && val.trim()) return [val.trim()]
  return []
}

function formatMisconception(m) {
  if (typeof m === 'string') return cleanUnicodeMath(m)
  if (m && typeof m === 'object') {
    const trap = cleanUnicodeMath(String(m.misconception || '').trim())
    const fix = cleanUnicodeMath(String(m.correction || '').trim())
    if (trap && fix) return `${trap} → Fix: ${fix}`
    return trap || fix || ''
  }
  return ''
}

function cleanUnicodeMath(text) {
  if (typeof text !== 'string') return text
  return text
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/\^-1\b/g, '⁻¹')
    .replace(/\^-2\b/g, '⁻²')
    .replace(/\^-3\b/g, '⁻³')
    .replace(/\^0\b/g, '⁰')
    .replace(/\^1\b/g, '¹')
    .replace(/\^2\b/g, '²')
    .replace(/\^3\b/g, '³')
    .replace(/\^n\b/g, 'ⁿ')
    .trim()
}

function walkJsonFiles(dir) {
  const out = []
  if (!fs.existsSync(dir)) return out
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      out.push(...walkJsonFiles(full))
    } else if (
      entry.isFile() &&
      entry.name.endsWith('.json') &&
      !/all_chapters|all_\d+_chapters|Complete_CrashCourse|combined|^part_[ab]_(?:introductory|indian_economic)/i.test(entry.name)
    ) {
      out.push(full)
    }
  }
  return out.sort()
}

function buildModulePromptContext(ch, mod) {
  const misconceptions = (mod.common_misconceptions || []).map(formatMisconception).filter(Boolean).join('\n- ')
  const defs = (mod.textbook_definitions || [])
    .map((d) => `${d.concept}: ${cleanUnicodeMath(d.definition)}${d.si_units ? ` (SI unit: ${d.si_units})` : ''}`)
    .join('\n- ')
  const subtopics = (mod.subtopics || []).map(cleanUnicodeMath).join('\n- ')
  const concepts = (mod.key_concepts || []).map(cleanUnicodeMath).join('\n- ')
  const easyHook = mod.easy_intuition
    ? [
        mod.easy_intuition.everyday_hook ? `Everyday Analogy: ${cleanUnicodeMath(mod.easy_intuition.everyday_hook)}` : '',
        mod.easy_intuition.simple_rule_of_thumb ? `Golden Rule: ${cleanUnicodeMath(mod.easy_intuition.simple_rule_of_thumb)}` : '',
        mod.easy_intuition.board_flow ? `Board Flow: ${cleanUnicodeMath(mod.easy_intuition.board_flow)}` : '',
      ]
        .filter(Boolean)
        .join('\n')
    : ''

  return [
    `CBSE ${ch.class_level} ${normalizeCategory(ch.subject)} Crash Course (${ch.term || 'Full Syllabus'})`,
    `Chapter ${ch.chapter_number}: ${ch.chapter_title} (${mod.session_label || `Session ${mod.order_index}`}${mod.scheduled_date ? `, Scheduled: ${mod.scheduled_date}` : ''})`,
    ch.ncert_pdf_filename ? `NCERT Reference PDF: ${ch.ncert_pdf_filename}` : '',
    `Single-Class Module Focus: ${cleanUnicodeMath(mod.description)}`,
    easyHook ? `Easy Teaching Intuition:\n${easyHook}` : '',
    subtopics ? `Module Subtopics:\n- ${subtopics}` : '',
    concepts ? `Module Key Concepts:\n- ${concepts}` : '',
    defs ? `Module Definitions / Laws:\n- ${defs}` : '',
    misconceptions ? `Module Misconceptions to Guard Against:\n- ${misconceptions}` : '',
  ]
    .filter(Boolean)
    .join('\n\n')
}

function buildChapterNotes(ch, mod) {
  const lines = [
    `# ${ch.chapter_title} — ${mod.title}`,
    `**Term:** ${ch.term || 'Crash Course'} | **Schedule:** ${mod.scheduled_date || 'Scheduled'} (${mod.session_label || `Module ${mod.order_index}`})${ch.ncert_pdf_filename ? ` | **Textbook:** ${ch.ncert_pdf_filename}` : ''}`,
    '',
    '## Key Concepts',
    ...(mod.key_concepts || []).map((c) => `- ${cleanUnicodeMath(c)}`),
    '',
  ]

  if (mod.textbook_definitions?.length) {
    lines.push('## Core Laws & Definitions')
    for (const d of mod.textbook_definitions) {
      lines.push(`- **${d.concept}**: ${cleanUnicodeMath(d.definition)}${d.si_units ? ` [${d.si_units}]` : ''}`)
    }
    lines.push('')
  }

  if (mod.common_misconceptions?.length) {
    lines.push('## Exam Traps & Common Misconceptions')
    for (const m of mod.common_misconceptions) {
      const cleanM = formatMisconception(m)
      if (cleanM) lines.push(`- ${cleanM}`)
    }
    lines.push('')
  }

  if (toArray(ch.crash_course_meta?.summary_60s).length) {
    lines.push('## 60-Second Revision Summary')
    for (const s of toArray(ch.crash_course_meta?.summary_60s)) {
      lines.push(`- ${cleanUnicodeMath(s)}`)
    }
  }

  return lines.join('\n')
}

async function main() {
  const classes = process.argv.slice(2)
  const targetClasses = classes.length > 0 ? classes : ['9', '10', '11', '12']
  const { slotMap, chapterDatesMap } = buildScheduleLookup()

  let upsertedCurriculums = 0
  let upsertedModules = 0
  let updatedJsonFiles = 0
  const seenChapterKeys = new Set()
  const validChapterNumsByGroup = new Map()

  for (const cls of targetClasses) {
    const absDir = path.resolve(process.cwd(), 'public', 'crash_course', cls)
    const files = walkJsonFiles(absDir)
    console.log(`Class ${cls}: found ${files.length} JSON files`)

    for (const file of files) {
      const rawText = fs.readFileSync(file, 'utf8')
      const json = JSON.parse(rawText)
      const chapters = Array.isArray(json.chapters)
        ? json.chapters
        : json.chapter_number
        ? [json]
        : []

      let jsonDirty = false

      for (const ch of chapters) {
        const category = normalizeCategory(ch.subject)
        const classLevel = ch.class_level || `Class ${cls}`
        const board = ch.board || 'CBSE'
        const dedupKey = `${classLevel}::${board}::${category}::${ch.chapter_number}`
        if (seenChapterKeys.has(dedupKey)) continue
        seenChapterKeys.add(dedupKey)

        const groupKey = `${classLevel}::${board}::${category}`
        if (!validChapterNumsByGroup.has(groupKey)) validChapterNumsByGroup.set(groupKey, new Set())
        validChapterNumsByGroup.get(groupKey).add(Number(ch.chapter_number))

        const modules = Array.isArray(ch.modules) ? ch.modules : []
        const chKey = `${classLevel}::${category}::${ch.chapter_number}`
        const chScheduledDates = chapterDatesMap.get(chKey) || []
        if (!ch.crash_course_meta || typeof ch.crash_course_meta !== 'object') {
          ch.crash_course_meta = {}
        }
        const computedDates = []
        for (let idx = 0; idx < modules.length; idx++) {
          const mod = modules[idx]
          const orderIdx = idx + 1
          const slot = slotMap.get(`${chKey}::${orderIdx}`)
          if (slot) {
            if (mod.scheduled_date !== slot.date) {
              mod.scheduled_date = slot.date
              jsonDirty = true
            }
            if (mod.session_label !== slot.sessionLabel) {
              mod.session_label = slot.sessionLabel
              jsonDirty = true
            }
            if (!computedDates.includes(slot.date)) computedDates.push(slot.date)
          }
        }
        const finalDates = computedDates.length > 0 ? computedDates : chScheduledDates
        if (finalDates.length > 0 && JSON.stringify(ch.crash_course_meta.scheduled_dates || []) !== JSON.stringify(finalDates)) {
          ch.crash_course_meta.scheduled_dates = finalDates
          jsonDirty = true
        }

        const currTitle = `Chapter ${ch.chapter_number}: ${ch.chapter_title}`
        const currDesc = `[${board} ${ch.term || 'Crash Course'}] High-yield ${ch.session_count || modules.length}-session crash course on ${ch.chapter_title} (${ch.crash_course_meta?.board_weightage_marks ?? 5} marks weightage).`
        const notesSummary = toArray(ch.crash_course_meta?.summary_60s).map(cleanUnicodeMath).join('\n')

        const { data: existingCurr, error: findErr } = await supabase
          .from('curriculums')
          .select('id')
          .eq('course_mode', 'crash_course')
          .eq('class_level', classLevel)
          .eq('board', board)
          .eq('category', category)
          .eq('order_index', ch.chapter_number)
          .maybeSingle()

        if (findErr) throw new Error(`Lookup curriculum failed (${file}): ${findErr.message}`)

        const currPayload = {
          title: currTitle,
          description: currDesc,
          category,
          difficulty_level: 'intermediate',
          estimated_duration_minutes: Math.max(45, modules.length * 45),
          is_published: true,
          class_level: classLevel,
          order_index: ch.chapter_number,
          board,
          notes_summary: notesSummary,
          notes_source_filename: ch.ncert_pdf_filename || null,
          notes_updated_at: new Date().toISOString(),
          course_mode: 'crash_course',
        }

        let curriculumId = existingCurr?.id
        if (curriculumId) {
          const { error: updErr } = await supabase
            .from('curriculums')
            .update(currPayload)
            .eq('id', curriculumId)
          if (updErr) throw new Error(`Update curriculum failed (${file}): ${updErr.message}`)
        } else {
          const { data: inserted, error: insErr } = await supabase
            .from('curriculums')
            .insert(currPayload)
            .select('id')
            .single()
          if (insErr || !inserted) throw new Error(`Insert curriculum failed (${file}): ${insErr?.message}`)
          curriculumId = inserted.id
        }
        upsertedCurriculums++

        const { data: existingMods, error: modsErr } = await supabase
          .from('syllabus_modules')
          .select('id, order_index')
          .eq('curriculum_id', curriculumId)
        if (modsErr) throw new Error(`Fetch modules failed (${file}): ${modsErr.message}`)

        const existingByOrder = new Map((existingMods || []).map((m) => [m.order_index, m.id]))

        for (let idx = 0; idx < modules.length; idx++) {
          const mod = modules[idx]
          const orderIdx = mod.order_index ?? idx + 1
          const slot = slotMap.get(`${chKey}::${idx + 1}`)
          const resolvedScheduledDate = mod.scheduled_date || slot?.date || null
          const resolvedSessionLabel = mod.session_label || slot?.sessionLabel || `Session ${orderIdx} of ${modules.length}`
          const visualLessonPlan = {
            course_mode: 'crash_course',
            term: ch.term || 'Crash Course',
            chapter_number: ch.chapter_number,
            chapter_title: ch.chapter_title,
            ncert_pdf_filename: ch.ncert_pdf_filename || null,
            session_label: resolvedSessionLabel,
            scheduled_date: resolvedScheduledDate,
            crash_course_meta: ch.crash_course_meta || null,
            textbook_definitions: mod.textbook_definitions || [],
            concept_questions: mod.concept_questions || [],
            concept_visuals: mod.concept_visuals || [],
            easy_intuition: mod.easy_intuition || null,
            chapter_mermaid_overview: ch.crash_course_meta?.chapter_mermaid_overview || null,
          }

          const modPayload = {
            curriculum_id: curriculumId,
            title: cleanUnicodeMath(mod.title || `Module ${orderIdx}`),
            description: cleanUnicodeMath(mod.description || ''),
            order_index: orderIdx,
            key_concepts: (mod.key_concepts || []).map(cleanUnicodeMath),
            success_criteria: cleanUnicodeMath(mod.success_criteria || ''),
            ai_system_prompt_context: buildModulePromptContext(ch, {
              ...mod,
              scheduled_date: resolvedScheduledDate,
              session_label: resolvedSessionLabel,
            }),
            subtopics: (mod.subtopics || []).map(cleanUnicodeMath),
            worked_examples: mod.worked_examples || [],
            common_misconceptions: (mod.common_misconceptions || []).map(formatMisconception).filter(Boolean),
            visual_lesson_plan: visualLessonPlan,
            chapter_notes: buildChapterNotes(ch, {
              ...mod,
              scheduled_date: resolvedScheduledDate,
              session_label: resolvedSessionLabel,
            }),
          }

          const existingModId = existingByOrder.get(orderIdx)
          if (existingModId) {
            const { error: mUpdErr } = await supabase
              .from('syllabus_modules')
              .update(modPayload)
              .eq('id', existingModId)
            if (mUpdErr) throw new Error(`Update module failed (${file} m${orderIdx}): ${mUpdErr.message}`)
          } else {
            const { error: mInsErr } = await supabase
              .from('syllabus_modules')
              .insert(modPayload)
            if (mInsErr) throw new Error(`Insert module failed (${file} m${orderIdx}): ${mInsErr.message}`)
          }
          upsertedModules++
        }

        // Remove stale extra modules in DB if a chapter was revised to fewer modules
        const validModOrders = new Set(modules.map((m, idx) => m.order_index ?? idx + 1))
        const staleModIds = (existingMods || [])
          .filter((em) => !validModOrders.has(em.order_index))
          .map((em) => em.id)
        if (staleModIds.length > 0) {
          await supabase.from('syllabus_modules').delete().in('id', staleModIds)
        }
      }

      if (jsonDirty) {
        fs.writeFileSync(file, JSON.stringify(json, null, 2) + '\n', 'utf8')
        updatedJsonFiles++
      }
    }
  }

  // Prune stale crash_course curriculums (e.g. old Class 11 Economics ch 14 that no longer exists)
  let prunedCurriculums = 0
  for (const [groupKey, validSet] of validChapterNumsByGroup.entries()) {
    const [classLevel, board, category] = groupKey.split('::')
    const { data: dbCurrs } = await supabase
      .from('curriculums')
      .select('id, order_index')
      .eq('course_mode', 'crash_course')
      .eq('class_level', classLevel)
      .eq('board', board)
      .eq('category', category)
    const staleCurrIds = (dbCurrs || [])
      .filter((c) => !validSet.has(Number(c.order_index)))
      .map((c) => c.id)
    if (staleCurrIds.length > 0) {
      await supabase.from('syllabus_modules').delete().in('curriculum_id', staleCurrIds)
      await supabase.from('curriculums').delete().in('id', staleCurrIds)
      prunedCurriculums += staleCurrIds.length
    }
  }

  console.log(
    `Done! Updated ${updatedJsonFiles} JSON files, upserted ${upsertedCurriculums} crash_course curriculums and ${upsertedModules} syllabus_modules (pruned ${prunedCurriculums} stale curriculums).`
  )
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})

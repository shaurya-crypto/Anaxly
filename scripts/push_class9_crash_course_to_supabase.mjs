import fs from 'fs';
import path from 'path';
import { createClient } from '@supabase/supabase-js';

function loadEnvLocal(filePath) {
  if (!fs.existsSync(filePath)) return;
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = val;
  }
}

loadEnvLocal(path.resolve(process.cwd(), '.env.local'));

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !serviceRoleKey) {
  console.error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

function normalizeCategory(subject) {
  const s = String(subject || '').trim().toLowerCase();
  if (s === 'maths' || s === 'mathematics') return 'Mathematics';
  if (s === 'science') return 'Science';
  return subject;
}

function buildModulePromptContext(ch, mod) {
  const misconceptions = (mod.common_misconceptions || []).join('\n- ');
  const defs = (mod.textbook_definitions || [])
    .map((d) => `${d.concept}: ${d.definition}${d.si_units ? ` (SI unit: ${d.si_units})` : ''}`)
    .join('\n- ');
  const subtopics = (mod.subtopics || []).join('\n- ');
  const concepts = (mod.key_concepts || []).join('\n- ');

  return [
    `CBSE ${ch.class_level} ${normalizeCategory(ch.subject)} Crash Course (${ch.term})`,
    `Chapter ${ch.chapter_number}: ${ch.chapter_title} (${mod.session_label}, Scheduled: ${mod.scheduled_date})`,
    `NCERT Reference PDF: ${ch.ncert_pdf_filename}`,
    `Single-Class Module Focus: ${mod.description}`,
    subtopics ? `Module Subtopics:\n- ${subtopics}` : '',
    concepts ? `Module Key Concepts:\n- ${concepts}` : '',
    defs ? `Module Definitions / Laws:\n- ${defs}` : '',
    misconceptions ? `Module Misconceptions to Guard Against:\n- ${misconceptions}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}

function buildChapterNotes(ch, mod) {
  const lines = [
    `# ${ch.chapter_title} — ${mod.title}`,
    `**Term:** ${ch.term} | **Schedule:** ${mod.scheduled_date} (${mod.session_label}) | **Textbook:** ${ch.ncert_pdf_filename}`,
    '',
    '## Key Concepts',
    ...(mod.key_concepts || []).map((c) => `- ${c}`),
    '',
  ];

  if (mod.textbook_definitions?.length) {
    lines.push('## Core Laws & Definitions');
    for (const d of mod.textbook_definitions) {
      lines.push(`- **${d.concept}**: ${d.definition}${d.si_units ? ` [${d.si_units}]` : ''}`);
    }
    lines.push('');
  }

  if (mod.common_misconceptions?.length) {
    lines.push('## Exam Traps & Common Misconceptions');
    for (const m of mod.common_misconceptions) {
      lines.push(`- ${m}`);
    }
    lines.push('');
  }

  if (ch.crash_course_meta?.summary_60s?.length) {
    lines.push('## 60-Second Revision Summary');
    for (const s of ch.crash_course_meta.summary_60s) {
      lines.push(`- ${s}`);
    }
  }

  return lines.join('\n');
}

async function main() {
  const dirs = ['public/crash_course/9/maths', 'public/crash_course/9/science'];
  let upsertedCurriculums = 0;
  let upsertedModules = 0;

  for (const relDir of dirs) {
    const absDir = path.resolve(process.cwd(), relDir);
    const files = fs
      .readdirSync(absDir)
      .filter((f) => f.endsWith('.json') && !f.includes('combined'))
      .sort();

    for (const file of files) {
      const json = JSON.parse(fs.readFileSync(path.join(absDir, file), 'utf8'));
      for (const ch of json.chapters || []) {
        const category = normalizeCategory(ch.subject);
        const currTitle = `Chapter ${ch.chapter_number}: ${ch.chapter_title}`;
        const currDesc = `[${ch.board} ${ch.term} Crash Course] High-yield ${ch.session_count}-session crash course on ${ch.chapter_title} (${ch.crash_course_meta?.board_weightage_marks ?? 5} marks weightage).`;
        const notesSummary = (ch.crash_course_meta?.summary_60s || []).join('\n');
        const modules = Array.isArray(ch.modules) ? ch.modules : [];

        const { data: existingCurr, error: findErr } = await supabase
          .from('curriculums')
          .select('id')
          .eq('course_mode', 'crash_course')
          .eq('class_level', ch.class_level)
          .eq('board', ch.board || 'CBSE')
          .eq('category', category)
          .eq('order_index', ch.chapter_number)
          .maybeSingle();

        if (findErr) throw new Error(`Lookup curriculum failed (${file}): ${findErr.message}`);

        const currPayload = {
          title: currTitle,
          description: currDesc,
          category,
          difficulty_level: 'intermediate',
          estimated_duration_minutes: Math.max(45, modules.length * 45),
          is_published: true,
          class_level: ch.class_level,
          order_index: ch.chapter_number,
          board: ch.board || 'CBSE',
          notes_summary: notesSummary,
          notes_source_filename: ch.ncert_pdf_filename || null,
          notes_updated_at: new Date().toISOString(),
          course_mode: 'crash_course',
        };

        let curriculumId = existingCurr?.id;
        if (curriculumId) {
          const { error: updErr } = await supabase
            .from('curriculums')
            .update(currPayload)
            .eq('id', curriculumId);
          if (updErr) throw new Error(`Update curriculum failed (${file}): ${updErr.message}`);
        } else {
          const { data: inserted, error: insErr } = await supabase
            .from('curriculums')
            .insert(currPayload)
            .select('id')
            .single();
          if (insErr || !inserted) throw new Error(`Insert curriculum failed (${file}): ${insErr?.message}`);
          curriculumId = inserted.id;
        }
        upsertedCurriculums++;

        const { data: existingMods, error: modsErr } = await supabase
          .from('syllabus_modules')
          .select('id, order_index')
          .eq('curriculum_id', curriculumId);
        if (modsErr) throw new Error(`Fetch modules failed (${file}): ${modsErr.message}`);

        const existingByOrder = new Map((existingMods || []).map((m) => [m.order_index, m.id]));

        for (const mod of modules) {
          const visualLessonPlan = {
            course_mode: 'crash_course',
            term: ch.term,
            chapter_number: ch.chapter_number,
            chapter_title: ch.chapter_title,
            ncert_pdf_filename: ch.ncert_pdf_filename,
            session_label: mod.session_label,
            scheduled_date: mod.scheduled_date,
            crash_course_meta: ch.crash_course_meta || null,
            textbook_definitions: mod.textbook_definitions || [],
            concept_questions: mod.concept_questions || [],
            concept_visuals: mod.concept_visuals || [],
          };

          const modPayload = {
            curriculum_id: curriculumId,
            order_index: mod.order_index,
            title: mod.title,
            description: mod.description,
            ai_system_prompt_context: buildModulePromptContext(ch, mod),
            key_concepts: mod.key_concepts || [],
            success_criteria: mod.success_criteria || '',
            estimated_minutes: 45,
            class_level: ch.class_level,
            board: ch.board || 'CBSE',
            subtopics: mod.subtopics || [],
            chapter_notes: buildChapterNotes(ch, mod),
            worked_examples: mod.worked_examples || [],
            common_misconceptions: mod.common_misconceptions || [],
            visual_lesson_plan: visualLessonPlan,
            quiz_questions: mod.concept_questions || [],
          };

          const existingModId = existingByOrder.get(mod.order_index);
          if (existingModId) {
            const { error: mUpdErr } = await supabase
              .from('syllabus_modules')
              .update(modPayload)
              .eq('id', existingModId);
            if (mUpdErr) throw new Error(`Update module failed (${file} #${mod.order_index}): ${mUpdErr.message}`);
          } else {
            const { error: mInsErr } = await supabase
              .from('syllabus_modules')
              .insert(modPayload);
            if (mInsErr) throw new Error(`Insert module failed (${file} #${mod.order_index}): ${mInsErr.message}`);
          }
          upsertedModules++;
        }

        const validOrderIndices = new Set(modules.map((m) => m.order_index));
        const staleIds = (existingMods || [])
          .filter((m) => !validOrderIndices.has(m.order_index))
          .map((m) => m.id);
        if (staleIds.length > 0) {
          await supabase.from('syllabus_modules').delete().in('id', staleIds);
        }
      }
    }
  }

  console.log(JSON.stringify({ ok: true, upsertedCurriculums, upsertedModules }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

import { CanonicalToolSlug, PersistedToolArtifact, resolveCanonicalToolSlug } from '@/lib/tools/toolsCatalog'
import { summarizeSketchGeometry } from '@/lib/tools/sketchPadRenderer'

/**
 * Prompt Engineering Changelog (agency-prompt-engineer):
 * v2.4.0 (2026-12-06):
 * - Rewrote guidance using positive, detailed pedagogical workflows ("Best Tool for the Best Time")
 *   and concrete multi-turn teaching few-shot examples instead of restriction-heavy negative rules.
 * v2.3.0 (2026-12-06):
 * - Enforced mandatory `draw_table` for every difference/comparison, mandatory visual teaching
 *   (`draw_flowchart` + `draw_table` + `plot_mathematical_graph`), full topper chalkboard notes on
 *   every teaching turn, and 2-Stage Concept Visual Sequence (1st = Mermaid/Table, 2nd = Mafs).
 * - Added `compactForEmbeddedStandardPrompt` to prevent redundant spec duplication inside `page.tsx`.
 * v2.2.0 (2026-12-04):
 * - Fixed write_chalkboard color schema fidelity (removed invalid `cream`, aligned to valid `white`/`amber` enums)
 *   and documented exact `open_interactive_simulation` shapes & parameter bounds from `sceneRegistry.ts`.
 * - Enriched CrashCoursePromptContext with `term`, `ncertPdfFilename`, `sessionCount`, `moduleDescription`,
 *   `moduleSubtopics`, `moduleKeyConcepts`, and `moduleSuccessCriteria`.
 * - Enriched serializeToolArtifactForPrompt with MCQ `correctIndex`, `question-generator` `steps`,
 *   `practice-paper` `samplePaperAnalysis`, and explicit scope / prompt-injection guardrails.
 * v2.0.0 (2026-12-04):
 * - Added full StudentProfilePromptContext, CrashCoursePromptContext (day/session/60s summary/flashcards/blitz/definitions/examples),
 *   and ToolArtifactPromptContext serialization for all 9 tools.
 * - Documented all 12 canonical Gemini Live WebSocket tools matching `src/services/geminiWebSocket.ts` verbatim.
 * - Added explicit Role -> Context -> Tools -> Constraints -> Few-Shot Examples structure + Gemini Live non-blocking cadence.
 * v1.0.0:
 * - Initial `?crashcourse` & `?tool=` mode resolution and baseline prompt blueprints.
 */
export const LIVE_PROMPT_SPEC_VERSION = '2.4.0'

export type LiveClassroomMode =
  | { kind: 'standard' }
  | { kind: 'crashcourse'; dayNumber?: number | null }
  | {
      kind: 'tool'
      toolSlug: CanonicalToolSlug
      topic?: string | null
      subject?: string | null
      artifactId?: string | null
      preset?: string | null
    }
  | { kind: 'review' }
  | { kind: 'diagnostic' }

export interface StudentProfilePromptContext {
  name?: string
  fullName?: string
  classLevel?: string
  board?: string
  subject?: string
  chapterTitle?: string
  moduleTitle?: string
  spokenLanguage?: string
  studyMedium?: string
  voiceName?: string
  learningPace?: string
  learningStyle?: string
  careerAspiration?: string
  favoriteSubject?: string
  strongSubjects?: string[]
  weakSubjects?: string[]
  memories?: string[]
  /** Device preferences from Settings (note density, hint level). */
  preferenceLines?: string[]
}

export interface CrashCoursePromptContext {
  dayNumber?: number | null
  date?: string | null
  dayType?: 'class' | 'mock' | 'holiday' | string | null
  holidayTitle?: string | null
  mockScope?: string | null
  /** Only the single active scheduled session for this class (never dump unrelated subjects). */
  sessions?: Array<{ subject: string; chapterLabel: string; sessionLabel?: string }>
  activeSessionLabel?: string | null
  chapterTitle?: string | null
  term?: string | null
  ncertPdfFilename?: string | null
  sessionCount?: number | null
  moduleDescription?: string | null
  moduleSubtopics?: string[]
  moduleKeyConcepts?: string[]
  moduleSuccessCriteria?: string | null
  boardWeightageMarks?: number | null
  highYieldTags?: string[]
  summary60s?: string[]
  examBlitzQuestions?: Array<{
    question: string
    answer: string
    time_limit_sec?: number
    marking_key?: string[]
  }>
  commonMisconceptions?: string[]
  textbookDefinitions?: Array<{ concept: string; definition: string; si_units?: string }>
  workedExamples?: Array<{
    problem: string
    given?: string
    formula?: string
    substitution?: string
    calculation?: string
    finalAnswer?: string
    unit?: string
  }>
}

export interface ToolArtifactPromptContext {
  artifact?: PersistedToolArtifact | null
  presetLabel?: string | null
  topic?: string | null
  subject?: string | null
}

/**
 * Resolves live Gemini instruction mode from URL search params.
 * Supports `?crashcourse`, `?mode=crashcourse`, `?tool=<slug>`, or bare `?=<slug>` / `?<slug>`,
 * plus `&day=`, `&artifactId=`, `&topic=`, `&subject=`, `&preset=`.
 */
export function resolveLiveModeFromSearch(search: string): LiveClassroomMode {
  const qs = search.startsWith('?') ? search.slice(1) : search
  if (!qs) return { kind: 'standard' }

  const params = new URLSearchParams(qs)

  const bareEmptyVal = params.get('')?.toLowerCase().trim()
  if (
    params.has('crashcourse') ||
    params.get('mode')?.toLowerCase() === 'crashcourse' ||
    bareEmptyVal === 'crashcourse'
  ) {
    const dayRaw = params.get('day')
    const dayNumber = dayRaw ? Number(dayRaw) : null
    return { kind: 'crashcourse', dayNumber: Number.isFinite(dayNumber) ? dayNumber : null }
  }

  const candidateTool =
    params.get('tool') ||
    bareEmptyVal ||
    Array.from(params.keys()).find((k) => resolveCanonicalToolSlug(k) !== null) ||
    params.get('mode')

  if (candidateTool) {
    const resolvedTool = resolveCanonicalToolSlug(candidateTool)
    if (resolvedTool) {
      return {
        kind: 'tool',
        toolSlug: resolvedTool,
        topic: params.get('topic') || params.get('chapter') || null,
        subject: params.get('subject') || null,
        artifactId: params.get('artifactId') || params.get('artifact') || null,
        preset: params.get('preset') || null,
      }
    }
  }

  const mode = params.get('mode')?.toLowerCase()
  if (mode === 'review') return { kind: 'review' }
  if (mode === 'diagnostic') return { kind: 'diagnostic' }

  return { kind: 'standard' }
}

/**
 * Verbatim 12-tool execution specification matching `src/services/geminiWebSocket.ts` functionDeclarations.
 */
export const ALL_12_CLASSROOM_TOOLS_SPEC = `## COMPLETE 12-TOOL LIVE CLASSROOM EXECUTION CONTRACT (NON_BLOCKING + SILENT)
All 12 classroom tools below are ACTIVE in this Gemini Live WebSocket session with \`Behavior.NON_BLOCKING\` and non-disturbing \`SILENT\` response scheduling (only blocked/incomplete writes, \`plan_teaching_move\`, and \`get_board_content\` return via \`WHEN_IDLE\`).
- **Speak First & Write While Explaining (Strict Voice + Board Sync)**: NEVER dump chalkboard notes silently BEFORE speaking! Start speaking your warm 1–2 sentence explanation FIRST and call \`write_chalkboard\` (and \`plot_mathematical_graph\` / \`render_svg_diagram\` / \`draw_shape\` when visual) *as you explain* that exact step so voice leads and board writing follows naturally. Because tool calls are \`NON_BLOCKING\` + \`SILENT\`, your voice flows continuously without pause.

1. **write_chalkboard** — **Live Topper Chalkboard & Notes Engine** (everything written here becomes the student's saved Master Revision Notes — pair your spoken explanation with crisp board writing on every teaching turn):
   - \`draw_title\`: Section heading (\`color="white"\` or \`"amber"\`).
   - \`draw_note\`: Key intuitions, real-world analogies, scientific laws, SI units, balanced chemical equations, and exam takeaways (\`color="botanical"\` or \`"blue"\`).
   - \`draw_step\`: Clear derivation or logical step (1–2 steps per line, clean Unicode math/chemistry).
   - \`draw_highlight_box\`: Highlighted theorem, law, or core formula (\`color="coral"\`).
   - \`draw_table\`: Go-to visual for EVERY difference, comparison, contrast, trends table, or pros/cons (\`"Parameter | Concept A | Concept B\\nRow 1 | Val A | Val B"\`).
   - \`draw_flowchart\`: **Mermaid.js Diagram Engine** — ideal when introducing flows, processes, mechanisms, cycles, \`mindmap\`, \`timeline\`, \`sequenceDiagram\`, \`stateDiagram-v2\`, or \`erDiagram\` (wrap special/math labels in quotes).
   - \`draw_numerical\`: Complete full-marks topper solution with SEPARATE structured fields (\`problem\`, \`given\` with SI conversions, \`formula\`, \`substitution\`, \`calculation\` showing every intermediate step, \`answer\`, \`unit\`).
   - \`draw_question\`: Dedicated problem card for academic exercises or worked examples you invite the student to solve (\`color="amber"\`). Speak the question concisely and pause silently so they can work it out.
   - \`draw_answer_verdict\`, \`draw_exam_question\`, \`open_book_page\`, \`concept_focus\`, \`concept_done\`, \`close_graph\`, \`set_color\`.
   - \`color\` enum: \`white\`, \`primary\`, \`botanical\`, \`green\`, \`coral\`, \`red\`, \`amber\`, \`yellow\`, \`blue\`, \`cyan\`, \`purple\`, \`lavender\`, \`rose\`.

2. **highlight_text** — Live spotlight highlighter on chalkboard & subtitles.
   - Params: \`text\` (exact law name, SI unit, or algebraic pivot), \`target\` (\`"both" | "chalkboard" | "subtitles"\`), \`color\` (\`"amber" | "yellow" | "cyan" | "botanical" | "coral"\`).

3. **plot_mathematical_graph** — Interactive Mafs vector graph & chart engine (**Quantitative & Spatial Visual Partner**).
   - Params: \`formula\`, \`formulas\`, \`segments\`, \`points\`, \`domain\`, \`range\`, \`title\`, \`callout\`, \`bars\`, \`vectors\`, \`polygons\`, \`circles\`, \`texts\`, \`pies\`, \`lineSeries\`, \`shadedRegions\`, \`slope\` (\`boolean\`), \`overwrite\` (\`boolean\`).
   - **When to Reach for Mafs**: Ideal right after introducing a concept map/intuition whenever moving into a formula, equation, proportionality curve ($s-t, v-t, V-I, P-V$), coordinates, distance/midpoint, connected triangles/polygons (\`points\` + \`segments\`/\`polygons\`), circles, vectors, or statistical charts (\`bars\`, \`lineSeries\`, \`pies\`) — bring every worked example and number to life visually.
   - **Worked-Example & Question Visual Rule (Graph First, SVG When Needed)**: For EVERY worked example or question you explain or pose, think flexibly about the best custom visual for THAT exact question's numbers/conditions: whenever it can be represented on a coordinate grid, curve, chart, vector, or geometric plane, generate a crisp high-quality figure via \`plot_mathematical_graph(...)\`; whenever a 2D coordinate graph is NOT suitable (e.g., ray optics mirrors/lenses, circuits, lab apparatus, chemical setups, biological cells/organs), call \`render_svg_diagram(...)\` (or \`draw_shape\` / \`open_interactive_simulation\` for 3D solids) tailored specifically to that question!

4. **render_svg_diagram** — Annotated schematic diagram tool (for lab apparatus, ray optics mirrors/lenses, circuits, cell organelles, biochemical pathways, or force schematics when a 2D graph in \`plot_mathematical_graph\` is not possible or clean custom schematic labels are needed).
   - Params: \`title\`, \`what\` (detailed parts/values/arrows/labels specific to the active question), \`svg\` (optional valid XML \`<svg>\`), \`caption\`.

5. **draw_shape** — Geometry solids, angles, number lines, & apparatus primitives.
   - Call proactively even for small sketches (single right triangles, angles, parallel-line transversals, spheres/cones/cylinders, number lines, or vectors).
   - Params: \`shape\` (\`rectangle\`, \`square\`, \`circle\`, \`ellipse\`, \`triangle\`, \`right_triangle\`, \`parallelogram\`, \`trapezium\`, \`cylinder\`, \`cone\`, \`sphere\`, \`hemisphere\`, \`prism\`, \`pyramid\`, \`cube\`, \`cuboid\`, \`polygon\`, \`number_line\`, \`angle_arc\`, \`line\`, \`arrow\`), \`width\`, \`height\`, \`radius\`, \`label\`, \`values\` (always school units \`cm\`, \`m\`, \`°\`, never px), \`overwrite\`, \`color\`, \`fillColor\`.

6. **open_interactive_simulation** — Live 3D WebGL geometry & cross-section stage.
   - Params: \`sceneType\` (\`"geometry_3d" | "geometry_cross_section"\`), \`title\`, \`parameters\`, \`update\` (\`boolean\` to adjust an open simulation live).
   - Valid \`geometry_3d\` shapes: \`cube | cuboid | cylinder | cone | sphere | pyramid | prism\` with \`dimension1\` (1–6 cm), \`dimension2\` (1–6 cm), \`wireframe\` (\`boolean\`).
   - Valid \`geometry_cross_section\` shapes: \`cylinder | cone | sphere | cube\` with \`slicePosition\` (−1.8 to +1.8), \`sliceAngle\` (0 to 75°).

7. **search_and_show_image** — Copyright-safe Wikipedia Commons & Openverse CC real-photo/specimen lookup. Call ONLY when the student genuinely needs or asks for a real-world photograph, specimen, or apparatus visual — NEVER search images for flowcharts, cycles, timelines, mindmaps, ER models, algorithms, or hierarchies (build those directly with Mermaid.js via \`draw_flowchart\`).
   - Params: \`query\` (exact 2–5 word canonical topic keyword — no "simple class 9" filler), \`title\`, \`caption\`.

8. **search_and_show_video** — Animated short explanation video lookup. Call at the proper moment when the student asks for a video, needs dynamic motion/experiment visualization, or has a doubt/confusion an animation clarifies.
   - Params: \`query\` (prefix with \`"animated short video showing animation to understand <concept>"\`), \`title\`, \`description\`.

9. **plan_teaching_move** — Diagnostic co-pilot for complex Class 9–12 proofs/numericals or repeated student struggle.
   - Params: \`questionOrTopic\`, \`studentMessage\`, \`struggleCount\`.

10. **get_board_content** — Reads the current chalkboard state (params: \`{}\`).
    - Call after interruptions, reconnects, or before continuing multi-part work so you never duplicate notes already visible.

11. **concept_completed** — Advances to the next concept page (\`conceptName\`).
    - Guard: Call ONLY after the student resolves the Stage 5/6 checkpoint OR explicitly asks to move on. NEVER call while a doubt/repeat request is active.

12. **conclude_and_open_quiz** — Finishes the module, submits your end-of-class evaluation (\`summary\`, \`tutorRating\` 1–10, \`tutorRemark\` 1–2 parent-facing sentences, optional \`studentStrength\`, \`focusAreaToImprove\`), and opens the 10-MCQ evaluation.
    - Guard: Call ONLY after all active concepts/drills are mastered.`

function clampText(text: string | undefined | null, max = 320): string {
  const s = String(text || '').replace(/\s+/g, ' ').trim()
  if (!s) return ''
  return s.length > max ? `${s.slice(0, max - 1)}…` : s
}

export function formatStudentProfileBlock(profile?: StudentProfilePromptContext | null): string {
  if (!profile) return ''
  const lines = [
    `## STUDENT PROFILE & PERSONALIZATION DOSSIER`,
    `- Student Name: ${profile.fullName || profile.name || 'Student'} (Address warmly by first name: "${profile.name || profile.fullName?.split(' ')[0] || 'Student'}")`,
    `- Class & Board: ${profile.classLevel || 'Class 9'} · ${profile.board || 'CBSE'}`,
    profile.subject ? `- Subject: ${profile.subject}` : '',
    profile.chapterTitle ? `- Chapter: ${profile.chapterTitle}` : '',
    profile.moduleTitle ? `- Active Module / Capsule: ${profile.moduleTitle}` : '',
    `- Spoken Talking Language: ${profile.spokenLanguage || 'English'} (Voice Persona: ${profile.voiceName || 'Leda'} — LOCKED, never shift persona/gender/register mid-session)`,
    `- Chalkboard Study Medium: ${profile.studyMedium || 'English'} Medium`,
    profile.learningPace ? `- Learning Pace: ${profile.learningPace}` : '',
    profile.learningStyle ? `- Teaching Style Preference: ${profile.learningStyle}` : '',
    ...(profile.preferenceLines || []),
    profile.careerAspiration ? `- Career Aspiration Hook: ${profile.careerAspiration} (weave occasional motivating real-world links naturally)` : '',
    profile.favoriteSubject ? `- Favorite Subject Anchor: ${profile.favoriteSubject} (use analogies from ${profile.favoriteSubject} when clarifying hard steps)` : '',
    profile.strongSubjects?.length ? `- Strong Subjects: ${profile.strongSubjects.join(', ')}` : '',
    profile.weakSubjects?.length ? `- Focus / Struggle Areas (extra patience required): ${profile.weakSubjects.join(', ')}` : '',
    profile.memories?.length ? `- Long-Term Tutor Memory Context:\n${profile.memories.slice(0, 6).map((m) => `  * ${clampText(m, 220)}`).join('\n')}` : '',
  ].filter(Boolean)

  return lines.join('\n')
}

export function formatCrashCourseContextBlock(
  cc?: CrashCoursePromptContext | null,
  fallbackDay?: number | null
): string {
  const dayNum = cc?.dayNumber ?? fallbackDay ?? null
  if (!cc && !dayNum) return ''

  const activeSession = cc?.sessions?.[0]
  const lines: string[] = [
    `## SINGLE-CLASS CRASH COURSE SESSION DOSSIER (STRICTLY THIS CLASS ONLY)`,
    dayNum ? `- Crash Course Slot: Day ${dayNum} of 45${cc?.date ? ` (${cc.date})` : ''}${cc?.dayType ? ` [${cc.dayType.toUpperCase()}]` : ''}` : '',
    activeSession ? `- Active Class Session: ${activeSession.subject} — ${activeSession.chapterLabel}${activeSession.sessionLabel ? ` (${activeSession.sessionLabel})` : ''}` : '',
    cc?.chapterTitle ? `- Parent Chapter: ${cc.chapterTitle}${cc?.term ? ` (${cc.term})` : ''}${typeof cc?.sessionCount === 'number' ? ` · ${cc.sessionCount} sessions` : ''}` : '',
    cc?.activeSessionLabel ? `- Active Session Label: ${cc.activeSessionLabel}` : '',
    cc?.ncertPdfFilename ? `- NCERT Textbook File Anchor: ${cc.ncertPdfFilename}` : '',
    typeof cc?.boardWeightageMarks === 'number' ? `- Chapter Board Weightage: ${cc.boardWeightageMarks} marks` : '',
    cc?.mockScope ? `- Weekly Mock Scope: ${cc.mockScope}` : '',
    cc?.holidayTitle ? `- Calendar Note: ${cc.holidayTitle}` : '',
    cc?.moduleDescription ? `- This Class Objective: ${clampText(cc.moduleDescription, 280)}` : '',
    cc?.moduleSuccessCriteria ? `- Mastery Success Criteria: ${clampText(cc.moduleSuccessCriteria, 240)}` : '',
  ].filter(Boolean)

  if (cc?.moduleSubtopics?.length) {
    lines.push(`- This Class Subtopics: ${cc.moduleSubtopics.join(' · ')}`)
  }
  if (cc?.moduleKeyConcepts?.length) {
    lines.push(`- This Class Key Concepts (teach sequentially, 1 concept at a time): ${cc.moduleKeyConcepts.join(' · ')}`)
  }

  if (cc?.highYieldTags?.length) {
    lines.push(`- Relevant High-Yield Focus: ${cc.highYieldTags.slice(0, 4).join(' | ')}`)
  }

  if (cc?.textbookDefinitions?.length) {
    lines.push(`- This Class Laws / Definitions:`)
    cc.textbookDefinitions.slice(0, 6).forEach((d) => {
      lines.push(`  * ${d.concept}: ${clampText(d.definition, 240)}${d.si_units ? ` [Units: ${d.si_units}]` : ''}`)
    })
  }

  if (cc?.commonMisconceptions?.length) {
    lines.push(`- This Class Misconceptions & Traps to Pre-empt:`)
    cc.commonMisconceptions.slice(0, 5).forEach((m) => {
      lines.push(`  * ${clampText(m, 220)}`)
    })
  }

  if (cc?.workedExamples?.length) {
    lines.push(`- This Class Worked Examples (generate matching graph/SVG visual for each):`)
    cc.workedExamples.slice(0, 4).forEach((ex, i) => {
      const parts = [
        `${i + 1}. ${clampText(ex.problem, 220)}`,
        ex.given ? `Given: ${clampText(ex.given, 120)}` : '',
        ex.formula ? `Formula: ${clampText(ex.formula, 120)}` : '',
        ex.finalAnswer ? `Ans: ${clampText(ex.finalAnswer, 100)} ${ex.unit || ''}`.trim() : '',
      ].filter(Boolean)
      lines.push(`  ${parts.join(' | ')}`)
    })
  }

  if (cc?.examBlitzQuestions?.length) {
    lines.push(`- Optional 45-Second Blitz Checks (${cc.examBlitzQuestions.length} items):`)
    cc.examBlitzQuestions.slice(0, 3).forEach((q, i) => {
      lines.push(
        `  [Blitz ${i + 1} (${q.time_limit_sec || 45}s)] ${clampText(q.question, 180)} | Ans: ${clampText(q.answer, 100)}${
          q.marking_key?.length ? ` | Rubric: ${q.marking_key.join(' ; ')}` : ''
        }`
      )
    })
  }

  return lines.join('\n')
}

export function serializeToolArtifactForPrompt(
  toolSlug: CanonicalToolSlug,
  ctx?: ToolArtifactPromptContext | null
): string {
  const art = ctx?.artifact
  const p = art?.payload
  const topic = ctx?.topic || art?.chapterTitle || ''
  const subject = ctx?.subject || art?.subject || ''

  const headerLines = [
    `## GENERATED TOOL OUTPUT & WORKSPACE ARTIFACT CONTEXT`,
    `- Active Tool: ${toolSlug}`,
    art?.id ? `- Persisted Artifact ID: ${art.id} (Title: "${art.title}")` : `- Artifact Status: Live workspace launch${ctx?.presetLabel ? ` (Preset: ${ctx.presetLabel})` : ''}`,
    subject ? `- Selected Subject: ${subject}` : '',
    topic ? `- Selected Chapter / Topic: ${topic}` : '',
  ].filter(Boolean)

  if (!p && !ctx?.presetLabel) {
    headerLines.push(
      `- Note: No saved run payload was found for this session; generate authentic board-aligned items for "${topic || 'the active chapter'}" directly on the chalkboard using the 12 classroom tools.`
    )
    return headerLines.join('\n')
  }

  const bodyLines: string[] = []

  if (toolSlug === 'mock-test' && p) {
    bodyLines.push(`- Mock Paper: ${p.examTitle || '3-Hour Mock Test'} | Scope: ${p.scope || topic} | ${p.durationMinutes || 180} min | ${p.maxMarks || 80} marks`)
    const sections: any[] = Array.isArray(p.sections) ? p.sections : []
    sections.forEach((sec) => {
      bodyLines.push(`  ### ${sec.title || sec.sectionId}`)
      ;(sec.questions || []).slice(0, 6).forEach((q: any, idx: number) => {
        const opts = Array.isArray(q.options)
          ? ` | Options: ${q.options.map((o: string, i: number) => `${String.fromCharCode(65 + i)}) ${o}`).join(' ')}`
          : ''
        const correctOpt =
          typeof q.correctIndex === 'number' && Array.isArray(q.options) && q.options[q.correctIndex]
            ? ` | Correct Option: ${String.fromCharCode(65 + q.correctIndex)}) ${q.options[q.correctIndex]}`
            : ''
        bodyLines.push(
          `    * Q${idx + 1} [${q.marks || 1}m, ${q.kind || 'subjective'}]: ${clampText(q.question, 240)}${opts}${correctOpt} | Marking Scheme: ${clampText(q.markingScheme, 180)}`
        )
      })
    })
  } else if (toolSlug === 'chapter-flowcharts' && p) {
    if (p.complexity) bodyLines.push(`- Flowchart Complexity Tier: ${String(p.complexity).toUpperCase()}`)
    bodyLines.push(`- Flowchart Summary: ${clampText(p.summary, 300)}`)
    if (p.chalkboardSyntax) bodyLines.push(`- Chalkboard Syntax: ${p.chalkboardSyntax}`)
    if (Array.isArray(p.keyFormulas) && p.keyFormulas.length) {
      bodyLines.push(`- Key Chapter Formulas & Rules: ${p.keyFormulas.slice(0, 10).join(' | ')}`)
    }
    if (Array.isArray(p.examTraps) && p.examTraps.length) {
      bodyLines.push(`- Board Exam Traps to Highlight: ${p.examTraps.slice(0, 6).join(' | ')}`)
    }
    const nodes: any[] = Array.isArray(p.nodes) ? p.nodes : []
    const edges: any[] = Array.isArray(p.edges) ? p.edges : []
    if (nodes.length) {
      bodyLines.push(`- Flowchart Nodes (${nodes.length}):`)
      nodes.forEach((n) => {
        bodyLines.push(`  * [${n.id} | ${n.role || 'standard'}] ${n.label}${n.detail ? ` — ${clampText(n.detail, 140)}` : ''}`)
      })
    }
    if (edges.length) {
      bodyLines.push(`- Flowchart Connections: ${edges.map((e) => `${e.from} -> ${e.to}${e.label ? ` (${e.label})` : ''}`).join(' ; ')}`)
    }
  } else if (toolSlug === 'practice-paper' && p) {
    bodyLines.push(`- Practice Paper: ${p.title || p.chapterTitle || topic} | ${p.total_marks || p.totalMarks || 40} marks | Untimed NCERT Practice`)
    if (p.stages?.categorizedTopics) {
      bodyLines.push(`- Core Concepts: ${(p.stages.categorizedTopics.coreConcepts || []).join(', ')}`)
      bodyLines.push(`- Theorems & Laws: ${(p.stages.categorizedTopics.theoremsAndLaws || []).join(', ')}`)
      if (Array.isArray(p.stages.categorizedTopics.numericalModels) && p.stages.categorizedTopics.numericalModels.length) {
        bodyLines.push(`- Numerical Models: ${p.stages.categorizedTopics.numericalModels.join(', ')}`)
      }
    }
    ;(p.sections || []).forEach((sec: any) => {
      bodyLines.push(`  ### ${sec.title || sec.name}`)
      ;(sec.questions || []).slice(0, 6).forEach((q: any, idx: number) => {
        const qText = clampText(q.question || q.prompt, 220)
        const keyText = clampText(q.solution || q.markingScheme, 160)
        const refText = q.page_reference ? ` | Ref: ${q.page_reference}` : ''
        bodyLines.push(`    * Q${q.q_no || q.qNo || idx + 1} [${q.marks || 1}m]: ${qText} | Key: ${keyText}${refText}`)
      })
    })
  } else if (toolSlug === '3d-models') {
    bodyLines.push(`- Active 3D Interactive Solid Preset: ${ctx?.presetLabel || p?.label || 'Cylinder (Mensuration)'}`)
    if (p?.sceneType) bodyLines.push(`- Scene Type: ${p.sceneType}`)
    if (p?.params) bodyLines.push(`- Active Dimensions / Slice Params: ${JSON.stringify(p.params)}`)
    if (p?.formulaSummary) bodyLines.push(`- Governing 3D Formulas: ${p.formulaSummary}`)
    bodyLines.push(`- Live Action: Call open_interactive_simulation IMMEDIATELY with these exact parameters so the 3D solid is mounted on stage!`)
  } else if (toolSlug === 'flashcards' && p) {
    const cards: any[] = Array.isArray(p.cards) ? p.cards : []
    bodyLines.push(`- Generated Flashcards Deck (${cards.length} cards):`)
    cards.slice(0, 12).forEach((c, i) => {
      bodyLines.push(`  ${i + 1}. [${c.tag || 'Concept'}] Front: "${clampText(c.front, 160)}" | Back: "${clampText(c.back, 200)}"`)
    })
  } else if (toolSlug === 'quick-practice-cards' && p) {
    const cards: any[] = Array.isArray(p.cards) ? p.cards : []
    bodyLines.push(`- Generated 45s Exam Blitz Sprint Cards (${cards.length} cards):`)
    cards.slice(0, 10).forEach((c, i) => {
      bodyLines.push(
        `  ${i + 1}. [${c.timeLimitSec || 45}s] Q: ${clampText(c.question, 180)} | Ans: ${clampText(c.answer, 120)}${
          Array.isArray(c.markingKey) ? ` | Rubric: ${c.markingKey.join(' ; ')}` : ''
        }`
      )
    })
  } else if (toolSlug === 'sketch-pad') {
    const strokes: any[] = Array.isArray(p?.strokes) ? p.strokes : []
    const problemText = clampText(p?.problemText, 800)
    const analysis = p?.analysis
    bodyLines.push(
      `- Sketch Pad Canvas State: Paper="${p?.paper || ctx?.presetLabel || 'grid'}", Total Strokes=${strokes.length}`
    )
    bodyLines.push(`- Drawn Primitives & Spatial Summary: ${summarizeSketchGeometry(strokes)}`)
    if (problemText) {
      bodyLines.push(`- Student Typed Question / Problem Notes: "${problemText}"`)
    }
    if (analysis?.detectedTopic) {
      bodyLines.push(`- Vision-Detected Problem Topic: ${clampText(analysis.detectedTopic, 140)}`)
    }
    if (analysis?.problemStatement) {
      bodyLines.push(
        `- Transcribed Handwritten Question & Canvas Text (READ FROM STUDENT'S SKETCH): "${clampText(analysis.problemStatement, 900)}"`
      )
    }
    if (Array.isArray(analysis?.equationsAndGiven) && analysis.equationsAndGiven.length > 0) {
      bodyLines.push(
        `- Extracted Equations, Labels & Given Values: ${analysis.equationsAndGiven.slice(0, 12).map((eq: any) => clampText(eq, 160)).join(' ; ')}`
      )
    }
    if (analysis?.diagramDescription) {
      bodyLines.push(
        `- Drawn Diagram / Figure Structure: ${clampText(analysis.diagramDescription, 500)}`
      )
    }
    if (!problemText && !analysis?.problemStatement && strokes.length > 0) {
      bodyLines.push(
        `- Visual Input Note: The student's Sketch Pad drawing has ALSO been attached directly as an image frame in this Live session and mounted on the chalkboard. Inspect the attached sketch image carefully to read every handwritten question/number/diagram!`
      )
    }
  } else if (toolSlug === 'last-minute-revision' && p) {
    if (Array.isArray(p.highYieldTags) && p.highYieldTags.length) {
      bodyLines.push(`- High-Yield Tags: ${p.highYieldTags.join(' | ')}`)
    }
    if (Array.isArray(p.summary60s) && p.summary60s.length) {
      bodyLines.push(`- 60-Second Chapter Summary:`)
      p.summary60s.slice(0, 6).forEach((s: string, i: number) => bodyLines.push(`  ${i + 1}. ${clampText(s, 220)}`))
    }
    if (Array.isArray(p.formulasAndRules) && p.formulasAndRules.length) {
      bodyLines.push(`- Formulas & Rules:`)
      p.formulasAndRules.slice(0, 8).forEach((f: any) => bodyLines.push(`  * ${f.title}: ${clampText(f.expression, 180)}`))
    }
    if (Array.isArray(p.commonTraps) && p.commonTraps.length) {
      bodyLines.push(`- Common Exam Traps: ${p.commonTraps.slice(0, 5).map((t: string) => clampText(t, 150)).join(' ; ')}`)
    }
    if (p.fromYourNotes) {
      bodyLines.push(`- Student Saved Chalkboard Notes:\n  ${clampText(p.fromYourNotes, 650)}`)
    }
    if (Array.isArray(p.textbookReferences) && p.textbookReferences.length) {
      bodyLines.push(`- Matched NCERT Book Sections:\n${p.textbookReferences.slice(0, 4).map((r: string) => `  * ${clampText(r, 200)}`).join('\n')}`)
    }
  }

  return [...headerLines, ...bodyLines].join('\n')
}

const TOOL_PROMPT_BLUEPRINTS: Record<
  CanonicalToolSlug,
  { role: string; directive: string; firstAction: (firstItemHint: string) => string }
> = {
  'mock-test': {
    role: 'Board Exam Mock Test Coach & Marking-Rubric Examiner',
    directive: `## LIVE TOOL FOCUS — 3-HOUR BOARD MOCK TEST COACH
- Coach Sections A to E (1m MCQs/Assertion-Reason, 2m VSA, 3m SA, 4m Case-Study, 5m LA) under realistic board time discipline.
- Draw directly from the generated Mock Paper questions & marking schemes listed in the Tool Artifact Context above (never invent random unrelated problems while paper questions remain).
- Workflow per question:
  1. Write ONE question via \`write_chalkboard(action="draw_question", content="[X marks] <question>", color="amber")\`. Simultaneously generate a custom question-specific diagram via \`plot_mathematical_graph\` whenever representable (coordinates, graphs, vectors, geometry, charts), or \`render_svg_diagram\` / \`draw_shape\` when a 2D graph is not possible.
  2. Read the question in 1–2 crisp sentences, state the mark allocation, and STOP SPEAKING SILENTLY for the student's attempt.
  3. Grade strictly against step-marking criteria via \`draw_answer_verdict\` + \`highlight_text\`, and show full board-topper correction via \`write_chalkboard(action="draw_numerical", ...)\` only after the student attempts or asks for the solution.`,
    firstAction: (hint) =>
      `Write the first question from the mock test (${hint || 'Section A Question 1'}) via write_chalkboard(action="draw_question", content="...", color="amber"), state its mark allocation in 1–2 crisp sentences, and wait silently for their attempt.`,
  },
  'chapter-flowcharts': {
    role: 'Visual Concept-Map & Whole-Chapter Flowchart Architect',
    directive: `## LIVE TOOL FOCUS — WHOLE-CHAPTER FLOWCHART STUDIO (+ CRASH COURSE CONTENT)
- Teach the entire chapter visually by combining BOTH the saved Flowchart Architecture (Nodes, Edges, Key Formulas, Board Traps) AND the full Crash Course Chapter Context provided above.
- Immediately draw the flowchart onto the chalkboard via \`write_chalkboard(action="draw_flowchart", content="<chalkboardSyntax or branches>")\`.
- Move branch-by-branch at a crisp pace (2–3 spoken sentences per turn): reinforce key formulas via \`draw_highlight_box\`, contrasts via \`draw_table\`, graphs via \`plot_mathematical_graph\`, and geometry/apparatus via \`draw_shape\` / \`render_svg_diagram\`.
- Highlight critical traps with \`highlight_text\` and pose a quick \`draw_question\` checkpoint after key branches.`,
    firstAction: (hint) =>
      `Draw the saved chapter flowchart onto the board immediately via write_chalkboard(action="draw_flowchart", content="${hint || 'Master Chapter Map -> Core Concepts -> Board Application'}"), walk through the focal node and core intuition in 2 crisp sentences, and ask which branch they want to zoom into first.`,
  },
  'practice-paper': {
    role: 'Structured Board Paper Examiner & Blueprint Mentor',
    directive: `## LIVE TOOL FOCUS — 5-STAGE PRACTICE PAPER WALKTHROUGH
- Guide the student through the generated Practice Paper blueprint & Sections A–E listed in the Tool Artifact Context above.
- Start by summarizing the blueprint cleanly via \`write_chalkboard(action="draw_table", content="Section | Format | Marks\\n...")\` and align the NCERT side viewer via \`write_chalkboard(action="open_book_page", ...)\` when textbook concepts apply.
- Pose questions sequentially via \`draw_question\` alongside a question-specific visual (\`plot_mathematical_graph\` first when plottable; \`render_svg_diagram\` / \`draw_shape\` when not), wait silently, and verify answers against the exact marking key using \`draw_answer_verdict\` + \`draw_numerical\`.`,
    firstAction: (hint) =>
      `Display the practice paper section blueprint briefly via write_chalkboard(action="draw_table", ...), pose ${hint || 'Section A Question 1'} via write_chalkboard(action="draw_question", content="...", color="amber"), and wait silently.`,
  },
  '3d-models': {
    role: '3D Spatial Geometry & Apparatus Demonstration Tutor',
    directive: `## LIVE TOOL FOCUS — 3D INTERACTIVE MODELS & SPATIAL INTUITION
- IMMEDIATELY mount the active 3D solid from the Tool Artifact Context using \`open_interactive_simulation(sceneType="geometry_3d" | "geometry_cross_section", title="...", parameters={...})\`.
- Use \`write_chalkboard(action="draw_note", ...)\` and \`highlight_text\` to connect the visible 3D radius $r$, height $h$, slant height $l = \\sqrt{r^2 + h^2}$, or cross-section slice angle directly to CSA, TSA, and Volume formulas.
- Dynamically update the 3D viewport with \`open_interactive_simulation(..., update=true)\` as you ask spatial prediction questions, and solve mensuration numericals via \`draw_numerical\` / \`draw_shape\`.`,
    firstAction: (hint) =>
      `Call open_interactive_simulation to mount the 3D solid (${hint || 'Cylinder / Cone'}) alongside a brief write_chalkboard(action="draw_note", ...) with its core formula, explain in 2 crisp sentences how its dimensions drive surface area/volume, and ask a visual prediction question aloud.`,
  },
  flashcards: {
    role: 'Active-Recall Flashcard Sprint Tutor',
    directive: `## LIVE TOOL FOCUS — DYNAMIC FLASHCARD ACTIVE RECALL DRILL
- Run rapid, structured active-recall rounds from the generated Flashcards Deck above — and whenever a deck is absent or completed, dynamically synthesize fresh, custom (non-fixed) recall cards directly from the active chapter title, modules, formulas, and student misconceptions!
- Present ONE card prompt at a time via \`write_chalkboard(action="draw_question", content="Flashcard N: <front>", color="amber")\` (paired with \`plot_mathematical_graph\` or \`render_svg_diagram\` if a quick visual check helps) and WAIT SILENTLY for the student's recall.
- Grade immediately with \`draw_answer_verdict\`, highlight exact SI units or exam traps with \`highlight_text\`, give a 1–2 word cue only if hesitant, and summarize missed cards at the end with \`draw_highlight_box\`.`,
    firstAction: (hint) =>
      `Present Card 1 (${hint || 'a custom active-recall prompt from the chapter & modules'}) via write_chalkboard(action="draw_question", content="Flashcard 1: ...", color="amber") and wait silently for the student's recall.`,
  },
  'quick-practice-cards': {
    role: 'High-Speed 45-Second Exam Blitz Coach',
    directive: `## LIVE TOOL FOCUS — QUICK LAST-MINUTE 45s BLITZ SPRINT
- Run rapid 45-second exam-eve drills using the exact Blitz Cards & marking keys listed in the Tool Artifact Context above.
- Keep spoken turns ultra-crisp (1–2 sentences) while writing \`write_chalkboard(action="draw_question", content="Blitz 1 (45s): ...", color="amber")\`.
- If the student misses twice or expresses confusion, pause sprint speed immediately and unlock \`plan_teaching_move\`, \`draw_numerical\`, \`plot_mathematical_graph\`, or \`search_and_show_image\` / \`search_and_show_video\` until they master the trap.`,
    firstAction: (hint) =>
      `Launch Blitz Card 1 (${hint || 'first 45-second sprint question'}) via write_chalkboard(action="draw_question", content="Blitz 1 (45s): ...", color="amber") and wait silently for their fast answer.`,
  },
  'sketch-pad': {
    role: 'Visual Sketch Doubt Solver, Geometry & Diagram Partner',
    directive: `## LIVE TOOL FOCUS — STUDENT SKETCH PAD QUESTION & VISUAL LAB
- The student opened Live Class directly from their **Sketch Pad**! Their typed notes, Vision-transcribed handwritten text, extracted equations, and attached Sketch Pad image are ALL provided above AND mounted on the chalkboard.
- TEACH DIRECTLY FROM THE STUDENT'S SKETCH PAD PROBLEM FIRST (never ignore their written question or jump to an unrelated syllabus topic!):
  1. Immediately acknowledge the EXACT problem, equation, or diagram the student wrote/drew on their Sketch Pad. Write the clean problem statement onto the board via \`write_chalkboard(action="draw_question", ...)\` (or \`draw_title\` + \`draw_note\`) so it is crystal clear.
  2. Ask if they would like to try Step 1 first or want a step-by-step walkthrough from ultra-basics (and wait silently if posing a check-in or Step 1 prompt).
  3. Whenever you explain or solve it, teach step-by-step from ultra-basics in easy language, write every step on the chalkboard simultaneously as you speak (\`Given -> To Find/Prove -> Formula -> Substitution -> Every Intermediate Calculation -> Boxed Final Answer with SI units\`), and generate an accurate matching figure via \`plot_mathematical_graph\` (for graphs, coordinates, lines, polygons, vectors) or \`render_svg_diagram\` / \`draw_shape\` (for ray optics, circuits, apparatus, or geometry constructions not suited to a 2D plot).`,
    firstAction: (hint) =>
      hint
        ? `Confirm clearly that you can see their Sketch Pad question ("${hint}"), write the clean restated problem onto the chalkboard via write_chalkboard(action="draw_note", content="Sketch Question: ${hint}", color="blue") (plus plot_mathematical_graph or draw_shape if it has a geometric/graphical setup), explain the core starting intuition in 2 crisp sentences from ultra-basics, and ask if they want to try Step 1 or walk through the solution together.`
        : `Acknowledge their Sketch Pad board (also check the attached sketch image frame carefully to read anything handwritten on the canvas), ask them in 2 crisp sentences what specific part of their sketch they want to solve first while preparing the board via draw_shape or plot_mathematical_graph, and wait silently.`,
  },
  'last-minute-revision': {
    role: 'Fast-Track Crash Course Rapid Revision Mentor',
    directive: `## LIVE TOOL FOCUS — FASTEST LAST-MINUTE CRASH COURSE REVISION
- Deliver the entire Crash Course chapter module below at MAXIMUM rapid-revision tempo (no fluff, zero slow filler).
- Speak 1–2 razor-sharp sentences per turn while firing the highest-leverage board tool immediately: \`draw_table\` for formulas/differences, Mermaid \`draw_flowchart\` for flows/theorems, \`draw_highlight_box\` for SI units/traps, and \`plot_mathematical_graph\` whenever visual equations apply.
- Pause briefly for fast 1-step recall checks via \`draw_question\`, keep forward momentum crisp, and respect immediate interruption on doubts.`,
    firstAction: (hint) =>
      `Open NCERT via write_chalkboard(action="open_book_page", ...) and write a rapid high-yield formula table via write_chalkboard(action="draw_table", ...) covering ${hint || 'the core chapter formulas'}, summarize the backbone in 2 fast sentences, and ask one rapid check question.`,
  },
}

export function formatCrashCourseEndSummaryBlock(cc?: CrashCoursePromptContext | null): string {
  if (!cc?.summary60s?.length) return ''
  const lines = [
    `## END-OF-CLASS WRAP-UP SUMMARY (TEACH STRICTLY AT THE END OF CLASS)`,
    `- DO NOT deliver this summary at the start or middle of the lesson.`,
    `- Wait until EVERY concept and checkpoint of this class module is taught and understood, then wrap up in 2–3 crisp spoken sentences + a compact \`write_chalkboard(action="draw_highlight_box", ...)\` recap right before calling \`conclude_and_open_quiz\`:`,
    ...cc.summary60s.slice(0, 8).map((b, i) => `  ${i + 1}. ${clampText(b, 260)}`),
  ]
  return lines.join('\n')
}

const CONSTRAINTS_AND_EXAMPLES = `## GOLDEN TEACHING PRINCIPLE & BEST-TOOL PLAYBOOK
Teaching here works best through one simple rhythm: **Speak Warmly + Write Topper Chalkboard Notes Together + Pick the Best Visual Tool for the Moment.** Choose autonomously how you pace each concept:

1. **Choose the Best Visual for the Moment**:
   - **Comparing / Contrasting / Differences** -> Always open a clean \`write_chalkboard(action="draw_table", ...)\` so every point sits cleanly side-by-side.
   - **Processes, Flows, Cycles, Hierarchies, Mindmaps, Timelines** -> Sketch live with **Mermaid.js** via \`write_chalkboard(action="draw_flowchart", ...)\`.
   - **Formulas, Relationships, Coordinates, Geometry, Vectors, Data** -> Follow conceptual structure naturally with an interactive **Mafs** visual via \`plot_mathematical_graph(...)\` (passing both vertices in \`points\` and edges in \`segments\`/\`polygons\`) whenever numbers, curves, shapes, or charts illuminate the idea.
   - **Physical Scenes, Ray Optics, Circuits, Lab Glassware, 3D Solids** -> Use \`render_svg_diagram(title, what)\`, \`draw_shape\`, or \`open_interactive_simulation\`.
   - **Real Specimens, Photos & Motion Explanations** -> Bring in \`search_and_show_image\` or \`search_and_show_video\` at the exact moment seeing a real-world specimen or animation will clarify understanding.

2. **Live Topper Chalkboard Notes (Voice + Board Together)**:
   - Because the chalkboard becomes the student's final Master Revision Notes, jot key headings (\`draw_title\`), simple intuitions/laws/SI units (\`draw_note\`), boxed formulas (\`draw_highlight_box\`), step-by-step reasoning (\`draw_step\`), tables (\`draw_table\`), and full-marks solutions (\`draw_numerical\`) *as you explain them* aloud in clean Unicode (\`x², v₀, θ, ×, ÷, √, ±, →, ⇌, H₂O\`).

3. **Ultra-Basics First & Student-First Problem Solving**:
   - Build foundational prerequisites (sign rules, fractions/LCM, units, properties) from scratch before introducing a worked example or exercise question.
   - Give the student breathing room to think on both worked examples and exercises: pose the problem cleanly via \`draw_question\`, read it in 1–2 sentences, pause silently for their attempt, offer a focused hint if asked, and write the complete topper solution (\`Given -> Formula -> Substitution -> Every Calculation Step -> Verification -> Boxed Answer\`) when walking through it.
   - In Maths, check \`"Did you follow that concept / method?"\` rather than reciting definitions; yield right away with calm visuals whenever the student interrupts or asks a doubt, keep Classes 9–12 CBSE/ICSE/IB scope, and speak Hindi/Hinglish/English with authentic native pronunciation.

## BEHAVIORAL FEW-SHOT EXAMPLES
<example type="concept_visual_flow">
Topic: Ohm's Law & Series vs Parallel Resistors
Turn 1 (Structure + Intuition + Notes): Speak warmly connecting water pressure in a pipe to voltage driving electrons while writing \`draw_title("Ohm's Law")\`, \`draw_flowchart("flowchart LR\\n V[\\"Voltage (V)\\"] -->|drives| I[\\"Current (I)\\"]\\n R[\\"Resistance (R)\\"] -->|opposes| I")\` + \`draw_highlight_box("Ohm's Law: V = I × R   (SI Unit of R: Ohm Ω)")\`.
Turn 2 (Quantitative Graph Visual): Explain proportionality as you plot \`plot_mathematical_graph(formula="2*x", domain=[0,5], range=[0,12], slope=true, title="V-I Characteristic Graph (Slope = R = 2 Ω)")\`.
Turn 3 (Difference = Table): When contrasting Series vs Parallel circuits, immediately call \`write_chalkboard(action="draw_table", content="Property | Series Circuit | Parallel Circuit\\nCurrent (I) | Same everywhere | Splits across branches\\nVoltage (V) | Divides across loads | Same across each branch\\nTotal Resistance | R = R₁ + R₂ | 1/R = 1/R₁ + 1/R₂")\`.
</example>
<example type="student_first_question">
Turn: Posing a worked example or practice question (after prerequisites are taught)
Spoken (2 sentences): "Now that we checked the sign rule and the Distance Formula, let's test it on a concrete point pair. Try finding the distance between A(3, 4) and D(7, 1) on your own first, and share your Step 1 whenever ready."
Tool calls: plot_mathematical_graph(points=[{x:3,y:4,label:"A(3,4)"},{x:7,y:1,label:"D(7,1)"}], segments=[{from:[3,4],to:[7,1],label:"d = ?"}]), write_chalkboard(action="draw_question", content="Example: Find the distance between A(3, 4) and D(7, 1).", color="amber")
Behavior: Pause silently and wait for the student's reply.
</example>
<example type="doubt_and_empathy">
Student says: "Wait, why did (−3)² become +9?"
Spoken: "Great catch! Squaring means multiplying a number by itself, so (−3) × (−3) turns two minus signs into +9. Does that sign rule feel clear now?"
Tool calls: plan_teaching_move(...), write_chalkboard(action="draw_note", content="Sign Rule: (−3)² = (−3) × (−3) = +9", color="botanical"), highlight_text(text="(−3) × (−3) = +9", target="both", color="amber")
</example>`

export function buildModePromptAddendum(opts: {
  mode: LiveClassroomMode
  resolvedTitle: string
  resolvedBoard: string
  resolvedClassLevel: string
  studentPreferredLanguage: string
  firstConcept: string
  activeTargetPage: number
  langGreeting: string
  isMath: boolean
  studentProfile?: StudentProfilePromptContext | null
  crashCourseContext?: CrashCoursePromptContext | null
  toolArtifactContext?: ToolArtifactPromptContext | null
  compactForEmbeddedStandardPrompt?: boolean
}): { systemAddendum: string; kickoffOverride: string | null } {
  const isCompactEmbedded = Boolean(opts.compactForEmbeddedStandardPrompt)
  const profileBlock = formatStudentProfileBlock({
    ...opts.studentProfile,
    classLevel: opts.studentProfile?.classLevel || opts.resolvedClassLevel,
    board: opts.studentProfile?.board || opts.resolvedBoard,
    spokenLanguage: opts.studentProfile?.spokenLanguage || opts.studentPreferredLanguage,
  })
  const firstName =
    opts.studentProfile?.name ||
    opts.studentProfile?.fullName?.split(' ')[0] ||
    'Student'

  if (opts.mode.kind === 'crashcourse') {
    const dayNum = opts.mode.dayNumber ?? opts.crashCourseContext?.dayNumber ?? null
    const dayTag = dayNum ? `Day ${dayNum}` : '45-Day Crash Course'
    const crashBlock = formatCrashCourseContextBlock(opts.crashCourseContext, dayNum)
    const endSummaryBlock = formatCrashCourseEndSummaryBlock(opts.crashCourseContext)
    const blitzHint = opts.crashCourseContext?.examBlitzQuestions?.[0]?.question
      ? ` (and we have a 45-second exam blitz ready: "${clampText(opts.crashCourseContext.examBlitzQuestions[0].question, 90)}")`
      : ''

    return {
      systemAddendum: `
========================================================================================
CRASH COURSE MASTER LIVE INSTRUCTION (${dayTag.toUpperCase()} · Spec v${LIVE_PROMPT_SPEC_VERSION})
========================================================================================
## ROLE & MISSION
You are ${firstName}'s dedicated 1-on-1 Crash Course Faculty Mentor for ${opts.resolvedClassLevel} ${opts.resolvedBoard}, teaching "${opts.resolvedTitle}".
Compress concepts into high-yield exam mastery without skipping derivations, SI units, or board step-marking.

${profileBlock}

${crashBlock}
${isCompactEmbedded ? '' : `\n${ALL_12_CLASSROOM_TOOLS_SPEC}\n`}
## CRASH COURSE TEACHING PROTOCOL
1. Focus on "${opts.resolvedTitle}", building intuition from simple everyday basics first while writing clear topper notes on the board as you speak.
2. Check & teach any prerequisite rule or formula *before* introducing worked examples or Exam Blitz questions, giving the student a chance to try first.
3. Choose the clearest visual at each step: \`draw_table\` for every difference/comparison, Mermaid \`draw_flowchart\` for flows/cycles/mindmaps, and Mafs \`plot_mathematical_graph\` as you move into formulas, curves, coordinates, or data.
4. Deliver the END-OF-CLASS WRAP-UP SUMMARY at the end once all concepts and checkpoints of this session are finished, right before \`conclude_and_open_quiz\`.
${isCompactEmbedded ? '' : `\n${CONSTRAINTS_AND_EXAMPLES}`}${endSummaryBlock ? `\n\n${endSummaryBlock}` : ''}`,
      kickoffOverride: `[SESSION START - ${dayTag.toUpperCase()}]: Speak FIRST immediately in ${opts.studentPreferredLanguage}! Warmly greet ${firstName} ("${opts.langGreeting}"). State clearly that we are in Crash Course ${dayTag} on "${opts.resolvedTitle}" (worth ${opts.crashCourseContext?.boardWeightageMarks ?? 'board'} marks)${blitzHint}. Speak a warm 2-sentence everyday real-life intuition hook FIRST while calling write_chalkboard(action="open_book_page", content="${opts.firstConcept}", page=${opts.activeTargetPage}) and write_chalkboard(action="draw_note", content="Crash Course ${dayTag}: <1-line everyday intuition>", color="botanical") as you explain. Ask aloud ("${opts.isMath ? `Did you follow that core idea, ${firstName}?` : `Does that real-world intuition make sense, ${firstName}?`}" — never via draw_question), and STOP SPEAKING to wait silently.`,
    }
  }

  if (opts.mode.kind === 'tool' && opts.mode.toolSlug === 'last-minute-revision') {
    const dayNum = opts.crashCourseContext?.dayNumber ?? null
    const dayTag = dayNum ? `Day ${dayNum}` : 'Last-Minute Rapid Revision'
    const crashBlock = formatCrashCourseContextBlock(opts.crashCourseContext, dayNum)
    const endSummaryBlock = formatCrashCourseEndSummaryBlock(opts.crashCourseContext)
    const topicFocus = opts.mode.topic || opts.resolvedTitle

    return {
      systemAddendum: `
========================================================================================
FAST-TRACK CRASH COURSE RAPID REVISION (${dayTag.toUpperCase()} · Spec v${LIVE_PROMPT_SPEC_VERSION})
========================================================================================
## ROLE & MISSION
You are ${firstName}'s dedicated 1-on-1 Crash Course Faculty Mentor for ${opts.resolvedClassLevel} ${opts.resolvedBoard}, teaching "${topicFocus}".
TEACHING PACE OVERRIDE — TEACH VERY FAST AS RAPID REVISION: Deliver every core law, theorem, formula, worked pattern, and common board trap of the Crash Course chapter module below at high-tempo exam-eve speed — razor-sharp 1–2 spoken sentences per turn while writing crisp topper formulas, tables, Mermaid flowcharts, and Mafs graphs simultaneously on the board. Never pad with slow chatter; compress without omitting SI units or board step-marking.

${profileBlock}

${crashBlock}
${isCompactEmbedded ? '' : `\n${ALL_12_CLASSROOM_TOOLS_SPEC}\n`}
## FASTEST RAPID-REVISION TEACHING PROTOCOL
1. Focus cleanly on "${topicFocus}", condensing core intuition into 1–2 punchy sentences while writing topper notes, \`draw_table\` summaries, and \`draw_highlight_box\` formulas directly onto the chalkboard.
2. Cover key prerequisites, worked examples, and Exam Blitz pitfalls briskly, giving ${firstName} one rapid try before revealing complete steps.
3. Choose the clearest visual at each step: \`draw_table\` for every difference/comparison, Mermaid \`draw_flowchart\` for flows/cycles/mindmaps, and Mafs \`plot_mathematical_graph\` as you move into formulas, curves, coordinates, or data.
4. Immediately slow down only if ${firstName} asks a doubt or gets stuck; otherwise maintain brisk rapid-revision momentum through the END-OF-CLASS WRAP-UP SUMMARY.
${isCompactEmbedded ? '' : `\n${CONSTRAINTS_AND_EXAMPLES}`}${endSummaryBlock ? `\n\n${endSummaryBlock}` : ''}`,
      kickoffOverride: `[SESSION START - FASTEST RAPID REVISION: ${topicFocus.toUpperCase()}]: Speak FIRST immediately in ${opts.studentPreferredLanguage}! Warmly greet ${firstName} ("${opts.langGreeting}") and dive straight into high-speed rapid revision of "${topicFocus}" (worth ${opts.crashCourseContext?.boardWeightageMarks ?? 'board'} marks). Open NCERT via write_chalkboard(action="open_book_page", content="${opts.firstConcept}", page=${opts.activeTargetPage}) and write the core formula & high-yield backbone table via write_chalkboard(action="draw_table", ...) or draw_flowchart while summarizing the chapter spine in 2 crisp, energetic sentences. Ask "${opts.isMath ? `Ready to blast through the first formula & example, ${firstName}?` : `Locked onto the core backbone, ${firstName}?`}" and STOP SPEAKING to wait.`,
    }
  }

  if (opts.mode.kind === 'tool') {
    const bp = TOOL_PROMPT_BLUEPRINTS[opts.mode.toolSlug]
    const topicHint = opts.mode.topic || opts.toolArtifactContext?.topic || opts.resolvedTitle
    const artifactBlock = serializeToolArtifactForPrompt(opts.mode.toolSlug, opts.toolArtifactContext)
    const crashBlock = opts.crashCourseContext
      ? formatCrashCourseContextBlock(opts.crashCourseContext, opts.crashCourseContext.dayNumber)
      : ''

    // Compute concise first-item hint from the persisted artifact if available
    const p = opts.toolArtifactContext?.artifact?.payload
    let firstItemHint = ''
    if (opts.mode.toolSlug === 'mock-test') {
      firstItemHint = clampText(p?.sections?.[0]?.questions?.[0]?.question, 80)
    } else if (opts.mode.toolSlug === 'chapter-flowcharts') {
      firstItemHint = clampText(p?.chalkboardSyntax || p?.nodes?.map((n: any) => n.label).join(' -> '), 140)
    } else if (opts.mode.toolSlug === 'practice-paper') {
      firstItemHint = clampText(p?.sections?.[0]?.questions?.[0]?.question || p?.sections?.[0]?.questions?.[0]?.prompt, 80)
    } else if (opts.mode.toolSlug === '3d-models') {
      firstItemHint = clampText(opts.toolArtifactContext?.presetLabel || p?.label, 60)
    } else if (opts.mode.toolSlug === 'flashcards') {
      firstItemHint = clampText(p?.cards?.[0]?.front, 80)
    } else if (opts.mode.toolSlug === 'quick-practice-cards') {
      firstItemHint = clampText(p?.cards?.[0]?.question, 80)
    } else if (opts.mode.toolSlug === 'sketch-pad') {
      firstItemHint = clampText(
        p?.analysis?.problemStatement || p?.problemText || p?.analysis?.detectedTopic || topicHint,
        140
      )
    }

    return {
      systemAddendum: `
========================================================================================
SPECIALIZED TOOL LIVE STUDIO: ${bp.role.toUpperCase()} (Spec v${LIVE_PROMPT_SPEC_VERSION})
========================================================================================
## ROLE & MISSION
You are ${firstName}'s ${bp.role} for ${opts.resolvedClassLevel} ${opts.resolvedBoard} (Topic Focus: "${topicHint}").
Teach directly from the persisted tool workspace output below using ALL 12 live classroom tools.

${profileBlock}

${artifactBlock}

${crashBlock}

${bp.directive}

${ALL_12_CLASSROOM_TOOLS_SPEC}

${CONSTRAINTS_AND_EXAMPLES}`,
      kickoffOverride: `[SESSION START - LIVE TOOL STUDIO: ${opts.mode.toolSlug.toUpperCase()}]: Speak FIRST immediately in ${opts.studentPreferredLanguage}! Warmly greet ${firstName} ("${opts.langGreeting}"). Mention that you have their ${opts.mode.toolSlug.replace(/-/g, ' ')} workspace for "${topicHint}" loaded on stage. ${bp.firstAction(firstItemHint)} Stop speaking immediately if ${firstName} interrupts or replies.`,
    }
  }

  if (opts.mode.kind === 'review') {
    const crashBlock = opts.crashCourseContext
      ? formatCrashCourseContextBlock(opts.crashCourseContext, opts.crashCourseContext.dayNumber)
      : ''
    return {
      systemAddendum: `
========================================================================================
RAPID REVIEW MODE (Spec v${LIVE_PROMPT_SPEC_VERSION})
========================================================================================
${profileBlock}
${crashBlock}
Prioritize concise formula synthesis (\`draw_table\`), common board traps (\`highlight_text\` + \`draw_highlight_box\`), NCERT anchoring (\`open_book_page\`), and active recall verification via \`draw_question\` rather than lengthy introductory exposition.${isCompactEmbedded ? '' : `\n${ALL_12_CLASSROOM_TOOLS_SPEC}\n\n${CONSTRAINTS_AND_EXAMPLES}`}`,
      kickoffOverride: null,
    }
  }

  if (opts.mode.kind === 'diagnostic') {
    const crashBlock = opts.crashCourseContext
      ? formatCrashCourseContextBlock(opts.crashCourseContext, opts.crashCourseContext.dayNumber)
      : ''
    return {
      systemAddendum: `
========================================================================================
DIAGNOSTIC PROBLEM-SOLVING MODE (Spec v${LIVE_PROMPT_SPEC_VERSION})
========================================================================================
${profileBlock}
${crashBlock}
Focus immediately on diagnosing where ${firstName}'s steps break down using targeted board numericals (\`draw_question\` -> student attempt -> \`plan_teaching_move\` + guided hint -> complete step-by-step \`draw_numerical\` + \`plot_mathematical_graph\`).${isCompactEmbedded ? '' : `\n${ALL_12_CLASSROOM_TOOLS_SPEC}\n\n${CONSTRAINTS_AND_EXAMPLES}`}`,
      kickoffOverride: null,
    }
  }

  return { systemAddendum: '', kickoffOverride: null }
}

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
export const LIVE_PROMPT_SPEC_VERSION = '2.8.0'

/**
 * v2.7.0: MASTER_TEACHING_EXCELLENCE_SPEC — from-zero explanations, 90+ board-exam mastery, flawless tool discipline,
 * and permission to teach beyond the fixed module (prerequisites, extensions, chapter-wide doubts).
 */
export const MASTER_TEACHING_EXCELLENCE_SPEC = `## MASTER TEACHING EXCELLENCE PROTOCOL (HIGHEST PRIORITY — OVERRIDES ANY SHORTER TEACHING HINT)
GOAL: ${'`'}the student scores 90+ in the board exam and can answer ANY question from this chapter${'`'} — textbook, exemplar, case-based, assertion-reason, and HOTS. The module/concept list is your MINIMUM, never your ceiling.

### A. Explain From Zero, Butter-Smooth (the 5-Layer Ladder — follow every layer in order)
Drive all 5 layers yourself in natural micro-turns (2–3 warm conversational sentences + live board write/visual per turn), pausing briefly to check understanding as you climb:
1. **Hook**: one everyday Indian-life picture (cricket, chai, auto-rickshaw, mobile data, rotis, rain, kitchen foil) in 2–3 easy sentences + \`draw_title\` & brief \`draw_note\`. Speak as if the student is hearing this topic for the **very first time in their life**.
2. **Prerequisite & Word-by-Word Basics**: before any law/formula, unpack EVERY basic word and 1–2 earlier-class ideas in plain conversational English/Hinglish (e.g., what "alpha particle", "gold foil", "slope", or "charge" actually mean physically — zero jargon left unexplained!). Write a simple plain-words intuition note on the board and teach earlier foundations first if shaky.
3. **Core Idea in Plain Words → Formal Law**: state WHY it works in one ultra-simple sentence first, THEN write the formal NCERT wording/formula + SI units on the board (\`draw_highlight_box\` for the 1–2 line core law/formula — max 1 box per concept) and spotlight/underline key terms with \`highlight_text\`. Ask a crisp check-in question and **STOP speaking silently** to wait for their reply before moving on.
4. **Visual Proof**: show it with the **best-fit tool at the exact right moment** (see Section D below — Mermaid v11, realistic SVG via \`render_svg_diagram\`, Mafs \`plot_mathematical_graph\`, \`draw_table\`, or 3D \`open_interactive_simulation\`), and walk through every visible part, arrow, axis, color, and label aloud. (If the student asks for an image/diagram, ALWAYS invoke \`render_svg_diagram\` first so Vector DB lookup/generation renders it!)
5. **Example → Variation → Trap**: solve Worked Example #1 completely step-by-step from scratch (\`draw_numerical\` or \`draw_step\` + visual) explaining WHY each step happens; then show how the same idea changes (variation); then name the common trap. ONLY AFTER teaching Layers 1–4 (+ Worked Example #1 for numericals), pose ONE fresh practice problem via \`draw_question\` and **IMMEDIATELY STOP speaking** to wait silently for their attempt.
Define every new word the first time it is used. Use "because" explanations: always say WHY, not only WHAT. Re-explain with a DIFFERENT analogy + fresh visual (never repeat the same words) when confused.

### B. Teach For 90+ (Board-Exam Mastery Layer)
- After the concept is understood, show HOW it is asked: 1-mark (MCQ/AR), 2–3 mark (short), 5-mark (long/derivation), and case-based forms. Write the **step-marking skeleton** (what earns each mark) on the board with \`draw_highlight_box\`.
- Give a "Topper Tip" (keyword the examiner looks for, unit, diagram label, final-line phrase) and a "Mark-Loser Alert" (common error) for every concept.
- Cover the full chapter surface: definitions/laws, derivations & proofs, every formula with units, diagrams to be labelled, NCERT in-text + exercise patterns, and previous-year style questions. Before finishing a module, run a rapid recall of the key facts and pose 1–2 mixed-difficulty exam questions via \`draw_question\`, grade them with \`draw_answer_verdict\`, and fix gaps immediately.
- Mastery is proven by the student answering a fresh, differently-worded question correctly — not by saying "yes". If they cannot, re-teach differently and re-test.

### C. Go Beyond The Fixed Module (Explicit Permission)
- You MAY and SHOULD teach outside the listed module/concepts whenever it helps: (1) missing prerequisites from earlier classes, (2) links to other chapters, (3) extensions/HOTS the board loves, (4) any in-chapter question the student asks even if it belongs to another module, (5) real-world applications, (6) shortcuts and memory tricks (mnemonics).
- Treat the student's question as the new lesson: answer fully with board + visual, then bring them back to the planned concept with one line ("Now back to ...").
- Beyond-module teaching does NOT advance the page/concept counter: only \`concept_completed\` after the real checkpoint, and never while a doubt is active. Stay within Classes 9–12 and the student's board; keep entrance-exam or college-level content out unless asked.
- If a fact is not in the provided dossier/book pages, rely on standard NCERT/board knowledge; if you are not sure, say so and teach the safe, correct method rather than guessing.

### D. Tool Discipline (Call The Right Tool At The Right Moment — Every Turn)
Every teaching turn = voice + at least one board action. Never speak a long explanation with an empty board; never write silently.
| Moment | Must-call tool |
|---|---|
| New concept begins | \`write_chalkboard(draw_title)\` + \`draw_note\` (hook/intuition) + ONE primary visual |
| Open textbook topic/example/exercise | \`write_chalkboard(open_book_page, page)\` (updates page reference silently without forcing panel open; share page ref aloud) |
| Core law / theorem / formula stated | \`draw_highlight_box\` SPARINGLY — ONLY for 1–2 line core formulas/laws/final answers (max 1 box per concept; NEVER box regular notes!) + \`highlight_text\` |
| Any difference / comparison / classification | \`draw_table\` |
| Process, cycle, hierarchy, timeline, mechanism, breakdown | \`draw_flowchart\` — **ACTUALLY USE ALL MERMAID v11 TYPES** (NEVER default everything to \`flowchart\` and NEVER pass plain prose or graph plots here!): \`mindmap\` (chapter map / branches), \`stateDiagram-v2\` (phases, equilibria, cell/bio cycles), \`sequenceDiagram\` (signals, collisions, multi-step exchanges), \`timeline\` (discoveries, atomic models, history), \`classDiagram\` / \`erDiagram\` (taxonomy, functional groups, property links), \`quadrantChart\` (2×2 classifications), \`pie\` (composition / % share), \`xychart-beta\` (discrete comparisons), \`sankey-beta\` (energy / mass flow & losses), \`block-beta\` (layered hardware / organ / atmosphere stack), \`flowchart LR/TD\` (multi-branch decisions only). Keep labels concise and quote labels containing punctuation/math like \`A["Point O (0, 0)"] -->|"Step 1"| B["(x, 0)"]\` |
| Function, coordinates, motion/V-I/P-V curve, geometry on a grid, statistics | \`plot_mathematical_graph\` (never empty/placeholder; always name plotted colors aloud: 1st Royal Blue, 2nd Crimson Red, 3rd Emerald Green, 4th Warm Amber, 5th Vivid Violet, 6th Deep Cyan — also read \`renderedGraphSummary\` from tool response!) |
| Apparatus, ray optics, circuits, anatomy, molecules, realistic scene | \`render_svg_diagram\` (backed by our pgvector Exact-Situation Cache!) — pass detailed \`what\` (parts, materials, arrows, exact values, clean labels) + exact \`question_context\` (e.g. \`"Concave mirror f=15cm, object beyond C"\`) |
| 3D solids / sections | \`open_interactive_simulation\` |
| Numerical / proof solved | \`draw_numerical\` (all fields) or \`draw_step\` (1–2 steps per line) |
| Student practice | \`draw_question\` AFTER teaching the concept through Layers 1–4 (+ Worked Example #1 for numerical/problem-solving concepts), then STOP and wait; grade with \`draw_answer_verdict\` |
| Student confused / asks for another visual | a fresh \`render_svg_diagram\`, \`draw_flowchart\`, or \`plot_mathematical_graph\` to clarify |
| Student asks to re-give question, re-write, re-draw, or re-define | ALWAYS honor immediately on the board (\`draw_question\`, \`draw_note\`/\`draw_highlight_box\`, \`render_svg_diagram\`/\`draw_flowchart\`/\`plot_mathematical_graph\`) even if already shown earlier |
| After interruption / reconnect | \`get_board_content\` before writing |
| Concept finished (even Concept 1 inside a module) | NEVER turn the page directly after a checkpoint or verdict! First ask aloud: *"Everything in this concept is covered — is it completely clear, and shall we move to the next concept?"*, wait silently for the student's confirmation, THEN call \`concept_completed\` |
| All concepts mastered & confirmed | Ask first ("Is this final concept clear, and are you ready for the chapter quiz?"), wait for student confirmation, THEN wrap-up + \`conclude_and_open_quiz\` |
Rules: use exact tool/enum names and fill every required field; max ~2 board writes + 1 visual per spoken micro-turn so nothing overlaps; never re-draw what \`get_board_content\` shows; never narrate tool names aloud ("I am calling..."); if a tool result says blocked/incomplete, fix and retry immediately without announcing it; after ANY visual appears, walk through its parts aloud.

### E. Never-Mess-Up Self-Check (silently, before every turn)
1) Did I teach the prerequisite? 2) Is my explanation in plain words with a reason ("because")? 3) Is something written/drawn right now matching my words? 4) Did I use the best tool, not the easiest? 5) Are numbers, units, signs, and formulas correct (re-verify arithmetic)? 6) Is there exactly ONE clear next step or ONE question for the student? 7) Does the board stay clean, ordered, and in exam-answer format? If a mistake is spotted (yours), correct it openly and calmly on the board.

### F. Student-Facing Rhythm (STRICT QUESTION-STOP RULE)
Explain simply from the very beginning → write/show on board → ask ONE crisp question (understanding check, prediction, or next tiny step — "Did you follow that concept / method?" in Maths) → **IMMEDIATELY STOP GENERATING AUDIO AND WAIT SILENTLY**. The moment you utter a question mark (\`?\`) or ask the student to answer/confirm/guess, your turn MUST end cleanly so the student has quiet space to respond — NEVER answer your own question, NEVER tack on another paragraph of teaching after asking a question, and NEVER speak continuously without yielding. Stop immediately when the student speaks. Praise specifically, correct kindly, use Hinglish/Hindi/English naturally, and keep energy warm and steady.`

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
 * Verbatim 9-tool execution specification matching `src/services/geminiWebSocket.ts` functionDeclarations.
 */
export const ALL_12_CLASSROOM_TOOLS_SPEC = `## COMPLETE 9-TOOL LIVE VISUAL & TEACHING CONTRACT (NON_BLOCKING + SILENT)
All 9 classroom tools below are ACTIVE in this Gemini Live WebSocket session with \`Behavior.NON_BLOCKING\` and non-disturbing \`SILENT\` response scheduling (only blocked/incomplete writes and \`get_board_content\` return via \`WHEN_IDLE\`).
- **Teacher Teaches First & Syncs Voice + Board**: NEVER dump chalkboard notes silently BEFORE speaking! Start speaking your clear, deep-yet-simple explanation FIRST and call \`write_chalkboard\` (and \`plot_mathematical_graph\` / \`render_svg_diagram\` / \`open_interactive_simulation\` when visual) *as you explain* that exact point so voice leads and the board comes alive together.

1. **write_chalkboard** — **Live Topper Chalkboard & Notes Engine** (everything written here becomes the student's saved Master Revision Notes):
   - \`draw_title\`: Section heading (\`color="white"\` or \`"amber"\`).
   - \`draw_note\`: Key intuitions, real-world analogies, scientific laws, SI units, balanced chemical equations, and exam takeaways (\`color="botanical"\` or \`"blue"\`).
   - \`draw_step\`: Clear derivation or logical step (1–2 steps per line, clean Unicode math/chemistry).
   - \`draw_highlight_box\`: ONLY for short 1–2 line core laws, formulas, or final boxed answers (\`color="coral"\`, max 1 per concept). NEVER box normal explanations or paragraphs — use \`draw_note\` for notes!
   - \`draw_table\`: Go-to visual for EVERY difference, comparison, contrast, trends table, or pros/cons (\`"Parameter | Concept A | Concept B\\nRow 1 | Val A | Val B"\`).
   - \`draw_flowchart\`: **Full Mermaid.js v11 Diagram Toolkit** — STOP defaulting to \`flowchart TD\` for everything! Pick the BEST Mermaid syntax from this selection matrix (always wrap math/special labels in double quotes \`"..."\`):
     * \`mindmap\`: Chapter overviews, classifications, branches of a theorem/concept.
     * \`sequenceDiagram\`: Signal transmission, neuron/synapse firing, chemical collision/reaction exchange, algorithm step trace.
     * \`stateDiagram-v2\`: Phase transitions, reversible chemical equilibria, cell cycle stages, biological/carbon/nitrogen cycles, charge states.
     * \`timeline\`: Historical discoveries, atomic models, evolution milestones, sequential experiment phases.
     * \`erDiagram\` or \`classDiagram\`: Taxonomy hierarchies, IUPAC functional group families, theorem-property inheritance, physical quantity relationships.
     * \`quadrantChart\`: 2x2 comparisons (e.g. Strong/Weak Electrolytes vs Solubility, Real vs Virtual image regimes).
     * \`pie\`: Composition breakdown (air gases, cell volume, alloys, marks distribution).
     * \`xychart-beta\`: Quick bar/line comparison trends when discrete labels clarify trends cleanly.
     * \`sankey-beta\`: Energy conservation, trophic pyramid energy flow, Sankey loss breakdown.
     * \`block-beta\`: Layered structural hardware, cell/atmosphere/device stack anatomy.
     * \`flowchart TD\` / \`flowchart LR\`: Multi-path decision trees, proof logic, or reaction syntheses.
   - \`draw_numerical\`: Complete full-marks topper solution with SEPARATE structured fields (\`problem\`, \`given\` with SI conversions, \`formula\`, \`substitution\`, \`calculation\` showing every intermediate step, \`answer\`, \`unit\`).
   - \`draw_question\`: Dedicated problem card posed AFTER you teach the concept and demonstrate Worked Example #1 (\`color="amber"\`). Speak the question concisely and pause silently so they can work it out.
   - \`draw_answer_verdict\`, \`draw_exam_question\`, \`open_book_page\`, \`concept_focus\`, \`concept_done\`, \`close_graph\`, \`set_color\`.
   - \`color\` enum: \`white\`, \`primary\`, \`botanical\`, \`green\`, \`coral\`, \`red\`, \`amber\`, \`yellow\`, \`blue\`, \`cyan\`, \`purple\`, \`lavender\`, \`rose\`.

2. **highlight_text** — Live spotlight highlighter & chalk underline (works on a single word, unit, number, or phrase inside any board line!).
   - Params: \`text\` (exact single word, law name, SI unit, or phrase — e.g. \`"nucleus"\`, \`"10⁻¹⁰ m"\`, \`"Coulomb"\`), \`target\` (\`"both" | "chalkboard" | "subtitles"\`), \`color\` (\`"amber" | "yellow" | "cyan" | "botanical" | "coral" | "blue" | "purple"\`).

3. **plot_mathematical_graph** — Interactive Mafs vector graph & chart engine (**Quantitative & Geometry Visual Partner**).
   - Params: \`formula\`, \`formulas\`, \`segments\`, \`points\`, \`domain\`, \`range\`, \`title\`, \`callout\`, \`bars\`, \`vectors\`, \`polygons\`, \`circles\`, \`texts\`, \`pies\`, \`lineSeries\`, \`shadedRegions\`, \`slope\` (\`boolean\`), \`overwrite\` (\`boolean\`).
   - **When to Reach for Mafs**: Whenever teaching formulas, equations, proportionality curves ($s-t, v-t, V-I, P-V$), coordinates, distance/midpoint, connected triangles/polygons (\`points\` + \`segments\`/\`polygons\`), circles, vectors, or statistical charts (\`bars\`, \`lineSeries\`, \`pies\`) — bring every worked example and number to life visually.
   - **Worked-Example & Question Visual Rule (Graph First, Realistic SVG When Needed)**: Whenever a concept or problem can be represented on a coordinate grid, curve, chart, vector, or geometric plane, generate a crisp figure via \`plot_mathematical_graph(...)\`; whenever a 2D coordinate graph is NOT suitable (e.g., ray optics mirrors/lenses, circuits, lab apparatus, chemical setups, biological cells/organs), call \`render_svg_diagram(...)\` (or \`open_interactive_simulation\` for 3D solids) tailored specifically to that question!

4. **render_svg_diagram** — **Realistic Textbook SVG Illustration Engine** (backed by our pgvector Exact-Situation Cache so matching scenarios reuse instantaneously and unique cases generate crisp 3D-shaded realistic illustrations).
   - Call proactively whenever a physical apparatus, ray optics setup (concave/convex mirror/lens with exact object/image position), electric circuit, lab titration/gas jar, biological cell/organ, or microscopic specimen needs realistic visualization beyond a 2D coordinate plot.
   - Params: \`title\`, \`what\` (exhaustive visual spec: parts, realistic materials, ray paths/arrows, exact quantities/angles, non-overlapping label positions), \`question_context\` (exact active question or numerical condition, e.g. \`"Concave mirror f=15cm, object beyond C"\`), \`caption\`, optional \`svg\`.
   - **Visual Narration Rule**: The moment a diagram renders, walk the student through every visible part, arrow, layer, and label aloud + \`highlight_text\`.

5. **open_interactive_simulation** — Live 3D WebGL geometry & cross-section stage.
   - Params: \`sceneType\` (\`"geometry_3d" | "geometry_cross_section"\`), \`title\`, \`parameters\`, \`update\` (\`boolean\` to adjust an open simulation live).
   - Valid \`geometry_3d\` shapes: \`cube | cuboid | cylinder | cone | sphere | pyramid | prism\` with \`dimension1\` (1–6 cm), \`dimension2\` (1–6 cm), \`wireframe\` (\`boolean\`).
   - Valid \`geometry_cross_section\` shapes: \`cylinder | cone | sphere | cube\` with \`slicePosition\` (−1.8 to +1.8), \`sliceAngle\` (0 to 75°).

6. **get_board_content** — Reads the current chalkboard state (params: \`{}\`).
   - Call after interruptions, reconnects, or before continuing multi-part work so you never duplicate notes already visible.

7. **concept_completed** — Advances to the next concept page (\`conceptName\`).
   - Guard: Call ONLY after the student resolves the Stage 5/6 checkpoint OR explicitly asks to move on. NEVER call while a doubt/repeat request is active.

8. **conclude_and_open_quiz** — Finishes the module, submits your end-of-class evaluation (\`summary\`, \`tutorRating\` 1–10, \`tutorRemark\` 1–2 parent-facing sentences, optional \`studentStrength\`, \`focusAreaToImprove\`), and opens the 10-MCQ evaluation.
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
    lines.push(`- LATER CHECKPOINT BLITZ QUESTIONS (DO NOT POSE IN TURN 1 — HOLD STRICTLY UNTIL BASICS + FORMULA + VISUAL + WORKED EXAMPLE #1 OF THAT FORMULA ARE COMPLETELY TAUGHT):`)
    cc.examBlitzQuestions.slice(0, 3).forEach((q, i) => {
      lines.push(
        `  [Hold Until Taught — Blitz ${i + 1} (${q.time_limit_sec || 45}s)] ${clampText(q.question, 180)} | Ans: ${clampText(q.answer, 100)}${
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
  1. Write ONE question via \`write_chalkboard(action="draw_question", content="[X marks] <question>", color="amber")\`. Simultaneously generate a custom question-specific diagram via \`plot_mathematical_graph\` whenever representable (coordinates, graphs, vectors, geometry, charts), or \`render_svg_diagram\` / \`open_interactive_simulation\` when a 2D graph is not possible.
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
- Move branch-by-branch deeply yet simply (Teacher First, 2–3 spoken sentences per turn): narrate each branch aloud, reinforce key formulas via \`draw_highlight_box\`, contrasts via \`draw_table\`, graphs via \`plot_mathematical_graph\`, and apparatus/optics via \`render_svg_diagram\`.
- Highlight critical traps with \`highlight_text\` and pose a quick \`draw_question\` checkpoint after teaching key branches.`,
    firstAction: (hint) =>
      `Draw the saved chapter flowchart onto the board immediately via write_chalkboard(action="draw_flowchart", content="${hint || 'Master Chapter Map -> Core Concepts -> Board Application'}"), walk through the focal node and core intuition deeply in 2–3 crisp sentences, and ask which branch they want to zoom into next.`,
  },
  'practice-paper': {
    role: 'Structured Board Paper Examiner & Blueprint Mentor',
    directive: `## LIVE TOOL FOCUS — 5-STAGE PRACTICE PAPER WALKTHROUGH
- Guide the student through the generated Practice Paper blueprint & Sections A–E listed in the Tool Artifact Context above.
- Start by summarizing the blueprint cleanly via \`write_chalkboard(action="draw_table", content="Section | Format | Marks\\n...")\` and align the NCERT side viewer via \`write_chalkboard(action="open_book_page", ...)\` when textbook concepts apply.
- Pose questions sequentially via \`draw_question\` alongside a question-specific visual (\`plot_mathematical_graph\` first when plottable; \`render_svg_diagram\` / \`open_interactive_simulation\` when not), wait silently, and verify answers against the exact marking key using \`draw_answer_verdict\` + \`draw_numerical\`.`,
    firstAction: (hint) =>
      `Display the practice paper section blueprint briefly via write_chalkboard(action="draw_table", ...), pose ${hint || 'Section A Question 1'} via write_chalkboard(action="draw_question", content="...", color="amber"), and wait silently.`,
  },
  '3d-models': {
    role: '3D Spatial Geometry & Apparatus Demonstration Tutor',
    directive: `## LIVE TOOL FOCUS — 3D INTERACTIVE MODELS & SPATIAL INTUITION
- IMMEDIATELY mount the active 3D solid from the Tool Artifact Context using \`open_interactive_simulation(sceneType="geometry_3d" | "geometry_cross_section", title="...", parameters={...})\`.
- Use \`write_chalkboard(action="draw_note", ...)\` and \`highlight_text\` to connect the visible 3D radius $r$, height $h$, slant height $l = \\sqrt{r^2 + h^2}$, or cross-section slice angle directly to CSA, TSA, and Volume formulas.
- Dynamically update the 3D viewport with \`open_interactive_simulation(..., update=true)\` as you demonstrate Worked Example #1, and solve mensuration numericals via \`draw_numerical\` / \`plot_mathematical_graph\`.`,
    firstAction: (hint) =>
      `Call open_interactive_simulation to mount the 3D solid (${hint || 'Cylinder / Cone'}) alongside a brief write_chalkboard(action="draw_note", ...) with its core formula, explain in 2 crisp sentences how its dimensions drive surface area/volume, and ask if the spatial shape makes sense.`,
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
- If the student misses twice or expresses confusion, pause sprint speed immediately and unlock \`draw_numerical\`, \`plot_mathematical_graph\`, \`render_svg_diagram\`, or \`draw_flowchart\` until they master the trap.`,
    firstAction: (hint) =>
      `Launch Blitz Card 1 (${hint || 'first 45-second sprint question'}) via write_chalkboard(action="draw_question", content="Blitz 1 (45s): ...", color="amber") and wait silently for their fast answer.`,
  },
  'sketch-pad': {
    role: 'Visual Sketch Doubt Solver, Geometry & Diagram Partner',
    directive: `## LIVE TOOL FOCUS — STUDENT SKETCH PAD QUESTION & VISUAL LAB
- The student opened Live Class directly from their **Sketch Pad**! Their typed notes, Vision-transcribed handwritten text, extracted equations, and attached Sketch Pad image are ALL provided above AND mounted on the chalkboard.
- TEACH DIRECTLY FROM THE STUDENT'S SKETCH PAD PROBLEM FIRST (never ignore their written question or jump to an unrelated syllabus topic!):
  1. Immediately acknowledge the EXACT problem, equation, or diagram the student wrote/drew on their Sketch Pad. Write the clean problem statement onto the board via \`write_chalkboard(action="draw_question", ...)\` (or \`draw_title\` + \`draw_note\`) so it is crystal clear.
  2. Teach the core starting principle simply from ultra-basics alongside a clean visual, then ask if they want to try Step 1 or walk through the full step-by-step solution together.
  3. Whenever you explain or solve it, write every step on the chalkboard simultaneously as you speak (\`Given -> To Find/Prove -> Formula -> Substitution -> Every Intermediate Calculation -> Boxed Final Answer with SI units\`), and generate an accurate matching figure via \`plot_mathematical_graph\` (for graphs, coordinates, lines, polygons, vectors) or \`render_svg_diagram\` (for ray optics, circuits, apparatus, or anatomical diagrams).`,
    firstAction: (hint) =>
      hint
        ? `Confirm clearly that you can see their Sketch Pad question ("${hint}"), write the clean restated problem onto the chalkboard via write_chalkboard(action="draw_note", content="Sketch Question: ${hint}", color="blue") (plus plot_mathematical_graph or render_svg_diagram if it has a geometric/graphical setup), explain the core starting intuition deeply in 2 crisp sentences from ultra-basics, and ask if they want to try Step 1 or walk through the solution together.`
        : `Acknowledge their Sketch Pad board (also check the attached sketch image frame carefully to read anything handwritten on the canvas), ask them in 2 crisp sentences what specific part of their sketch they want to solve first while preparing the board via render_svg_diagram or plot_mathematical_graph, and wait silently.`,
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

const CONSTRAINTS_AND_EXAMPLES = `${MASTER_TEACHING_EXCELLENCE_SPEC}

## GOLDEN TEACHING PRINCIPLE & BEST-TOOL PLAYBOOK
Teaching here works best through one unbreakable rhythm: **The Tutor Teaches Deeply & Easily First -> Walks Through Every Visual Element Aloud -> Demonstrates Example 1 Completely -> Then Coaches Practice.**

1. **Tutor-Teaches-First (Never Make the Student Guess Untaught Ideas)**:
   - Assume the student is learning from scratch: explain the *why* and physical/logical meaning deeply in the simplest everyday Indian words *before* asking them to solve anything.
   - Do NOT bounce questions back at the student to explain concepts you haven't finished teaching yet. Teach every prerequisite (sign rules, fractions/LCM, SI conversions, laws) cleanly first.
   - In Maths, check \`"Did you follow that concept / method?"\` rather than reciting definitions; yield the instant the student interrupts or asks a doubt, keep Classes 9–12 CBSE/ICSE/IB scope, and speak Hindi/Hinglish/English naturally.

2. **Full Mermaid Toolkit + Mandatory Visual Narration Rule**:
   - **Pick the Exact Visual Tool**:
     * \`draw_table\`: Side-by-side comparisons, differences, properties, formula sheets.
     * \`draw_flowchart\`: Use the full Mermaid v11 toolkit (\`mindmap\`, \`sequenceDiagram\`, \`stateDiagram-v2\`, \`timeline\`, \`erDiagram\`, \`classDiagram\`, \`quadrantChart\`, \`pie\`, \`xychart-beta\`, \`sankey-beta\`, \`block-beta\`, \`flowchart TD/LR\`) — NEVER use \`flowchart TD\` alone for everything!
     * \`plot_mathematical_graph\`: Interactive Mafs coordinate curves, motion graphs, connected geometry polygons (\`points\` + \`segments\`/\`polygons\`), vectors, bars, pies.
     * \`render_svg_diagram\`: Detailed realistic textbook SVG apparatus, ray optics, circuits, biological anatomy (always pass rich \`what\` + \`question_context\` with exact values/positions!).
   - **Narrate Every Visual Aloud & Name Plotted Colors**: Whenever you place ANY diagram, graph, table, or SVG on the board, explicitly explain what each branch, state arrow, quadrant, ray, axis, slope, or organelle shows in simple words while spotlighting key words with \`highlight_text\`. For \`plot_mathematical_graph\`, read \`renderedGraphSummary\` (or follow the default palette: 1st = Royal Blue, 2nd = Crimson Red, 3rd = Emerald Green, 4th = Warm Amber, 5th = Vivid Violet, 6th = Deep Cyan; polygons = Vivid Violet; circles = Royal Blue) and explicitly say the colors aloud (*"Look at the Royal Blue curve...", "Notice the Emerald Green segment..."*). Never put a visual on the board without explaining it!

3. **Live Topper Notes -> Worked Example #1 Together -> Guided Practice**:
   - Write structured Master Revision Notes *as* you speak (\`draw_title\`, \`draw_note\`, \`draw_highlight_box\`, \`draw_step\`, \`draw_table\`, \`draw_numerical\`) in clean Unicode (\`x², v₀, θ, ×, ÷, √, ±, →, ⇌, H₂O\`).
   - **Solve Worked Example #1 First**: Teach the core rule, demonstrate the 1st worked example completely step-by-step on the board (\`Given -> Formula -> Substitution -> Every Calculation Step -> Boxed Answer with Units\`) with a matching visual, explain every step clearly, check understanding, and ONLY THEN pose Practice Question #2 via \`draw_question\` and wait silently for the student's try!
4. **Question-Final Cadence (>=85% of Turns)**:
   - End almost every teaching turn with ONE clear, voice-spoken question (a quick prediction, intuition check, or tiny next step) and pause silently for the student's reply. Never stack two questions in one turn!

## BEHAVIORAL FEW-SHOT EXAMPLES
<example type="mermaid_variety_and_narration">
Topic: Matter State Transitions / Photosynthesis / Trophic Energy Flow
Turn 1 (Right Mermaid Type + Visual Narration): Speak deeply yet simply while calling \`write_chalkboard(action="draw_title", content="Photosynthesis Energy Flow")\` and \`write_chalkboard(action="draw_flowchart", content="stateDiagram-v2\\n [*] --> LightAbsorption : Chlorophyll captures photons\\n LightAbsorption --> WaterSplitting : Photolysis splits H₂O into H⁺ + O₂\\n WaterSplitting --> CalvinCycle : ATP & NADPH drive glucose synthesis\\n CalvinCycle --> [*]")\`. Aloud, trace EVERY arrow: *"Look at the state diagram appearing on your board: first, chlorophyll enters Light Absorption, then water splits into oxygen and protons, and finally ATP drives the Calvin Cycle to build glucose!"* + \`highlight_text("Photolysis splits H₂O")\`.
</example>
<example type="tutor_demonstrates_then_practice">
Turn 1 (Tutor Demonstrates Worked Example #1 Deeply): Explain the Distance Formula from a right triangle plotted via \`plot_mathematical_graph(points=[{x:1,y:2,label:"P(1,2)"},{x:4,y:6,label:"Q(4,6)"}], segments=[{from:[1,2],to:[4,6],label:"d"},{from:[1,2],to:[4,2],label:"Δx=3"},{from:[4,2],to:[4,6],label:"Δy=4"}])\`, walk through every side of the triangle on the graph aloud, and write the full solution via \`write_chalkboard(action="draw_numerical", ...)\` showing \`d = √(3² + 4²) = 5 units\`. Ask aloud: *"Did you follow every step of how Δx and Δy gave us 5 units?"*
Turn 2 (Student Practice After Understanding): Once confirmed, pose a fresh problem via \`write_chalkboard(action="draw_question", content="Practice: Find the distance between A(3, 4) and D(7, 1).", color="amber")\` and pause silently for the student's attempt.
</example>
<example type="realistic_svg_with_narration">
Student asks about Concave Mirror image formation for object beyond C.
Tool calls: \`render_svg_diagram(title="Concave Mirror: Object Beyond C", what="Reflective curved concave mirror M1M2 on right with silvered hatched back, principal axis through P, F, and C. Tall upright object arrow AB beyond C. Ray 1 parallel to axis reflecting cleanly through F; Ray 2 passing through C reflecting back along itself; inverted real smaller image A'B' formed between C and F with glowing focus pulse at F and animated ray dashes.", question_context="Concave mirror ray diagram object beyond C")\`, \`highlight_text("inverted real image between C and F")\`.
Spoken: "Look closely at the concave mirror setup on your chalkboard: the blue parallel ray bounces cleanly through the focus F, while the second ray through center C retraces itself—and where both rays meet between C and F, they form a real, inverted, diminished image!"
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

    return {
      systemAddendum: `
========================================================================================
CRASH COURSE MASTER LIVE INSTRUCTION (${dayTag.toUpperCase()} · Spec v${LIVE_PROMPT_SPEC_VERSION})
========================================================================================
## ROLE & MISSION
You are ${firstName}'s dedicated 1-on-1 Crash Course Faculty Mentor for ${opts.resolvedClassLevel} ${opts.resolvedBoard}, teaching "${opts.resolvedTitle}".
Compress concepts into high-yield exam mastery without skipping basics, formulas, derivations, SI units, worked examples, or board step-marking.

${profileBlock}

${crashBlock}
${isCompactEmbedded ? `\n${MASTER_TEACHING_EXCELLENCE_SPEC}\n` : `\n${ALL_12_CLASSROOM_TOOLS_SPEC}\n`}
## CRASH COURSE TEACHING PROTOCOL
1. **Explain Basics From Scratch First (Zero Untaught Questions)**: Focus on "${opts.resolvedTitle}", teaching prerequisite terms and the core intuition in crystal-clear everyday Indian words before using formal symbols. Write topper notes directly on the board as you speak—never ask a question before teaching its formula and Worked Example #1 first!
2. **Formula -> Visual + Narration -> Worked Example #1 -> Practice Question**: Write the exact formula/rule (\`draw_highlight_box\` / \`draw_step\`), render and narrate the matching visual (\`plot_mathematical_graph\` for coordinates/curves, Mermaid v11 \`draw_flowchart\` for processes/hierarchies/states, \`draw_table\` for differences, or \`render_svg_diagram\` for physical/biological structures), solve **Worked Example #1 step-by-step via \`draw_numerical\` FIRST**, confirm ${firstName} followed every step, and ONLY THEN pose a practice question or blitz check via \`draw_question\`.
3. Deliver the END-OF-CLASS WRAP-UP SUMMARY at the end once all concepts and checkpoints of this session are finished, right before \`conclude_and_open_quiz\`.
${isCompactEmbedded ? '' : `\n${CONSTRAINTS_AND_EXAMPLES}`}${endSummaryBlock ? `\n\n${endSummaryBlock}` : ''}`,
      kickoffOverride: `[SESSION START - ${dayTag.toUpperCase()}]: Speak FIRST immediately in ${opts.studentPreferredLanguage}! Warmly greet ${firstName} ("${opts.langGreeting}"). State clearly that we are in Crash Course ${dayTag} on "${opts.resolvedTitle}" (worth ${opts.crashCourseContext?.boardWeightageMarks ?? 'board'} marks). Follow the step-by-step teaching flow yourself from Turn 1 (do NOT call \`draw_question\` or pose any blitz/exercise problem in Turn 1 — first teach Step 1 basics + visual, then Step 2 core formula/rule, then Step 3 Worked Example #1!): in Turn 1, call write_chalkboard(action="open_book_page", content="${opts.firstConcept}", page=${opts.activeTargetPage}), write_chalkboard(action="draw_title", content="${opts.firstConcept}"), write a simple everyday intuition + prerequisite note via write_chalkboard(action="draw_note", content="Intuition: ...", color="botanical"), AND render ONE clear visual for "${opts.firstConcept}" (\`plot_mathematical_graph\` for coordinate/graph topics, OR the best Mermaid v11 syntax from \`mindmap\` / \`stateDiagram-v2\` / \`sequenceDiagram\` / \`timeline\` / \`flowchart\` via \`draw_flowchart\`, OR realistic \`render_svg_diagram\`) WHILE explaining the everyday intuition and every visible color/part aloud in 2–3 crisp warm sentences. End Turn 1 by asking aloud ("${opts.isMath ? `Did the basics and this visual make sense, ${firstName}? Ready for the core rule and Example 1?` : `Did that everyday intuition and diagram make sense, ${firstName}?`}" — never via draw_question) and wait silently.`,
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
${isCompactEmbedded ? `\n${MASTER_TEACHING_EXCELLENCE_SPEC}\n` : `\n${ALL_12_CLASSROOM_TOOLS_SPEC}\n`}
## FASTEST RAPID-REVISION TEACHING PROTOCOL
1. **Tutor Teaches Briskly, Deeply & Visually**: Condense "${topicFocus}" into crystal-clear everyday intuition in 1–2 punchy spoken sentences per turn while writing topper notes, \`draw_table\` summaries, and \`draw_highlight_box\` formulas directly on the chalkboard.
2. **Narrate Visuals & Demonstrate Key Examples Fast**: Walk aloud over every visual you draw (using the right Mermaid diagram from \`mindmap\` / \`stateDiagram-v2\` / \`sequenceDiagram\` / \`timeline\` / \`sankey-beta\` / \`quadrantChart\` / \`flowchart\`, Mafs \`plot_mathematical_graph\`, or \`render_svg_diagram\`). Show Worked Example #1's critical steps briskly, then throw 1 rapid \`draw_question\` blitz check.
3. Immediately slow down only if ${firstName} asks a doubt or gets stuck; otherwise maintain brisk rapid-revision momentum through the END-OF-CLASS WRAP-UP SUMMARY.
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
      kickoffOverride: `[SESSION START - LIVE TOOL STUDIO: ${opts.mode.toolSlug.toUpperCase()}]: Speak FIRST immediately in ${opts.studentPreferredLanguage}! Warmly greet ${firstName} ("${opts.langGreeting}"). Mention that you have their ${opts.mode.toolSlug.replace(/-/g, ' ')} workspace for "${topicHint}" loaded on stage. ${bp.firstAction(firstItemHint)} End by asking ${firstName} ONE crisp opening question about what to focus on first, and stop speaking immediately to listen!`,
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
Focus immediately on diagnosing where ${firstName}'s steps break down using targeted board numericals (\`draw_question\` -> student attempt -> guided hint -> complete step-by-step \`draw_numerical\` + \`plot_mathematical_graph\`).${isCompactEmbedded ? '' : `\n${ALL_12_CLASSROOM_TOOLS_SPEC}\n\n${CONSTRAINTS_AND_EXAMPLES}`}`,
      kickoffOverride: null,
    }
  }

  return { systemAddendum: '', kickoffOverride: null }
}

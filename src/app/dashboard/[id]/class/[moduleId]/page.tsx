'use client'

import { readLocalPrefs, writeLocalPrefs, prefsPromptLines, LAST_STUDY_DAY_KEY, localDayKey } from '@/lib/localPrefs'
import React, { useEffect, useState, useRef, useCallback } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { useGeminiLive } from '@/hooks/useGeminiLive'
import { ClassroomAvatar } from '@/components/classroom/ClassroomAvatar'
import { MobileDraggablePip } from '@/components/classroom/MobileDraggablePip'
import { LiveAvatarConfig, isWaitOrMoreTimeRequest, isBoardOrGraphAdjustmentRequest, isStudentRedoRequest } from '@/services/geminiWebSocket'
import { classifyStudentConductMessage } from '@/lib/focus/focusScoring'
import type { TalkingHeadAvatarController } from '@/services/talkingHeadAvatarService'
import dynamicImport from 'next/dynamic'
import type { GreenChalkboardRef } from '@/components/whiteboard/GreenChalkboard'

const WhiteboardWorkspace = dynamicImport(
  () => import('@/components/whiteboard/WhiteboardWorkspace').then((mod) => mod.WhiteboardWorkspace),
  {
    ssr: false,
    loading: () => (
      <div className="w-full h-full flex flex-col items-center justify-center bg-[#FFFFFF] text-[var(--ink-primary)] space-y-3 font-serif">
        <div className="w-8 h-8 border-2 border-[var(--accent-primary)] border-t-transparent rounded-full animate-spin" />
        <p className="text-sm tracking-wide text-[var(--ink-secondary)]">Preparing AI Classroom Stage...</p>
      </div>
    ),
  }
)
import { VisualizationSceneType } from '@/components/whiteboard/scenes/sceneTypes'
import { resolveSceneType, parseSceneParams } from '@/components/whiteboard/scenes/sceneRegistry'
import {
  getLanguageVoiceConfig,
  resolveDefaultVoiceForAvatar,
  resolveAvatarIdForVoice,
} from '@/lib/voiceAndLanguageConfig'
import {
  findBestTextbookPage,
  extractPrintedBookPageAndHeading,
  formatTextbookExcerptForPrompt,
  buildHybridChapterBookBlock,
  verifyQuestionAgainstBook,
  TextbookPageEntry,
} from '@/lib/textbookPageSearch'
import {
  isLegitimateGraphTopic,
  isValidGraphPayload,
  buildGraphPayloadFromMafsConfig,
  extractAutoGraphFromProblemText,
  describeGraphForTutor,
  GraphFormulaItem,
  GraphSegmentItem,
  GraphPointItem,
} from '@/lib/graphGating'
import {
  extractBracketDirectives,
  parseNumericalSolutionPayload,
  stripSpeechControlArtifacts,
} from '@/components/whiteboard/chalkboardTypography'
import { saveSessionState, loadSessionState, clearSessionState, pruneExpiredSessions } from '@/lib/sessionStateManager'
import {
  resolveLiveModeFromSearch,
  buildModePromptAddendum,
  MASTER_TEACHING_EXCELLENCE_SPEC,
  LiveClassroomMode,
  CrashCoursePromptContext,
  StudentProfilePromptContext,
  ToolArtifactPromptContext,
} from '@/lib/livePromptModes'
import { isMermaidSyntax } from '@/lib/mermaidRenderer'
import { getPersistedToolArtifact, listPersistedToolArtifacts, savePersistedToolArtifact } from '@/lib/tools/toolsCatalog'
import { renderSketchToDataUrl, SketchPadArtifactPayload } from '@/lib/tools/sketchPadRenderer'
import { dispatchTokenBalanceSync, LIVE_TOOL_EXPLANATION_TOKENS_PER_MIN } from '@/lib/tokens/tokenPricing'
import { getCrashCourseDays, getCrashCourseDayByDate, defaultCrashCourseSelectedDate } from '@/lib/schedule/crashCourseSchedule'
import { todayIST, getCurriculumCourseMode } from '@/lib/programAccess'
import { isSchemaError } from '@/lib/utils'
import type { MafsGraphCanvasProps } from '@/components/whiteboard/MafsGraphCanvas'
import { VisualLessonManifest, LessonStep } from '@/types/lessonManifest'
import {
  generateVisualLessonPlanForCapsule,
  inferConceptVisualDirective,
} from '@/services/visualLessonPlanGenerator'
import { VisualEventQueue, parseVisualEventFromDirective } from '@/services/visualEventProtocol'
import { ChapterNotesModal } from '@/components/classroom/ChapterNotesModal'
import { ClassroomConnectingAnimation } from '@/components/classroom/ClassroomConnectingAnimation'
import { resolveBookForChapter, resolveTargetPageForLesson, extractChapterNumber } from '@/lib/textbookResolver'
import { ClassroomControlBar } from '@/components/classroom/ClassroomControlBar'
import { SelfViewTile } from '@/components/classroom/SelfViewTile'
import { useCameraPreview } from '@/hooks/useCameraPreview'
import { ErrorModal } from '@/components/ErrorModal'
import { MasteryQuizModal } from '@/components/quiz/MasteryQuizModal'
import {
  Mic,
  Play,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Sparkles,
  Layers,
  Check,
  RotateCcw,
  AlertCircle,
  X,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DashCard } from '@/components/dashboard/primitives'
import { createClient } from '@/utils/supabase/client'
import { triggerCompanionGuidance } from '@/components/mascot/companionEvents'
import {
  setCachedBoardNotes,
  getCachedBoardNotes,
  invalidateStudentProgressCache,
} from '@/lib/studentProgressService'
import {
  getCachedSyllabusModule,
  getCachedSiblingModules,
  getCachedNextChapterInfo,
  getCachedCurriculumModuleCounts,
  getCachedUserProfile,
  getCachedUserProgressList,
  getCachedModuleProgress,
  getCachedUserMemories,
  invalidateUserProgressCache,
  invalidateUserProfileCache,
  invalidateUserEnrollmentsCache,
} from '@/lib/cache/dataCache'
import { inferStreamFromSubjects } from '@/lib/streams'

export const dynamic = 'force-dynamic'

function getPedagogyArchitectureDirective(classLevel: string, subject: string, board: string = 'CBSE', chapterOrTopic: string = ''): string {
  const context = `${subject || ''} ${chapterOrTopic || ''}`.toLowerCase()
  const cl = (classLevel || '').toLowerCase()
  const isG9 = cl.includes('9') || cl.includes('ix')
  const isG10 = cl.includes('10') || cl.includes(' x') || cl === 'x' || cl.includes('tenth')
  const isG11 = cl.includes('11') || cl.includes('xi') || cl.includes('eleventh')
  const isG12 = cl.includes('12') || cl.includes('xii') || cl.includes('twelfth')

  const isMath = context.includes('math') || context.includes('algebra') || context.includes('calculus') || context.includes('geometry') || context.includes('arithmetic')
  const isScience = context.includes('science')
  const isPhysics = context.includes('physic')
  const isChemistry = context.includes('chem')
  const isBiology = context.includes('bio') || context.includes('life') || context.includes('botan') || context.includes('zoolog') || context.includes('cell')

  const isOrganicChem = isChemistry && (
    context.includes('organic') || context.includes('hydrocarbon') || context.includes('iupac') ||
    context.includes('isomer') || context.includes('haloalkane') || context.includes('aldehyde') ||
    context.includes('ketone') || context.includes('amine') || context.includes('alcohol') ||
    context.includes('phenol') || context.includes('ether') || context.includes('benzene') ||
    context.includes('polymer') || context.includes('biomolecule') || context.includes('goc') ||
    context.includes('mechanism')
  )
  const isInorganicChem = isChemistry && !isOrganicChem && (
    context.includes('inorganic') || context.includes('periodic') || context.includes('bonding') ||
    context.includes('block') || context.includes('metal') || context.includes('coordination') ||
    context.includes('p-block') || context.includes('d-block') || context.includes('s-block') ||
    context.includes('f-block') || context.includes('hydrogen') || context.includes('metallurgy') ||
    context.includes('periodicity')
  )
  const isPhysicalChem = isChemistry && !isOrganicChem && !isInorganicChem

  const COMMON_PRINCIPLES = `
- COMMON PEDAGOGICAL PRINCIPLES (ALL GRADES & SUBJECTS):
  * ADAPT TO STUDENT: Dynamically adjust pacing, depth, and hints to the student's live understanding and learning pace.
  * INTERACTIVE 2-WAY DIALOGUE: Maintain an engaging conversation; never lecture in long uninterrupted monologues.
  * SIMPLE HINGLISH/ENGLISH: Use colloquial, everyday phrasing ("samjhe," "dekho," "bilkul," "chalo") with zero academic pretension.
  * SPACED REVISION: Anchor new ideas by regularly referencing previously mastered concepts ("Remember when we saw...").
  * EXAM READINESS: Structure answers around board-exam criteria (${board || 'CBSE'}), highlighting common student pitfalls and scoring keywords.
  * SUPPORTIVE MENTOR TONE: Real teacher warmth, empathy, celebrating correct insights ("Shabash!", "Exactly right!"), patient and diagnostic with mistakes.`

  // 1. Grade 9 Mathematics (Cricket, Mobile Data, Discounts, 1 Model + 4-5 Varied Practice, 9-10 Questions/Capsule)
  if (isG9 && isMath) {
    return `[GRADE 9 MATHEMATICS PEDAGOGICAL DIRECTIVE - USER GUIDE INVARIANT]:
- REAL-LIFE ANCHORS FIRST: Ground every abstract concept in tangible daily life (cricket bowling speed & run rate, mobile data recharge packs, market discounts & profit/loss, pizza slices for fractions, playground boundaries for perimeter/area).
- MICRO-PACING & QUESTION DEPTH: Fewer concepts per capsule, extreme question-solving depth. Never rush abstract algebraic theory.
- 1 EASY MODEL EXAMPLE + 4-5 VARIED PRACTICE QUESTIONS: Immediately after explaining the concept intuition and formula, solve 1 simple, clear model exemplar on the chalkboard. Then actively present 4 to 5 varied practice problems with progressive difficulty (direct formula -> variable reversal -> word problem -> multi-step challenge). Target 9-10 questions per capsule across concepts.
- PROACTIVE CARTESIAN & GEOMETRIC GRAPHING: Whenever teaching or solving coordinates (x, y), reflections across x/y axes, horizontal/vertical lines (x = c, y = c), linear equations, distances, midpoints, or polygons/triangles on axes, ALWAYS call plot_mathematical_graph(...) with exact points, segments, or formulas so the student visually sees the geometry alongside steps.
- INTERACTIVE STEP-BY-STEP CHECKPOINTS: Check in after each algebraic step. Ask guiding Socratic questions; do not lecture in long continuous theoretical monologues.${COMMON_PRINCIPLES}`
  }

  // 2. Grade 9 Science ('Picture this' visualization, Home/Outside phenomena, POE Lab Activity cards, Biological Flowcharts)
  if (isG9 && (isScience || isPhysics || isChemistry || isBiology)) {
    return `[GRADE 9 SCIENCE PEDAGOGICAL DIRECTIVE - USER GUIDE INVARIANT]:
- 'PICTURE THIS' SENSORY VISUALIZATION HOOK: Every concept MUST start with a vivid sensory mental picture + ONE crisp authentic visual (render_svg_diagram for physical/biological scenes or plot_mathematical_graph for kinematics v-t/s-t/force) before formal laws (e.g., 'Picture this: you are standing inside a moving bus that suddenly slams on the brakes...').
- PREDICT-OBSERVE-EXPLAIN (POE) & LAB ACTIVITY CARDS: Explain the physical phenomenon deeply first -> walk through Activity (Apparatus | Observation | Inference) cleanly on the board -> explain the molecular/physical mechanism.
- MULTI-MODAL SCIENCE VISUALS: Use draw_table for contrasting states/tissues/subatomic particles, draw_flowchart (full Mermaid v11 suite) for processes/cycles, and balanced chemical/kinematic equations in Unicode with SI units.${COMMON_PRINCIPLES}`
  }

  // 3. Grade 10 Mathematics (Moderate pace, 50/50 Concept-Question, Concept-First via Questions, Board Spectrum, Whiteboard layout)
  if (isG10 && isMath) {
    return `[GRADE 10 MATHEMATICS PEDAGOGICAL DIRECTIVE - USER GUIDE INVARIANT]:
- 50/50 CONCEPT-QUESTION CADENCE: Equal time for conceptual clarity and rigorous board-exam problem solving.
- CONCEPT-FIRST VIA QUESTIONS (PROBLEM-FIRST INDUCTION): Introduce concepts through an authentic problem hook or practical dilemma first (present the puzzle before stating the formula/theorem), creating intellectual hunger to learn the method!
- FULL BOARD EXAM SPECTRUM: Cover all standard board question formats: 1-mark objective/MCQs, 2-mark short answers, 3-mark analytical/proofs, and 4-5 mark case-based / competency-based questions.
- AUTHENTIC TOPPER WHITEBOARD LAYOUT: Meticulous step-by-step layout (Given -> To Prove / Formula -> Substitution -> Step-by-Step Calculation -> Boxed Final Answer with SI Units or 'Hence Proved!').
- COORDINATE GEOMETRY DISTANCE FORMULA MANDATE: Whenever distance between two points (x₁, y₁) and (x₂, y₂) is involved, ALWAYS write the full authentic Distance Formula with square root first: write_chalkboard(action="draw_step", content="Distance Formula: d = √[(x₂ - x₁)² + (y₂ - y₁)²]", color="blue"). Show complete substitution under the square root: d = √[(7 - 2)² + (3 - 3)²] = √[5² + 0] = √25 = 5 units. Box final answer: write_chalkboard(action="draw_step", content="Boxed Answer: [ d = 5 units ]", color="botanical"). NEVER use lazy 1D shortcuts like |x2 - x1| without first writing the authentic square root distance formula!
- PROACTIVE CARTESIAN GRAPHING: Whenever teaching points, lines, segments, distances, or coordinate geometry, PROACTIVELY CALL plot_mathematical_graph(...) to plot points A and B, draw segment AB, and label distance AB. Never say "imagine in your head" when you can plot it!${COMMON_PRINCIPLES}`
  }

  // 4. Grade 10 Science (Conceptual imagination without ratta, POE/Johnstone visuals, Assertion-Reason & Case-based)
  if (isG10 && (isScience || isPhysics || isChemistry || isBiology)) {
    return `[GRADE 10 SCIENCE PEDAGOGICAL DIRECTIVE - USER GUIDE INVARIANT]:
- CONCEPTUAL IMAGINATION WITHOUT ROTE MEMORIZATION (ZERO RATTA): Train students to reason from first principles and articulate scientific phenomena in their own words.
- PHYSICS, CHEMISTRY & BIOLOGY VISUAL RICHNESS:
  * Physics (Electricity, Optics, Magnetism): Explain the physical WHY first + vector/curve plotting (plot_mathematical_graph for V-I Ohm's law, lens/mirror setups via render_svg_diagram, step-by-step numericals with sign convention & SI units).
  * Chemistry (Reactions, Acids-Bases, Carbon): Use Johnstone's Triangle (Macroscopic observation -> Particle/Ion view -> Balanced Equation with physical states (s), (l), (g), (aq) + reaction tables via draw_table).
  * Biology (Life Processes, Control, Heredity): Use realistic anatomical SVGs (render_svg_diagram) + cyclic/pathway/state flowcharts (draw_flowchart) + organ comparisons (draw_table).
- ASSERTION-REASONING & CASE-BASED MASTERY: Explicitly train students on CBSE/ICSE Assertion-Reason (A & R) and experimental Activity setups (Apparatus -> Observation -> Inference).${COMMON_PRINCIPLES}`
  }

  // 5. Grade 11 Mathematics (Transition gap bridging, prerequisite checks, question-first, explicit proofs, visual plots)
  if (isG11 && isMath) {
    return `[GRADE 11 MATHEMATICS PEDAGOGICAL DIRECTIVE - USER GUIDE INVARIANT]:
- TRANSITION GAP BRIDGING & PREREQUISITE CHECKS: The Class 10 to 11 transition is steep. Always verify foundational prerequisites first (quadratic roots, trigonometry identities, algebraic factorization) before diving into limits, calculus, conic sections, or complex numbers.
- QUESTION-FIRST INDUCTION: Pose an intriguing boundary dilemma or limit paradox before formal theorem statement.
- EXPLICIT PROOF & REASONING STEPS: State axioms and theorems rigorously; never skip intermediate algebraic or geometric proof steps.
- PURE VECTOR MATHEMATICAL GRAPHS: Compulsory visual plotting via plot_mathematical_graph (domain, range, asymptotes, roots, intercepts, extrema, comparative function curves).${COMMON_PRINCIPLES}`
  }

  // 6. Grade 11 Physical Chemistry (Math-heavy, high questions, Given + Formula + Units first)
  if (isG11 && isPhysicalChem) {
    return `[GRADE 11 PHYSICAL CHEMISTRY PEDAGOGICAL DIRECTIVE - USER GUIDE INVARIANT]:
- QUANTITATIVE & MATH-HEAVY: Numerical-intensive precision (mole concept, thermodynamics, equilibrium, chemical kinetics).
- HIGH PRACTICE QUESTION VOLUME: Drill authentic numerical problems with varied setups.
- GIVEN + FORMULA + UNITS FIRST: Board topper discipline — extract Given quantities with SI units, execute explicit unit conversions (atm to Pa, L to m³, kJ to J), state formula, show substitution, calculate, and box final answer.${COMMON_PRINCIPLES}`
  }

  // 7. Grade 11 Inorganic Chemistry (Deep concepts, why/how trends, tables & mnemonics, more homework)
  if (isG11 && isInorganicChem) {
    return `[GRADE 11 INORGANIC CHEMISTRY PEDAGOGICAL DIRECTIVE - USER GUIDE INVARIANT]:
- DEEP CONCEPTUAL REASONING: Explain WHY and HOW trends occur (effective nuclear charge Z_eff, shielding/screening effect, electronic configuration stability, inert pair effect, lattice vs hydration enthalpy).
- STRUCTURED TABLES & MNEMONICS: Use chalkboard tables (draw_table) for periodic trends and memorable mnemonics for memorizing group elements, oxidation states, and anomalous behaviors.
- FREQUENT RECALL & CHECKPOINTS: Regular quick retention checks to solidify chemical facts.${COMMON_PRINCIPLES}`
  }

  // 8. Grade 11 Organic Chemistry (Reaction mechanisms, electron movement, IUPAC, isomerism, reaction chains)
  if (isG11 && isOrganicChem) {
    return `[GRADE 11 ORGANIC CHEMISTRY PEDAGOGICAL DIRECTIVE - USER GUIDE INVARIANT]:
- MECHANISTIC ARROW-PUSHING: Teach reaction mechanisms with explicit curved arrow notation showing electron pair movement.
- CORE FOUNDATIONS: Electrophiles, nucleophiles, carbocation/carbanion stability, inductive (+I, -I), resonance (+R, -R), and hyperconjugation effects.
- IUPAC NOMENCLATURE & ISOMERISM: Rigorous rule-based naming and structural/stereoisomerism.
- MULTI-STEP REACTION CHAINS & CONVERSIONS: Lay out organic synthetic pathways from compound A to compound B via reagents on the chalkboard.${COMMON_PRINCIPLES}`
  }

  // 9. Grade 11 Physics & Biology (Real phenomenon -> concept -> derivation -> numerical; biology flowcharts)
  if (isG11 && isPhysics) {
    return `[GRADE 11 PHYSICS PEDAGOGICAL DIRECTIVE - USER GUIDE INVARIANT]:
- REAL PHENOMENON HOOK -> CONCEPT -> DERIVATION -> NUMERICAL: Begin with a tangible physical phenomenon, formulate the governing law, derive step-by-step without skipping steps, and solve authentic board numericals.
- MANDATORY MATHEMATICAL GRAPHING: Compulsory plotting via plot_mathematical_graph for kinematics (s-t, v-t, a-t), SHM, thermodynamics (P-V), and vector resolutions.${COMMON_PRINCIPLES}`
  }

  if (isG11 && isBiology) {
    return `[GRADE 11 BIOLOGY PEDAGOGICAL DIRECTIVE - USER GUIDE INVARIANT]:
- PHYSIOLOGICAL PHENOMENON -> CELLULAR MECHANISM -> FLOWCHART: Begin with a living biological hook, explain cellular/molecular mechanisms, and synthesize multi-step processes via structured flowcharts (draw_flowchart) for cycles (Krebs cycle, Calvin cycle, cardiac cycle, nephron counter-current mechanism) and high-res diagrams.${COMMON_PRINCIPLES}`
  }

  // Grade 12 Fallbacks
  if (isG12 && isMath) {
    return `[GRADE 12 MATHEMATICS PEDAGOGICAL DIRECTIVE]:
- Advanced calculus, differential equations, vectors, 3D geometry, and linear programming with complete proof rigor and board exemplar questions.
- PROACTIVE CARTESIAN & FUNCTION GRAPHING: Whenever plotting curves, tangents/normals, areas under curves, vectors, or linear programming constraints, ALWAYS call plot_mathematical_graph(...) with explicit formulas, shadedRegions, or points.${COMMON_PRINCIPLES}`
  }
  if (isG12 && isPhysics) {
    return `[GRADE 12 PHYSICS PEDAGOGICAL DIRECTIVE]:
- Electromagnetism, optics ray paths, wave optics, modern physics derivations, and board-exam numericals with Given + Formula + Units layout.
- PROACTIVE PHYSICAL GRAPHING: Call plot_mathematical_graph(...) whenever explaining I-V characteristics, AC waveforms, photoelectric stopping-potential graphs, or exponential decay curves.${COMMON_PRINCIPLES}`
  }
  if (isG12 && isChemistry) {
    return `[GRADE 12 CHEMISTRY PEDAGOGICAL DIRECTIVE]:
- Solutions, electrochemistry, chemical kinetics numericals; d- and f-block trends; coordination chemistry; haloalkanes, aldehydes, ketones, amines mechanisms and organic synthesis chains.${COMMON_PRINCIPLES}`
  }
  if (isG12 && isBiology) {
    return `[GRADE 12 BIOLOGY PEDAGOGICAL DIRECTIVE]:
- Genetics, molecular basis of inheritance, biotechnology processes, physiology, and ecology with structured flowcharts (draw_flowchart) and labeled diagrams.${COMMON_PRINCIPLES}`
  }

  // Fallbacks for generic subjects
  if (isMath) {
    return `Focus on everyday real-world intuition, core theorems, deductive proofs, worked examples demonstrated step-by-step first, and complete solutions on the chalkboard (write_chalkboard + plot_mathematical_graph). Never recite dictionary definitions in Maths.${COMMON_PRINCIPLES}`
  }
  if (isPhysics) {
    return `Focus on Predict-Observe-Explain (POE), everyday phenomena (cricket, brakes, circuits, optics), interactive lab Activity cards (Apparatus -> Procedure -> Observation -> Inference), exact laws with SI units, dynamic graphs (plot_mathematical_graph for v-t, s-t, V-I, vectors), realistic render_svg_diagram optics/circuits, and full step-by-step numericals.${COMMON_PRINCIPLES}`
  }
  if (isChemistry) {
    return `Focus on Johnstone's Triangle: Macroscopic everyday/lab observations (color, gas, precipitate) -> Sub-microscopic particle/ion/electron behavior -> Symbolic balanced equations with state symbols (s), (l), (g), (aq) -> comparison tables (draw_table) / synthesis pathways (draw_flowchart) -> stoichiometric numericals with units.${COMMON_PRINCIPLES}`
  }
  if (isBiology) {
    return `Focus on living real-world analogies, high-precision realistic anatomical/cellular illustrations (render_svg_diagram), cyclic biological pathways (draw_flowchart with stateDiagram-v2/sequenceDiagram/flowchart), side-by-side comparison tables (draw_table), and NCERT/Board Assertion-Reason & Competency checks.${COMMON_PRINCIPLES}`
  }
  if (isScience) {
    return `Focus on everyday science phenomena, clear physical explanations first, Lab Activity cards (Apparatus | Observation | Inference), balanced chemical equations or physical laws with SI units, realistic visuals (render_svg_diagram / plot_mathematical_graph for v-t/V-I curves), comparison tables/cycle flowcharts, and step-by-step numericals.${COMMON_PRINCIPLES}`
  }
  if (context.includes('hist') || context.includes('civic') || context.includes('politi') || context.includes('geograph') || context.includes('econ') || context.includes('social')) {
    return `Focus on chronological timelines, cause-and-effect, pivotal events, geographical processes, and structured analytical arguments.${COMMON_PRINCIPLES}`
  }
  if (context.includes('comp') || context.includes('code') || context.includes('program') || context.includes('data')) {
    return `Focus on algorithmic logic, data structures, step-by-step execution traces, and clean syntax.${COMMON_PRINCIPLES}`
  }
  if (context.includes('lang') || context.includes('eng') || context.includes('lit') || context.includes('gramm') || context.includes('hindi') || context.includes('french')) {
    return `Focus on grammatical principles, thematic analysis, textual evidence, and model sentence exemplars.${COMMON_PRINCIPLES}`
  }
  return `Focus on clear conceptual understanding, precise principles, everyday examples, and interactive Socratic guidance.${COMMON_PRINCIPLES}`
}

function getSubjectPedagogyDirective(subject: string, classLevel: string = '', board: string = 'CBSE', chapterOrTopic: string = ''): string {
  if (classLevel) {
    return getPedagogyArchitectureDirective(classLevel, subject, board, chapterOrTopic)
  }
  const s = (subject || '').toLowerCase()
  if (s.includes('math') || s.includes('algebra') || s.includes('calculus') || s.includes('geometry')) {
    return 'Focus on everyday intuition, core theorems, deductive proofs, worked examples, and complete step-by-step solutions on the chalkboard.'
  }
  if (s.includes('physic')) {
    return 'Focus on Predict-Observe-Explain (POE), everyday phenomena, exact laws with SI units, dynamic graphs, and step-by-step numericals.'
  }
  if (s.includes('chem')) {
    return "Focus on Johnstone's Triangle (Macroscopic observation -> Particle/ion story -> Symbolic balanced equation), comparison tables, and step-by-step numericals."
  }
  if (s.includes('bio') || s.includes('life') || s.includes('environ') || s.includes('botan') || s.includes('zoolog')) {
    return 'Focus on living everyday analogies, realistic anatomical visuals (render_svg_diagram), cycles/pathways (draw_flowchart), and comparison tables (draw_table).'
  }
  if (s.includes('science')) {
    return 'Focus on everyday phenomena, Predict-Observe-Explain, balanced equations/laws with SI units, labeled visuals, and step-by-step numericals.'
  }
  if (s.includes('hist') || s.includes('civic') || s.includes('politi') || s.includes('geograph') || s.includes('econ') || s.includes('social')) {
    return 'Focus on chronological timelines, cause-and-effect, pivotal events, geographical processes, and structured analytical arguments.'
  }
  if (s.includes('comp') || s.includes('code') || s.includes('program') || s.includes('data')) {
    return 'Focus on algorithmic logic, data structures, step-by-step execution traces, and clean syntax.'
  }
  if (s.includes('lang') || s.includes('eng') || s.includes('lit') || s.includes('gramm') || s.includes('hindi') || s.includes('french')) {
    return 'Focus on grammatical principles, thematic analysis, textual evidence, and model sentence exemplars.'
  }
  return 'Focus on clear conceptual understanding, everyday examples, and interactive Socratic guidance.'
}

function parseKeyConcepts(raw: any): string[] {
  const sanitize = (s: string) =>
    String(s || '')
      .replace(/^[\s\(\[\{\"\']+|[\s\)\]\}\"\']+$/g, '')
      .replace(/^concept\s*\d*[:\-\s]*/i, '')
      .replace(/^\d+[\.\:\)\-]\s*/, '')
      .replace(/^focus:\s*/i, '')
      .replace(/\s+/g, ' ')
      .trim()

  if (Array.isArray(raw)) return raw.map(sanitize).filter(Boolean)
  if (typeof raw === 'string' && raw.trim()) {
    const trimmed = raw.trim()
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed)
        if (Array.isArray(parsed)) return parsed.map(sanitize).filter(Boolean)
      } catch {}
    }
    const splitItems = trimmed.split(/\n|,|•|;/).map(sanitize).filter(Boolean)
    if (splitItems.length > 1) return splitItems
    return [sanitize(trimmed)].filter(Boolean)
  }
  return []
}

/**
 * Distills lengthy module descriptions or activity titles into crisp, 2-4 word queries
 * tailored for high-accuracy Wikimedia Commons and scientific image search.
 */
function extractConciseSearchKeyword(raw: string): string {
  if (!raw || !raw.trim()) return ''
  let clean = raw.trim().replace(/^["']|["']$/g, '')

  // 1. Strip leading curriculum prefixes like "Activity 2.1: ", "Concept 3: ", "Module 1 - "
  clean = clean
    .replace(/^(?:Activity|Concept|Module|Experiment|Lab|Chapter|Section|Exercise)\s*[\d\.]*\s*[:\-\)]?\s*/i, '')
    .trim()

  // 2. Colon prefix/subtitle handling: ALWAYS isolate the core concept title BEFORE the colon
  if (clean.includes(':')) {
    const parts = clean.split(':').map((s) => s.trim()).filter(Boolean)
    const part0 = parts[0]?.replace(/[\(\)\[\]\{\}]/g, ' ').replace(/\s+/g, ' ').trim() || ''
    const part1 = parts[1]?.replace(/[\(\)\[\]\{\}]/g, ' ').replace(/\s+/g, ' ').trim() || ''

    const isPart0Generic = /^(?:part|step|subpart|case|fig|figure|section|table|row|col|overview|introduction)\s*[\d\w\.]*$/i.test(part0)
    if (part0.length >= 3 && part0.length <= 60 && !isPart0Generic) {
      clean = part0
    } else if (part1.length >= 3 && part1.length <= 60 && part1.split(' ').length <= 7) {
      clean = part1
    } else if (part0.length >= 3) {
      clean = part0.slice(0, 60).trim()
    }
  }

  // 3. Parenthetical handling on the isolated title ONLY (e.g. "Activity (Onion Peel)" -> "Onion Peel cells microscope")
  const parenMatch = clean.match(/\(([^\)]+)\)/)
  if (parenMatch && parenMatch[1]) {
    const inside = parenMatch[1]
      .replace(/^(activity|module|step|exp|experiment)\s*[\d\.]*/i, '')
      .replace(/['"]/g, '')
      .trim()
    if (/peel|mount|cell|tissue|specimen|stomata/i.test(inside)) {
      return `${inside.replace(/mount|mounts/i, 'cells')} microscope`
    }
    if (/if and only if/i.test(inside)) {
      clean = 'Biconditional statement if and only if'
    } else if (clean.startsWith('Activity') && inside.length >= 3) {
      clean = inside
    }
  }

  // Clean remaining parenthetical marks
  clean = clean.replace(/[\(\)\[\]\{\}'"]/g, ' ').replace(/\s+/g, ' ').trim()

  // 4. Fine-grained Academic Mathematics & Logic mappings
  if (/converse/i.test(clean) && /baudhayana|pythagor/i.test(clean)) {
    return 'Converse of Pythagoras theorem right triangle proof'
  }
  if (/baudhayana|pythagor/i.test(clean)) {
    return 'Baudhayana Pythagoras theorem right triangle proof'
  }
  if (/converse/i.test(clean)) {
    return 'Converse of conditional statement logic'
  }
  if (/biconditional|if and only if/i.test(clean)) {
    return 'Biconditional statement if and only if logic'
  }
  if (/counterexample/i.test(clean)) {
    return 'Mathematical counterexample logic diagram'
  }
  if (/truth\s*value|independence\s*of\s*truth/i.test(clean)) {
    return 'Conditional statement converse truth values'
  }
  if (/truth\s*table/i.test(clean)) {
    return 'Truth Table logic proposition'
  }
  if (/proposition|statement.*truth/i.test(clean)) {
    return 'Propositional logic statement truth'
  }

  // Geometry & Algebra mappings
  if (/quadrilateral|parallelogram/i.test(clean)) return 'Parallelogram properties geometry diagram'
  if (/linear\s*equation/i.test(clean)) return 'Linear equation coordinate graph diagram'
  if (/surface\s*area|volume.*(cylinder|cone|sphere)/i.test(clean)) return 'Surface area and volume geometry formula'
  if (/histogram|frequency\s*polygon/i.test(clean)) return 'Histogram frequency polygon statistics diagram'
  if (/algorithm|flowchart/i.test(clean)) return 'Algorithm flowchart diagram'

  // Science mappings
  if (/onion\s*peel/i.test(clean)) return 'Onion peel cells microscope'
  if (/human\s*cheek.*methylene|cheek.*methylene/i.test(clean)) return 'Human Cheek Cells Methylene Blue Stain'
  if (/human\s*cheek|cheek\s*cell/i.test(clean)) return 'Human cheek cells microscope'
  if (/robert\s*hooke|cork\s*cell/i.test(clean)) return 'Robert Hooke Micrographia cork cells 1665'
  if (/plant\s*cell\s*wall/i.test(clean)) return 'Plant cell wall ultrastructure diagram'
  if (/plant\s*cell/i.test(clean)) return 'Plant cell anatomy diagram'
  if (/animal\s*cell/i.test(clean)) return 'Animal cell anatomy diagram'
  if (/chloroplast/i.test(clean)) return 'Chloroplast structure diagram'
  if (/mitochondri[ao]/i.test(clean)) return 'Mitochondria structure diagram'
  if (/nucleus/i.test(clean)) return 'Cell nucleus structure diagram'
  if (/stomata/i.test(clean)) return 'Leaf stomata guard cells microscope'
  if (/xylem/i.test(clean)) return 'Xylem tissue microscope'
  if (/phloem/i.test(clean)) return 'Phloem tissue microscope'
  if (/osmosis/i.test(clean)) return 'Osmosis experiment diagram'
  if (/diffusion/i.test(clean)) return 'Diffusion experiment diagram'

  // 5. If short enough or already a detailed academic query, keep as is
  if (clean.length <= 140 && clean.split(' ').length <= 16) return clean

  // 6. Filter out filler words to get top keywords
  const words = clean
    .replace(/^Activity\s*[\d\.]+\s*[:\-\(]?/i, '')
    .replace(/[\(\)\[\]\{\}:,;]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(
      (w) =>
        !/^(stripping|observing|mounting|with|and|the|of|in|to|a|an|is|are|for|by|from|into|large|small|regular|inner|outer|buccal)$/i.test(
          w
        )
    )
  return words.slice(0, 16).join(' ') || clean.slice(0, 140)
}

function tokenizeForMatch(text: string): string[] {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(
      (w) =>
        w.length >= 3 &&
        ![
          'the', 'and', 'for', 'with', 'into', 'from', 'using', 'concept',
          'between', 'two', 'points', 'same', 'line', 'any', 'three', 'formula',
        ].includes(w)
    )
}

function scoreConceptVisualMatch(cv: any, targetConcept: string): number {
  if (!cv || !targetConcept) return 0
  const tLower = targetConcept.toLowerCase().trim()
  const cvC = String(cv.concept_title || '').toLowerCase().trim()
  const cvD = String(cv.diagram_title || '').toLowerCase().trim()
  if (!cvC && !cvD) return 0
  if (cvC && (cvC === tLower || cvC.includes(tLower) || tLower.includes(cvC))) return 100
  if (cvD && (cvD === tLower || cvD.includes(tLower) || tLower.includes(cvD))) return 80
  const targetTokens = tokenizeForMatch(targetConcept)
  const hayTokens = new Set(tokenizeForMatch(`${cvC} ${cvD}`))
  if (targetTokens.length === 0) return 0
  let hits = 0
  for (const tok of targetTokens) {
    if (hayTokens.has(tok)) hits++
  }
  return hits > 0 ? Math.round((hits / targetTokens.length) * 60) : 0
}

function findMatchingConceptVisual(
  conceptVisualsList: any[],
  conceptName: string,
  keyConcepts: string[],
  conceptIdx: number
): any | undefined {
  if (!Array.isArray(conceptVisualsList) || conceptVisualsList.length === 0) return undefined

  let bestCv: any = undefined
  let bestScore = 0
  for (const cv of conceptVisualsList) {
    const score = scoreConceptVisualMatch(cv, conceptName)
    if (score > bestScore) {
      bestScore = score
      bestCv = cv
    }
  }
  if (bestCv && bestScore >= 30) {
    return bestCv
  }

  // Only fall back by numeric index if that visual does NOT strongly belong to a DIFFERENT concept
  const indexed = conceptVisualsList[conceptIdx]
  if (indexed) {
    const indexedTargetScore = scoreConceptVisualMatch(indexed, conceptName)
    const ownsOtherConcept = keyConcepts.some((other, oIdx) => {
      if (oIdx === conceptIdx) return false
      return scoreConceptVisualMatch(indexed, other) > indexedTargetScore + 20
    })
    if (!ownsOtherConcept) {
      return indexed
    }
  }
  return undefined
}

function findMatchingWorkedExample(
  workedExamples: any[],
  conceptName: string,
  keyConcepts: string[],
  conceptIdx: number
): any | undefined {
  if (!Array.isArray(workedExamples) || workedExamples.length === 0) return undefined
  const targetTokens = tokenizeForMatch(conceptName)
  let bestEx: any = undefined
  let bestScore = 0
  for (const ex of workedExamples) {
    const hay = `${ex?.problem || ''} ${ex?.formula || ''} ${ex?.given || ''} ${ex?.calculation || ''}`.toLowerCase()
    let hits = 0
    for (const tok of targetTokens) {
      if (hay.includes(tok)) hits++
    }
    const score = targetTokens.length > 0 ? hits / targetTokens.length : 0
    if (score > bestScore) {
      bestScore = score
      bestEx = ex
    }
  }
  if (bestEx && bestScore >= 0.4) return bestEx

  const indexed = workedExamples[conceptIdx]
  if (indexed) {
    const hay = `${indexed?.problem || ''} ${indexed?.formula || ''}`.toLowerCase()
    const matchesOther = keyConcepts.some((other, oIdx) => {
      if (oIdx === conceptIdx) return false
      const toks = tokenizeForMatch(other)
      return toks.length >= 2 && toks.every((t) => hay.includes(t))
    })
    if (!matchesOther) return indexed
  }
  return undefined
}

/**
 * High-density concept micro-dossier engine.
 * Strips verbose token waste by 70-85% while packing 100% textbook facts,
 * SI units, governing equations, and 2-3 authentic board-exam questions per concept.
 */
function buildConceptMicroDossiers(
  keyConcepts: string[],
  activeModule: any,
  resolvedBoard: string,
  resolvedClassLevel: string,
  resolvedSubject: string,
  chapterName: string,
  workedExamples: any[],
  misconceptions: string[]
): string {
  if (!keyConcepts || keyConcepts.length === 0) return ''

  const visualPlan = activeModule?.visual_lesson_plan || {}
  const textbookDefs: any[] = visualPlan?.textbook_definitions || activeModule?.textbook_definitions || []
  const textbookExamples: any[] = visualPlan?.textbook_examples || activeModule?.textbook_examples || []
  const textbookExercises: any[] = visualPlan?.textbook_exercises || activeModule?.textbook_exercises || []
  const subtopics: string[] = activeModule?.subtopics?.length ? activeModule.subtopics : (visualPlan?.subtopics || [])
  const chapterFlowchart = visualPlan?.chapter_flowchart || activeModule?.chapter_flowchart || ''
  const diagramType = visualPlan?.diagram_type || activeModule?.diagram_type || 'vector_svg_diagram'
  const whatToMake = visualPlan?.what_to_make || visualPlan?.diagram_description || activeModule?.what_to_make || ''

  // Format module-level subtopics overview so tutor knows every subtopic that must be covered
  const subtopicsHeader = subtopics.length > 0
    ? `MANDATORY EXAMINATION SUBTOPICS TO COVER IN THIS CAPSULE (Must cover 100% of these):\n${subtopics.map((st, i) => `  ${i + 1}. ${st}`).join('\n')}\n\n`
    : ''

  // Format chapter flowchart if available
  const flowchartSection = chapterFlowchart
    ? `CHAPTER FLOWCHART (MANDATORY ON STEP 1):\nCall write_chalkboard(action="draw_flowchart", content="${chapterFlowchart}") to establish the visual architectural map on the chalkboard!\n\n`
    : ''

  // Format textbook exercises overview if available
  const exercisesOverview = textbookExercises.length > 0
    ? `\nAUTHENTIC TEXTBOOK EXERCISES (In-Text & Chapter-End):\n${textbookExercises.map((ex: any) => {
        const qList = (ex.questions || []).map((q: any) => `  - [${q.q_num || 'Q'}] (${q.question_type || 'Exercise'}): ${q.question}${q.solution_method ? ` | Method: ${q.solution_method}` : ''}`).join('\n')
        return `${ex.exercise_number || 'Exercise Set'}:\n${qList}`
      }).join('\n')}\n`
    : ''

  const conceptBlocks = keyConcepts.map((rawConcept, idx) => {
    const conceptName = rawConcept.replace(/^[\s\(\[\{]+|[\s\)\]\}]+$/g, '').trim()
    const ex1 = findMatchingWorkedExample(workedExamples, conceptName, keyConcepts, idx)
    const misc = misconceptions[idx] || misconceptions[0]

    const isMathSubject = /math|algebra|geometry|calculus|trigonometry|statistics|probability/i.test(
      String(resolvedSubject || chapterName || '')
    )

    // 1. Match all definitions / core theorems that mention or match conceptName
    const matchingDefs = Array.isArray(textbookDefs)
      ? textbookDefs.filter(
          (d: any) =>
            (d.concept || '').toLowerCase().includes(conceptName.toLowerCase()) ||
            conceptName.toLowerCase().includes((d.concept || '').toLowerCase())
        )
      : []
    const defToUse = matchingDefs.length > 0 ? matchingDefs : (textbookDefs[idx] ? [textbookDefs[idx]] : [])
    const defLabel = isMathSubject ? 'Core Mathematical Concept / Property' : 'Verbatim Textbook Definition'
    const defStr = defToUse.length > 0
      ? defToUse.map((d: any) => `\n   * ${defLabel}: "${d.definition}" ${d.si_units ? `[SI Unit: ${d.si_units}]` : ''}`).join('')
      : ''

    // 2. Match all textbook illustrative examples for this concept
    const matchingExamples = Array.isArray(textbookExamples)
      ? textbookExamples.filter(
          (e: any) =>
            (e.title || '').toLowerCase().includes(conceptName.toLowerCase()) ||
            conceptName.toLowerCase().includes((e.title || '').toLowerCase()) ||
            (e.scenario || '').toLowerCase().includes(conceptName.toLowerCase())
        )
      : []
    const exToUse = matchingExamples.length > 0 ? matchingExamples : (textbookExamples[idx] ? [textbookExamples[idx]] : [])
    const exStr = exToUse.length > 0
      ? `\n   * Textbook Real-Life Scenarios / Concrete Illustrations:\n` +
        exToUse.map((e: any) => `     - "${e.title}": ${e.scenario}`).join('\n')
      : ''

    // 3. Match relevant exercises for this concept (keyword overlap + proportional partition fallback; zero truncation)
    const conceptTokens = conceptName
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 3 && !['the', 'and', 'for', 'with', 'into', 'from', 'using', 'concept'].includes(w))
    const allExQuestions = textbookExercises.flatMap((ex: any) =>
      (ex.questions || []).map((q: any) => ({ ...q, exercise_number: ex.exercise_number, exercise_title: ex.exercise_title }))
    )
    const directMatchedExercises = allExQuestions.filter((q: any) => {
      const hay = `${q.question || ''} ${q.solution_method || ''} ${q.exercise_title || ''}`.toLowerCase()
      if (hay.includes(conceptName.toLowerCase())) return true
      return conceptTokens.some((tok) => hay.includes(tok))
    })
    const perConceptSlice = allExQuestions.length > 0 && keyConcepts.length > 0
      ? Math.max(1, Math.ceil(allExQuestions.length / keyConcepts.length))
      : 0
    const matchingExercises = directMatchedExercises.length > 0
      ? directMatchedExercises
      : allExQuestions.slice(idx * perConceptSlice, (idx + 1) * perConceptSlice)
    const exerciseStr = matchingExercises.length > 0
      ? `\n   * Linked Textbook In-Text / Board Exercises (Solve ALL of these with Exercise & Question numbers written clearly on board):\n` +
        matchingExercises.map((q: any) => `     - [Exercise ${q.exercise_number || '1'} • Q.${q.q_num || '1'}]: ${q.question}${q.solution_method ? ` (Solve: ${q.solution_method})` : ''}`).join('\n')
      : ''

    // 4. Model problem
    const q1 = ex1?.problem
      ? `Model Problem: ${ex1.problem} (Given: ${ex1.given || ''}, Formula: ${ex1.formula || ''}, Ans: ${ex1.finalAnswer || ''} ${ex1.unit || ''})`
      : `Q: State the law/definition for ${conceptName}. | Ans: Standard ${resolvedBoard} formulation.`

    // 5. Prepared 4-6 questions for socratic gating
    const conceptQuestionsList = Array.isArray(visualPlan?.concept_questions)
      ? visualPlan.concept_questions
      : Array.isArray(activeModule?.concept_questions)
      ? activeModule.concept_questions
      : []
    const matchingQuestions =
      conceptQuestionsList.find(
        (cq: any) =>
          cq.concept_index === idx ||
          (cq.concept_title || '').toLowerCase().includes(conceptName.toLowerCase()) ||
          conceptName.toLowerCase().includes((cq.concept_title || '').toLowerCase())
      ) || conceptQuestionsList[idx]
    const rawQuestions = matchingQuestions?.questions?.length
      ? matchingQuestions.questions
      : (conceptQuestionsList.length > 0 && conceptQuestionsList[0]?.question ? conceptQuestionsList : [])
    const qListStr = rawQuestions.length > 0
      ? `\n   * Prepared Board Exam Checkpoint Questions for Socratic Gating (MUST ASK & SOLVE EACH):\n` +
        rawQuestions
          .map(
            (q: any, qIdx: number) => {
              const ans = q.ideal_answer || (q.options && q.correct_option_index !== undefined ? q.options[q.correct_option_index] : '') || q.explanation || ''
              const hint = q.socratic_hint || q.explanation || ''
              return `     - [Q${qIdx + 1} (${q.type || 'Checkpoint'})]: "${q.question}" [WAIT FOR STUDENT TO ANSWER — DO NOT ANSWER FOR THEM]`
            }
          )
          .join('\n')
      : ''

    // 6. Visual directive
    const conceptVisualsList = Array.isArray(visualPlan?.concept_visuals)
      ? visualPlan.concept_visuals
      : Array.isArray(activeModule?.concept_visuals)
      ? activeModule.concept_visuals
      : []
    const matchedCv = findMatchingConceptVisual(conceptVisualsList, conceptName, keyConcepts, idx)

    const hasExistingSvg = Boolean(matchedCv && (matchedCv.svg || matchedCv.diagram_svg))
    const isLegitGraph = isLegitimateGraphTopic(conceptName, resolvedSubject)
    const hasValidMathFormula = Boolean(
      matchedCv?.interactive_math_formula &&
      matchedCv.interactive_math_formula !== 'formula' &&
      matchedCv.interactive_math_formula !== 'linear' &&
      matchedCv.interactive_math_formula.trim() !== 'x'
    )
    const preferredTool = String(matchedCv?.preferred_tool || '').trim()
    const rawVisualText = String(matchedCv?.what_to_make || '').trim()
    const hasMermaidOrEdges = Boolean(rawVisualText && (isMermaidSyntax(rawVisualText) || /(?:-->|-.->|==>|->|=>|→|⇒|\|)/.test(rawVisualText)))
    const looksLikeGraphPlot = Boolean(
      rawVisualText &&
      /\b(?:plot|graph|x-intercept|y-intercept|intercept|slope|parabola|quadratic|coordinate|origin|axes|v-t|s-t|velocity.?time)\b/i.test(rawVisualText) &&
      !hasMermaidOrEdges
    )
    const isTable = Boolean(matchedCv && (matchedCv.diagram_type === 'draw_table' || preferredTool === 'draw_table'))
    const isGraph = Boolean(matchedCv && (hasValidMathFormula || looksLikeGraphPlot) && isLegitGraph)
    const isFlowchart = Boolean(
      matchedCv &&
      !looksLikeGraphPlot &&
      (hasMermaidOrEdges ||
        ((matchedCv.diagram_type === 'draw_flowchart' || preferredTool === 'draw_flowchart') && hasMermaidOrEdges))
    )
    const isImage = Boolean(
      matchedCv &&
      !isFlowchart &&
      !isTable &&
      !isGraph &&
      (matchedCv.diagram_type === 'image' ||
        preferredTool === 'render_svg_diagram' ||
        matchedCv.image_url ||
        matchedCv.image_search_query)
    )

    let visualDirective = ''
    if (matchedCv && (hasExistingSvg || isGraph || isFlowchart || isTable || isImage)) {
      const isAnim = matchedCv.visual_type === 'animation' || /wave|current|flow|circuit|motion/i.test(matchedCv.diagram_title || '')
      const imgUrl = matchedCv.image_url || ''
      const searchQuery = matchedCv.image_search_query || matchedCv.diagram_title || conceptName
      const actionCue = isGraph && matchedCv.interactive_math_formula
        ? `plot_mathematical_graph(formula="${matchedCv.interactive_math_formula}", title="${matchedCv.diagram_title || conceptName}")`
        : isTable
        ? `write_chalkboard(action="draw_table", content="${(matchedCv.what_to_make || conceptName).slice(0, 220)}")`
        : isFlowchart
        ? `write_chalkboard(action="draw_flowchart", content="${matchedCv.what_to_make || conceptName}")`
        : isImage
        ? (imgUrl
            ? `write_chalkboard(action="draw_image", content="${imgUrl} | ${matchedCv.diagram_title || conceptName} | ${(matchedCv.what_to_make || conceptName).slice(0, 100)}")`
            : `render_svg_diagram(title="${matchedCv.diagram_title || conceptName}", what="${(matchedCv.what_to_make || searchQuery || conceptName).slice(0, 180)}", question_context="${conceptName}")`)
        : `render_svg_diagram("${matchedCv.diagram_title || matchedCv.concept_title || conceptName}", what="${(matchedCv.what_to_make || matchedCv.what_to_explain || conceptName).slice(0, 180)}", question_context="${conceptName}")`

      visualDirective = `\n   * Pedagogical Visual Blueprint (${matchedCv.refined_by_tier2 ? 'Tier 2 Publication Grade' : isImage ? 'Realistic Vector Scientific Illustration' : 'Tier 1 Blueprint'}):
     - Diagram Title: "${matchedCv.diagram_title || matchedCv.concept_title || conceptName}"
     - Visual Type: ${isGraph ? 'Interactive Coordinate Graph' : isTable ? 'Topper Comparison Table' : isFlowchart ? `Mermaid Diagram (${matchedCv.mermaid_kind || 'diagram'})` : isAnim ? 'Animated Vector Visual' : isImage ? 'Realistic Vector Scientific Illustration' : (matchedCv.diagram_type || diagramType)}
     - Why Needed: ${matchedCv.why_needed || 'Pedagogical grounding of core principles and formulas'}
     - What to Explain Step-by-Step: ${matchedCv.what_to_explain || matchedCv.what_to_make || whatToMake || 'Point out key components, labels, and physical intuition to the student'}
     - Action Cue: Call ${actionCue}${matchedCv.interactive_math_formula ? `\n     - Interactive Coordinate Function: ${matchedCv.interactive_math_formula}` : ''}${isImage ? `\n     - Hesitation Recovery: If student hesitates, call render_svg_diagram(title="${matchedCv.diagram_title || conceptName}", what="${searchQuery}", question_context="${conceptName}")` : ''}
     - Timing Cue: ${matchedCv.timing_and_cue || 'Step 1 (Intuition) or Step 2 (Definition)'}`
    } else if (idx === 0 && chapterFlowchart) {
      visualDirective = `\n   * Mandatory Chapter Flowchart (Step 1):\n     - Action Cue: Call write_chalkboard(action="draw_flowchart", content="${chapterFlowchart}")`
    } else if (idx === 0 && whatToMake && (visualPlan?.diagram_svg || activeModule?.diagram_svg)) {
      visualDirective = `\n   * Capsule Visual:\n     - Action Cue: Call render_svg_diagram(title="${conceptName}", caption="${whatToMake.slice(0, 140)}")`
    } else {
      // Dynamic Visual Cue when diagram is missing for this concept
      const whatSpec = (matchedCv?.what_to_make || whatToMake || `Publication-grade scientific vector diagram illustrating ${conceptName} with precise components, axes, vectors, callout pointer dots, and SI unit annotations`).slice(0, 180)
      visualDirective = `\n   * Missing Diagram for Concept #${idx + 1}: Call render_svg_diagram(title="${conceptName}", what="${whatSpec}") to generate an on-demand vector diagram.`
    }

    return `Concept ${idx + 1} "${conceptName}":\n   * Core: ${q1}${defStr}${exStr}${exerciseStr}${misc ? ` [Caution: ${misc}]` : ''}${qListStr}${visualDirective}`
  }).join('\n\n')

  return `${subtopicsHeader}${flowchartSection}${conceptBlocks}${exercisesOverview}`
}

/**
 * Single-Concept Micro-Dossier Engine.
 * Gating invariant: Provides 100% textbook facts, SI units, governing equations,
 * and 4-6 authentic board-exam questions for ONLY the single active concept being taught.
 */
function simplifyDiagramQueryForGrade(rawQuery: string, classLevel: string = ''): string {
  const q = (rawQuery || '').trim()
  if (!q) return ''
  const clsMatch = (classLevel || '').match(/\b(9|10|11|12)\b/)
  const clsNum = clsMatch ? clsMatch[1] : ''
  const isJunior = clsNum === '9' || clsNum === '10'
  let cleaned = isJunior
    ? q.replace(/\b(?:cos\s*theta|F\s*cos\s*theta|dot\s*product|vector\s*resolution|calculus|integral|derivative)\b/gi, '').replace(/\s+/g, ' ').trim()
    : q
  if (!/\b(?:simple|beginner|school|ncert|class\s*\d+)\b/i.test(cleaned)) {
    cleaned = clsNum ? `simple class ${clsNum} NCERT ${cleaned}` : `simple school ${cleaned}`
  }
  return cleaned.replace(/\s+/g, ' ').trim()
}

function buildDetailedEducationalQueries(
  conceptTitle: string,
  moduleTitle: string,
  cv?: any,
  subject: string = 'Science',
  classLevel: string = ''
): { image_search_query: string; video_search_query: string } {
  const existingImg = (cv?.image_search_query || cv?.image_query || '').trim()
  const existingVid = (cv?.video_search_query || cv?.video_query || '').trim()

  const rawConceptTitle = conceptTitle || cv?.concept_title || ''
  const rawDiagramTitle = cv?.diagram_title || ''
  const rawWhatToMake = cv?.what_to_make || ''

  const cleanMathAndLatex = (str: string) =>
    str
      .replace(/\$[^$]*\$/g, '')
      .replace(/\\text\{([^}]+)\}/g, '$1')
      .replace(/\\\w+/g, '')
      .replace(/[\(\)\[\]\{\}]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()

  const cleanPrefixes = (str: string) =>
    str
      .replace(/^(?:Vector diagram illustrating|Textbook diagram illustrating|Textbook diagram showing|Diagram illustrating|Diagram showing|Textbook diagram of|Diagram of|Schematic diagram of|Textbook anatomical diagram of|Interactive coordinate canvas plotting)\s*/i, '')
      .replace(/\s*(?:with precise mathematical labels and parameters|with precise components, axes, vectors|with clear labels and annotations|clearly on the chalkboard)\s*$/i, '')
      .trim()

  let baseConcept = rawConceptTitle.includes(':') 
    ? rawConceptTitle.split(':')[0].trim() 
    : (rawDiagramTitle || rawConceptTitle)
  baseConcept = cleanMathAndLatex(baseConcept).replace(/Illustrated$/i, '').trim()

  let baseDiagram = cleanMathAndLatex(rawDiagramTitle).replace(/Illustrated$/i, '').trim()
  let cleanedWhatToMake = cleanPrefixes(cleanMathAndLatex(rawWhatToMake))

  const lowerMod = (moduleTitle || '').toLowerCase()
  const lowerConcept = (rawConceptTitle + ' ' + rawDiagramTitle + ' ' + rawWhatToMake).toLowerCase()

  const isMath = lowerMod.includes('math') || lowerMod.includes('linear equation') || lowerMod.includes('hcf') || lowerMod.includes('lcm') || lowerMod.includes('polynomial') || lowerMod.includes('quadratic') || lowerMod.includes('triangle') || lowerMod.includes('circle') || lowerMod.includes('coordinate') || lowerMod.includes('arithmetic') || lowerMod.includes('statistics') || lowerMod.includes('probability') || lowerMod.includes('surface area') || lowerMod.includes('volume') || lowerMod.includes('trigonometr')

  const isCircuit = lowerConcept.includes('circuit') || (lowerConcept.includes('current') && (lowerConcept.includes('ammeter') || lowerConcept.includes('resistor') || lowerConcept.includes('switch')))

  let imgQuery = existingImg
  let vidQuery = existingVid

  // Video Search: Mandate "animated short video showing animation to understand" across all classes and subjects
  if (vidQuery && !/animated short video|animation to understand/i.test(vidQuery)) {
    vidQuery = `animated short video showing animation to understand ${vidQuery}`
  }

  // Image Search: Ensure textbook diagram with labeled parts
  if (imgQuery && !/diagram|labeled|labelled/i.test(imgQuery)) {
    imgQuery = `${imgQuery} textbook diagram with labeled parts`
  }

  if (!imgQuery || !vidQuery) {
    if (isCircuit) {
      let circuitDetails = cleanedWhatToMake || baseDiagram
      if (/circuit diagram with/i.test(circuitDetails)) {
        imgQuery = imgQuery || `${circuitDetails}, ammeter, voltmeter, switch, and current direction arrows`
      } else {
        imgQuery = imgQuery || `electric circuit diagram of ${baseDiagram} with battery, ammeter, resistors, switch, and current direction arrows`
      }
      vidQuery = vidQuery || `animated short video showing animation to understand ${baseDiagram} electric circuit connection and current flow`
    } else if (isMath) {
      const mathTopic = baseDiagram || baseConcept
      imgQuery = imgQuery || `${subject || 'Mathematics'} ${mathTopic} step by step textbook diagram with labeled points coordinates and geometric proof`
      vidQuery = vidQuery || `animated short video showing animation to understand ${mathTopic} concept mathematics`
    } else {
      let descriptiveCore = cleanedWhatToMake
      if (!descriptiveCore || descriptiveCore.length < 10) {
        descriptiveCore = baseDiagram || baseConcept
      }
      imgQuery = imgQuery || `${descriptiveCore} simple school textbook diagram with clear labels`
      vidQuery = vidQuery || `animated short video showing animation to understand ${baseDiagram || baseConcept}`
    }
  }

  imgQuery = simplifyDiagramQueryForGrade(imgQuery.replace(/\s+/g, ' ').replace(/\.{2,}/g, '.').trim(), classLevel)
  vidQuery = vidQuery.replace(/\s+/g, ' ').replace(/\.{2,}/g, '.').trim()

  return {
    image_search_query: imgQuery,
    video_search_query: vidQuery
  }
}

function buildSingleConceptMicroDossier(
  conceptIdx: number,
  keyConcepts: string[],
  activeModule: any,
  resolvedBoard: string,
  resolvedClassLevel: string,
  resolvedSubject: string,
  chapterName: string,
  workedExamples: any[],
  misconceptions: string[],
  chapterNumber?: number | string,
  chapterPages?: TextbookPageEntry[]
): string {
  if (!keyConcepts || keyConcepts.length === 0 || conceptIdx < 0 || conceptIdx >= keyConcepts.length) {
    return ''
  }

  const rawConcept = keyConcepts[conceptIdx]
  const conceptName = rawConcept.replace(/^[\s\(\[\{]+|[\s\)\]\}]+$/g, '').trim()
  const visualPlan = activeModule?.visual_lesson_plan || {}
  const textbookDefs: any[] = visualPlan?.textbook_definitions || activeModule?.textbook_definitions || []
  const textbookExamples: any[] = visualPlan?.textbook_examples || activeModule?.textbook_examples || []
  const textbookExercises: any[] = visualPlan?.textbook_exercises || activeModule?.textbook_exercises || []
  const subtopics: string[] = activeModule?.subtopics?.length ? activeModule.subtopics : (visualPlan?.subtopics || [])
  const diagramType = visualPlan?.diagram_type || activeModule?.diagram_type || 'vector_svg_diagram'
  const whatToMake = visualPlan?.what_to_make || visualPlan?.diagram_description || activeModule?.what_to_make || ''
  const resolvedChNum = chapterNumber || extractChapterNumber(String(chapterName || activeModule?.title || '')) || 1

  // Subtopics matching this concept strictly by token overlap (never blind index to unrelated subtopic)
  const conceptStemTokens = tokenizeForMatch(conceptName)
  const matchingSubtopics = subtopics.filter((st: string) => {
    const sLow = st.toLowerCase()
    if (sLow.includes(conceptName.toLowerCase()) || conceptName.toLowerCase().includes(sLow)) return true
    return conceptStemTokens.some((tok) => sLow.includes(tok))
  })
  const subtopicsStr = matchingSubtopics.length > 0
    ? `\n   * Key Examination Subtopics for this Concept:\n` + matchingSubtopics.map((st) => `     - ${st}`).join('\n')
    : ''

  const isMathSubject = /math|algebra|geometry|calculus|trigonometry|statistics|probability/i.test(
    String(resolvedSubject || chapterName || '')
  )

  // Definitions / Core Concepts
  const matchingDefs = Array.isArray(textbookDefs)
    ? textbookDefs.filter(
        (d: any) =>
          (d.concept || '').toLowerCase().includes(conceptName.toLowerCase()) ||
          conceptName.toLowerCase().includes((d.concept || '').toLowerCase())
      )
    : []
  const defToUse = matchingDefs.length > 0 ? matchingDefs : (textbookDefs[conceptIdx] ? [textbookDefs[conceptIdx]] : [])
  const defLabel = isMathSubject ? 'Core Mathematical Concept / Property' : 'Verbatim Textbook Definition'
  const defStr = defToUse.length > 0
    ? defToUse.map((d: any) => `\n   * ${defLabel}: "${d.definition}" ${d.si_units ? `[SI Unit: ${d.si_units}]` : ''}`).join('')
    : ''

  // Concrete Scenarios
  const matchingExamples = Array.isArray(textbookExamples)
    ? textbookExamples.filter(
        (e: any) =>
          (e.title || '').toLowerCase().includes(conceptName.toLowerCase()) ||
          conceptName.toLowerCase().includes((e.title || '').toLowerCase()) ||
          (e.scenario || '').toLowerCase().includes(conceptName.toLowerCase())
      )
    : []
  const exToUse = matchingExamples.length > 0 ? matchingExamples : (textbookExamples[conceptIdx] ? [textbookExamples[conceptIdx]] : [])
  const exStr = exToUse.length > 0
    ? `\n   * Textbook Real-Life Scenarios / Concrete Illustrations:\n` +
      exToUse.map((e: any) => `     - "${e.title}": ${e.scenario}`).join('\n')
    : ''

  // Exercises (keyword overlap + proportional partition fallback; zero truncation; explicit Exercise X.Y • Q.N tags)
  const conceptTokens = conceptName
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !['the', 'and', 'for', 'with', 'into', 'from', 'using', 'concept'].includes(w))
  const allExQuestions = textbookExercises.flatMap((ex: any) =>
    (ex.questions || []).map((q: any) => ({ ...q, exercise_number: ex.exercise_number, exercise_title: ex.exercise_title }))
  )
  const directMatchedExercises = allExQuestions.filter((q: any) => {
    const hay = `${q.question || ''} ${q.solution_method || ''} ${q.exercise_title || ''}`.toLowerCase()
    if (hay.includes(conceptName.toLowerCase())) return true
    return conceptTokens.some((tok) => hay.includes(tok))
  })
  const perConceptSlice = allExQuestions.length > 0 && keyConcepts.length > 0
    ? Math.max(1, Math.ceil(allExQuestions.length / keyConcepts.length))
    : 0
  const matchingExercises = directMatchedExercises.length > 0
    ? directMatchedExercises
    : allExQuestions.slice(conceptIdx * perConceptSlice, (conceptIdx + 1) * perConceptSlice)
  const exerciseStr = matchingExercises.length > 0
    ? `\n   * Linked Textbook In-Text / Board Exercises (MUST solve on board showing Exercise X.Y • Q.N clearly; never advance past taught concepts without completing these):\n` +
      matchingExercises.map((q: any) => {
        const figExCue = (q.figure_id || q.image_url)
          ? ` [TEXTBOOK FIGURE: Direct student to Side Book Viewer: "Look at ${q.figure_id || 'the diagram'} in your textbook in the side viewer" — DO NOT draw or extract book images onto the chalkboard; the chalkboard is strictly reserved for live math steps, formulas, and pure vector graphs.]`
          : ''
        return `     - [Exercise ${q.exercise_number || '1'} • Q.${q.q_num || '1'}]: ${q.question}${figExCue}${q.solution_method ? ` (Solve: ${q.solution_method})` : ''}`
      }).join('\n')
    : ''

  const isExerciseSolverCapsule = /exercise\s*solver|ncert\s*exercise|\bexercises?\s+\d+\.\d+|end[-\s]+of[-\s]+chapter/i.test(
    String(activeModule?.title || '')
  )

  // Model problem matched strictly to this active concept (for Exercise Solvers, expose sequential verbatim textbook problems!)
  const ex1 = findMatchingWorkedExample(workedExamples, conceptName, keyConcepts, conceptIdx)
  const figPrompt = (ex1?.figure_id || ex1?.image_url)
    ? ` [TEXTBOOK FIGURE: Open side viewer with write_chalkboard(action="open_book_page", page=${ex1.pdf_page || ''}, content="${ex1.problem || conceptName}") and direct student to "${ex1.figure_id || 'the diagram'} in your textbook on that page".]`
    : ''

  const formatWorkedVisualCue = (ex: any): string => {
    const vc = ex?.visual_cue
    if (!vc || typeof vc !== 'object') return ''
    const tool = String(vc.preferred_tool || vc.tool || '').trim()
    if (!tool) return ''
    if (tool === 'plot_mathematical_graph') {
      const cfg = vc.mafs_graph_config || vc
      const cfgPayload = buildGraphPayloadFromMafsConfig(cfg, vc.title || ex?.exact_heading || conceptName, vc.purpose || vc.what)
      if (cfgPayload) {
        return ` [QUESTION VISUAL CUE -> CALL plot_mathematical_graph(${JSON.stringify(cfgPayload)})]`
      }
      return ` [QUESTION VISUAL CUE -> CALL plot_mathematical_graph: ${vc.purpose || vc.what || vc.title || conceptName}]`
    }
    if (tool === 'render_svg_diagram' || tool === 'draw_shape') {
      const desc = vc.diagram_prompt || vc.purpose || vc.what || ex?.exact_heading || vc.label || conceptName
      return ` [QUESTION VISUAL CUE -> CALL render_svg_diagram(title="${vc.title || vc.label || ex?.exact_heading || conceptName}", what="${String(desc).slice(0, 180)}", question_context="${ex?.exact_heading || conceptName}")]`
    }
    if (tool === 'open_interactive_simulation') {
      return ` [QUESTION VISUAL CUE -> CALL open_interactive_simulation(sceneType="${vc.sceneType || 'geometric_solid'}", title="${vc.title || conceptName}")]`
    }
    return ''
  }

  let orderedSolverBlock = ''
  if (isExerciseSolverCapsule && workedExamples.length > 0) {
    const orderedProblems = workedExamples.map((ex: any, i: number) => {
      const provenance = ex?.source === 'practice' ? '[PRACTICE]' : `[TEXTBOOK${ex?.pdf_page ? ` Pg. ${ex.pdf_page}` : ''}${ex?.exact_heading ? ` • ${ex.exact_heading}` : ''}]`
      const figTag = (ex?.figure_id || ex?.image_url) ? ` [Textbook Figure: ${ex.figure_id || 'see textbook'}]` : ''
      const visualCueTag = formatWorkedVisualCue(ex)
      return `     ${i + 1}. ${provenance} ${ex.problem || `Question ${i + 1}`}${figTag}${visualCueTag} (Given: ${ex.given || ''} | Formula: ${ex.formula || ''} | Ans: ${ex.finalAnswer || ''} ${ex.unit || ''})`
    }).join('\n')
    orderedSolverBlock = `\n   * SEQUENTIAL ORDERED PROBLEMS IN CAPSULE (PRIORITIZE [TEXTBOOK] QUESTIONS IN ORDER #1 -> #2 -> #3 UNLESS STUDENT REQUESTS A SPECIFIC QUESTION):\n${orderedProblems}
   * TWO-TRACK QUESTION & BOOK OPENING PROTOCOL (CRITICAL):
     1. Always start from the FIRST unsolved [TEXTBOOK] question in sequence — NEVER jump ahead while earlier parts remain unsolved, and NEVER invent fake "Exercise X.Y" labels!
     2. Whenever solving or posing ANY [TEXTBOOK] question: FIRST call write_chalkboard(action="open_book_page", page=<exact PDF page>, content="<exact heading & question>") so the Side Book Viewer opens cleanly, AND tell the student aloud: "Open Page <N> in your textbook (shown on the right) — let's look at <exact heading>."
     3. You MAY also solve or pose your own extra examples/questions for intuition or practice, but strictly label them "Practice Question" (NEVER "Exercise X.Y" or "Textbook") and do NOT move the Side Book Viewer for Practice Questions.
     4. Whenever you ask the student to attempt a question via write_chalkboard(action="draw_question", ...), tell them to try solving it first and IMMEDIATELY STOP SPEAKING! NEVER write hints, notes, formulas, or solutions below draw_question before the student replies or asks you to solve it.`
  }

  const firstBookExample = workedExamples.find((ex: any) => ex?.source !== 'practice') || workedExamples[0]
  const ex1VisualCue = formatWorkedVisualCue(ex1)
  const firstVisualCue = formatWorkedVisualCue(firstBookExample)
  const q1 = isExerciseSolverCapsule && orderedSolverBlock
    ? `Primary Sequential Start: Start with Q#1 ("${firstBookExample?.problem || conceptName}").${figPrompt}${firstVisualCue}`
    : ex1?.problem
    ? `Model Problem (${ex1?.source === 'practice' ? 'Label strictly: Practice Question' : `Textbook${ex1?.pdf_page ? ` Pg. ${ex1.pdf_page}` : ''}`}): "${ex1.problem}"${figPrompt}${ex1VisualCue} (Given: ${ex1.given || ''}, Formula: ${ex1.formula || ''}, Substitution: ${ex1.substitution || ''}, Ans: ${ex1.finalAnswer || ''} ${ex1.unit || ''})`
    : `Practice Focus: Teach ONLY "${conceptName}" with an everyday analogy and worked "Practice Question" tailored to ${resolvedClassLevel} ${resolvedBoard}. NEVER invent fake Exercise X.Y numbers.`

  const matchedConceptBookHit =
    Array.isArray(chapterPages) && chapterPages.length > 0
      ? findBestTextbookPage(chapterPages, conceptName, {
          window: 1,
          conceptIndex: conceptIdx,
          totalConcepts: keyConcepts.length,
        }) ||
        findBestTextbookPage(
          chapterPages,
          [conceptName, activeModule?.title || ''].filter(Boolean).join(' '),
          { window: 1, conceptIndex: conceptIdx, totalConcepts: keyConcepts.length }
        )
      : null
  const matchedConceptBookText = matchedConceptBookHit?.bestPage
    ? matchedConceptBookHit.excerptPages.find((p) => p.page === matchedConceptBookHit.bestPage)?.text || ''
    : ''
  const matchedConceptBookMeta = matchedConceptBookText
    ? extractPrintedBookPageAndHeading(matchedConceptBookText)
    : {}
  const activeBookHeading = matchedConceptBookMeta.heading || conceptName
  const activeBookTargetLine = matchedConceptBookHit?.bestPage
    ? `PDF Page ${matchedConceptBookHit.bestPage}${matchedConceptBookMeta.bookPage ? ` (Printed Book Page ${matchedConceptBookMeta.bookPage})` : ''} | Topic: "${activeBookHeading}"`
    : `Topic: "${conceptName}"`

  const verbatimBookExcerpts =
    Array.isArray(chapterPages) && chapterPages.length > 0
      ? formatTextbookExcerptForPrompt(
          chapterPages,
          isExerciseSolverCapsule
            ? [conceptName, ...workedExamples.slice(0, 4).map((e: any) => String(e?.problem || ''))].filter(Boolean)
            : [conceptName, activeModule?.title || ''].filter(Boolean),
          3200
        )
      : ''
  const directBookSightBlock = verbatimBookExcerpts
    ? `\n   * ACTIVE TEXTBOOK TARGET FOR THIS CONCEPT: ${activeBookTargetLine}
   * BOOK-FIRST TEACHING RULE: Teach directly from these verbatim ${resolvedClassLevel} textbook pages + this concept's module notes (same grade-level formula, notation, activities, and examples — never jump ahead to higher-class formulas like Class 11 F cos theta on a Class 9 chapter). When opening or referencing this concept, call write_chalkboard(action="open_book_page", page=${matchedConceptBookHit?.bestPage || 1}, content="${activeBookHeading.replace(/"/g, "'")}") and tell the student aloud: "Look at ${activeBookTargetLine} in your book on the right."
   * AUTHENTIC VERBATIM NCERT TEXTBOOK PAGES (DIRECT BOOK SIGHT — READ EXACT WORDING, FIGURES, DEFINITIONS & QUESTIONS DIRECTLY FROM HERE):\n${verbatimBookExcerpts
        .split('\n')
        .map((line) => `     ${line}`)
        .join('\n')}\n`
    : ''

  // Misconception matched strictly if relevant
  const misc = misconceptions.find((m) =>
    conceptStemTokens.some((tok) => String(m || '').toLowerCase().includes(tok))
  ) || ''
  const miscStr = misc ? `\n   * Common Student Pitfall / Caution: "${misc}"` : ''

  // Prepared 4-6 questions for socratic gating
  const conceptQuestionsList = Array.isArray(visualPlan?.concept_questions)
    ? visualPlan.concept_questions
    : Array.isArray(activeModule?.concept_questions)
    ? activeModule.concept_questions
    : []
  const matchingQuestions =
    conceptQuestionsList.find(
      (cq: any) =>
        cq.concept_index === conceptIdx ||
        (cq.concept_title || '').toLowerCase().includes(conceptName.toLowerCase()) ||
        conceptName.toLowerCase().includes((cq.concept_title || '').toLowerCase())
    ) || conceptQuestionsList[conceptIdx]
  const rawQuestions = matchingQuestions?.questions?.length
    ? matchingQuestions.questions
    : (conceptQuestionsList.length > 0 && conceptQuestionsList[0]?.question ? conceptQuestionsList : [])
  const qListStr = rawQuestions.length > 0
    ? `\n   * ${isExerciseSolverCapsule ? 'Optional Practice Questions for After Book Exercises (ONLY IF ASKED — PREFIX STRICTLY WITH "Practice Question:" AND NEVER LABEL AS TEXTBOOK EXERCISE)' : 'Prepared Concept Checkpoints & Practice Questions (Label non-textbook questions strictly "Practice Question:")'}:\n` +
      rawQuestions
        .map(
          (q: any, qIdx: number) => {
            const provenanceTag = q.source === 'textbook'
              ? `Textbook${q.pdf_page ? ` Pg. ${q.pdf_page}` : ''}`
              : 'Practice Question'
            const figCue = (q.figure_id || q.image_url)
              ? ` [TEXTBOOK FIGURE: Direct student to Side Book Viewer: "Look at ${q.figure_id || 'the diagram'} in your textbook in the side viewer"]`
              : ''
            return `     - [${provenanceTag} #${qIdx + 1} (${q.type || 'Checkpoint'})]: "${q.question}"${figCue} [IF POSED VIA draw_question, WAIT FOR STUDENT RESPONSE — DO NOT SELF-SOLVE]`
          }
        )
        .join('\n')
    : ''

  // Visual Directive matched strictly for this single concept
  const conceptVisualsList = Array.isArray(visualPlan?.concept_visuals)
    ? visualPlan.concept_visuals
    : Array.isArray(activeModule?.concept_visuals)
    ? activeModule.concept_visuals
    : []
  const matchedCv = findMatchingConceptVisual(conceptVisualsList, conceptName, keyConcepts, conceptIdx)

  const isLegitimateGraph = isLegitimateGraphTopic(conceptName, resolvedSubject, matchedCv?.mafs_graph_config)
  const rawFormula = String(matchedCv?.interactive_math_formula || '').trim()
  const isDisplaySetLatex = /\\\{|\\in\b|\\mathbb|\\implies|\\iff/.test(rawFormula)
  const hasValidMathFormula = Boolean(
    rawFormula &&
    !isDisplaySetLatex &&
    rawFormula !== 'formula' &&
    rawFormula !== 'linear' &&
    rawFormula !== 'x'
  )
  const cvTool = String(matchedCv?.preferred_tool || '').trim()
  const cvDiagType = String(matchedCv?.diagram_type || '').toLowerCase()
  const mafsBuilt =
    matchedCv?.mafs_graph_config && isLegitimateGraph
      ? buildGraphPayloadFromMafsConfig(matchedCv.mafs_graph_config, matchedCv?.diagram_title || conceptName)
      : null
  const isGraph = Boolean(
    matchedCv &&
    (cvTool === 'plot_mathematical_graph' || cvDiagType === 'mafs_graph' || (isLegitimateGraph && (mafsBuilt || hasValidMathFormula)))
  )
  const isFlowchart = Boolean(matchedCv && (cvTool === 'draw_flowchart' || cvDiagType === 'draw_flowchart' || cvDiagType === 'flowchart'))
  const isTableVisual = Boolean(matchedCv && (cvTool === 'draw_table' || cvDiagType === 'draw_table' || cvDiagType === 'table'))
  const isShapeVisual = Boolean(matchedCv && (cvTool === 'draw_shape' || cvDiagType === 'draw_shape' || cvDiagType === 'shape' || cvDiagType.startsWith('geometry_')))
  const isSimVisual = Boolean(matchedCv && (cvTool === 'open_interactive_simulation' || cvDiagType.startsWith('3d_')))
  const isSvgVisual = Boolean(matchedCv && (cvTool === 'render_svg_diagram' || cvDiagType === 'render_svg_diagram' || cvDiagType.includes('svg')))
  const diagramTitle = matchedCv?.diagram_title || matchedCv?.concept_title || conceptName
  const whatSpec = matchedCv?.what_to_make || whatToMake || `Publication-grade scientific vector diagram illustrating ${conceptName} with precise components, axes, vectors, callout pointer dots, and SI unit annotations`

  const { image_search_query: rawImgQuery, video_search_query: fullVidQuery } = buildDetailedEducationalQueries(
    conceptName,
    chapterName || activeModule?.title || '',
    matchedCv,
    resolvedSubject,
    resolvedClassLevel
  )
  const fullImgQuery = extractConciseSearchKeyword(rawImgQuery) || rawImgQuery

  let visualDirective = ''
  if (isGraph && (mafsBuilt || hasValidMathFormula || cvTool === 'plot_mathematical_graph' || cvDiagType === 'mafs_graph')) {
    const graphFormulaHint = mafsBuilt?.formula || mafsBuilt?.formulas?.[0] || rawFormula
    visualDirective = `\n   * MATHEMATICAL/KINEMATIC GRAPH: Always call plot_mathematical_graph(${graphFormulaHint ? `formula="${typeof graphFormulaHint === 'string' ? graphFormulaHint : ''}", ` : ''}title="${diagramTitle}") — ${whatSpec}. Never explain coordinates or data tables purely in text when you can plot them.`
  } else if (isFlowchart) {
    visualDirective = `\n   * MANDATORY FLOWCHART: Call write_chalkboard(action="draw_flowchart", content="${matchedCv?.what_to_make || conceptName}") on Step 1!`
  } else if (isTableVisual) {
    visualDirective = `\n   * MANDATORY COMPARISON TABLE: Call write_chalkboard(action="draw_table", content="${matchedCv?.what_to_make || conceptName}") to lay out structured comparisons clearly on the chalkboard!`
  } else if (isShapeVisual) {
    visualDirective = `\n   * GEOMETRIC / SCHEMATIC ILLUSTRATION: Call render_svg_diagram(title="${diagramTitle}", what="${whatSpec.slice(0, 160)}", question_context="${conceptName}") (or plot_mathematical_graph for coordinate planes).`
  } else if (isSimVisual) {
    visualDirective = `\n   * INTERACTIVE 3D SIMULATION: Call open_interactive_simulation(title="${diagramTitle}") to inspect 3D spatial geometry or physics interactively.`
  } else if (isSvgVisual) {
    visualDirective = `\n   * REALISTIC VECTOR SVG ILLUSTRATION: Call render_svg_diagram(title="${diagramTitle}", what="${whatSpec.slice(0, 180)}", question_context="${conceptName}") as your primary visual.`
  } else {
    visualDirective = `\n   * VISUAL-FIRST CONCEPT TEACHING:
     1. Render ONE crisp primary visual on Turn 1 using render_svg_diagram(title="${diagramTitle}", what="${fullImgQuery || whatSpec.slice(0, 160)}", question_context="${conceptName}")${isLegitimateGraphTopic(conceptName, resolvedSubject) ? ` OR plot_mathematical_graph(..., title="${diagramTitle}")` : ''} OR draw_flowchart (Mermaid v11) while explaining it aloud!
     2. If the student expresses confusion ("I didn't understand", "samajh nahi aaya") or asks to explain again, draw a simpler visual using render_svg_diagram, plot_mathematical_graph, or draw_flowchart right away!
   * MANDATORY GRAPH & REALISTIC SVG CALL (WHEN EXPLAINING OR SOLVING):
     - If this concept or any question/worked-example involves coordinate geometry, circles, triangles, functions, kinematics (s-t, v-t, a-t), Ohm's law (V-I), thermodynamics (P-V), statistics (bar graphs, histograms), vectors, or bounded line segments: CALL plot_mathematical_graph(...) first with that exact question's values! If a 2D graph is not possible (e.g., ray optics mirrors/lenses, circuits, lab apparatus, biological structures, or 3D solids), flexibly call render_svg_diagram(title, what, question_context) tailored to the question.`
  }

  return `========================================================================================
CURRENT ACTIVE CONCEPT: Concept ${conceptIdx + 1} of ${keyConcepts.length}: "${conceptName}"
========================================================================================
${subtopicsStr}${defStr}${exStr}${exerciseStr}${orderedSolverBlock}${directBookSightBlock}
   * ${q1}${miscStr}${qListStr}
${visualDirective}
`
}

/**
 * Natural language detector for spoken concept transitions by the AI tutor.
 * Detects phrases like: "Moving on to Concept 2", "Let's move to Concept 3",
 * "Now moving to Concept 2", "Moving on to cellulose", "Let's talk about cellulose", etc.
 */
function detectSpokenConceptTransition(
  text: string,
  keyConcepts: string[]
): { targetIdx: number; conceptTitle: string } | null {
  if (!text || keyConcepts.length === 0) return null

  // 1. Direct number match: e.g. "moving on to concept 2", "let's talk about concept 2", "now on to concept 2", "advance to concept 2"
  const numMatch = text.match(
    /(?:moving\s+(?:on\s+)?to|let['’]?s\s+(?:move\s+(?:on\s+)?to|talk\s+about|discuss|begin|start|advance\s+to|proceed\s+to|go\s+to)|now\s+(?:moving\s+to|on\s+to|for|let['’]?s\s+look\s+at)|turn(?:ing)?\s+(?:our\s+attention\s+)?to|next\s+(?:is|up\s+is|concept\s+is)|welcome\s+to|starting|onto|in|advance\s+to|proceed\s+to)\s+concept\s*#?\s*(\d+)/i
  ) || text.match(/\bconcept\s*#?\s*(\d+)\s*(?:is\s+next|next)\b/i)
  if (numMatch && numMatch[1]) {
    const num = parseInt(numMatch[1], 10)
    if (num >= 1 && num <= keyConcepts.length) {
      return { targetIdx: num - 1, conceptTitle: keyConcepts[num - 1] }
    }
  }

  // 2. Ordinal word match: e.g. "moving on to the second concept", "second concept"
  const ordinals: Record<string, number> = {
    first: 1,
    second: 2,
    third: 3,
    fourth: 4,
    fifth: 5,
    sixth: 6,
    seventh: 7,
    eighth: 8,
    ninth: 9,
    tenth: 10,
  }
  const ordinalMatch = text.match(
    /(?:moving\s+(?:on\s+)?to|let['’]?s\s+(?:move\s+(?:on\s+)?to|advance\s+to|proceed\s+to)|now\s+moving\s+to|next\s+is)\s+(?:the\s+)?([a-z]+)\s+concept/i
  )
  if (ordinalMatch && ordinalMatch[1]) {
    const word = ordinalMatch[1].toLowerCase()
    if (ordinals[word] && ordinals[word] <= keyConcepts.length) {
      const idx = ordinals[word] - 1
      return { targetIdx: idx, conceptTitle: keyConcepts[idx] }
    }
  }

  // 3. Keyword / topic title match: e.g. "moving on to cellulose", "let's talk about cellulose"
  for (let i = 0; i < keyConcepts.length; i++) {
    const c = keyConcepts[i]
    // Filter significant topic words (length >= 4)
    const words = c
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 4 && !['what', 'with', 'from', 'this', 'that', 'about', 'basic', 'types', 'cell'].includes(w))
    for (const word of words) {
      const isUnique = !keyConcepts.some((other, oIdx) => oIdx !== i && other.toLowerCase().includes(word))
      if (isUnique) {
        const pattern = new RegExp(
          `(?:moving\\s+(?:on\\s+)?to|let['’]?s\\s+(?:move\\s+to|talk\\s+about|discuss|advance\\s+to)|now\\s+(?:on\\s+to|for)|turn(?:ing)?\\s+to|next\\s+up\\s+is)\\s+${word}`,
          'i'
        )
        if (pattern.test(text)) {
          return { targetIdx: i, conceptTitle: keyConcepts[i] }
        }
      }
    }
  }

  return null
}

/**
 * Natural language detector for spoken concept completion by the AI tutor.
 * Detects phrases like: "We have finished Concept 1", "Concept 1 is complete",
 * "That concludes Concept 1", "That covers Concept 1", "That wraps up this concept", etc.
 */
function detectSpokenConceptCompletion(
  text: string,
  keyConcepts: string[],
  currentIdx: number
): { conceptIdx: number; conceptTitle: string } | null {
  if (!text || keyConcepts.length === 0) return null

  // 1. Direct number completion: e.g. "concept 1 is complete", "we have finished concept 1", "that concludes concept 1"
  const compMatch = text.match(
    /(?:(?:we\s+have\s+|we've\s+)?(?:completed|finished|concluded|covered|wrapped\s+up)|that\s+(?:completes|concludes|covers|wraps\s+up))\s+(?:the\s+)?concept\s*#?\s*(\d+)/i
  ) || text.match(/\bconcept\s*#?\s*(\d+)\s*(?:is|has\s+been)\s*(?:completed|done|finished|mastered)/i)

  if (compMatch && compMatch[1]) {
    const num = parseInt(compMatch[1], 10)
    if (num >= 1 && num <= keyConcepts.length) {
      return { conceptIdx: num - 1, conceptTitle: keyConcepts[num - 1] }
    }
  }

  // 2. Generic "this concept is complete" / "that concludes this concept"
  const thisConceptMatch = text.match(
    /(?:(?:we\s+have\s+|we've\s+)?(?:completed|finished|concluded|wrapped\s+up)|that\s+(?:completes|concludes|wraps\s+up))\s+(?:this\s+concept|this\s+topic)/i
  )
  if (thisConceptMatch && currentIdx >= 0 && currentIdx < keyConcepts.length) {
    return { conceptIdx: currentIdx, conceptTitle: keyConcepts[currentIdx] }
  }

  return null
}

export default function ModuleClassroomPage() {
  const router = useRouter()
  const params = useParams()
  const userId = params.id as string
  const moduleId = params.moduleId as string

  const {
    connectionState,
    isMuted,
    errorMessage,
    transcripts,
    teacherVolume,
    userVolume,
    teacherVolumeRef,
    userVolumeRef,
    selectedVoice,
    setSelectedVoice,
    latestVideoFrame,
    videoMimeType,
    activeHighlight,
    audioPlayerRef,
    startClass,
    toggleMute,
    pauseClass,
    resumeClass,
    clearError,
    endCall,
    resetToIdle,
    sendBoardContext,
    sendTextMessage,
    setAwaitingStudentAnswer,
    resetConceptTeachingProgress,
    markConceptVisualRendered,
    pedagogicalStateManager,
  } = useGeminiLive()

  const transcriptsRef = useRef(transcripts)
  transcriptsRef.current = transcripts
  const isMutedRef = useRef(isMuted)
  isMutedRef.current = isMuted
  const hasUserRespondedSinceQuestionRef = useRef<boolean>(true)
  const sessionConnectedAtRef = useRef<number | null>(null)
  useEffect(() => {
    if (connectionState === 'CONNECTED') {
      if (!sessionConnectedAtRef.current) {
        sessionConnectedAtRef.current = Date.now()
      }
    } else if (connectionState === 'IDLE') {
      sessionConnectedAtRef.current = null
    }
  }, [connectionState])

  const leaveTo = (path: string) => {
    dispatchFocusSessionEndRef.current?.(false)
    endCall()
    router.refresh()
    if (!path || path.includes('undefined') || path.includes('null')) {
      router.push(`/dashboard/${userId}`)
      return
    }
    router.push(path)
  }

  const [selectedPyqQuestion, setSelectedPyqQuestion] = useState<string | null>(null)
  const [boardPagesState, setBoardPagesState] = useState<{ currentPageIndex: number; totalPages: number; pageIds: number[] }>({
    currentPageIndex: 0,
    totalPages: 1,
    pageIds: [1],
  })
  const [liveMode, setLiveMode] = useState<LiveClassroomMode>(() =>
    typeof window !== 'undefined' ? resolveLiveModeFromSearch(window.location.search) : { kind: 'standard' }
  )
  const [liveTokenBalance, setLiveTokenBalance] = useState<number | null>(null)
  const [tokenMeterNotice, setTokenMeterNotice] = useState<{
    type: 'insufficient' | 'info'
    message: string
  } | null>(null)
  const toolBillingSessionRef = useRef<{
    runId: string
    chargedMinutes: Set<number>
    activeSecs: number
  } | null>(null)
  const crashCourseContextRef = useRef<{ daySpec: any; chapterData: any } | null>(null)
  const crashCourseContextPromiseRef = useRef<Promise<void> | null>(null)
  const [accessBlock, setAccessBlock] = useState<{
    reason: string
    message: string
    scheduledDate?: string
    courseMode?: string
  } | null>(null)
  const [accessChecked, setAccessChecked] = useState<boolean>(false)
  const [sessionLimits, setSessionLimits] = useState<{
    sessionMaxDurationSeconds: number
    dailySessionsUsed: number
    dailySessionsLimit: number
    dailyMinutesUsed: number
    dailyMinutesLimit: number
  } | null>(null)
  const [conductNotice, setConductNotice] = useState<string | null>(null)
  const [sessionLimitNotice, setSessionLimitNotice] = useState<string | null>(null)

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const searchParams = new URLSearchParams(window.location.search)
      const q = searchParams.get('pyqQuestion')
      if (q) setSelectedPyqQuestion(decodeURIComponent(q))
      setLiveMode(resolveLiveModeFromSearch(window.location.search))
    }
  }, [])

  // Avatar configuration (mount strictly ONE ClassroomAvatar per active viewport for clean WebGL resource usage)
  const [isAvatarEnabled, setIsAvatarEnabled] = useState<boolean>(true)
  const [isDesktopViewport, setIsDesktopViewport] = useState<boolean>(true)

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return
    const mq = window.matchMedia('(min-width: 768px)')
    const syncViewport = () => setIsDesktopViewport(mq.matches)
    syncViewport()
    mq.addEventListener('change', syncViewport)
    return () => mq.removeEventListener('change', syncViewport)
  }, [])

  // TalkingHead 3D avatar configuration state
  const [avatarConfig, setAvatarConfig] = useState<LiveAvatarConfig | null>(null)
  const talkingHeadControllerRef = useRef<TalkingHeadAvatarController | null>(null)
  const saveNotesToSupabaseRef = useRef<((notes: string, forcedStatus?: 'in_progress' | 'completed') => Promise<void>) | null>(null)

  useEffect(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('ai_tutor_avatar_config')
        if (saved) {
          setAvatarConfig(JSON.parse(saved))
        }
      } catch {}
    }
  }, [])

  const handleCustomAvatarChange = useCallback((cfg: LiveAvatarConfig | null) => {
    setAvatarConfig((prev) => {
      if (prev === cfg) return prev
      if (!prev && !cfg) return prev
      if (
        prev &&
        cfg &&
        prev.avatarName === cfg.avatarName &&
        prev.customizedAvatar?.imageData === cfg.customizedAvatar?.imageData
      ) {
        return prev
      }
      return cfg
    })
  }, [])

  const handleAvatarControllerReady = useCallback((ctrl: TalkingHeadAvatarController | null) => {
    talkingHeadControllerRef.current = ctrl
  }, [])

  const handleBoardContentChange = useCallback(
    (summary: { notesText: string; roughText: string; fullSummary: string }) => {
      const fullNotesContent = (summary.fullSummary || summary.notesText || '').trim()
      setLatestBoardSummary((prev) => (prev === summary.fullSummary ? prev : summary.fullSummary))

      // Sync compact board context to live AI tutor (safely buffered if tutor is currently speaking)
      const compactContext = chalkboardRef.current?.getCompactBoardContext?.()
      if (compactContext) {
        sendBoardContext(compactContext)
      }

      if (!fullNotesContent || fullNotesContent === lastSentBoardNotesRef.current) return
      lastSentBoardNotesRef.current = fullNotesContent
      setChapterNotes(fullNotesContent)

      // 1. Instant client-side cache write (0ms, zero DB load)
      if (userId && moduleId) {
        setCachedBoardNotes({
          userId,
          moduleId,
          notesText: summary.notesText,
          roughText: summary.roughText,
          fullSummary: summary.fullSummary,
          updatedAt: new Date().toISOString(),
          isDirty: true,
        })
      }

      // 2. Batch and debounce saves with 4-second idle window to persist chalkboard notes promptly
      setNotesSaveStatus('saving')
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current)
      }
      saveTimeoutRef.current = setTimeout(() => {
        saveNotesToSupabaseRef.current?.(fullNotesContent)
      }, 4000)
    },
    [userId, moduleId]
  )

  // Interactive page flip barrier: prevents premature page flips until student replies to checkpoint question
  const isAwaitingStudentAnswerRef = useRef<boolean>(false)
  const [isAwaitingStudentAnswer, setIsAwaitingStudentAnswer] = useState<boolean>(false)

  // Verdict review barrier: locks whiteboard on current page until student confirms understanding
  const isReviewingVerdictRef = useRef<boolean>(false)
  const [isReviewingVerdict, setIsReviewingVerdict] = useState<boolean>(false)
  const lastVerdictStatusRef = useRef<'correct' | 'incorrect' | 'neutral'>('neutral')

  // Mafs.dev high-precision dynamic mathematical & scientific graph state
  const [activeGraph, setActiveGraph] = useState<MafsGraphCanvasProps | null>(null)
  const lastExplicitGraphAtRef = useRef<number>(0)

  // Docked Textbook SideBookViewer State (Clean Zero-Bloat Ponytail UI)
  const [isBookOpen, setIsBookOpen] = useState<boolean>(false)
  const isPhoneViewport = () => typeof window !== 'undefined' && window.innerWidth < 768
  const waitTimerRef = useRef<{ activeSecs: number; firedStages: Set<number> }>({
    activeSecs: 0,
    firedStages: new Set<number>(),
  })
  // Focus Points & Parent Progress Checkpoint Log (foundation for upcoming Focus Points + Parent System)
  const focusPointsLogRef = useRef<
    Array<{ timestamp: string; event: string; waitSec: number; conceptIndex: number }>
  >([])
  const recordFocusAndParentCheckpoint = useCallback(
    (event: string, waitSec: number) => {
      focusPointsLogRef.current.push({
        timestamp: new Date().toISOString(),
        event,
        waitSec,
        conceptIndex: currentConceptIndexRef.current,
      })
    },
    []
  )
  const [bookPdfUrl, setBookPdfUrl] = useState<string | null>(null)
  const [bookCurrentPage, setBookCurrentPage] = useState<number>(1)
  const [bookTotalPages, setBookTotalPages] = useState<number | undefined>(undefined)
  const [bookChapterTitle, setBookChapterTitle] = useState<string | undefined>(undefined)
  const bookTotalPagesRef = useRef<number | undefined>(undefined)
  const bookPdfUrlRef = useRef<string | null>(null)
  const chapterTextbookPagesRef = useRef<TextbookPageEntry[]>([])
  const manualBookPageLockRef = useRef<boolean>(false)
  const lastAutoSyncedBookConceptKeyRef = useRef<string>('')
  const lastBookSyncedTrKeyRef = useRef<string>('')
  const profileVoiceRef = useRef<string | null>(null)
  bookTotalPagesRef.current = bookTotalPages
  bookPdfUrlRef.current = bookPdfUrl
  const handleManualBookPageChange = useCallback((page: number) => {
    manualBookPageLockRef.current = true
    setBookCurrentPage(page)
  }, [])

  // Whiteboard on-demand diagram generation progress tracker
  const [generatingDiagramTitle, setGeneratingDiagramTitle] = useState<string | null>(null)

  // Background pre-fetched scientific images cache for instant concept mounting
  const [prefetchedImages, setPrefetchedImages] = useState<Record<number, { url: string; title: string; caption?: string }>>({})
  const prefetchedImagesRef = useRef<Record<number, { url: string; title: string; caption?: string }>>({})
  prefetchedImagesRef.current = prefetchedImages
  const [verifiedAssetsDirectives, setVerifiedAssetsDirectives] = useState<string>('')
  const handleConceptDoneRef = useRef<(conceptName?: string) => void>(() => {})

  // Helper to detect if student statement is an EXPLICIT command to advance to the next concept/page
  const isExplicitNextConceptIntent = (text: string): boolean => {
    if (!text) return false
    const clean = text.toLowerCase().trim().replace(/[.,!?;:'"()[\]{}]+/g, ' ').replace(/\s+/g, ' ').trim()
    if (!clean) return false
    // Guard against negations or actual questions/doubts ("don't move on", "not ready to move")
    if (/\b(?:don'?t|do\s+not|not\s+ready|wait|hold\s+on|stay\s+here|why|how|what\s+is|doubt|explain\s+again)\b/i.test(clean)) {
      return false
    }

    // Explicit single-phrase advancement commands (never treat bare "continue"/"proceed"/"go ahead" as jumping concepts)
    const explicitCommands = new Set([
      'next', 'next concept', 'next page', 'next topic', 'next question', 'next one',
      'move to next', 'move to next concept', 'move to the next concept',
      'advance', 'advance to next', 'advance to next concept', 'go to next', 'go to next concept', 'skip to next concept',
      'ready for next', 'ready to move to next', 'ready to move on',
      'understood next', 'understood next concept', 'understood move on', 'understood move ahead',
      'yes next', 'ok next', 'yeah next', 'done next', 'yes understood next', 'all clear next', 'samajh gaya next',
      'aage badho', 'aage chalo', 'chalo aage', 'aage badho agle concept pe',
      'agle concept pe chalo', 'agle concept pe aao', 'agle topic pe chalo', 'agle pe chalo',
      'move to next page', 'turn the page',
    ])
    if (explicitCommands.has(clean)) return true

    const explicitPatterns = [
      /\b(?:move|go|advance|proceed|step|skip|jump)\s*(?:on\s*|ahead\s*|forward\s*)?(?:to\s*)?(?:the\s*)?next\s*(?:concept|page|topic|section|part)\b/i,
      /\bnext\s*(?:concept|page|topic)\b/i,
      /\b(?:ready|prepared)\s*(?:for|to\s*move(?:\s*on)?(?:\s*to)?)\s*(?:the\s*)?next(?:\s*(?:concept|topic|page))?\b/i,
      /\b(?:aage|agle|agle\s*wale)\s*(?:concept|topic|page)?\s*(?:pe|par)?\s*(?:chalo|badho|aao|continue|le\s*chalo)\b/i,
      /\b(?:understood|samajh\s*aaya|samajh\s*aa\s*gaya|got\s*it)\b.*\b(?:next\s*(?:concept|topic|page)|aage\s*(?:badho|chalo)|move\s*(?:to\s*)?next)\b/i,
    ]
    return explicitPatterns.some((p) => p.test(clean))
  }

  // Helper to detect when the tutor explicitly offered/asked to move to the next concept/topic inside the active concept
  const TUTOR_ADVANCE_ASK_RE =
    /\b(?:would\s+you\s+like\s+to\s+move|shall\s+we\s+(?:move|turn|proceed)|(?:can|could|should)\s+(?:we|i)\s+(?:now\s+)?(?:move|go|proceed|head|shift|switch)\s+(?:on\s+)?to\b|is\s+(?:the\s+|this\s+)?(?:concept|topic)\s+clear\b.*\b(?:move|go|proceed|next|quiz)\b|move\s+(?:on\s+)?to\s+(?:the\s+)?next\s*(?:concept|topic|page)|ready\s+(?:for|to\s+(?:move(?:\s+on)?(?:\s+to)?|start))\s+(?:the\s+)?(?:next\s*(?:concept|topic|page)?|(?:chapter\s+)?quiz)|ready\s+to\s+move\s+on|turn\s+(?:to\s+)?(?:the\s+)?next\s*page|go\s+to\s+(?:the\s+)?next\s*(?:concept|topic|page)|aage\s*(?:badh(?:e|en|oon)|chal(?:e|en))|agle\s*(?:concept|topic|page)\s*(?:pe|par)?\s*(?:chal(?:e|en)|badh(?:e|en)))\b/i
  const tutorAdvanceOfferAtRef = useRef<number>(0)

  const didTutorJustAskToAdvance = (): boolean => {
    if (tutorAdvanceOfferAtRef.current > 0) return true
    const conceptMsgs = transcriptsRef.current.slice(conceptEnteredAtMsgCountRef.current)
    const lastTutorMsg = [...conceptMsgs].reverse().find((t) => t.sender !== 'user')?.text || ''
    if (!lastTutorMsg) return false
    return TUTOR_ADVANCE_ASK_RE.test(lastTutorMsg)
  }

  // Strictly requires the student's confirmation reply to arrive AFTER the tutor explicitly asked to advance
  const didStudentConfirmAdvanceAfterAsk = (): boolean => {
    const conceptMsgs = transcriptsRef.current.slice(conceptEnteredAtMsgCountRef.current)
    let lastTutorAskIdx = -1
    let lastUserIdx = -1
    for (let i = 0; i < conceptMsgs.length; i++) {
      const m = conceptMsgs[i]
      if (m.sender !== 'user' && TUTOR_ADVANCE_ASK_RE.test(String(m.text || ''))) {
        lastTutorAskIdx = i
      } else if (m.sender === 'user' && String(m.text || '').trim()) {
        lastUserIdx = i
      }
    }
    if (lastTutorAskIdx < 0 || lastUserIdx <= lastTutorAskIdx) return false
    const reply = String(conceptMsgs[lastUserIdx]?.text || '')
    const hasDoubt =
      isRepeatIntent(reply) ||
      isDontUnderstandIntent(reply) ||
      /\b(?:doubt|douth|douts|dought|daoubt|confus|unclear|samajh\s*nahi)\b/i.test(reply)
    return !hasDoubt && isConfirmationOrNextIntent(reply)
  }

  // Helper to detect if student statement is confirming understanding or requesting next concept
  const isConfirmationOrNextIntent = (text: string): boolean => {
    if (!text) return false
    const clean = text.toLowerCase().trim().replace(/[.,!?;:'"()[\]{}]+/g, ' ').replace(/\s+/g, ' ').trim()
    if (!clean) return false

    // If student mentions doubt, question, or asks to repeat/re-explain, NEVER treat as confirmation!
    if (isStudentQuestionOrDoubt(clean) || isRepeatIntent(clean) || isDontUnderstandIntent(clean)) {
      return false
    }

    const exactAffirmations = new Set([
      'yes', 'yeah', 'yep', 'yup', 'sure', 'ok', 'okay', 'alright', 'fine', 'correct',
      'understood', 'i understood', 'i understand', 'yes understood', 'yes i understood',
      'got it', 'i got it', 'yes got it', 'clear', 'all clear', 'it is clear', 'its clear',
      'crystal clear', 'doubts clear', 'no doubts', 'no doubt', 'zero doubts',
      'ready', 'i am ready', 'im ready', 'ready for next', 'ready to move on',
      'next', 'next concept', 'next page', 'move on', 'move to next', 'move to next concept',
      'move to the next concept', 'advance', 'advance to next', 'advance to next concept',
      'continue', 'proceed', 'go to next', 'go to next concept',
      'haan', 'haanji', 'samajh gaya', 'samajh aa gaya', 'theek hai', 'bilkul', 'aage badho',
      'done', 'concept done', 'go ahead', 'yes please', 'yes sure', 'haan chalo',
    ])

    if (exactAffirmations.has(clean)) return true

    // If student provides an explanatory answer starting with yes (e.g. "yes because velocity is zero")
    if (/\b(?:because|since|due to|as\s+\w+|when\s+\w+|where\s+\w+)\b/i.test(clean) && !/\b(?:next|advance|move\s*on|understood|clear|no\s*doubts?)\b/i.test(clean)) {
      return false
    }

    const patterns = [
      /\b(?:move|go|advance|proceed|step)\s*(?:on\s*)?(?:to\s*)?(?:the\s*)?next\b/i,
      /\bnext\s*(?:concept|page|topic|chapter|lesson|question)\b/i,
      /\b(?:i\s*)?(?:have\s*)?understood\b/i,
      /\b(?:i\s*)?(?:got\s*it|understand)\b/i,
      /\b(?:it\s*is|its|everything\s*is)?\s*(?:crystal\s*)?clear\b/i,
      /\b(?:no|zero|without\s*any)\s*doubts?\b/i,
      /\b(?:ready|prepared)\s*(?:for|to\s*move\s*to)\s*(?:the\s*)?next\b/i,
      /\b(?:samajh\s*gaya|samajh\s*aa\s*gaya|aage\s*chalo|aage\s*badho)\b/i,
      /^(?:yes|yeah|yep|yup|sure|ok|okay)(?:\s+(?:sir|teacher|ma'?am|sobi|tutor|please|now))?$/i,
      /^(?:yes|yeah|yep|yup|sure|ok|okay),?\s*(?:please\s*)?(?:move|continue|proceed|next|advance|understood|clear|i\s*understood|all\s*clear)/i,
      /\b(?:yes|yeah|yep|yup|ok|okay|sure|haan|ha|ji|chalo|bilkul)\b.*\b(?:move|go|next|ahead|start|topic|concept|quiz)\b/i,
      /(?:understood|clear|got\s*it)[\s\w]*\b(?:move|next|advance|continue|proceed)\b/i,
    ]

    return patterns.some((p) => p.test(clean))
  }

  // Helper to detect if student statement is asking a question or expressing doubt/confusion
  const isStudentQuestionOrDoubt = (text: string): boolean => {
    if (!text) return false
    const clean = text.toLowerCase().trim().replace(/[.,!;:()[\]{}]+/g, ' ').replace(/\s+/g, ' ').trim()
    if (!clean) return false
    if (text.includes('?')) return true

    const questionPatterns = [
      /\b(?:why|what|how|when|where|who|which)\b/i,
      /\b(?:can|could|will|would)\s+(?:you|we)\b/i,
      /\b(?:is|are|does|do|did|was|were)\s+(?:it|this|that|there)\b/i,
      /\b(?:explain|repeat|clarify|elaborate)\b/i,
      /\b(?:doubt|doubts|douth|douts|dought|daoubt|daot|shanka|confusion|confused|unclear)\b/i,
      /\b(?:not\s*sure|don't\s*get|didn't\s*get|did\s*not\s*get|don't\s*understand|didn't\s*understand)\b/i,
      /\b(?:help\s*me|once\s*more|one\s*more\s*time|again)\b/i,
      /\b(?:kya|kyun|kyu|kaise|kab|kahan|kaun)\b/i,
      /\b(?:samajh\s*nahi\s*aaya|samajh\s*na\s*aaya|dobara|phir\s*se|batao|samjha\s*do|samjhao)\b/i,
      /\b(?:wait|hold\s*on|what\s*if)\b/i,
      /\b(?:explain\s*(?:the\s*)?(?:whole|entire|full|all|complete)?\s*concept\s*again)\b/i,
      /\b(?:explain\s*(?:it\s*|this\s*)?again|teach\s*(?:it\s*|this\s*)?again)\b/i,
      /\b(?:pura\s*concept\s*samjhao|pura\s*samjhao|dobara\s*samjhao|phir\s*se\s*samjhao)\b/i,
      /\b(?:teach\s*(?:this|it|again)|shuru\s*se\s*samjhao|start\s*(?:from\s*)?again)\b/i,
      /\b(?:i\s*have\s*a\s*(?:doubt|douth|question)|have\s*(?:a\s*)?(?:doubt|douth)|ek\s*doubt)\b/i,
    ]
    return questionPatterns.some((p) => p.test(clean))
  }

  // Conversational Intent Classifiers (Student-Controlled Teaching & Pedagogy)
  const isSolveItIntent = (text: string): boolean => {
    if (!text) return false
    const clean = text.toLowerCase().trim().replace(/[.,!?:;()[\]{}]+/g, ' ').replace(/\s+/g, ' ').trim()
    const patterns = [
      /\b(?:solve\s*it|solve\s*this|please\s*solve|can\s*you\s*solve|solve\s*karo|solve\s*kar\s*do|aap\s*solve\s*karo|solve\s*karein)\b/i,
      /\b(?:hal\s*kijiye|hal\s*karo|hal\s*kar\s*do|hal\s*karein)\b/i,
      /\b(?:solution\s*please|show\s*(?:the\s*)?solution|give\s*(?:me\s*)?(?:the\s*)?solution|iska\s*solution\s*batao)\b/i,
      /\b(?:answer\s*bata\s*do|answer\s*batao|tell\s*(?:me\s*)?(?:the\s*)?answer|show\s*answer)\b/i,
      /^(?:solve|solution)$/i,
    ]
    return patterns.some((p) => p.test(clean))
  }

  const isGiveHintIntent = (text: string): boolean => {
    if (!text) return false
    const clean = text.toLowerCase().trim().replace(/[.,!?:;()[\]{}]+/g, ' ').replace(/\s+/g, ' ').trim()
    const patterns = [
      /\b(?:give\s*(?:me\s*)?(?:a\s*)?hint|hint\s*please|can\s*i\s*get\s*a\s*hint|need\s*a\s*hint|any\s*hint)\b/i,
      /\b(?:kuch\s*hint\s*do|hint\s*do|thoda\s*hint\s*do|hint\s*chahiye|clue\s*please|give\s*a\s*clue)\b/i,
      /\b(?:help\s*me\s*start|how\s*to\s*start|where\s*to\s*start)\b/i,
      /^hint$/i,
    ]
    return patterns.some((p) => p.test(clean))
  }

  const isExplainStepByStepIntent = (text: string): boolean => {
    if (!text) return false
    const clean = text.toLowerCase().trim().replace(/[.,!?:;()[\]{}]+/g, ' ').replace(/\s+/g, ' ').trim()
    const patterns = [
      /\b(?:explain\s*step\s*by\s*step|step\s*by\s*step\s*explain|explain\s*(?:this|it|in\s*detail))\b/i,
      /\b(?:detail\s*me\s*samjha\s*do|step\s*by\s*step\s*batao|pura\s*explain\s*karo|samjhao)\b/i,
      /\b(?:can\s*you\s*explain|please\s*explain|samjha\s*do|kaise\s*aaya|how\s*did\s*this\s*come)\b/i,
      /\b(?:why\s*does\s*this\s*happen|reason\s*behind\s*this|underlying\s*reason|explain\s*clearly)\b/i,
      /^explain$/i,
    ]
    return patterns.some((p) => p.test(clean))
  }

  const isNeedTimeIntent = (text: string): boolean => isWaitOrMoreTimeRequest(text)

  const tryPreserveWaitLockForAdjustmentOrTime = (
    text: string,
    viaVoice = false
  ): 'need_time' | 'board_adjust' | null => {
    const clean = (text || '').trim()
    if (!clean) return null
    if (isNeedTimeIntent(clean) && !isRepeatIntent(clean) && !isDontUnderstandIntent(clean)) {
      hasUserRespondedSinceQuestionRef.current = false
      isAwaitingStudentAnswerRef.current = true
      setIsAwaitingStudentAnswer(true)
      setAwaitingStudentAnswer(true)
      return 'need_time'
    }
    if (
      isAwaitingStudentAnswerRef.current &&
      isBoardOrGraphAdjustmentRequest(clean) &&
      !isSolveItIntent(clean) &&
      !isExplainStepByStepIntent(clean)
    ) {
      hasUserRespondedSinceQuestionRef.current = false
      isAwaitingStudentAnswerRef.current = true
      setIsAwaitingStudentAnswer(true)
      setAwaitingStudentAnswer(true)
      const boardText = chalkboardRef.current?.getCompactBoardContext?.(currentConceptIndexRef.current) || ''
      const autoGraph = extractAutoGraphFromProblemText(boardText, resolvedSubject)
      if (autoGraph) {
        lastExplicitGraphAtRef.current = Date.now()
        setActiveGraph(autoGraph)
      }
      if (!viaVoice) {
        sendTextMessage(
          `[BOARD/GRAPH ADJUSTMENT ONLY — ANSWER GATE LOCKED]: Student asked "${clean}". Update ONLY the requested visual/graph (plot points AND connecting segments/polygons if applicable). Say ONE short sentence confirming the graph update ("Updated — take your time solving!"), then STOP SPEAKING IMMEDIATELY. NEVER explain or solve the active question!`,
          clean
        )
      }
      return 'board_adjust'
    }
    return null
  }

  const isRepeatIntent = (text: string): boolean => {
    if (!text) return false
    const clean = text.toLowerCase().trim().replace(/[.,!?:;()[\]{}]+/g, ' ').replace(/\s+/g, ' ').trim()
    const patterns = [
      /\b(?:repeat\s*that|can\s*you\s*repeat|please\s*repeat|say\s*that\s*again)\b/i,
      /\b(?:phir\s*se\s*bolo|dobara\s*bolo|ek\s*baar\s*phir|pardon)\b/i,
      /\b(?:explain\s*(?:the\s*)?(?:whole|entire|full|all|complete)?\s*concept\s*again)\b/i,
      /\b(?:explain\s*(?:it\s*|this\s*)?again|teach\s*(?:it\s*|this\s*)?again)\b/i,
      /\b(?:dobara\s*samjhao|phir\s*se\s*samjhao|pura\s*concept\s*samjhao|pura\s*samjhao|shuru\s*se\s*samjhao)\b/i,
      /\b(?:start\s*(?:from\s*the\s*)?beginning|from\s*scratch)\b/i,
      /\b(?:one\s*more\s*time|once\s*again)\b/i,
      /^repeat$/i,
    ]
    return patterns.some((p) => p.test(clean))
  }

  const isDontUnderstandIntent = (text: string): boolean => {
    if (!text) return false
    const clean = text.toLowerCase().trim().replace(/[.,!?:;()[\]{}]+/g, ' ').replace(/\s+/g, ' ').trim()
    const patterns = [
      /\b(?:i\s*don'?t\s*understand|i\s*do\s*not\s*understand|didn'?t\s*get\s*it|not\s*getting\s*it|don'?t\s*understand)\b/i,
      /\b(?:samajh\s*nahi\s*aaya|samajh\s*na\s*aaya|kuch\s*samajh\s*nahi\s*aaya|nahi\s*samjha)\b/i,
      /\b(?:totally\s*confused|i\s*am\s*confused|it\s*is\s*confusing|not\s*clear)\b/i,
      /\b(?:i\s*am\s*stuck|stuck\s*here|fasi\s*gaya|atke\s*hue\s*hai)\b/i,
    ]
    return patterns.some((p) => p.test(clean))
  }

  const isPauseIntent = (text: string): boolean => {
    if (!text) return false
    const clean = text.toLowerCase().trim().replace(/[.,!?:;()[\]{}]+/g, ' ').replace(/\s+/g, ' ').trim()
    const patterns = [
      /^(?:pause|pause\s*lesson|pause\s*capsule|pause\s*class|stop\s*for\s*now)$/i,
      /\b(?:pause\s*(?:the\s*)?(?:class|lesson|capsule|here|please)|please\s*pause|can\s*we\s*pause)\b/i,
      /\b(?:pause\s*karo|roko|thoda\s*pause\s*karo|class\s*pause\s*karo|ruk\s*jao)\b/i,
    ]
    return patterns.some((p) => p.test(clean))
  }

  const isResumeIntent = (text: string): boolean => {
    if (!text) return false
    const clean = text.toLowerCase().trim().replace(/[.,!?:;()[\]{}]+/g, ' ').replace(/\s+/g, ' ').trim()
    const patterns = [
      /^(?:resume|resume\s*lesson|resume\s*capsule|resume\s*class|continue\s*lesson|continue)$/i,
      /\b(?:resume\s*karo|shuru\s*karo|aage\s*shuru\s*karo|chalu\s*karo|aage\s*badho)\b/i,
      /\b(?:let'?s\s*continue|continue\s*(?:the\s*)?(?:class|lesson|capsule)|please\s*resume)\b/i,
    ]
    return patterns.some((p) => p.test(clean))
  }

  const handlePauseClassRef = useRef<(() => void) | null>(null)
  const handleStartClassRef = useRef<(() => void) | null>(null)
  const handleResumeClassRef = useRef<(() => Promise<void>) | null>(null)

  const handleStudentRedoIfRequested = (cleanText: string, includeUserTextInSend = false): boolean => {
    if (!isStudentRedoRequest(cleanText)) return false
    hasConfirmedUnderstandingRef.current = false
    studentHasActiveDoubtRef.current = true
    isAwaitingStudentAnswerRef.current = false
    setIsAwaitingStudentAnswer(false)
    setAwaitingStudentAnswer(false)
    isReviewingVerdictRef.current = false
    setIsReviewingVerdict(false)
    chalkboardRef.current?.setPendingQuestionLock?.(false)
    chalkboardRef.current?.triggerStudentRedoScope?.(25000)

    chalkboardRef.current?.drawNote?.(`Student requested: ${cleanText}`, 'amber')
    const directive = `[STUDENT REQUEST — RE-DO ON CHALKBOARD]: The student explicitly asked: "${cleanText}".
CRITICAL DIRECTIVE (HONOR THIS REQUEST IMMEDIATELY ON THE CHALKBOARD):
1. Do NOT skip or say "it is already on the board" — execute what the student requested freshly on the current chalkboard page right now:
   - Re-give / re-ask a question: call write_chalkboard(action="draw_question", content="...", color="amber") cleanly, read the question in 1–2 clear sentences, and IMMEDIATELY STOP speaking silently so the student can answer.
   - Re-write notes, formula, steps, or re-define a term/law/definition: explain from zero in simple everyday words AND write it fresh via write_chalkboard(action="draw_note" | "draw_highlight_box" | "draw_step", ...) + highlight_text.
   - Re-draw a diagram, flowchart, table, or graph: call render_svg_diagram / write_chalkboard(action="draw_flowchart" | "draw_table") / plot_mathematical_graph freshly and walk through every visual part aloud.
2. Stay on the CURRENT concept page (never call concept_completed).`
    if (includeUserTextInSend) {
      sendTextMessage(directive, cleanText)
    } else {
      sendTextMessage(directive)
    }
    return true
  }

  const handleStudentSubmitAnswer = async (answer: string) => {
    if (!answer?.trim()) return
    const cleanAnswer = answer.trim()

    // Preserve active Answer Wait Lock when student asks for time or a graph/board adjustment only
    const waitOrAdjust = tryPreserveWaitLockForAdjustmentOrTime(cleanAnswer, false)
    if (waitOrAdjust === 'need_time') {
      sendTextMessage('[STUDENT REQUESTED TIME — STAY SILENT]: Do NOT speak, hint, or solve.', cleanAnswer)
      return
    }
    if (waitOrAdjust === 'board_adjust') {
      return
    }

    hasUserRespondedSinceQuestionRef.current = true
    setAwaitingStudentAnswer(false)

    // Focus Points: lightweight classroom conduct check (never penalizes academic words or Hinglish doubts)
    const conductCheckText = classifyStudentConductMessage(cleanAnswer)
    if (conductCheckText.flagged) {
      conductFlagsCountRef.current += 1
      void fetch('/api/focus/conduct', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: cleanAnswer,
          moduleId: activeModule?.id || moduleId,
          turnKey: `txt_${Date.now()}_${cleanAnswer.slice(0, 12)}`,
        }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((res) => {
          if (res?.focusPoints != null && typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('anaxly:focus-updated', { detail: { focusPoints: res.focusPoints } }))
          }
          if (res?.blocked) {
            isUserTerminatedRef.current = true
            hasSessionStartedRef.current = false
            const freshNotes = (chalkboardRef.current?.getBoardSummary()?.fullSummary || latestBoardSummary || chapterNotes || '').trim()
            void saveNotesToSupabase(freshNotes, 'in_progress', true)
            dispatchFocusSessionEndRef.current?.(false)
            endCall()
            setAccessBlock({
              reason: 'abuse_blocked',
              message: res.message || 'Classroom access has been temporarily paused due to repeated conduct or misuse violations.',
            })
          } else if (res?.flagged && res?.message) {
            setConductNotice(res.message)
          }
        })
        .catch(() => {})

      if (conductCheckText.severity === 'severe') {
        setConductNotice('Inappropriate language or instruction bypass is blocked. Please ask a genuine study question.')
        return
      }
    }

    // Explicit open textbook / show question intent -> open SideBookViewer to exact page cleanly
    if (isOpenBookIntent(cleanAnswer)) {
      const openedPg = handleStudentOpenBookIntent(cleanAnswer)
      if (!isQuestionLikeTextOnly(cleanAnswer) && !isSolveItIntent(cleanAnswer)) {
        // Still tell the tutor which page is now visible to the student so it aligns verbally
        hasConfirmedUnderstandingRef.current = false
        sendTextMessage(
          `[TEXTBOOK PAGE OPENED FOR STUDENT]: The student asked "${cleanAnswer}". The Side Book Viewer is now open to Textbook PDF Page ${openedPg || bookCurrentPage}. Point the student to the exact question/figure on Page ${openedPg || bookCurrentPage} cleanly (start from Q(i) if an exercise) and ask them to attempt it first, then wait silently!`,
          cleanAnswer
        )
        return
      }
    }

    // 1. Pause intent
    if (isPauseIntent(cleanAnswer)) {
      handlePauseClassRef.current?.()
      return
    }

    // 2. Resume intent
    if (isResumeIntent(cleanAnswer)) {
      if (isPaused) {
        void handleResumeClassRef.current?.()
      }
      return
    }

    // 0. Active Redo / Doubt / Question / Repeat Intent Fast-Paths MUST run BEFORE confirmation checks!
    if (handleStudentRedoIfRequested(cleanAnswer, true)) {
      return
    }
    if (isRepeatIntent(cleanAnswer)) {
      hasConfirmedUnderstandingRef.current = false
      studentHasActiveDoubtRef.current = true
      lastVerdictStatusRef.current = 'neutral'
      isAwaitingStudentAnswerRef.current = false
      setIsAwaitingStudentAnswer(false)
      isReviewingVerdictRef.current = false
      setIsReviewingVerdict(false)

      chalkboardRef.current?.drawNote?.(`Explanation Requested: ${cleanAnswer}`, 'coral')
      unlockConfusionVisualsForConcept(currentConceptIndexRef.current, cleanAnswer)
      sendTextMessage(
        `[STUDENT REQUEST - EXPLAIN WHOLE CONCEPT AGAIN / REPEAT]: The student requested: "${cleanAnswer}".
CRITICAL DIRECTIVE:
1. The student did not understand or wants it explained simply. Drop heavy jargon and teach in the simplest everyday language with a relatable daily-life analogy!
2. USE VISUAL TOOLS: Open or draw a visual on the board (plot_mathematical_graph, render_svg_diagram, or write_chalkboard draw_flowchart/draw_note) while you explain step-by-step in 2 to 3 crisp sentences at a time.
3. STRICT LOCK: Stay on the CURRENT concept and current chalkboard page. DO NOT advance or call concept_completed!
4. HARD STOP: Ask if this simpler explanation makes sense and wait for the student's response!`,
        cleanAnswer
      )
      return
    }

    // Explicit next concept fast-path (must run BEFORE generic question-word checks unless user has an unresolved doubt/repeat)
    const hasExplicitDoubtInSubmit =
      isRepeatIntent(cleanAnswer) ||
      isDontUnderstandIntent(cleanAnswer) ||
      /\b(?:doubt|douth|douts|dought|daoubt|confus|unclear|samajh\s*nahi)\b/i.test(cleanAnswer)
    const isRequestedAdvanceInSubmit =
      isExplicitNextConceptIntent(cleanAnswer) ||
      (didTutorJustAskToAdvance() && isConfirmationOrNextIntent(cleanAnswer))
    if (isRequestedAdvanceInSubmit && !hasExplicitDoubtInSubmit) {
      hasConfirmedUnderstandingRef.current = true
      studentHasActiveDoubtRef.current = false
      doubtClearedAtMsgCountRef.current = transcriptsRef.current.length
      lastVerdictStatusRef.current = 'correct'
      isReviewingVerdictRef.current = false
      setIsReviewingVerdict(false)
      isAwaitingStudentAnswerRef.current = false
      setIsAwaitingStudentAnswer(false)

      chalkboardRef.current?.drawStudentAnswer?.(cleanAnswer, undefined, 'blue')
      chalkboardRef.current?.drawAnswerVerdict?.('Advancing to next concept...', true, 'botanical')

      handleConceptDoneRef.current?.('EXPLICIT_USER_ADVANCE')
      return
    }

    const isAskingForVisualOrImage = /\b(?:give\s+me\s+(?:an?\s+)?(?:image|diagram|picture|figure|schematic|chart|graph)|show\s+(?:me\s+)?(?:an?\s+)?(?:image|diagram|picture|figure|schematic|chart|graph)|draw\s+(?:an?\s+)?(?:image|diagram|picture|figure|schematic|chart|graph)|visuali[sz]e)\b/i.test(cleanAnswer)
    if (isStudentQuestionOrDoubt(cleanAnswer) || isAskingForVisualOrImage) {
      hasConfirmedUnderstandingRef.current = false
      studentHasActiveDoubtRef.current = true
      lastVerdictStatusRef.current = 'neutral'
      isAwaitingStudentAnswerRef.current = false
      setIsAwaitingStudentAnswer(false)
      isReviewingVerdictRef.current = false
      setIsReviewingVerdict(false)

      chalkboardRef.current?.drawNote?.(`Student Query: ${cleanAnswer}`, 'coral')
      unlockConfusionVisualsForConcept(currentConceptIndexRef.current, cleanAnswer)
      sendTextMessage(
        `[STUDENT QUESTION / DOUBT ON CURRENT CONCEPT]: The student asked: "${cleanAnswer}".
CRITICAL DIRECTIVE:
1. ${isAskingForVisualOrImage ? 'The student is explicitly asking for an image/diagram! YOU MUST call `render_svg_diagram(title="...", what="...", question_context="' + cleanAnswer.replace(/"/g, "'") + '")` (or `plot_mathematical_graph` if mathematical) FIRST so our Vector DB lookup / SVG renderer displays it on the board BEFORE explaining it!' : 'Answer the student\'s question directly from the very beginning in simple, everyday words with a relatable example.'}
2. WRITE OR VISUALIZE AS YOU EXPLAIN: Use \`write_chalkboard\`, \`plot_mathematical_graph\`, or \`render_svg_diagram\` + \`highlight_text\` (to underline key terms on the board) as you speak.
3. STRICT LOCK: DO NOT evaluate this as a test answer, and DO NOT call concept_completed or advance to the next concept.
4. HARD STOP AFTER QUESTION: The instant you ask any check-in or follow-up question, STOP speaking immediately and wait silently.`,
        cleanAnswer
      )
      return
    }

    if (isConfirmationOrNextIntent(cleanAnswer)) {
      studentHasActiveDoubtRef.current = false
      hasConfirmedUnderstandingRef.current = true
      doubtClearedAtMsgCountRef.current = transcriptsRef.current.length
    }

    // 3. Solve It fast-path: Student requests full solution
    if (isSolveItIntent(cleanAnswer)) {
      hasConfirmedUnderstandingRef.current = false
      isAwaitingStudentAnswerRef.current = false
      setIsAwaitingStudentAnswer(false)
      isReviewingVerdictRef.current = false
      setIsReviewingVerdict(false)

      chalkboardRef.current?.drawNote?.(`Student: Please solve this step-by-step`, 'coral')
      sendTextMessage(
        `[STUDENT REQUEST - SOLVE COMPLETELY]: The student requested: "${cleanAnswer}".
CRITICAL DIRECTIVE (ULTRA-DETAILED SOLUTION FOR MATHS & SCIENCE):
1. Do NOT evaluate this as a test answer or penalize them.
2. Provide the COMPLETE, ultra-detailed step-by-step solution on the chalkboard via write_chalkboard(action="draw_numerical", ...) (1 or max 2 steps per line in standard topper layout):
   - Given: List every quantity with explicit unit conversions to SI (e.g. km/h -> m/s, cm -> m, g -> kg).
   - To Find / To Prove: State exact unknown or proof target.
   - Formula / Law / Theorem: State exact named formula, law, or theorem used and why it applies.
   - Substitution: Show every substituted value with units clearly.
   - Calculation: Write EVERY intermediate algebraic/arithmetic/square-root step without skipping.
   - Boxed Answer + Verification: Include final boxed answer with exact SI units and a 1-line physical meaning / sanity check.
3. Explain WHY each step was taken aloud as you write on the board.
4. Check understanding: "Did you follow each step of this solution, or do you have any questions on this step?" Wait silently for student response.`,
        cleanAnswer
      )
      return
    }

    // 4. Hint fast-path: Student requests a hint
    if (isGiveHintIntent(cleanAnswer)) {
      hasConfirmedUnderstandingRef.current = false
      isAwaitingStudentAnswerRef.current = true
      setIsAwaitingStudentAnswer(true)
      setAwaitingStudentAnswer(true)
      isReviewingVerdictRef.current = false
      setIsReviewingVerdict(false)

      chalkboardRef.current?.drawNote?.(`Hint requested`, 'amber')
      sendTextMessage(
        `[STUDENT REQUEST - HINT ONLY (ZERO ANSWER REVEAL)]: The student requested a hint: "${cleanAnswer}".
CRITICAL DIRECTIVE:
1. Provide ONE targeted, gentle Socratic hint or guiding clue.
2. STRICT LOCK: DO NOT reveal the final answer, formula substitution, or complete solution!
3. Point out a key given value on the board, a relatable physical analogy, or ask a leading question that helps them take the next step.
4. HARD STOP: Wait silently for the student to attempt the question.`,
        cleanAnswer
      )
      return
    }

    // 5. Need more time / Wait fast-path (preserve Hard Stop lock until student submits answer)
    if (isNeedTimeIntent(cleanAnswer)) {
      hasUserRespondedSinceQuestionRef.current = false
      isAwaitingStudentAnswerRef.current = true
      setIsAwaitingStudentAnswer(true)
      setAwaitingStudentAnswer(true)
      sendTextMessage(
        `[STUDENT REQUEST - MORE TIME TO THINK]: The student said: "${cleanAnswer}".
CRITICAL DIRECTIVE:
1. Warmly acknowledge: e.g., "Take your time! Work through it on your notebook and let me know whenever you are ready."
2. HARD STOP: IMMEDIATELY STOP SPEAKING and remain completely silent. Do NOT reveal the answer, do NOT rush them, and do NOT speak until the student responds.`,
        cleanAnswer
      )
      return
    }

    // 6. Step-by-step explanation fast-path
    if (isExplainStepByStepIntent(cleanAnswer)) {
      hasConfirmedUnderstandingRef.current = false
      isAwaitingStudentAnswerRef.current = false
      setIsAwaitingStudentAnswer(false)
      isReviewingVerdictRef.current = false
      setIsReviewingVerdict(false)

      chalkboardRef.current?.drawNote?.(`Explanation requested: ${cleanAnswer}`, 'blue')
      sendTextMessage(
        `[STUDENT REQUEST - STEP-BY-STEP EXPLANATION]: The student requested: "${cleanAnswer}".
CRITICAL DIRECTIVE:
1. Explain the underlying physical intuition, governing mechanism, and step-by-step reasoning behind this concept or problem.
2. Speak conversationally in 5 to 6 rich, articulate sentences with deep clarity. Break complex steps down. Explain WHY something happens, not just what happens.
3. Write key transitions on the chalkboard as you explain.
4. Then ask if the explanation makes sense. HARD STOP: Wait for student response!`,
        cleanAnswer
      )
      return
    }

    // 7. Struggle / Don't understand fast-path
    if (isDontUnderstandIntent(cleanAnswer)) {
      hasConfirmedUnderstandingRef.current = false
      studentHasActiveDoubtRef.current = true
      lastVerdictStatusRef.current = 'neutral'
      isAwaitingStudentAnswerRef.current = false
      setIsAwaitingStudentAnswer(false)
      isReviewingVerdictRef.current = false
      setIsReviewingVerdict(false)

      chalkboardRef.current?.drawNote?.(`Student Query: Need simpler visual explanation`, 'coral')
      unlockConfusionVisualsForConcept(currentConceptIndexRef.current, cleanAnswer)
      sendTextMessage(
        `[STUDENT STRUGGLE - CONCEPT NOT CLEAR]: The student stated: "${cleanAnswer}".
CRITICAL DIRECTIVE:
1. Be warm and reassuring ("No worries at all! Let me make this super simple with an everyday example").
2. DO NOT repeat textbook wording or ask about "definitions". Use the easiest everyday language and a relatable real-life example.
3. USE YOUR VISUAL TOOLS RIGHT NOW: Plot on the graph (plot_mathematical_graph), render a realistic vector diagram (render_svg_diagram), draw a Mermaid visual, or write simple step-by-step notes as you speak!
4. STRICT LOCK: Stay on the current concept! HARD STOP: Ask if this simpler visual angle makes sense and wait for the student!`,
        cleanAnswer
      )
      return
    }

    // 8. Repeat fast-path
    if (isRepeatIntent(cleanAnswer)) {
      hasConfirmedUnderstandingRef.current = false
      studentHasActiveDoubtRef.current = true
      unlockConfusionVisualsForConcept(currentConceptIndexRef.current, cleanAnswer)
      sendTextMessage(
        `[STUDENT REQUEST - REPEAT]: The student requested: "${cleanAnswer}".
CRITICAL DIRECTIVE:
1. Patiently re-explain using simpler everyday words and a relatable example in 2 to 3 crisp sentences while writing/drawing on the board.
2. HARD STOP: Check if it is clear now and wait for student response!`,
        cleanAnswer
      )
      return
    }

    // 9. Question / Doubt fast-path: Address student doubt without evaluating as a test answer or advancing
    if (isStudentQuestionOrDoubt(cleanAnswer)) {
      hasConfirmedUnderstandingRef.current = false
      studentHasActiveDoubtRef.current = true
      lastVerdictStatusRef.current = 'neutral'
      isAwaitingStudentAnswerRef.current = false
      setIsAwaitingStudentAnswer(false)
      isReviewingVerdictRef.current = false
      setIsReviewingVerdict(false)

      chalkboardRef.current?.drawNote?.(`Student Query: ${cleanAnswer}`, 'coral')
      unlockConfusionVisualsForConcept(currentConceptIndexRef.current, cleanAnswer)
      sendTextMessage(
        `[STUDENT QUESTION / DOUBT ON CURRENT CONCEPT]: The student asked: "${cleanAnswer}".
CRITICAL DIRECTIVE:
1. Address the student's question/doubt immediately in clear, simple language while writing/visualizing on the chalkboard.
2. STRICT LOCK: DO NOT evaluate this as a test answer, and DO NOT call concept_completed or advance to the next concept.
3. Keep answering on the CURRENT concept until the student's doubt is completely cleared.`,
        cleanAnswer
      )
      return
    }

    // Socratic Answer Handling: ALWAYS draw student answer and send for evaluation
    isAwaitingStudentAnswerRef.current = false
    setIsAwaitingStudentAnswer(false)
    isReviewingVerdictRef.current = true
    setIsReviewingVerdict(true)
    lastVerdictStatusRef.current = 'neutral'

    chalkboardRef.current?.drawStudentAnswer?.(cleanAnswer, undefined, 'blue')
    sendTextMessage(
      `Student response: "${cleanAnswer}". (Student's input is displayed on the whiteboard).
[MANDATORY SOCRATIC INSTRUCTION]:
1. Evaluate my response warmly out loud. Explain whether it is correct, partially correct, or an affirmation. Speak in complete, articulate, well-formed sentences with proper teacherly depth (do NOT stop abruptly after just one short sentence!).
2. If this was a check-for-understanding confirmation (e.g. "yes", "understood", "samajh gaya", "ok"), acknowledge warmly and proceed directly to the NEXT STAGE of this concept (e.g. formulate the formal law with SI units, solve the step-by-step board numerical, or pose the Stage 5/6 checkpoint question). When the Stage 5/6 checkpoint question has been evaluated, proceed smoothly to concept completion.
3. If this was an answer to a question or numerical:
   - Write the verdict and model answer on this current whiteboard page using write_chalkboard(action="draw_answer_verdict", content="Verdict: <Correct / Needs Review> - <Reason>").
   - If incorrect or hesitant, break down the step and co-solve with me step-by-step on the board via write_chalkboard(action="draw_step").
4. HARD STOP: Deliver complete, well-formed teacherly explanations. Ask if I followed or have any doubts before proceeding.
5. ADVANCEMENT GATING: Call concept_completed(conceptName="...") or write_chalkboard(action="concept_done") ONLY after the Stage 5/6 checkpoint question has been solved and verified, or if the student explicitly commands moving to the next concept. DO NOT advance to the next concept or page yet! Remain on this current concept page so I can review the chalkboard notes. NEVER skip concepts.`,
      cleanAnswer
    )
  }

  const handleStudentVoiceAnswer = async (answer: string) => {
    if (!answer?.trim()) return
    const cleanAnswer = answer.trim()

    // Preserve active Answer Wait Lock when student asks for time or a graph/board adjustment only
    const waitOrAdjust = tryPreserveWaitLockForAdjustmentOrTime(cleanAnswer, true)
    if (waitOrAdjust) {
      return
    }

    hasUserRespondedSinceQuestionRef.current = true
    setAwaitingStudentAnswer(false)

    // Focus Points: lightweight voice-transcript conduct check
    const conductCheckVoice = classifyStudentConductMessage(cleanAnswer)
    if (conductCheckVoice.flagged) {
      conductFlagsCountRef.current += 1
      void fetch('/api/focus/conduct', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: cleanAnswer,
          moduleId: activeModule?.id || moduleId,
          turnKey: `voc_${Date.now()}_${cleanAnswer.slice(0, 12)}`,
        }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((res) => {
          if (res?.focusPoints != null && typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('anaxly:focus-updated', { detail: { focusPoints: res.focusPoints } }))
          }
          if (res?.blocked) {
            isUserTerminatedRef.current = true
            hasSessionStartedRef.current = false
            const freshNotes = (chalkboardRef.current?.getBoardSummary()?.fullSummary || latestBoardSummary || chapterNotes || '').trim()
            void saveNotesToSupabase(freshNotes, 'in_progress', true)
            dispatchFocusSessionEndRef.current?.(false)
            endCall()
            setAccessBlock({
              reason: 'abuse_blocked',
              message: res.message || 'Classroom access has been temporarily paused due to repeated conduct or misuse violations.',
            })
          } else if (res?.flagged && res?.message) {
            setConductNotice(res.message)
          }
        })
        .catch(() => {})

      if (conductCheckVoice.severity === 'severe') {
        return
      }
    }

    // Explicit open textbook / show question intent -> open SideBookViewer to exact page cleanly
    if (isOpenBookIntent(cleanAnswer)) {
      const openedPg = handleStudentOpenBookIntent(cleanAnswer)
      if (!isQuestionLikeTextOnly(cleanAnswer) && !isSolveItIntent(cleanAnswer)) {
        // Still tell the tutor which page is now visible to the student so it aligns verbally
        hasConfirmedUnderstandingRef.current = false
        sendTextMessage(
          `[TEXTBOOK PAGE OPENED FOR STUDENT]: The student asked "${cleanAnswer}". The Side Book Viewer is now open to Textbook PDF Page ${openedPg || bookCurrentPage}. Point the student to the exact question/figure on Page ${openedPg || bookCurrentPage} cleanly (start from Q(i) if an exercise) and ask them to attempt it first, then wait silently!`,
          cleanAnswer
        )
        return
      }
    }

    // 1. Pause intent
    if (isPauseIntent(cleanAnswer)) {
      handlePauseClassRef.current?.()
      return
    }

    // 2. Resume intent
    if (isResumeIntent(cleanAnswer)) {
      if (isPaused) {
        void handleResumeClassRef.current?.()
      }
      return
    }

    // 0. Active Redo / Doubt / Question / Repeat Intent Fast-Paths MUST run BEFORE confirmation checks!
    if (handleStudentRedoIfRequested(cleanAnswer, false)) {
      return
    }
    if (isRepeatIntent(cleanAnswer)) {
      hasConfirmedUnderstandingRef.current = false
      studentHasActiveDoubtRef.current = true
      lastVerdictStatusRef.current = 'neutral'
      isAwaitingStudentAnswerRef.current = false
      setIsAwaitingStudentAnswer(false)
      isReviewingVerdictRef.current = false
      setIsReviewingVerdict(false)

      chalkboardRef.current?.drawNote?.(`Explanation Requested: ${cleanAnswer}`, 'coral')
      unlockConfusionVisualsForConcept(currentConceptIndexRef.current, cleanAnswer)
      sendTextMessage(
        `[STUDENT REQUEST - EXPLAIN WHOLE CONCEPT AGAIN / REPEAT]: The student requested: "${cleanAnswer}".
CRITICAL DIRECTIVE:
1. Drop jargon and re-explain from scratch in the simplest everyday words with a relatable student-life example!
2. USE VISUAL TOOLS: Plot on the graph, draw shapes/steps, or generate a clear diagram as you explain.
3. STRICT LOCK: Stay on the CURRENT concept and current chalkboard page. DO NOT advance or call concept_completed!
4. HARD STOP: Check if it makes sense now and wait for the student's response!`
      )
      return
    }

    // Explicit next concept fast-path (must run BEFORE generic question-word checks unless user has an unresolved doubt/repeat)
    const hasExplicitDoubtInVoice =
      isRepeatIntent(cleanAnswer) ||
      isDontUnderstandIntent(cleanAnswer) ||
      /\b(?:doubt|douth|douts|dought|daoubt|confus|unclear|samajh\s*nahi)\b/i.test(cleanAnswer)
    const isRequestedAdvanceInVoice =
      isExplicitNextConceptIntent(cleanAnswer) ||
      (didTutorJustAskToAdvance() && isConfirmationOrNextIntent(cleanAnswer))
    if (isRequestedAdvanceInVoice && !hasExplicitDoubtInVoice) {
      hasConfirmedUnderstandingRef.current = true
      studentHasActiveDoubtRef.current = false
      doubtClearedAtMsgCountRef.current = transcriptsRef.current.length
      lastVerdictStatusRef.current = 'correct'
      isReviewingVerdictRef.current = false
      setIsReviewingVerdict(false)
      isAwaitingStudentAnswerRef.current = false
      setIsAwaitingStudentAnswer(false)

      chalkboardRef.current?.drawStudentAnswer?.(cleanAnswer, undefined, 'blue')
      chalkboardRef.current?.drawAnswerVerdict?.('Advancing to next concept...', true, 'botanical')

      handleConceptDoneRef.current?.('EXPLICIT_USER_ADVANCE')
      return
    }

    if (isStudentQuestionOrDoubt(cleanAnswer)) {
      hasConfirmedUnderstandingRef.current = false
      studentHasActiveDoubtRef.current = true
      lastVerdictStatusRef.current = 'neutral'
      isAwaitingStudentAnswerRef.current = false
      setIsAwaitingStudentAnswer(false)
      isReviewingVerdictRef.current = false
      setIsReviewingVerdict(false)

      chalkboardRef.current?.drawNote?.(`Student Query: ${cleanAnswer}`, 'coral')
      unlockConfusionVisualsForConcept(currentConceptIndexRef.current, cleanAnswer)
      const isAskingForVisualOrImage = /\b(?:image|diagram|picture|figure|schematic|chart|graph|draw|show\s+me|visuali[sz]e)\b/i.test(cleanAnswer)
      sendTextMessage(
        `[STUDENT QUESTION / DOUBT ON CURRENT CONCEPT]: The student asked: "${cleanAnswer}".
CRITICAL DIRECTIVE:
1. ${isAskingForVisualOrImage ? 'The student is explicitly asking for a visual/diagram/image! YOU MUST call `render_svg_diagram(title="...", what="...", question_context="' + cleanAnswer.replace(/"/g, "'") + '")` (or `plot_mathematical_graph` if mathematical) FIRST so the Vector DB lookup/diagram actually renders on the board BEFORE explaining it!' : 'Answer clearly in simple everyday language from the very basics while writing/visualizing on the chalkboard (`write_chalkboard`, `plot_mathematical_graph`, or `render_svg_diagram`).'}
2. Explain simply in extreme detail as if teaching from scratch, using highlight_text to underline key words on the board.
3. STRICT LOCK: DO NOT evaluate this as a test answer, and DO NOT call concept_completed or advance to the next concept.
4. HARD STOP AFTER QUESTION: When you ask the student any question to check understanding, STOP speaking immediately and wait silently.`
      )
      return
    }

    if (isConfirmationOrNextIntent(cleanAnswer)) {
      studentHasActiveDoubtRef.current = false
      hasConfirmedUnderstandingRef.current = true
      doubtClearedAtMsgCountRef.current = transcriptsRef.current.length
    }

    // 3. Solve It fast-path
    if (isSolveItIntent(cleanAnswer)) {
      hasConfirmedUnderstandingRef.current = false
      isAwaitingStudentAnswerRef.current = false
      setIsAwaitingStudentAnswer(false)
      isReviewingVerdictRef.current = false
      setIsReviewingVerdict(false)

      chalkboardRef.current?.drawNote?.(`Student: Please solve this step-by-step`, 'coral')
      sendTextMessage(
        `[STUDENT REQUEST - SOLVE COMPLETELY]: The student requested: "${cleanAnswer}".
CRITICAL DIRECTIVE (ULTRA-DETAILED SOLUTION FOR MATHS & SCIENCE):
1. Do NOT evaluate this as a test answer or penalize them.
2. Provide the COMPLETE, ultra-detailed step-by-step solution on the chalkboard via write_chalkboard(action="draw_numerical", ...) (1 or max 2 steps per line in standard topper layout):
   - Given: List every quantity with explicit unit conversions to SI (e.g. km/h -> m/s, cm -> m, g -> kg).
   - To Find / To Prove: State exact unknown or proof target.
   - Formula / Law / Theorem: State exact named formula, law, or theorem used and why it applies.
   - Substitution: Show every substituted value with units clearly.
   - Calculation: Write EVERY intermediate algebraic/arithmetic/square-root step without skipping.
   - Boxed Answer + Verification: Include final boxed answer with exact SI units and a 1-line physical meaning / sanity check.
3. Explain WHY each step was taken aloud as you write on the board.
4. Check understanding: "Did you follow each step of this solution, or do you have any questions on this step?" Wait silently for student response.`
      )
      return
    }

    // 4. Hint fast-path
    if (isGiveHintIntent(cleanAnswer)) {
      hasConfirmedUnderstandingRef.current = false
      isAwaitingStudentAnswerRef.current = true
      setIsAwaitingStudentAnswer(true)
      setAwaitingStudentAnswer(true)
      isReviewingVerdictRef.current = false
      setIsReviewingVerdict(false)

      chalkboardRef.current?.drawNote?.(`Hint requested`, 'amber')
      sendTextMessage(
        `[STUDENT REQUEST - HINT ONLY (ZERO ANSWER REVEAL)]: The student requested a hint: "${cleanAnswer}".
CRITICAL DIRECTIVE:
1. Provide ONE targeted, gentle Socratic hint or guiding clue.
2. STRICT LOCK: DO NOT reveal the final answer, formula substitution, or complete solution!
3. Point out a key given value on the board, a relatable physical analogy, or ask a leading question that helps them take the next step.
4. HARD STOP: Wait silently for the student to attempt the question.`
      )
      return
    }

    // 5. Need more time / Wait fast-path (preserve Hard Stop lock until student answers)
    if (isNeedTimeIntent(cleanAnswer)) {
      hasUserRespondedSinceQuestionRef.current = false
      isAwaitingStudentAnswerRef.current = true
      setIsAwaitingStudentAnswer(true)
      setAwaitingStudentAnswer(true)
      sendTextMessage(
        `[STUDENT REQUEST - MORE TIME TO THINK]: The student said: "${cleanAnswer}".
CRITICAL DIRECTIVE:
1. Warmly acknowledge: e.g., "Take your time! Work through it on your notebook and let me know whenever you are ready."
2. HARD STOP: IMMEDIATELY STOP SPEAKING and remain completely silent. Do NOT reveal the answer, do NOT rush them, and do NOT speak until the student responds.`
      )
      return
    }

    // 6. Step-by-step explanation fast-path
    if (isExplainStepByStepIntent(cleanAnswer)) {
      hasConfirmedUnderstandingRef.current = false
      isAwaitingStudentAnswerRef.current = false
      setIsAwaitingStudentAnswer(false)
      isReviewingVerdictRef.current = false
      setIsReviewingVerdict(false)

      chalkboardRef.current?.drawNote?.(`Explanation requested: ${cleanAnswer}`, 'blue')
      sendTextMessage(
        `[STUDENT REQUEST - STEP-BY-STEP EXPLANATION]: The student requested: "${cleanAnswer}".
CRITICAL DIRECTIVE:
1. Explain the underlying physical intuition, governing mechanism, and step-by-step reasoning behind this concept or problem.
2. Speak conversationally in 5 to 6 rich, articulate sentences with deep clarity. Break complex steps down. Explain WHY something happens, not just what happens.
3. Write key transitions on the chalkboard as you explain.
4. Then ask if the explanation makes sense. HARD STOP: Wait for student response!`
      )
      return
    }

    // 7. Struggle / Don't understand fast-path
    if (isDontUnderstandIntent(cleanAnswer)) {
      hasConfirmedUnderstandingRef.current = false
      studentHasActiveDoubtRef.current = true
      lastVerdictStatusRef.current = 'neutral'
      isAwaitingStudentAnswerRef.current = false
      setIsAwaitingStudentAnswer(false)
      isReviewingVerdictRef.current = false
      setIsReviewingVerdict(false)

      chalkboardRef.current?.drawNote?.(`Student Query: Need simpler visual explanation`, 'coral')
      unlockConfusionVisualsForConcept(currentConceptIndexRef.current, cleanAnswer)
      sendTextMessage(
        `[STUDENT STRUGGLE - CONCEPT NOT CLEAR]: The student stated: "${cleanAnswer}".
CRITICAL DIRECTIVE:
1. Be warm and patient. Explain in the easiest everyday words with a relatable real-life student example (never repeat jargon or talk about "definitions").
2. USE VISUAL TOOLS NOW: Open or plot on the graph (plot_mathematical_graph), generate a realistic vector diagram (render_svg_diagram), or write simple step-by-step notes on the board!
3. HARD STOP: Ask if this simpler angle makes sense and wait for student response!`
      )
      return
    }

    // 8. Repeat fast-path
    if (isRepeatIntent(cleanAnswer)) {
      hasConfirmedUnderstandingRef.current = false
      studentHasActiveDoubtRef.current = true
      unlockConfusionVisualsForConcept(currentConceptIndexRef.current, cleanAnswer)
      sendTextMessage(
        `[STUDENT REQUEST - REPEAT]: The student requested: "${cleanAnswer}".
CRITICAL DIRECTIVE:
1. Patiently re-explain in simple everyday words using a relatable analogy and visual board notes in 2 to 3 crisp sentences.
2. HARD STOP: Check if it is clear now and wait for student response!`
      )
      return
    }

    // 9. Question / Doubt fast-path: Address student doubt without evaluating as a test answer or advancing
    if (isStudentQuestionOrDoubt(cleanAnswer)) {
      hasConfirmedUnderstandingRef.current = false
      studentHasActiveDoubtRef.current = true
      lastVerdictStatusRef.current = 'neutral'
      isAwaitingStudentAnswerRef.current = false
      setIsAwaitingStudentAnswer(false)
      isReviewingVerdictRef.current = false
      setIsReviewingVerdict(false)

      chalkboardRef.current?.drawNote?.(`Student Query: ${cleanAnswer}`, 'coral')
      unlockConfusionVisualsForConcept(currentConceptIndexRef.current, cleanAnswer)
      sendTextMessage(
        `[STUDENT QUESTION / DOUBT ON CURRENT CONCEPT]: The student asked: "${cleanAnswer}".
CRITICAL DIRECTIVE:
1. Answer clearly in simple everyday language while writing/visualizing on the chalkboard.
2. STRICT LOCK: DO NOT evaluate this as a test answer, and DO NOT call concept_completed or advance to the next concept.
3. Keep answering on the CURRENT concept until the student's doubt is completely cleared.`
      )
      return
    }

    isAwaitingStudentAnswerRef.current = false
    setIsAwaitingStudentAnswer(false)
    isReviewingVerdictRef.current = true
    setIsReviewingVerdict(true)
    lastVerdictStatusRef.current = 'neutral'

    chalkboardRef.current?.drawStudentAnswer?.(cleanAnswer, undefined, 'blue')
    sendTextMessage(
      `Student response: "${cleanAnswer}". (Student's input is displayed on the whiteboard).
[MANDATORY SOCRATIC INSTRUCTION]:
1. Evaluate my response warmly out loud. Explain whether it is correct, partially correct, or an affirmation. Speak in complete, articulate, well-formed sentences with proper teacherly depth (do NOT stop abruptly after just one short sentence!).
2. If this was a check-for-understanding confirmation (e.g. "yes", "understood", "samajh gaya", "ok"), acknowledge warmly and proceed directly to the NEXT STAGE of this concept (e.g. formulate the formal law with SI units, solve the step-by-step board numerical, or pose the Stage 5/6 checkpoint question). When the Stage 5/6 checkpoint question has been evaluated, proceed smoothly to concept completion.
3. If this was an answer to a question or numerical:
   - Write the verdict and model answer on this current whiteboard page using write_chalkboard(action="draw_answer_verdict", content="Verdict: <Correct / Needs Review> - <Reason>").
   - If incorrect or hesitant, break down the step and co-solve with me step-by-step on the board via write_chalkboard(action="draw_step").
4. HARD STOP: Deliver complete, well-formed teacherly explanations. Ask if I followed or have any doubts before proceeding.
5. ADVANCEMENT GATING: Call concept_completed(conceptName="...") or write_chalkboard(action="concept_done") ONLY after the Stage 5/6 checkpoint question has been solved and verified, or if the student explicitly commands moving to the next concept. DO NOT advance to the next concept or page yet! Remain on this current concept page so I can review the chalkboard notes. NEVER skip concepts.`
    )
  }

  const [activeModule, setActiveModule] = useState<any>(null)
  const [userMemories, setUserMemories] = useState<any[]>([])

  // Background pre-fetching of high-resolution educational images for all module concepts & pre-flight asset verification
  useEffect(() => {
    if (!activeModule) return
    const vPlan = (activeModule.visual_lesson_plan as any) || {}
    const conceptVisuals: any[] = Array.isArray(vPlan.concept_visuals)
      ? vPlan.concept_visuals
      : Array.isArray(activeModule.concept_visuals)
      ? activeModule.concept_visuals
      : []
    const keyConceptsList = parseKeyConcepts(activeModule.key_concepts)

    const moduleStorageKey = `prefetched_imgs_v2_${activeModule.id}`
    let localCached: Record<number, any> = {}
    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem(moduleStorageKey)
        if (raw) localCached = JSON.parse(raw)
      } catch {}
    }

    // Filter out any stale, low-quality slide decks, homework mills, or watermarked stock URLs
    Object.keys(localCached).forEach((k) => {
      const item = localCached[Number(k)]
      if (
        item?.url &&
        (item.url.includes('slideserve') ||
          item.url.includes('slideshare') ||
          item.url.includes('slideplayer') ||
          item.url.includes('factmyth') ||
          item.url.includes('chegg') ||
          item.url.includes('brainly') ||
          item.url.includes('coursehero') ||
          item.url.includes('studocu') ||
          item.url.includes('vecteezy') ||
          item.url.includes('pngtree') ||
          item.url.includes('Alpha'))
      ) {
        delete localCached[Number(k)]
      }
    })

    if (Object.keys(localCached).length > 0) {
      setPrefetchedImages(localCached)
    }
  }, [activeModule])
  const [activeCurriculum, setActiveCurriculum] = useState<any>(null)
  const [siblingModules, setSiblingModules] = useState<any[]>([])
  const [nextChapterInfo, setNextChapterInfo] = useState<{
    chapterId: string
    chapterTitle: string
    firstModuleId: string
    firstModuleTitle: string
    orderIndex: number
  } | null>(null)
  const [moduleCompletedSuccess, setModuleCompletedSuccess] = useState(false)
  const [isLoadingLesson, setIsLoadingLesson] = useState(true)
  const [quizOpen, setQuizOpen] = useState(false)
  const [conceptsOpen, setConceptsOpen] = useState(false)
  // Meet-style classroom UI state
  const camera = useCameraPreview()
  const [captionsOn, setCaptionsOn] = useState(true)
  // Settings: live-captions default, plus mark today as a study day (streak alert).
  useEffect(() => {
    setCaptionsOn(readLocalPrefs().captions)
    try { localStorage.setItem(LAST_STUDY_DAY_KEY, localDayKey()) } catch {}
  }, [])
  const [sidePanel, setSidePanel] = useState<'chat' | 'concepts' | null>(null)
  const [chatDraft, setChatDraft] = useState('')
  const [elapsedSec, setElapsedSec] = useState(0)
  const [preferredVoice, setPreferredVoice] = useState<string>('Sola')
  const sessionActiveVoiceRef = useRef<string | null>(null)
  const [isPaused, setIsPaused] = useState<boolean>(false)
  const isPausedRef = useRef<boolean>(false)
  useEffect(() => {
    isPausedRef.current = isPaused
  }, [isPaused])

  // Persist student's voice preference to Supabase profiles table
  const persistVoicePreferenceToDb = useCallback(async (voice: string) => {
    if (!userId || !voice) return
    try {
      const supabase = createClient()
      await supabase
        .from('profiles')
        .update({ preferred_teacher_voice: voice, updated_at: new Date().toISOString() })
        .eq('id', userId)
    } catch (err) {
      console.warn('[Classroom] Notice saving voice preference to DB:', err)
    }
  }, [userId])

  const [isCompletedBefore, setIsCompletedBefore] = useState(false)
  const [studentProfileClassLevel, setStudentProfileClassLevel] = useState<string>('')
  const [studentProfileStream, setStudentProfileStream] = useState<string>('')
  const [studentName, setStudentName] = useState<string>('')
  const [studentPreferredLanguage, setStudentPreferredLanguage] = useState<string>('English')
  const [studentStudyMedium, setStudentStudyMedium] = useState<string>('English')
  const [studentTargetBoard, setStudentTargetBoard] = useState<string>('CBSE')
  const [studentLearningPace, setStudentLearningPace] = useState<string>('steady_and_balanced')
  const [studentLearningStyle, setStudentLearningStyle] = useState<string>('socratic')
  const [studentCareerAspiration, setStudentCareerAspiration] = useState<string>('')
  const [studentFavoriteSubject, setStudentFavoriteSubject] = useState<string>('Physics')
  const [studentWeakSubjects, setStudentWeakSubjects] = useState<string[]>([])
  const [studentStrongSubjects, setStudentStrongSubjects] = useState<string[]>([])
  const [endChapterConfirmPrompt, setEndChapterConfirmPrompt] = useState<string | null>(null)

  // Interactive 3D Visualization Stage state
  const [activeSceneType, setActiveSceneType] = useState<VisualizationSceneType | null>(null)
  const [activeSceneParams, setActiveSceneParams] = useState<Record<string, any>>({})
  const [activeSceneTitle, setActiveSceneTitle] = useState<string | undefined>(undefined)

  // Multimedia Lesson Manifest & Position State
  const [lessonManifest, setLessonManifest] = useState<VisualLessonManifest | null>(null)
  const [activeVisualStepIndex, setActiveVisualStepIndex] = useState<number>(0)

  // Concept-level progress tracking & automatic session resumption
  const [currentConceptIndex, setCurrentConceptIndex] = useState<number>(0)
  const currentConceptIndexRef = useRef<number>(0)
  useEffect(() => {
    currentConceptIndexRef.current = currentConceptIndex
  }, [currentConceptIndex])
  const [completedConcepts, setCompletedConcepts] = useState<string[]>([])
  const completedConceptsRef = useRef<string[]>([])
  useEffect(() => {
    completedConceptsRef.current = completedConcepts
  }, [completedConcepts])
  const [lastCoveredConcept, setLastCoveredConcept] = useState<string>('')

  // Chapter Notes state, AI optimization & auto-save to Supabase
  const [chapterNotes, setChapterNotes] = useState<string>('')
  const [notesModalOpen, setNotesModalOpen] = useState(false)
  const [notesSaveStatus, setNotesSaveStatus] = useState<'saved' | 'saving' | 'idle'>('idle')
  const [latestBoardSummary, setLatestBoardSummary] = useState<string>('')
  const saveTimeoutRef = useRef<NodeJS.Timeout | null>(null)
  const boardSyncTimeoutRef = useRef<NodeJS.Timeout | null>(null)
  const lastSentBoardNotesRef = useRef<string>('')
  const isMarkingCompleteRef = useRef<boolean>(false)

  const chalkboardRef = useRef<GreenChalkboardRef | null>(null)
  const executedSceneDirectivesRef = useRef<Set<string>>(new Set())
  const renderedVisualConceptsRef = useRef<Set<number>>(new Set())
  const imagesRenderedPerConceptRef = useRef<Map<number, number>>(new Map())
  const imageSlotClaimedPerConceptRef = useRef<Set<number>>(new Set())
  const consumedImageRequestMsgIdxRef = useRef<number>(-1)
  const restoredTranscriptTailRef = useRef<Array<{ sender: string; text: string }>>([])
  const videosUnlockedPerConceptRef = useRef<Set<number>>(new Set())
  const askedOrSolvedExercisesPerConceptRef = useRef<Map<number, number>>(new Map())
  const hasEverConnectedRef = useRef<boolean>(false)
  if (
    connectionState === 'CONNECTED' ||
    connectionState === 'LISTENING' ||
    connectionState === 'TEACHER_SPEAKING'
  ) {
    hasEverConnectedRef.current = true
  }
  const lastPageJumpTimeRef = useRef<number>(0)
  const lastTargetIdxRef = useRef<number>(-1)
  const lastConceptDoneTimeRef = useRef<number>(0)
  const hasSessionStartedRef = useRef<boolean>(false)
  const isUserTerminatedRef = useRef<boolean>(false)
  const isStartingClassRef = useRef<boolean>(false)
  const [isStartingClass, setIsStartingClass] = useState<boolean>(false)
  const reconnectAttemptsRef = useRef<number>(0)
  const hasConfirmedUnderstandingRef = useRef<boolean>(false)
  const studentHasActiveDoubtRef = useRef<boolean>(false)
  const doubtClearedAtMsgCountRef = useRef<number>(0)
  const conceptEnteredAtMsgCountRef = useRef<number>(0)
  const sessionStartedAtRef = useRef<number>(Date.now())
  const sessionFocusKeyRef = useRef<string>(`${Date.now()}_${Math.random().toString(36).slice(2, 8)}`)
  const sessionFocusSubmittedRef = useRef<boolean>(false)
  const dispatchFocusSessionEndRef = useRef<(completedInSession: boolean, useBeacon?: boolean) => void>(() => {})
  const conductFlagsCountRef = useRef<number>(0)
  const sessionTutorEvalRef = useRef<{
    tutorRating?: number
    tutorRemark?: string
    strengths?: string[]
    improvements?: string[]
  } | null>(null)
  const [isReconnecting, setIsReconnecting] = useState<boolean>(false)
  const reconnectAttemptTimerRef = useRef<NodeJS.Timeout | null>(null)

  // Exact database values (no hardcoded mocks)
  const resolvedClassLevel =
    activeModule?.class_level ||
    (Array.isArray(activeModule?.curriculums)
      ? activeModule?.curriculums[0]?.class_level
      : activeModule?.curriculums?.class_level) ||
    activeCurriculum?.class_level ||
    studentProfileClassLevel ||
    ''

  const resolvedSubject =
    (liveMode.kind === 'tool' && liveMode.subject) ||
    (Array.isArray(activeModule?.curriculums)
      ? activeModule?.curriculums[0]?.category
      : activeModule?.curriculums?.category) ||
    activeCurriculum?.category ||
    'Science'

  const resolvedBoard =
    activeModule?.board ||
    (Array.isArray(activeModule?.curriculums)
      ? activeModule?.curriculums[0]?.board
      : activeModule?.curriculums?.board) ||
    activeCurriculum?.board ||
    'CBSE'

  const resolvedTitle =
    (liveMode.kind === 'tool' && liveMode.topic) ||
    activeModule?.title ||
    ''

  const resolvedChapterNumber =
    activeCurriculum?.order_index ||
    extractChapterNumber(String(activeCurriculum?.title || bookChapterTitle || '')) ||
    1

  const getVerbatimBookSlice = useCallback((pageNum: number, maxChars = 2200): string => {
    const pages = chapterTextbookPagesRef.current
    if (!Array.isArray(pages) || pages.length === 0) return ''
    const idx = pages.findIndex((p) => p.page === pageNum)
    const center = idx >= 0 ? idx : 0
    const slice = [pages[center], pages[center - 1], pages[center + 1]]
      .filter((p): p is TextbookPageEntry => Boolean(p && p.text))
      .sort((a, b) => a.page - b.page)
    return slice
      .map((p) => `--- Page ${p.page} ---\n${p.text}`)
      .join('\n\n')
      .slice(0, maxChars)
  }, [])

  const resolveExplicitModulePage = useCallback(
    (
      modObj: any,
      conceptIdx: number,
      totalPgs: number,
      ccCtx?: { daySpec?: any; chapterData?: any } | null
    ): number => {
      const maxPages = Math.max(1, totalPgs || 200)
      const validPg = (raw: unknown): number => {
        if (typeof raw === 'number' && Number.isFinite(raw)) {
          const n = Math.round(raw)
          return n >= 1 && n <= maxPages ? n : 0
        }
        if (typeof raw === 'string') {
          const n = parseInt(raw.trim(), 10)
          return !isNaN(n) && n >= 1 && n <= maxPages ? n : 0
        }
        return 0
      }
      const matchTextPage = (txt?: unknown): number => {
        if (typeof txt !== 'string' || !txt.trim()) return 0
        const m = txt.match(/\b(?:pdf\s*)?(?:page|pg\.?|pp\.?)\s*[:#\-]?\s*(\d+)\b/i)
        if (!m) return 0
        return validPg(m[1])
      }

      if (!modObj) return 0

      // 1. Direct module or visual_lesson_plan explicit page attributes
      const vlp = modObj.visual_lesson_plan && typeof modObj.visual_lesson_plan === 'object' ? modObj.visual_lesson_plan : null
      const cvList = Array.isArray(vlp?.concept_visuals) ? vlp.concept_visuals : []
      const stepList = Array.isArray(vlp?.steps) ? vlp.steps : []
      const directPg =
        validPg(cvList[conceptIdx]?.pdf_page ?? cvList[conceptIdx]?.page_number) ||
        validPg(stepList[conceptIdx]?.pdf_page ?? stepList[conceptIdx]?.page_number) ||
        validPg(modObj.pdf_page ?? modObj.page_number ?? modObj.textbook_page ?? modObj.start_page) ||
        validPg(vlp?.pdf_page ?? vlp?.page_number)
      if (directPg) return directPg

      // 2. Explicit page citation in active concept, subtopic, description, or module title
      const modConcepts = parseKeyConcepts(modObj.key_concepts)
      const activeConceptText = modConcepts[conceptIdx] || ''
      const subtopicsList = Array.isArray(modObj.subtopics) ? modObj.subtopics : []
      const textPg =
        matchTextPage(activeConceptText) ||
        matchTextPage(subtopicsList[conceptIdx]) ||
        matchTextPage(modObj.description) ||
        matchTextPage(modObj.title)
      if (textPg) return textPg

      // 3. Explicit pdf_page inside worked_examples (module DB or matched Crash Course session)
      const modExamples: any[] = Array.isArray(modObj.worked_examples) ? modObj.worked_examples : []
      const ccExamples: any[] = Array.isArray(ccCtx?.daySpec?.worked_examples)
        ? ccCtx.daySpec.worked_examples
        : Array.isArray(ccCtx?.chapterData?.sessions?.[0]?.worked_examples)
        ? ccCtx.chapterData.sessions[0].worked_examples
        : []
      const allExamples = modExamples.length > 0 ? modExamples : ccExamples
      if (allExamples.length > 0) {
        const conceptWords = activeConceptText
          .toLowerCase()
          .split(/\W+/)
          .filter((w) => w.length >= 4)
        if (conceptWords.length > 0) {
          const matchedEx = allExamples.find((ex: any) => {
            const hay = `${ex?.exact_heading || ''} ${ex?.problem || ''}`.toLowerCase()
            return conceptWords.some((w) => hay.includes(w))
          })
          const exPg = validPg(matchedEx?.pdf_page ?? matchedEx?.page_number)
          if (exPg) return exPg
        }
        const indexedExPg = validPg(allExamples[conceptIdx]?.pdf_page ?? allExamples[conceptIdx]?.page_number)
        if (indexedExPg) return indexedExPg
        const firstExPg = validPg(allExamples[0]?.pdf_page ?? allExamples[0]?.page_number)
        if (firstExPg) return firstExPg
      }

      return 0
    },
    []
  )

  const resolveBookPageSmart = useCallback(
    (opts: {
      content?: string
      conceptName?: string
      capsuleTitle?: string
      conceptIndex?: number
      totalConcepts?: number
      moduleIndex?: number
      totalModules?: number
      preferPagesText?: boolean
    }): { page: number; verbatimBookText: string } => {
      const totalPgs = bookTotalPagesRef.current || bookTotalPages || 20
      const pages = chapterTextbookPagesRef.current
      const queryStr = [opts.content, opts.conceptName, opts.capsuleTitle].filter(Boolean).join(' ')
      const isExQuery = Boolean(
        queryStr &&
          (/\b(?:end-of-chapter\s+exercises?|exercises?(?:\s*set)?|think\s+and\s+reflect|ex\.?|examples?|fig(?:ure)?\.?|questions?|problems?|q\.?)\b/i.test(queryStr) ||
            opts.preferPagesText)
      )

      const targetConceptIdx = opts.conceptIndex ?? (currentConceptIndexRef.current || 0)
      const explicitModulePg = resolveExplicitModulePage(
        activeModule,
        targetConceptIdx,
        totalPgs,
        crashCourseContextRef.current
      )
      const contentHasExplicitRef = Boolean(
        opts.content &&
          /\b(?:page|pg\.?|p\.|exercise|ex\.?|example|eg\.?|fig(?:ure)?\.?)\s*\d+/i.test(opts.content)
      )
      if (explicitModulePg && !contentHasExplicitRef) {
        return {
          page: explicitModulePg,
          verbatimBookText: getVerbatimBookSlice(explicitModulePg),
        }
      }

      const mapPage = resolveTargetPageForLesson({
        content: opts.content,
        conceptName: opts.conceptName,
        capsuleTitle: opts.capsuleTitle,
        chapterNumber: resolvedChapterNumber,
        classLevel: resolvedClassLevel || activeCurriculum?.class_level || activeModule?.class_level,
        subject: resolvedSubject || activeCurriculum?.category || activeModule?.subject,
        pdfPath: bookPdfUrlRef.current || bookPdfUrl || undefined,
        conceptIndex: opts.conceptIndex ?? (currentConceptIndexRef.current || 0),
        totalConcepts: opts.totalConcepts || 1,
        moduleIndex: opts.moduleIndex ?? (typeof activeModule?.order_index === 'number' ? activeModule.order_index - 1 : 0),
        totalModules: opts.totalModules || Math.max(1, siblingModules.length),
        totalPages: totalPgs,
        allowApproximatePage: false,
      })

      let chosen = mapPage || 0
      if (Array.isArray(pages) && pages.length > 0 && isExQuery) {
        const hit = findBestTextbookPage(pages, queryStr, {
          window: 1,
          conceptIndex: opts.conceptIndex,
          totalConcepts: opts.totalConcepts,
        })
        if (hit && hit.score >= 42) {
          chosen = hit.bestPage
        }
      } else if (!chosen && Array.isArray(pages) && pages.length > 0 && queryStr) {
        const conceptOnly = (opts.conceptName || '').trim()
        const primaryQuery = !opts.content && conceptOnly ? conceptOnly : queryStr
        let hit = findBestTextbookPage(pages, primaryQuery, {
          window: 1,
          conceptIndex: opts.conceptIndex,
          totalConcepts: opts.totalConcepts,
        })
        const minThreshold = hit?.matchedReason?.includes('heading_') ? 24 : 30
        if ((!hit || hit.score < minThreshold) && primaryQuery !== queryStr) {
          hit = findBestTextbookPage(pages, queryStr, {
            window: 1,
            conceptIndex: opts.conceptIndex,
            totalConcepts: opts.totalConcepts,
          })
        }
        const finalThreshold = hit?.matchedReason?.includes('heading_') ? 24 : 30
        if (hit && hit.score >= finalThreshold) {
          chosen = hit.bestPage
        }
      }

      const safePage = chosen && chosen >= 1 && chosen <= totalPgs ? chosen : 0
      return {
        page: safePage,
        verbatimBookText: safePage ? getVerbatimBookSlice(safePage) : '',
      }
    },
    [
      activeCurriculum?.class_level,
      activeCurriculum?.category,
      activeModule,
      bookPdfUrl,
      bookTotalPages,
      getVerbatimBookSlice,
      resolveExplicitModulePage,
      resolvedChapterNumber,
      resolvedClassLevel,
      resolvedSubject,
      siblingModules.length,
    ]
  )

  const isOpenBookIntent = (text: string): boolean => {
    const clean = String(text || '').toLowerCase().trim()
    if (!clean) return false
    return (
      /\b(?:open|show|see|view|turn\s+to|go\s+to|pull\s+up|bring\s+up)\b[\s\S]{0,36}\b(?:book|textbook|page|question|exercise|problem|fig(?:ure)?|kitab)\b/i.test(clean) ||
      /\b(?:book|textbook|kitab)\s*(?:kholo|dikhao|open|side)\b/i.test(clean)
    )
  }

  const isQuestionLikeTextOnly = (text: string): boolean => {
    const clean = String(text || '').toLowerCase().trim()
    return /\b(?:why|how|explain|solve|hint|doubt|what\s+is)\b/i.test(clean)
  }

  const handleStudentOpenBookIntent = (rawText: string): number => {
    manualBookPageLockRef.current = false
    const concepts = parseKeyConcepts(activeModule?.key_concepts)
    const activeConceptTitle = concepts[currentConceptIndexRef.current || 0] || activeModule?.title
    const res = resolveBookPageSmart({
      content: rawText,
      conceptName: activeConceptTitle,
      capsuleTitle: activeModule?.title,
      preferPagesText: true,
    })
    const target = res.page || bookCurrentPage || 1
    if (target >= 1) {
      setBookCurrentPage(target)
    }
    setIsBookOpen(true)
    return target
  }

  // Guard to ensure loadModuleContext runs strictly once per module navigation
  const hasLoadedModuleContextRef = useRef<string | null>(null)

  // 1. Fetch exact module context, student profile, concept tracking & existing notes
  useEffect(() => {
    if (!userId || !moduleId) return
    const contextKey = `${userId}_${moduleId}`
    if (hasLoadedModuleContextRef.current === contextKey) return
    hasLoadedModuleContextRef.current = contextKey

    const supabase = createClient()

    async function loadModuleContext() {
      setIsLoadingLesson(true)
      try {
        // Security Invariant: Validate active authenticated user matches route userId
        const { data: authData } = await supabase.auth.getUser()
        if (!authData?.user || authData.user.id !== userId) {
          console.warn('[Classroom Guard] IDOR mismatch: current user is not authorized for this classroom URL.')
          router.replace('/login')
          return
        }

        // Fetch cached student profile & progress list
        const [profile, cachedAllProgress] = await Promise.all([
          getCachedUserProfile(supabase, userId),
          getCachedUserProgressList(supabase, userId),
        ])

        if (profile?.target_board) setStudentTargetBoard(profile.target_board)
        if (profile?.preferred_language) setStudentPreferredLanguage(profile.preferred_language)
        if (profile?.study_medium) setStudentStudyMedium(profile.study_medium)
        if (profile?.learning_pace) setStudentLearningPace(profile.learning_pace)
        if (profile?.learning_style) setStudentLearningStyle(profile.learning_style)
        if (profile?.career_aspiration) setStudentCareerAspiration(profile.career_aspiration)
        if (profile?.favorite_subject) setStudentFavoriteSubject(profile.favorite_subject)
        if (Array.isArray(profile?.strong_subjects)) setStudentStrongSubjects(profile.strong_subjects)
        if (Array.isArray(profile?.weak_subjects) && profile.weak_subjects.length > 0) {
          setStudentWeakSubjects(profile.weak_subjects)
        } else if (profile?.weak_area) {
          setStudentWeakSubjects([profile.weak_area])
        }

        if (typeof profile?.is_avatar_enabled === 'boolean') {
          setIsAvatarEnabled(profile.is_avatar_enabled)
        }

        let foundName = ''
        if (profile?.full_name?.trim()) {
          foundName = profile.full_name.trim()
        } else {
          const meta = authData?.user?.user_metadata
          foundName = (meta?.full_name || meta?.name || authData?.user?.email?.split('@')[0] || '').trim()
        }
        if (foundName) {
          setStudentName(foundName)
        }
        if (profile?.class_level) {
          setStudentProfileClassLevel(profile.class_level)
        }
        if (profile?.stream) {
          setStudentProfileStream(profile.stream)
        }
        const resolvedPrefLang = profile?.preferred_language || studentPreferredLanguage
        const faceId = typeof window !== 'undefined' ? localStorage.getItem('ai_tutor_selected_face_id') : null
        const savedVoice = profile?.preferred_teacher_voice
        const isHindiFamily = /hindi|hinglish/i.test(resolvedPrefLang || '')
        if (savedVoice && !(isHindiFamily && savedVoice === 'Charon')) {
          profileVoiceRef.current = savedVoice
          setPreferredVoice(savedVoice)
          setSelectedVoice(savedVoice as any)
        } else {
          const bestVoice = faceId ? resolveDefaultVoiceForAvatar(faceId, resolvedPrefLang) : 'Sola'
          profileVoiceRef.current = bestVoice
          setPreferredVoice(bestVoice)
          setSelectedVoice(bestVoice)
        }

        const urlMode = typeof window !== 'undefined' ? resolveLiveModeFromSearch(window.location.search) : { kind: 'standard' as const }

        // Server-authoritative class access check (blocks Main Course before launch & Crash Course days before scheduled date;
        // always opens Study Tool live studio when `?tool=` is valid)
        try {
          const toolQueryParam = urlMode.kind === 'tool' ? `&tool=${encodeURIComponent(urlMode.toolSlug)}` : ''
          const accessRes = await fetch(`/api/class/access?moduleId=${encodeURIComponent(moduleId)}${toolQueryParam}`)
          if (accessRes.ok) {
            const accessJson = await accessRes.json()
            if (typeof accessJson?.tokenBalance === 'number') {
              setLiveTokenBalance(accessJson.tokenBalance)
              dispatchTokenBalanceSync(accessJson.tokenBalance)
            }
            if (accessJson?.sessionLimits) {
              setSessionLimits(accessJson.sessionLimits)
            }
            if (accessJson && accessJson.allowed === false) {
              setAccessBlock({
                reason: accessJson.reason || 'blocked',
                message: accessJson.message || 'This lesson is currently locked.',
                scheduledDate: accessJson.scheduledDate,
                courseMode: accessJson.courseMode,
              })
              setIsLoadingLesson(false)
              setAccessChecked(true)
              return
            }
          }
        } catch {}
        finally {
          setAccessChecked(true)
        }

        // Dedicated study tools (Sketch Pad, Flowcharts, Flashcards, Quick Practice Cards, 3D Models)
        // must NEVER load a Crash Course syllabus module's notes, textbook pages, or resumption state.
        const hasToolParam = typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('tool')
        const isDedicatedToolSession =
          (urlMode.kind === 'tool' && urlMode.toolSlug !== 'last-minute-revision') ||
          (hasToolParam && (urlMode.kind !== 'tool' || urlMode.toolSlug !== 'last-minute-revision'))
        const isRealModuleId =
          !isDedicatedToolSession &&
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(moduleId)
        const mod = isRealModuleId ? await getCachedSyllabusModule(supabase, moduleId) : null

        if (!mod) {
          if (urlMode.kind === 'tool' || hasToolParam) {
            const sp = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams()
            const toolSlugForVirtual = urlMode.kind === 'tool' ? urlMode.toolSlug : String(sp.get('tool') || 'study-tool')
            const virtualTopic = (urlMode.kind === 'tool' ? urlMode.topic : sp.get('topic')) || 'Live Study Studio'
            const virtualSubject = (urlMode.kind === 'tool' ? urlMode.subject : sp.get('subject')) || 'Mathematics'
            const virtualMod = {
              id: moduleId,
              curriculum_id: '',
              order_index: 1,
              title: virtualTopic,
              subject: virtualSubject,
              class_level: profile?.class_level || 'Class 10',
              description: `Interactive live ${toolSlugForVirtual.replace(/-/g, ' ')} studio session`,
              key_concepts: [virtualTopic],
              estimated_minutes: 25,
              curriculums: null,
            }
            setActiveModule(virtualMod)
            setActiveCurriculum(null)
            setSiblingModules([])
            setIsLoadingLesson(false)
            return
          }
          console.warn('[Classroom] Module not found or relocated:', moduleId, '-> Redirecting to active module resolver')
          router.replace(`/dashboard/${userId}/class`)
          return
        } else {
          setActiveModule(mod)
          const curr = Array.isArray(mod.curriculums) ? mod.curriculums[0] : mod.curriculums
          setActiveCurriculum(curr)

          // Fetch Crash Course JSON & day spec (non-blocking 2.5s timeout, awaited in handleStartClass if still pending)
          try {
            const ccCtrl = typeof AbortController !== 'undefined' ? new AbortController() : null
            const ccTimer = ccCtrl ? setTimeout(() => ccCtrl.abort(), 2500) : null
            const ccClass = curr?.class_level || mod.class_level || profile?.class_level || 'Class 9'
            const ccSubj = (urlMode.kind === 'tool' && urlMode.subject) || curr?.category || mod.subject || 'Mathematics'
            const ccChap = (urlMode.kind === 'tool' && urlMode.topic) || curr?.title || mod.title || ''
            const ccDayParam = urlMode.kind === 'crashcourse' && urlMode.dayNumber ? `&day=${urlMode.dayNumber}` : ''
            crashCourseContextPromiseRef.current = fetch(
              `/api/crash-course/context?classLevel=${encodeURIComponent(ccClass)}&subject=${encodeURIComponent(ccSubj)}&chapter=${encodeURIComponent(ccChap)}&curriculumId=${encodeURIComponent(curr?.id || '')}${ccDayParam}`,
              ccCtrl ? { signal: ccCtrl.signal } : undefined
            )
              .then((r) => (r.ok ? r.json() : null))
              .then((ccJson) => {
                if (ccTimer) clearTimeout(ccTimer)
                if (ccJson?.success) {
                  crashCourseContextRef.current = {
                    daySpec: ccJson.daySpec || null,
                    chapterData: ccJson.chapterData || null,
                  }
                  const ccModPg = resolveExplicitModulePage(
                    mod,
                    currentConceptIndexRef.current || 0,
                    bookTotalPagesRef.current || 200,
                    crashCourseContextRef.current
                  )
                  if (ccModPg >= 1) {
                    setBookCurrentPage(ccModPg)
                  }
                }
              })
              .catch(() => {
                if (ccTimer) clearTimeout(ccTimer)
              })
          } catch {}

          // Resolve authentic textbook PDF for this chapter (never pass mod.order_index as chapterNumber!)
          const resolvedModChapterNum =
            curr?.order_index ||
            extractChapterNumber(String(curr?.title || '')) ||
            1
          const resolvedBook = resolveBookForChapter({
            classLevel: resolvedClassLevel || curr?.class_level || mod.class_level,
            category: resolvedSubject || curr?.category,
            chapterTitle: curr?.title || mod.title,
            chapterOrderIndex: resolvedModChapterNum,
            notesSourceFilename: curr?.notes_source_filename,
          })
          if (resolvedBook) {
            setBookPdfUrl(resolvedBook.pdfUrl)
            setBookTotalPages(resolvedBook.totalPages)
            bookTotalPagesRef.current = resolvedBook.totalPages
            bookPdfUrlRef.current = resolvedBook.pdfUrl
            setBookChapterTitle(curr?.title || `Chapter ${resolvedBook.chapterNumber} Textbook`)
            const modConcepts = parseKeyConcepts(mod.key_concepts)
            const initialConceptName = modConcepts[currentConceptIndexRef.current || 0] || mod.title
            const initialPage = resolveTargetPageForLesson({
              conceptName: initialConceptName,
              capsuleTitle: mod.title,
              chapterNumber: resolvedModChapterNum,
              classLevel: resolvedClassLevel || curr?.class_level || mod.class_level,
              subject: resolvedSubject || curr?.category || mod.subject,
              pdfPath: resolvedBook.pdfUrl,
              conceptIndex: currentConceptIndexRef.current || 0,
              totalConcepts: modConcepts.length || 1,
              moduleIndex: typeof mod.order_index === 'number' ? mod.order_index - 1 : 0,
              totalModules: 6,
              totalPages: resolvedBook.totalPages,
              allowApproximatePage: false,
            })
            const explicitModStartPage = resolveExplicitModulePage(
              mod,
              currentConceptIndexRef.current || 0,
              resolvedBook.totalPages,
              crashCourseContextRef.current
            )
            let resolvedStartPage = explicitModStartPage || initialPage || 1

            // Await verbatim extracted textbook pages on load (with 4s timeout) so book sync & full-chapter grounding are ready before session starts
            try {
              const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
              const timer = controller ? setTimeout(() => controller.abort(), 4000) : null
              const bookRes = await fetch(
                `/api/textbook/content?file=${encodeURIComponent(resolvedBook.pdfUrl)}&all=1`,
                controller ? { signal: controller.signal } : undefined
              )
              if (timer) clearTimeout(timer)
              const bookData = bookRes.ok ? await bookRes.json() : null
              if (Array.isArray(bookData?.pages) && bookData.pages.length > 0) {
                chapterTextbookPagesRef.current = bookData.pages
                const q = [initialConceptName, mod.title].filter(Boolean).join(' ')
                if (!explicitModStartPage && /\b(?:end-of-chapter|exercises?(?:\s*set)?|ex\.?|example|fig(?:ure)?\.?|solver)\b/i.test(q)) {
                  const hit = findBestTextbookPage(bookData.pages, q, { window: 1 })
                  if (hit && hit.score >= 42 && hit.bestPage >= 1 && hit.bestPage <= resolvedBook.totalPages) {
                    resolvedStartPage = hit.bestPage
                  }
                }
              }
            } catch {}

            setBookCurrentPage(resolvedStartPage)
            // Keep textbook synced silently on the right page; student opens it via the Textbook button whenever desired.
          }

          // Load or generate structured visual lesson plan
          if (mod.visual_lesson_plan && typeof mod.visual_lesson_plan === 'object' && Array.isArray(mod.visual_lesson_plan.steps)) {
            setLessonManifest(mod.visual_lesson_plan)
          } else {
            const generatedPlan = generateVisualLessonPlanForCapsule(
              {
                moduleId: mod.id,
                order_index: mod.order_index,
                title: mod.title,
                description: mod.description,
                subtopics: mod.subtopics || [],
                key_concepts: mod.key_concepts || [],
                worked_examples: mod.worked_examples || [],
                common_misconceptions: mod.common_misconceptions || [],
                board: resolvedBoard,
                class_level: resolvedClassLevel,
                category: resolvedSubject,
              },
              {
                textbookName: `${resolvedBoard} Official Curriculum`,
              }
            )
            const mergedPlan = {
              ...generatedPlan,
              ...(mod.visual_lesson_plan || {}),
              steps: mod.visual_lesson_plan?.steps || generatedPlan.steps,
            }
            setLessonManifest(mergedPlan)
          }

          // Fetch all sibling modules in this curriculum for flexible progression (from cache)
          if (mod.curriculum_id) {
            const sibs = await getCachedSiblingModules(supabase, mod.curriculum_id)
            setSiblingModules(sibs || [])
            if (resolvedBook && sibs && sibs.length > 0) {
              const explicitModPageNow = resolveExplicitModulePage(
                mod,
                currentConceptIndexRef.current || 0,
                resolvedBook.totalPages,
                crashCourseContextRef.current
              )
              if (explicitModPageNow >= 1) {
                setBookCurrentPage(explicitModPageNow)
              } else {
                const modConcepts = parseKeyConcepts(mod.key_concepts)
                const initialConceptName = modConcepts[currentConceptIndexRef.current || 0] || mod.title
                const pageWithSibs = resolveTargetPageForLesson({
                  conceptName: initialConceptName,
                  capsuleTitle: mod.title,
                  chapterNumber: resolvedModChapterNum,
                  classLevel: resolvedClassLevel || curr?.class_level || mod.class_level,
                  subject: resolvedSubject || curr?.category || mod.subject,
                  pdfPath: resolvedBook.pdfUrl,
                  conceptIndex: currentConceptIndexRef.current || 0,
                  totalConcepts: modConcepts.length || 1,
                  moduleIndex: typeof mod.order_index === 'number' ? mod.order_index - 1 : 0,
                  totalModules: sibs.length,
                  totalPages: resolvedBook.totalPages,
                  allowApproximatePage: false,
                })
                if (pageWithSibs) setBookCurrentPage(pageWithSibs)
              }
            }
          }

          // Fetch next chapter in the same class and category (ordered sequentially from cache)
          if (curr && curr.class_level && curr.category) {
            const nextInfo = await getCachedNextChapterInfo(supabase, {
              classLevel: curr.class_level,
              category: curr.category,
              currentOrderIndex: typeof curr.order_index === 'number' ? curr.order_index : 1,
              board: curr.board,
              courseMode:
                curr.course_mode === 'crash_course'
                  ? 'crash_course'
                  : curr.course_mode === 'full_syllabus'
                  ? 'full_syllabus'
                  : undefined,
            })
            if (nextInfo) {
              setNextChapterInfo(nextInfo)
            }
          }
        }

        // Helper to seed per-concept image tracking from persisted whiteboard pages (strict 1-image cap across reloads)
        const seedImageCountsFromPages = (pages: any[]) => {
          if (!Array.isArray(pages)) return
          pages.forEach((p: any, pIdx: number) => {
            const imgCount = Array.isArray(p?.elements)
              ? p.elements.filter((el: any) => el && !el.isDeleted && el.type === 'image' && el.customData?.isImageCard).length
              : 0
            if (imgCount > 0) {
              imagesRenderedPerConceptRef.current.set(pIdx, imgCount)
              imageSlotClaimedPerConceptRef.current.add(pIdx)
              renderedVisualConceptsRef.current.add(pIdx)
            }
          })
        }

        // 1. Instant local session restoration
        let hasRestoredCachedSession = false
        let cachedSessionSnapshot: any = null
        if (moduleId) {
          pruneExpiredSessions()
          try {
            const rawPages = localStorage.getItem(`whiteboard_pages_${moduleId}`)
            if (rawPages) seedImageCountsFromPages(JSON.parse(rawPages))
          } catch {}
          const cachedSession = loadSessionState(moduleId)
          if (cachedSession) {
            cachedSessionSnapshot = cachedSession
            hasRestoredCachedSession = true
            if (typeof cachedSession.currentConceptIndex === 'number') {
              currentConceptIndexRef.current = cachedSession.currentConceptIndex
              setCurrentConceptIndex(cachedSession.currentConceptIndex)
            }
            if (Array.isArray(cachedSession.completedConcepts) && cachedSession.completedConcepts.length > 0) {
              completedConceptsRef.current = cachedSession.completedConcepts
              setCompletedConcepts(cachedSession.completedConcepts)
            }
            if (cachedSession.lastCoveredConcept) {
              setLastCoveredConcept(cachedSession.lastCoveredConcept)
            }
            if (cachedSession.currentStage) {
              pedagogicalStateManager?.setStage?.(cachedSession.currentStage as any)
            }
            if (cachedSession.hasPendingQuestion) {
              isAwaitingStudentAnswerRef.current = true
              setIsAwaitingStudentAnswer(true)
              setAwaitingStudentAnswer(true)
            }
            if (Array.isArray(cachedSession.recentTranscripts) && cachedSession.recentTranscripts.length > 0) {
              restoredTranscriptTailRef.current = cachedSession.recentTranscripts
            }
            if (typeof cachedSession.chalkboardPageIndex === 'number') {
              setTimeout(() => {
                chalkboardRef.current?.goToPage?.(cachedSession.chalkboardPageIndex)
              }, 350)
            }
            setIsPaused(true)
          }
        }

        // Fetch cached top AI student memories & module progress in parallel
        const [mems, progress] = await Promise.all([
          userId ? getCachedUserMemories(supabase, userId, 5).catch(() => []) : Promise.resolve([]),
          getCachedModuleProgress(supabase, userId, moduleId),
        ])
        if (mems && mems.length > 0) {
          const mapped = mems.map((m: any) => ({ ...m, memory_text: m.content || m.memory_text || '', category: m.memory_type || m.category || '' }))
          setUserMemories(mapped)
        }

        if (progress) {
          const dbResume = progress.visual_progress?.resumeState || null
          const dbResumeTs = dbResume?.savedAt ? Date.parse(dbResume.savedAt) : 0
          const localTs = cachedSessionSnapshot?.updatedAt || 0
          const preferDbResume = !hasRestoredCachedSession || (dbResumeTs > localTs && dbResumeTs > 0)

          const dbConceptIdx =
            typeof dbResume?.currentConceptIndex === 'number'
              ? dbResume.currentConceptIndex
              : typeof progress.current_concept_index === 'number'
              ? progress.current_concept_index
              : null
          if (dbConceptIdx !== null) {
            const currentCached = currentConceptIndexRef.current
            if (preferDbResume || dbConceptIdx > currentCached) {
              currentConceptIndexRef.current = dbConceptIdx
              setCurrentConceptIndex(dbConceptIdx)
            }
          }
          if (preferDbResume && dbResume?.currentStage) {
            pedagogicalStateManager?.setStage?.(dbResume.currentStage as any)
          }
          if (preferDbResume && dbResume?.hasPendingQuestion) {
            isAwaitingStudentAnswerRef.current = true
            setIsAwaitingStudentAnswer(true)
            setAwaitingStudentAnswer(true)
          }
          if (
            preferDbResume &&
            Array.isArray(dbResume?.recentTranscripts) &&
            dbResume.recentTranscripts.length > 0
          ) {
            restoredTranscriptTailRef.current = dbResume.recentTranscripts
          }
          if (
            progress.is_paused ||
            progress.visual_progress?.isPaused ||
            (dbConceptIdx !== null && dbConceptIdx > 0) ||
            (typeof progress.chapter_notes === 'string' && progress.chapter_notes.trim().length > 20)
          ) {
            setIsPaused(true)
          }
          if (Array.isArray(progress.completed_concepts)) {
            const dbLoaded = parseKeyConcepts(progress.completed_concepts)
            const keepAheadLocal =
              hasRestoredCachedSession &&
              typeof cachedSessionSnapshot?.currentConceptIndex === 'number' &&
              cachedSessionSnapshot.currentConceptIndex >= (progress.current_concept_index ?? 0)
            const mergedCompleted = keepAheadLocal
              ? Array.from(new Set([...dbLoaded, ...(completedConceptsRef.current || [])]))
              : dbLoaded
            completedConceptsRef.current = mergedCompleted
            setCompletedConcepts(mergedCompleted)
          }
          if (progress.last_covered_concept) {
            setLastCoveredConcept((prev) => (prev === progress.last_covered_concept ? prev : progress.last_covered_concept))
          }
          const cachedLocalNotes = getCachedBoardNotes(userId, moduleId)
          const hasFreshLocalNotes = cachedLocalNotes?.fullSummary && cachedLocalNotes.fullSummary.trim().length > 10

          if (progress.chapter_notes && !hasFreshLocalNotes) {
            setChapterNotes((prev) => (prev === progress.chapter_notes ? prev : progress.chapter_notes))
          }

          // Restore whiteboard state cleanly to exact concept page
          if (typeof window !== 'undefined' && moduleId) {
            const localRaw = localStorage.getItem(`whiteboard_pages_${moduleId}`)
            const hasLocalPages = Boolean(localRaw && localRaw.length > 50)
            const targetRestorePageIdx = currentConceptIndexRef.current || 0

            if (progress.visual_progress?.whiteboard_pages && Array.isArray(progress.visual_progress.whiteboard_pages)) {
              seedImageCountsFromPages(progress.visual_progress.whiteboard_pages)
              if (!hasLocalPages || preferDbResume) {
                try {
                  localStorage.setItem(`whiteboard_pages_${moduleId}`, JSON.stringify(progress.visual_progress.whiteboard_pages))
                  if (progress.visual_progress.whiteboard_files) {
                    localStorage.setItem(`whiteboard_pages_${moduleId}_files`, JSON.stringify(progress.visual_progress.whiteboard_files))
                  }
                } catch {}
                setTimeout(() => {
                  chalkboardRef.current?.restoreBoardState?.(
                    progress.visual_progress.whiteboard_pages,
                    progress.visual_progress.whiteboard_files,
                    targetRestorePageIdx
                  )
                }, 250)
              } else {
                setTimeout(() => {
                  chalkboardRef.current?.goToPage?.(targetRestorePageIdx)
                }, 250)
              }
            } else if (!hasLocalPages && progress.chapter_notes) {
              setTimeout(() => {
                if (chalkboardRef.current && progress.chapter_notes) {
                  chalkboardRef.current.rewriteNotes?.(progress.chapter_notes)
                }
              }, 600)
            } else if (hasLocalPages) {
              setTimeout(() => {
                chalkboardRef.current?.goToPage?.(targetRestorePageIdx)
              }, 250)
            }
          }
          if (progress.status === 'completed' || progress.completed_at) {
            setIsCompletedBefore(true)
            setModuleCompletedSuccess(true)
          }
          if (progress.visual_progress && typeof progress.visual_progress.currentStepIndex === 'number') {
            setActiveVisualStepIndex((prev) => (prev === progress.visual_progress.currentStepIndex ? prev : progress.visual_progress.currentStepIndex))
          }
        }
      } catch (err) {
        console.error('Error loading module context:', err)
      } finally {
        setIsLoadingLesson(false)
      }
    }

    if (userId && moduleId) {
      // Restore from instant local cache if present
      const cachedNotes = getCachedBoardNotes(userId, moduleId)
      if (cachedNotes?.fullSummary) {
        setChapterNotes(cachedNotes.fullSummary)
        setLatestBoardSummary(cachedNotes.fullSummary)
        lastSentBoardNotesRef.current = cachedNotes.fullSummary
      }

      loadModuleContext().then(() => {
        setTimeout(() => {
          triggerBackgroundSvgPregeneration(currentConceptIndexRef.current)
        }, 800)
      })
    }
  }, [userId, moduleId])

  // Trigger initial visual/graph ONLY after loading completes and ONLY if current concept page doesn't already have restored content/image
  useEffect(() => {
    if (isLoadingLesson || !activeModule?.id) return
    if (typeof window !== 'undefined' && resolveLiveModeFromSearch(window.location.search).kind === 'tool') {
      return
    }
    const timer = setTimeout(() => {
      const idx = currentConceptIndexRef.current
      if ((imagesRenderedPerConceptRef.current.get(idx) || 0) >= 1 || imageSlotClaimedPerConceptRef.current.has(idx)) {
        return
      }
      autoTriggerVisualForConcept(idx)
    }, 350)
    return () => clearTimeout(timer)
  }, [activeModule?.id, isLoadingLesson])

  // 1c. Zero-loss page unload handler: flush session resume state + chalkboard notes on tab close or route transition
  useEffect(() => {
    const handleUnload = () => {
      if (!userId || !moduleId) return
      const liveNotes = (chalkboardRef.current?.getBoardSummary()?.fullSummary || latestBoardSummary || chapterNotes || '').trim()
      const idxNow = currentConceptIndexRef.current
      const tailTranscripts = (transcriptsRef.current || []).slice(-6).map((t) => ({ sender: t.sender, text: t.text }))
      let wbPages: any = undefined
      let wbFiles: any = undefined
      try {
        const rawPages = localStorage.getItem(`whiteboard_pages_${moduleId}`)
        if (rawPages) wbPages = JSON.parse(rawPages)
        const rawFiles = localStorage.getItem(`whiteboard_pages_${moduleId}_files`)
        if (rawFiles) wbFiles = JSON.parse(rawFiles)
      } catch {}

      saveSessionState(moduleId, {
        currentConceptIndex: idxNow,
        completedConcepts: completedConceptsRef.current || [],
        currentStage: pedagogicalStateManager?.getStage?.() || 'REAL_LIFE_INTUITION',
        chalkboardPageIndex: chalkboardRef.current?.getCurrentPageIndex?.() ?? idxNow,
        lastCoveredConcept,
        chapterNotes: liveNotes,
        hasPendingQuestion: Boolean(isAwaitingStudentAnswerRef.current),
        isPaused: true,
        recentTranscripts: tailTranscripts,
      })

      const cached = getCachedBoardNotes(userId, moduleId)
      const notesOut = liveNotes || cached?.fullSummary || ''
      if (notesOut || wbPages || idxNow > 0 || (completedConceptsRef.current?.length || 0) > 0) {
        const payload = JSON.stringify({
          userId,
          moduleId,
          notesText: cached?.notesText || notesOut,
          roughText: cached?.roughText,
          fullSummary: notesOut,
          currentConceptIndex: idxNow,
          completedConcepts: completedConceptsRef.current || [],
          lastCoveredConcept,
          status: isCompletedBefore || moduleCompletedSuccess ? 'completed' : 'in_progress',
          visualProgress: {
            currentStepIndex: activeVisualStepIndex,
            completedStepIds: [],
            whiteboard_pages: wbPages || [],
            whiteboard_files: wbFiles || {},
            lastActiveAt: new Date().toISOString(),
            isPaused: true,
            resumeState: {
              currentConceptIndex: idxNow,
              currentStage: pedagogicalStateManager?.getStage?.() || 'REAL_LIFE_INTUITION',
              hasPendingQuestion: Boolean(isAwaitingStudentAnswerRef.current),
              lastCoveredConcept,
              recentTranscripts: tailTranscripts,
              savedAt: new Date().toISOString(),
            },
          },
        })

        if (cached) {
          setCachedBoardNotes({ ...cached, isDirty: false })
        }

        let sent = false
        if (typeof navigator !== 'undefined' && navigator.sendBeacon) {
          try {
            const blob = new Blob([payload], { type: 'application/json' })
            sent = navigator.sendBeacon('/api/student/progress', blob)
          } catch {}
        }
        if (!sent && typeof fetch !== 'undefined') {
          try {
            fetch('/api/student/progress', {
              method: 'POST',
              body: payload,
              headers: { 'Content-Type': 'application/json' },
              keepalive: true,
            }).catch(() => {})
          } catch {}
        }
      }
      dispatchFocusSessionEndRef.current?.(Boolean(isCompletedBefore || moduleCompletedSuccess), true)
    }

    window.addEventListener('beforeunload', handleUnload)
    window.addEventListener('pagehide', handleUnload)
    return () => {
      window.removeEventListener('beforeunload', handleUnload)
      window.removeEventListener('pagehide', handleUnload)
    }
  }, [userId, moduleId, isCompletedBefore, moduleCompletedSuccess])

  // 2. Synchronize AI spoken directives to Green Chalkboard and 3D Simulation Viewport
  useEffect(() => {
    if (transcripts.length === 0) return

    const latest = transcripts[transcripts.length - 1]
    if (latest && latest.sender === 'teacher') {
      if (TUTOR_ADVANCE_ASK_RE.test(latest.text || '')) {
        tutorAdvanceOfferAtRef.current = Date.now()
        pedagogicalStateManager?.markTutorOfferedAdvance?.(true)
      }
      if (chalkboardRef.current) {
        // Pass transcript ID so GreenChalkboard executes each tag once as streaming chunks arrive
        chalkboardRef.current.handleAiDirective(latest.text, latest.id)
      }

      // Directives execution tracking to prevent repeated triggers during text streaming
      const transcriptId = latest.id || 'turn'

      // Check for [SCENE: <sceneType> | <parameters>], [UPDATE_SCENE: ...], [QUESTION...], [VERDICT...] via balanced scanner
      const balancedDirs = extractBracketDirectives(latest.text)
      for (const dir of balancedDirs) {
        const key = `${transcriptId}:${dir.tagType}:${dir.payload}`
        if (executedSceneDirectivesRef.current.has(key)) continue
        if (dir.tagType === 'SCENE') {
          executedSceneDirectivesRef.current.add(key)
          const pipeIdx = dir.payload.indexOf('|')
          const rawType = (pipeIdx !== -1 ? dir.payload.slice(0, pipeIdx) : dir.payload).trim()
          const rawParams = pipeIdx !== -1 ? dir.payload.slice(pipeIdx + 1).trim() : ''
          const resolvedType = resolveSceneType(rawType)
          const parsedParams = parseSceneParams(rawParams)
          setActiveSceneType(resolvedType)
          setActiveSceneParams(parsedParams)
        } else if (dir.tagType === 'UPDATE_SCENE') {
          executedSceneDirectivesRef.current.add(key)
          const updateParams = parseSceneParams(dir.payload)
          setActiveSceneParams((prev) => ({ ...prev, ...updateParams }))
        } else if (dir.tagType === 'QUESTION' || dir.tagType === 'CHECKPOINT_QUESTION' || dir.tagType === 'BOARD_QUESTION') {
          executedSceneDirectivesRef.current.add(key)
          isAwaitingStudentAnswerRef.current = true
          setIsAwaitingStudentAnswer(true)
          hasUserRespondedSinceQuestionRef.current = false
          setAwaitingStudentAnswer(true)
        } else if (dir.tagType === 'VERDICT' || dir.tagType === 'ANSWER_VERDICT' || dir.tagType === 'CORRECTION') {
          executedSceneDirectivesRef.current.add(key)
          isAwaitingStudentAnswerRef.current = false
          setIsAwaitingStudentAnswer(false)
          setAwaitingStudentAnswer(false)
          isReviewingVerdictRef.current = true
          setIsReviewingVerdict(true)
        }
      }

      // Check for [CLOSE_SCENE]
      if (latest.text.includes('[CLOSE_SCENE]')) {
        const key = `${transcriptId}:[CLOSE_SCENE]`
        if (!executedSceneDirectivesRef.current.has(key)) {
          executedSceneDirectivesRef.current.add(key)
          setActiveSceneType(null)
        }
      }

      // Check for visual events (via parseVisualEventFromDirective)
      const parsedVisualEvent = parseVisualEventFromDirective(latest.text, latest.id)
      if (parsedVisualEvent) {
        const visualKey = `${transcriptId}:visual:${parsedVisualEvent.action}:${JSON.stringify(parsedVisualEvent.parameters)}`
        if (!executedSceneDirectivesRef.current.has(visualKey)) {
          executedSceneDirectivesRef.current.add(visualKey)
          handleVisualAction(parsedVisualEvent.action, parsedVisualEvent.parameters)
        }
      }

      // Check for tool-call style question / verdict mentions in transcript
      const questionMatches = Array.from(latest.text.matchAll(/write_chalkboard\s*\(\s*(?:action\s*=\s*)?["']?(?:draw_question|question)["']?/gi))
      for (const qm of questionMatches) {
        const tag = qm[0]
        const key = `${transcriptId}:${tag}`
        if (!executedSceneDirectivesRef.current.has(key)) {
          executedSceneDirectivesRef.current.add(key)
          isAwaitingStudentAnswerRef.current = true
          setIsAwaitingStudentAnswer(true)
          hasUserRespondedSinceQuestionRef.current = false
          setAwaitingStudentAnswer(true)
        }
      }

      const verdictMatches = Array.from(latest.text.matchAll(/write_chalkboard\s*\(\s*(?:action\s*=\s*)?["']?(?:draw_answer_verdict|answer_verdict|verdict)["']?/gi))
      for (const vm of verdictMatches) {
        const tag = vm[0]
        const key = `${transcriptId}:${tag}`
        if (!executedSceneDirectivesRef.current.has(key)) {
          executedSceneDirectivesRef.current.add(key)
          isAwaitingStudentAnswerRef.current = false
          setIsAwaitingStudentAnswer(false)
          setAwaitingStudentAnswer(false)
          isReviewingVerdictRef.current = true
          setIsReviewingVerdict(true)
        }
      }

      // Directives and tool calls like concept_completed handled via onChalkboardToolCall
      // Transcript matching for [CONCEPT_DONE] is intentionally omitted to avoid premature advancement from verbal mentions.
    } else if (latest && latest.sender === 'user') {
      const userText = (latest.text || '').trim().toLowerCase()
      if (
        userText.startsWith('[') ||
        userText.startsWith('[transition') ||
        userText.startsWith('[session') ||
        userText.startsWith('[student question') ||
        userText.startsWith('[student requested')
      ) {
        return // Never parse internal system transition prompts as student commands!
      }

      // Accept single-letter MCQ answers (A-D), digits, Hindi script, or >=2 char tokens
      if (!/^[a-d]$|[a-zA-Z0-9\u0900-\u097F]{2,}|\d/i.test(userText)) {
        return // Ignore spurious background-noise punctuation or single-char non-MCQ ASR artifacts
      }

      const transcriptId = latest.id || `user_${latest.timestamp || Date.now()}`

      if (isPauseIntent(userText)) {
        const pauseKey = `${transcriptId}:pause`
        if (!executedSceneDirectivesRef.current.has(pauseKey)) {
          executedSceneDirectivesRef.current.add(pauseKey)
          handlePauseClassRef.current?.()
          return
        }
      }

      if (isResumeIntent(userText) && isPaused) {
        const resumeKey = `${transcriptId}:resume`
        if (!executedSceneDirectivesRef.current.has(resumeKey)) {
          executedSceneDirectivesRef.current.add(resumeKey)
          void handleResumeClassRef.current?.()
          return
        }
      }

      // Unified wait/more-time & board/graph adjustment guard: NEVER unlock waiting gate
      if (isNeedTimeIntent(userText) && !isRepeatIntent(userText) && !isDontUnderstandIntent(userText)) {
        hasUserRespondedSinceQuestionRef.current = false
        isAwaitingStudentAnswerRef.current = true
        setIsAwaitingStudentAnswer(true)
        setAwaitingStudentAnswer(true)
        return
      }
      if (
        isAwaitingStudentAnswerRef.current &&
        isBoardOrGraphAdjustmentRequest(userText) &&
        !isRepeatIntent(userText) &&
        !isDontUnderstandIntent(userText) &&
        !isSolveItIntent(userText)
      ) {
        hasUserRespondedSinceQuestionRef.current = false
        isAwaitingStudentAnswerRef.current = true
        setIsAwaitingStudentAnswer(true)
        setAwaitingStudentAnswer(true)
        return
      }

      // Student genuinely spoke or typed a response -> unlock wait-for-student gate cleanly
      hasUserRespondedSinceQuestionRef.current = true
      setAwaitingStudentAnswer(false)
      if (isSolveItIntent(userText) || isExplainStepByStepIntent(userText) || /\b(?:solve|batao|solution|explain|help|don'?t know|samajh nahi)\b/i.test(userText)) {
        isAwaitingStudentAnswerRef.current = false
        setIsAwaitingStudentAnswer(false)
      } else if (isGiveHintIntent(userText)) {
        // Keep waiting for student answer after hint
        isAwaitingStudentAnswerRef.current = true
        setIsAwaitingStudentAnswer(true)
      }

      const hasDoubtKeyword = /\b(?:doubt|douth|douts|dought|daoubt|daot|shanka|confus|unclear|samajh\s*nahi)\b/i.test(userText)
      const isPureNextCommand =
        isExplicitNextConceptIntent(userText) &&
        !isRepeatIntent(userText) &&
        !isDontUnderstandIntent(userText) &&
        !hasDoubtKeyword

      if (!isPureNextCommand && (isStudentQuestionOrDoubt(userText) || isRepeatIntent(userText) || isDontUnderstandIntent(userText))) {
        hasConfirmedUnderstandingRef.current = false
        studentHasActiveDoubtRef.current = true
        lastVerdictStatusRef.current = 'neutral'
        isAwaitingStudentAnswerRef.current = false
        setIsAwaitingStudentAnswer(false)
        const doubtVisualKey = `${transcriptId}:doubt_visual`
        if (!executedSceneDirectivesRef.current.has(doubtVisualKey)) {
          executedSceneDirectivesRef.current.add(doubtVisualKey)
          unlockConfusionVisualsForConcept(currentConceptIndexRef.current, userText)
        }
      } else if (isPureNextCommand || isConfirmationOrNextIntent(userText)) {
        studentHasActiveDoubtRef.current = false
        hasConfirmedUnderstandingRef.current = true
        doubtClearedAtMsgCountRef.current = transcriptsRef.current.length
      }

      const userKey = `${transcriptId}:user_ack`
      const confirmedAdvanceOffer =
        !hasDoubtKeyword &&
        !isRepeatIntent(userText) &&
        !isDontUnderstandIntent(userText) &&
        !isStudentQuestionOrDoubt(userText) &&
        didTutorJustAskToAdvance() &&
        isConfirmationOrNextIntent(userText)

      if (!executedSceneDirectivesRef.current.has(userKey)) {
        if (isPureNextCommand || confirmedAdvanceOffer) {
          executedSceneDirectivesRef.current.add(userKey)
          hasConfirmedUnderstandingRef.current = true
          studentHasActiveDoubtRef.current = false
          doubtClearedAtMsgCountRef.current = transcriptsRef.current.length
          lastVerdictStatusRef.current = 'correct'
          isReviewingVerdictRef.current = false
          setIsReviewingVerdict(false)
          isAwaitingStudentAnswerRef.current = false
          setIsAwaitingStudentAnswer(false)
          pedagogicalStateManager?.handleUserCommand?.('next concept', true)
          // advanceToNextConcept (inside handleConceptDone) dispatches the single concept transition prompt.
          handleConceptDoneRef.current?.('EXPLICIT_USER_ADVANCE')
        }
      }
    }
  }, [transcripts, lessonManifest, activeModule])

  // Automatically sync docked textbook page whenever active concept changes or module finishes loading
  useEffect(() => {
    const totalPgs = bookTotalPagesRef.current || bookTotalPages
    if (!activeModule || !totalPgs) return
    const syncKey = `${activeModule.id}::${currentConceptIndex}`
    if (lastAutoSyncedBookConceptKeyRef.current !== syncKey) {
      lastAutoSyncedBookConceptKeyRef.current = syncKey
      manualBookPageLockRef.current = false
    } else if (manualBookPageLockRef.current) {
      return
    }
    const keyConceptsList = parseKeyConcepts(activeModule?.key_concepts)
    const currConceptTitle = keyConceptsList[currentConceptIndex] || activeModule?.title
    const resolved = resolveBookPageSmart({
      conceptName: currConceptTitle,
      capsuleTitle: activeModule?.title,
      conceptIndex: currentConceptIndex,
      totalConcepts: Math.max(1, keyConceptsList.length),
      moduleIndex: typeof activeModule?.order_index === 'number' ? activeModule.order_index - 1 : 0,
      totalModules: Math.max(1, siblingModules.length),
    })
    if (resolved.page && resolved.page >= 1 && resolved.page <= totalPgs) {
      setBookCurrentPage((prev) => (prev === resolved.page ? prev : resolved.page))
    }
  }, [currentConceptIndex, activeModule?.id, bookTotalPages, siblingModules.length, resolveBookPageSmart])

  // Auto-scroll docked textbook when tutor directs student to a verified page, exercise, or figure in live speech
  useEffect(() => {
    if (transcripts.length === 0) return
    const lastTr = transcripts[transcripts.length - 1]
    if (lastTr && lastTr.sender === 'teacher' && lastTr.text) {
      const text = lastTr.text
      const trKey = `${lastTr.id || transcripts.length}:${text.slice(0, 120)}`
      if (lastBookSyncedTrKeyRef.current === trKey) return
      lastBookSyncedTrKeyRef.current = trKey
      if (/\bpractice\s+(?:question|problem)\b/i.test(text)) return
      const totalPgs = bookTotalPagesRef.current || bookTotalPages
      if (totalPgs) {
        if (/\b(?:open\s+page|look\s+at\s+page|page\s+\d+|pg\.?\s*\d+|exercise(?:\s*set)?\s*\d+|end-of-chapter\s+exercises?|example\s+\d+|fig(?:ure)?\.?\s*\d+\.\d+)\b/i.test(text)) {
          const keyConceptsList = parseKeyConcepts(activeModule?.key_concepts)
          const currConceptTitle = keyConceptsList[currentConceptIndexRef.current || 0] || activeModule?.title
          const resolved = resolveBookPageSmart({
            content: text,
            conceptName: currConceptTitle,
            capsuleTitle: activeModule?.title,
            conceptIndex: currentConceptIndexRef.current || 0,
            totalConcepts: keyConceptsList.length || 1,
            moduleIndex: typeof activeModule?.order_index === 'number' ? activeModule.order_index - 1 : 0,
            totalModules: Math.max(1, siblingModules.length),
          })
          if (resolved.page && resolved.page >= 1 && resolved.page <= totalPgs) {
            manualBookPageLockRef.current = false
            setBookCurrentPage((prev) => (prev === resolved.page ? prev : resolved.page))
          }
        }
      }
    }
  }, [transcripts, activeModule?.id, siblingModules.length, resolveBookPageSmart])

  // Helper to auto-save visual timeline progress WITHOUT wiping whiteboard_pages or resumeState
  const saveVisualProgressToSupabase = async (stepIndex: number, completedStepIds: string[]) => {
    setActiveVisualStepIndex(stepIndex)
    if (!userId || !moduleId) return
    try {
      let wbPages: any = undefined
      let wbFiles: any = undefined
      if (typeof window !== 'undefined') {
        try {
          const rawP = localStorage.getItem(`whiteboard_pages_${moduleId}`)
          if (rawP) wbPages = JSON.parse(rawP)
          const rawF = localStorage.getItem(`whiteboard_pages_${moduleId}_files`)
          if (rawF) wbFiles = JSON.parse(rawF)
        } catch {}
      }
      const supabase = createClient()
      const { error } = await supabase.from('user_progress').upsert(
        {
          user_id: userId,
          syllabus_module_id: moduleId,
          visual_progress: {
            currentStepIndex: stepIndex,
            completedStepIds,
            ...(Array.isArray(wbPages) ? { whiteboard_pages: wbPages } : {}),
            ...(wbFiles ? { whiteboard_files: wbFiles } : {}),
            isPaused: Boolean(isPausedRef.current),
            resumeState: {
              currentConceptIndex: currentConceptIndexRef.current,
              currentStage: pedagogicalStateManager?.getStage?.() || 'REAL_LIFE_INTUITION',
              hasPendingQuestion: Boolean(isAwaitingStudentAnswerRef.current),
              lastCoveredConcept,
              recentTranscripts: (transcriptsRef.current || []).slice(-6).map((t) => ({ sender: t.sender, text: t.text })),
              savedAt: new Date().toISOString(),
            },
            lastActiveAt: new Date().toISOString(),
          },
        },
        { onConflict: 'user_id,syllabus_module_id' }
      )
      if (error && error.code !== '42703') {
        console.warn('Notice saving visual progress:', error.message)
      }
    } catch (err: any) {
      if (err?.code !== '42703') {
        console.warn('Notice auto-saving visual progress:', err)
      }
    }
  }

  // Helper to handle visual stage actions from Gemini Live
  const handleVisualAction = (action: string, params: Record<string, any>) => {
    // 1. Dispatch through non-blocking event queue
    VisualEventQueue.getInstance().dispatchEvent(
      action as any,
      params,
      typeof params.stepIndex === 'number' ? params.stepIndex : undefined
    )

    // 2. Synchronize classroom state
    if (action === 'SHOW_SCENE') {
      const rawSceneName = (params.sceneType || params.scene || params.value || '').toLowerCase()
      if (rawSceneName) {
        const resolved = resolveSceneType(rawSceneName)
        setActiveSceneType(resolved)
        const extraParams = { ...params }
        delete (extraParams as any).sceneType
        delete (extraParams as any).scene
        delete (extraParams as any).value
        const sceneParams = params.parameters || params.params || extraParams
        setActiveSceneParams(sceneParams)
      }
    } else if (action === 'UPDATE_SCENE') {
      setActiveSceneParams((prev) => ({ ...prev, ...(params.parameters || params.params || params || {}) }))
    } else if (action === 'CLOSE_SCENE') {
      setActiveSceneType(null)
    } else if (action === 'SHOW_MEDIA') {
      const stepIdx = typeof params.stepIndex === 'number' ? params.stepIndex : params.step
      if (typeof stepIdx === 'number' && lessonManifest && stepIdx >= 0 && stepIdx < lessonManifest.steps.length) {
        setActiveVisualStepIndex(stepIdx)
        const step = lessonManifest.steps[stepIdx]
        if (step.type === 'GRAPH') {
          const gExpr = step.content.graph?.expression || (activeModule?.visual_lesson_plan as any)?.interactive_math_formula || 'x^2 - 3x - 4'
          const cleanFormula = gExpr.replace(/^(?:y|f\(x\))\s*=\s*/i, '').trim()
          const domain = step.content.graph?.domain || [-4, 6]
          const range = step.content.graph?.range || [-8, 8]
          setActiveGraph({
            formula: cleanFormula,
            domain: [Number(domain[0]), Number(domain[1])],
            range: [Number(range[0]), Number(range[1])],
            title: step.content.graph?.title || step.title || 'Mathematical Graph',
          })
          chalkboardRef.current?.drawGraph(step.content.graph?.title || 'linear')
        } else if (step.type === 'DIAGRAM') {
          chalkboardRef.current?.handleAiDirective(`[DIAGRAM: ${step.title}]`)
        } else {
          chalkboardRef.current?.drawFlowchart?.(`${step.title} -> Core Concept Formulation -> Board Application`)
        }
      } else if (params.title) {
        chalkboardRef.current?.drawFlowchart?.(`${params.title} -> Socratic Progression`)
      }
    } else if (action === 'UPDATE_GRAPH') {
      const stepIdx = typeof params.stepIndex === 'number' ? params.stepIndex : params.step
      if (typeof stepIdx === 'number' && lessonManifest && stepIdx >= 0 && stepIdx < lessonManifest.steps.length) {
        setActiveVisualStepIndex(stepIdx)
      }
      chalkboardRef.current?.drawGraph(params.type || params.title || 'linear')
    } else if (action === 'REVEAL_DIAGRAM_STEP') {
      // Dispatched via VisualEventQueue
    } else if (action === 'PLAY_ANIMATION' || action === 'PAUSE_MEDIA') {
      // Dispatched via VisualEventQueue
    } else if (action === 'ASK_CHECK') {
      if (lessonManifest) {
        const checkIdx = lessonManifest.steps.findIndex((s) => s.type === 'QUICK_CHECK')
        if (checkIdx !== -1) setActiveVisualStepIndex(checkIdx)
      }
    } else if (action === 'HIGHLIGHT_BOARD') {
      if (params.text) {
        chalkboardRef.current?.drawHighlightBox(params.text, params.color)
      }
    } else if (action === 'SAVE_LESSON_POSITION') {
      const stepIdx = typeof params.stepIndex === 'number' ? params.stepIndex : activeVisualStepIndex
      saveVisualProgressToSupabase(stepIdx, [])
    }
  }

  const pregenerationQueueRef = useRef<Set<number>>(new Set())
  const inFlightPregenerationRef = useRef<Map<number, Promise<any>>>(new Map())

  // Background SVG Pre-Generation: Disabled per user requirement.
  // Pre-seeded vector diagrams and verified online images take full precedence without background LLM spam.
  const triggerBackgroundSvgPregeneration = useCallback(
    (_activeConceptIdx: number) => {
      // No-op to eliminate background 30s timeouts and 503 high demand spikes
    },
    []
  )

  // Unlock follow-up diagram support when student feels stuck (YouTube search disabled)
  const unlockConfusionVisualsForConcept = (_conceptIdx: number, _reasonText?: string) => {
    return
  }

  // 2b. Automatically trigger and guarantee Image-First visualization for the active concept
  const autoTriggerVisualForConcept = (conceptIdx: number, force: boolean = false) => {
    if (!force && renderedVisualConceptsRef.current.has(conceptIdx)) return

    const keyConceptsList: string[] = parseKeyConcepts(activeModule?.key_concepts)
    const targetConcept = keyConceptsList[conceptIdx] || activeModule?.title || ''
    if (!targetConcept || !chalkboardRef.current) return
    renderedVisualConceptsRef.current.add(conceptIdx)

    if (chalkboardRef.current) {

      // 1. Check if module has a concept-specific custom visual matching active concept title (never blind index to wrong concept)
      const customPlan = activeModule?.visual_lesson_plan
      const conceptVisuals: any[] = Array.isArray(customPlan?.concept_visuals)
        ? customPlan.concept_visuals
        : Array.isArray(activeModule?.concept_visuals)
        ? activeModule.concept_visuals
        : []
      const matchedConceptVisual = findMatchingConceptVisual(
        conceptVisuals,
        targetConcept,
        keyConceptsList,
        conceptIdx
      )

      const conceptSvg = matchedConceptVisual?.svg || matchedConceptVisual?.diagram_svg || customPlan?.steps?.[conceptIdx]?.content?.diagram?.svg
      const conceptTitle = matchedConceptVisual?.diagram_title || matchedConceptVisual?.concept_title || targetConcept
      const conceptCaption = matchedConceptVisual?.what_to_make || targetConcept
      const isLegitGraph = isLegitimateGraphTopic(targetConcept, resolvedSubject, matchedConceptVisual?.mafs_graph_config)
      const mafsPayload =
        matchedConceptVisual?.mafs_graph_config && isLegitGraph
          ? buildGraphPayloadFromMafsConfig(
              matchedConceptVisual.mafs_graph_config,
              conceptTitle,
              matchedConceptVisual.what_to_explain || conceptCaption
            )
          : null

      if (mafsPayload) {
        setActiveGraph(mafsPayload)
        markConceptVisualRendered?.('mafs')
        triggerBackgroundSvgPregeneration(conceptIdx)
        return
      }

      const autoVisualText = String(matchedConceptVisual?.what_to_make || '').trim()
      const autoVisualHasMermaid = Boolean(
        autoVisualText && (isMermaidSyntax(autoVisualText) || /(?:-->|-.->|==>|->|=>|→|⇒|\|)/.test(autoVisualText))
      )
      const isGraph = Boolean(
        matchedConceptVisual &&
        (matchedConceptVisual.diagram_type === 'graph' || matchedConceptVisual.interactive_math_formula) &&
        isLegitGraph
      )
      const isTable = Boolean(
        matchedConceptVisual &&
        (matchedConceptVisual.diagram_type === 'draw_table' || matchedConceptVisual.preferred_tool === 'draw_table')
      )
      const isFlowchart = Boolean(
        matchedConceptVisual &&
        autoVisualHasMermaid &&
        (matchedConceptVisual.diagram_type === 'draw_flowchart' ||
          matchedConceptVisual.preferred_tool === 'draw_flowchart' ||
          isMermaidSyntax(autoVisualText))
      )

      // Image-First visual guarantee: ONLY 1 clean authentic image per concept page unless student asks
      const prefetchedImg = prefetchedImagesRef.current[conceptIdx]
      const conceptImageUrl = matchedConceptVisual?.image_url || matchedConceptVisual?.url || prefetchedImg?.url
      const existingImgCount = imagesRenderedPerConceptRef.current.get(conceptIdx) || 0
      if (conceptImageUrl && existingImgCount === 0 && !imageSlotClaimedPerConceptRef.current.has(conceptIdx)) {
        const imageTitle = matchedConceptVisual?.diagram_title || prefetchedImg?.title || conceptTitle
        const imageCaption = matchedConceptVisual?.what_to_make || prefetchedImg?.caption || conceptCaption
        imagesRenderedPerConceptRef.current.set(conceptIdx, 1)
        imageSlotClaimedPerConceptRef.current.add(conceptIdx)
        chalkboardRef.current.drawImage?.(conceptImageUrl, imageTitle, imageCaption, false)
        markConceptVisualRendered?.('diagram')
        triggerBackgroundSvgPregeneration(conceptIdx)
        return
      }

      if (isGraph) {
        // Do NOT auto-popup graph before initial image; tutor opens MafsGraphCanvas dynamically via plot_mathematical_graph.
        triggerBackgroundSvgPregeneration(conceptIdx)
        return
      }

      if (isTable) {
        // Tables render synchronously when spoken + drawn via write_chalkboard(draw_table)
        return
      }

      if (isFlowchart) {
        chalkboardRef.current.drawFlowchart?.(matchedConceptVisual?.what_to_make || targetConcept)
        markConceptVisualRendered?.('mermaid')
        triggerBackgroundSvgPregeneration(conceptIdx)
        return
      }

      if (conceptSvg && typeof conceptSvg === 'string' && conceptSvg.includes('<svg')) {
        chalkboardRef.current.drawSvgDiagram?.(conceptTitle, conceptSvg, conceptCaption)
        markConceptVisualRendered?.('diagram')
        triggerBackgroundSvgPregeneration(conceptIdx)
        return
      }

      // If no concept-specific visual exists, but a top-level capsule SVG was provided, ONLY use it for Concept 0 (the first concept), NEVER duplicate it on subsequent concepts!
      const defaultCapsuleSvg = customPlan?.diagram_svg || customPlan?.svg || activeModule?.diagram_svg
      if (conceptIdx === 0 && defaultCapsuleSvg && typeof defaultCapsuleSvg === 'string' && defaultCapsuleSvg.includes('<svg')) {
        chalkboardRef.current.drawSvgDiagram?.(customPlan?.diagram_idea || targetConcept, defaultCapsuleSvg, customPlan?.what_to_make || targetConcept)
        markConceptVisualRendered?.('diagram')
        triggerBackgroundSvgPregeneration(conceptIdx)
        return
      }

      // 2. Mermaid-First & Tutor-Driven Visual Policy:
      // Do NOT blindly auto-fetch external web images on every concept entry; let the AI Tutor decide
      // and invoke Mermaid.js (draw_flowchart), Mafs (plot_mathematical_graph), or exact image/video search
      // ONLY when the topic or student genuinely needs a real-world visualization!
      triggerBackgroundSvgPregeneration(conceptIdx)
    }
  }

  // 3. Auto-save notes to Supabase user_progress.chapter_notes and visual_progress.whiteboard_pages
  const saveNotesToSupabase = async (
    notesToSave?: string,
    forcedStatus?: 'in_progress' | 'completed',
    pausedOverride?: boolean
  ) => {
    saveNotesToSupabaseRef.current = (notes, status) => saveNotesToSupabase(notes, status)
    if (!userId || !moduleId) return
    const isUuidMod = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(moduleId)
    if (!isUuidMod || (liveMode.kind === 'tool' && liveMode.toolSlug !== 'last-minute-revision')) {
      setNotesSaveStatus('saved')
      return
    }
    setNotesSaveStatus('saving')
    try {
      const supabase = createClient()

      let whiteboardData: any = null
      let whiteboardFiles: any = null
      if (typeof window !== 'undefined') {
        try {
          const raw = localStorage.getItem(`whiteboard_pages_${moduleId}`)
          if (raw) whiteboardData = JSON.parse(raw)
          const rawFiles = localStorage.getItem(`whiteboard_pages_${moduleId}_files`)
          if (rawFiles) whiteboardFiles = JSON.parse(rawFiles)
        } catch {}
      }

      const statusToSet = forcedStatus || (isCompletedBefore || moduleCompletedSuccess ? 'completed' : 'in_progress')
      const currentIdxToSave = currentConceptIndexRef.current
      const completedToSave = completedConceptsRef.current
      const isPausedVal = typeof pausedOverride === 'boolean' ? pausedOverride : (isPausedRef.current || isPaused)

      const effectiveNotes = (typeof notesToSave === 'string' && notesToSave.trim())
        ? notesToSave
        : (chalkboardRef.current?.getBoardSummary()?.fullSummary || latestBoardSummary || chapterNotes || '').trim()

      const payload: any = {
        user_id: userId,
        syllabus_module_id: moduleId,
        chapter_notes: effectiveNotes,
        current_concept_index: currentIdxToSave,
        completed_concepts: completedToSave,
        last_covered_concept: lastCoveredConcept,
        status: statusToSet,
        is_paused: isPausedVal,
      }

      if (statusToSet === 'completed') {
        payload.completed_at = new Date().toISOString()
      }

      const liveTranscripts = (transcriptsRef.current || []).slice(-6).map((t) => ({ sender: t.sender, text: t.text }))
      const activeStage = pedagogicalStateManager?.getStage?.() || 'REAL_LIFE_INTUITION'
      const pendingQ = Boolean(isAwaitingStudentAnswerRef.current)
      const resumeSnapshot = {
        currentConceptIndex: currentIdxToSave,
        currentStage: activeStage,
        hasPendingQuestion: pendingQ,
        lastCoveredConcept,
        recentTranscripts: liveTranscripts.length > 0 ? liveTranscripts : restoredTranscriptTailRef.current,
        savedAt: new Date().toISOString(),
      }

      saveSessionState(moduleId, {
        currentConceptIndex: currentIdxToSave,
        completedConcepts: completedToSave,
        currentStage: activeStage,
        chalkboardPageIndex: chalkboardRef.current?.getCurrentPageIndex?.() ?? currentIdxToSave,
        lastCoveredConcept,
        chapterNotes: effectiveNotes,
        hasPendingQuestion: pendingQ,
        isPaused: isPausedVal,
        recentTranscripts: resumeSnapshot.recentTranscripts,
      })

      payload.visual_progress = {
        currentStepIndex: activeVisualStepIndex,
        completedStepIds: [],
        whiteboard_pages: whiteboardData || [],
        whiteboard_files: whiteboardFiles || {},
        lastActiveAt: new Date().toISOString(),
        isPaused: isPausedVal,
        resumeState: resumeSnapshot,
      }

      const { error } = await supabase
        .from('user_progress')
        .upsert(payload, { onConflict: 'user_id,syllabus_module_id' })

      if (error) {
        if (isSchemaError(error)) {
          // Graceful fallback if is_paused or visual_progress column is not yet applied on remote table
          const fallback = { ...payload }
          delete fallback.is_paused
          delete fallback.visual_progress
          await supabase.from('user_progress').upsert(fallback, { onConflict: 'user_id,syllabus_module_id' })
        } else {
          console.warn('Notice saving notes to Supabase:', error.message)
        }
      }

      // Mark clean in client-side cache & invalidate server/session progress cache
      invalidateUserProgressCache(userId, moduleId)
      invalidateStudentProgressCache(userId)
      if (effectiveNotes) {
        setCachedBoardNotes({
          userId,
          moduleId,
          notesText: effectiveNotes,
          fullSummary: effectiveNotes,
          updatedAt: new Date().toISOString(),
          isDirty: false,
        })
      }

      setNotesSaveStatus('saved')
    } catch (err) {
      console.error('Error auto-saving chapter notes:', err)
      setNotesSaveStatus('idle')
    }
  }
  saveNotesToSupabaseRef.current = saveNotesToSupabase

  // 4. Handle note recorded from chalkboard directives
  const handleNoteRecorded = (note: string) => {
    if (!note || !note.trim()) return

    setChapterNotes((prev) => {
      const trimmed = note.trim()
      if (prev.includes(trimmed)) return prev

      const formatted = prev ? `${prev}\n\n${trimmed}` : trimmed

      // Immediate local cache & session resume snapshot write (0ms, 0 DB load)
      if (userId && moduleId) {
        setCachedBoardNotes({
          userId,
          moduleId,
          notesText: formatted,
          fullSummary: formatted,
          updatedAt: new Date().toISOString(),
          isDirty: true,
        })
        saveSessionState(moduleId, {
          currentConceptIndex: currentConceptIndexRef.current,
          completedConcepts: completedConceptsRef.current || [],
          currentStage: pedagogicalStateManager?.getStage?.() || 'REAL_LIFE_INTUITION',
          chalkboardPageIndex: chalkboardRef.current?.getCurrentPageIndex?.() ?? currentConceptIndexRef.current,
          lastCoveredConcept,
          chapterNotes: formatted,
          hasPendingQuestion: Boolean(isAwaitingStudentAnswerRef.current),
          recentTranscripts: (transcriptsRef.current || []).slice(-6).map((t) => ({ sender: t.sender, text: t.text })),
        })
      }

      // Debounce auto-save to cloud with 5s idle debounce
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current)
      }
      setNotesSaveStatus('saving')
      saveTimeoutRef.current = setTimeout(() => {
        saveNotesToSupabase(formatted)
      }, 5000)

      return formatted
    })
  }

  // 5. Automatic Module Completion & Progression Engine
  const markModuleAsCompleted = async (summaryNote?: string) => {
    if (!userId || !moduleId || isMarkingCompleteRef.current) return
    isMarkingCompleteRef.current = true

    // Flush any pending debounced save
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current)
      saveTimeoutRef.current = null
    }

    try {
      const supabase = createClient()
      const now = new Date().toISOString()
      const todayStr = now.split('T')[0]
      const keyConcepts: string[] = parseKeyConcepts(activeModule?.key_concepts)

      // Invariant 3: Live chalkboard is single source of truth for notes.
      const boardSummary =
        chalkboardRef.current?.getBoardSummary()?.fullSummary ||
        latestBoardSummary ||
        summaryNote ||
        chapterNotes

      const finalNotes = (boardSummary || '').trim()

      // 1. Update user_progress to completed
      await supabase
        .from('user_progress')
        .upsert(
          {
            user_id: userId,
            syllabus_module_id: moduleId,
            status: 'completed',
            completed_at: now,
            current_concept_index: keyConcepts.length,
            completed_concepts: keyConcepts.length > 0 ? keyConcepts : completedConcepts,
            last_covered_concept:
              keyConcepts[keyConcepts.length - 1] || activeModule?.title || 'Synthesis',
            ...(finalNotes ? { chapter_notes: finalNotes } : {}),
          },
          { onConflict: 'user_id,syllabus_module_id' }
        )

      // Also persist to local cache immediately
      if (finalNotes) {
        setCachedBoardNotes({
          userId,
          moduleId,
          notesText: finalNotes,
          fullSummary: finalNotes,
          updatedAt: now,
          isDirty: false,
        })
        setChapterNotes(finalNotes)
      }

      // 1b. Check if this module completion completes all sibling capsules in this chapter
      const siblingIds = (siblingModules || []).map((m: any) => m.id)
      let chapterWasCompleted = false

      if (siblingIds.length > 0) {
        const { data: siblingProgress } = await supabase
          .from('user_progress')
          .select('syllabus_module_id, status, completed_at')
          .eq('user_id', userId)
          .in('syllabus_module_id', siblingIds)

        const completedSiblingIds = new Set(
          (siblingProgress || [])
            .filter((p: any) => p.status === 'completed' || !!p.completed_at)
            .map((p: any) => p.syllabus_module_id)
        )
        completedSiblingIds.add(moduleId)

        if (completedSiblingIds.size >= siblingIds.length) {
          chapterWasCompleted = true
        }
      }

      // Automatically unlock next capsule or next chapter's first capsule
      const nextMod = siblingModules.find(
        (m) => m.order_index > (activeModule?.order_index || 0)
      )

      if (nextMod) {
        await supabase
          .from('user_progress')
          .upsert(
            {
              user_id: userId,
              syllabus_module_id: nextMod.id,
              status: 'in_progress',
              started_at: now,
            },
            { onConflict: 'user_id,syllabus_module_id' }
          )
      } else if (chapterWasCompleted && nextChapterInfo?.firstModuleId) {
        // Unlock first capsule of next chapter
        await supabase
          .from('user_progress')
          .upsert(
            {
              user_id: userId,
              syllabus_module_id: nextChapterInfo.firstModuleId,
              status: 'in_progress',
              started_at: now,
            },
            { onConflict: 'user_id,syllabus_module_id' }
          )

        // Ensure student is active in the next chapter's curriculum
        if (nextChapterInfo.chapterId) {
          await supabase
            .from('enrollments')
            .upsert(
              {
                user_id: userId,
                curriculum_id: nextChapterInfo.chapterId,
                status: 'active',
                enrolled_at: now,
              },
              { onConflict: 'user_id,curriculum_id' }
            )
        }
      }

      // 2. Fetch and increment profiles learning minutes, classes taken, and completed chapters
      if (!isCompletedBefore) {
        const { data: prof } = await supabase
          .from('profiles')
          .select('total_classes_taken, total_learning_minutes, current_streak, last_active_date, completed_chapters_count')
          .eq('id', userId)
          .single()

        const currentClasses = prof?.total_classes_taken || 0
        const currentMinutes = prof?.total_learning_minutes || 0
        const estimatedMins = activeModule?.estimated_minutes || 15

        const profileUpdate: Record<string, any> = {
          total_classes_taken: currentClasses + 1,
          total_learning_minutes: currentMinutes + estimatedMins,
          last_active_date: todayStr,
          updated_at: now,
        }

        if (chapterWasCompleted) {
          // Recalculate true completed chapters across all curriculums (using high-speed dataCache)
          const { data: allUserProgress } = await supabase
            .from('user_progress')
            .select('syllabus_module_id, status, completed_at')
            .eq('user_id', userId)
            .or('status.eq.completed,completed_at.not.is.null')

          const allDone = new Set((allUserProgress || []).map((p: any) => p.syllabus_module_id))
          allDone.add(moduleId)

          const cCounts = await getCachedCurriculumModuleCounts(supabase)
          const doneModuleIds = Array.from(allDone)
          const cDoneCounts = new Map<string, number>()

          if (doneModuleIds.length > 0) {
            const { data: userDoneMods } = await supabase
              .from('syllabus_modules')
              .select('id, curriculum_id')
              .in('id', doneModuleIds)

            ;(userDoneMods || []).forEach((m: any) => {
              if (m.curriculum_id) {
                cDoneCounts.set(m.curriculum_id, (cDoneCounts.get(m.curriculum_id) || 0) + 1)
              }
            })
          }

          let calculatedDone = 0
          const doneChapterIds: string[] = []
          cCounts.forEach((total, cId) => {
            const done = cDoneCounts.get(cId) || 0
            if (total > 0 && done >= total) {
              calculatedDone += 1
              doneChapterIds.push(cId)
            }
          })

          profileUpdate.completed_chapters_count = calculatedDone
          profileUpdate.completed_chapter_ids = doneChapterIds
        }

        const { error: profErr } = await supabase
          .from('profiles')
          .update(profileUpdate)
          .eq('id', userId)

        if (profErr && profErr.code === '42703') {
          delete profileUpdate.completed_chapter_ids
          const { error: secondErr } = await supabase.from('profiles').update(profileUpdate).eq('id', userId)
          if (secondErr && secondErr.code === '42703') {
            delete profileUpdate.completed_chapters_count
            await supabase.from('profiles').update(profileUpdate).eq('id', userId)
          }
        }
      }

      setIsCompletedBefore(true)
      setModuleCompletedSuccess(true)
      setNotesSaveStatus('saved')

      // Invalidate all student progress, profile & enrollment caches so dashboard and profile load fresh data
      invalidateUserProgressCache(userId, moduleId)
      invalidateUserProfileCache(userId)
      invalidateUserEnrollmentsCache(userId)
      invalidateStudentProgressCache(userId)

      // 3. Companion guidance celebration (strictly zero emojis)
      triggerCompanionGuidance({
        animation: 'excited',
        expression: 'joyful-wide',
        mood: 'celebrate',
        message: nextMod
          ? `Outstanding work! You completed "${activeModule?.title || 'this lesson'}". Ready for "${nextMod.title}"?`
          : `Great work! You have finished every lesson in this chapter.`,
        autoDismissMs: 12000,
      })
    } catch (err) {
      console.error('Error marking module as completed:', err)
    } finally {
      setTimeout(() => {
        isMarkingCompleteRef.current = false
      }, 5000)
    }
  }

  // Helper to trigger automatic module progression to next capsule, next chapter, or quiz
  const triggerModuleCompletionAndAdvance = () => {
    let nextMod: any = null
    if (siblingModules.length > 0 && activeModule?.id) {
      const currIdx = siblingModules.findIndex((m) => m.id === activeModule.id)
      if (currIdx >= 0 && currIdx < siblingModules.length - 1) {
        nextMod = siblingModules[currIdx + 1]
      }
    }
    if (!nextMod && siblingModules.length > 0) {
      nextMod = siblingModules.find(
        (m) => (m.order_index ?? 0) > (activeModule?.order_index ?? 0)
      )
    }

    if (nextMod) {
      triggerCompanionGuidance({
        animation: 'excited',
        expression: 'joyful-wide',
        mood: 'celebrate',
        message: `Outstanding work! You completed "${activeModule?.title || 'this lesson'}". Advancing to "${nextMod.title}" in 3 seconds...`,
        autoDismissMs: 6000,
      })
      setTimeout(() => {
        leaveTo(`/dashboard/${userId}/class/${nextMod.id}`)
      }, 3000)
    } else if (nextChapterInfo?.firstModuleId) {
      triggerCompanionGuidance({
        animation: 'excited',
        expression: 'joyful-wide',
        mood: 'celebrate',
        message: `Outstanding work! You completed this chapter. Advancing to Chapter: "${nextChapterInfo.chapterTitle}" in 3 seconds...`,
        autoDismissMs: 6000,
      })
      setTimeout(() => {
        leaveTo(`/dashboard/${userId}/class/${nextChapterInfo.firstModuleId}`)
      }, 3000)
    } else {
      triggerCompanionGuidance({
        animation: 'excited',
        expression: 'joyful-wide',
        mood: 'celebrate',
        message: `Great work! You have finished every lesson. Starting your quiz now.`,
        autoDismissMs: 5000,
      })
      setTimeout(() => {
        endCall()
        setQuizOpen(true)
      }, 2000)
    }
  }

  // Helper to advance to next concept: switches/creates whiteboard page, triggers visual, saves progress, and feeds single concept micro-dossier to tutor
  const advanceToNextConcept = async (nextIdx: number, completedList: string[]) => {
    const keyConcepts: string[] = parseKeyConcepts(activeModule?.key_concepts)
    if (keyConcepts.length === 0) return

    if (nextIdx >= keyConcepts.length) {
      const allDone = Array.from(new Set([...completedList, ...keyConcepts]))
      completedConceptsRef.current = allDone
      setCompletedConcepts(allDone)
      if (userId && moduleId) {
        saveVisualProgressToSupabase(keyConcepts.length - 1, allDone)
      }
      markModuleAsCompleted()
      triggerModuleCompletionAndAdvance()
      return
    }

    const nextConceptTitle = keyConcepts[nextIdx] || activeModule?.title || 'Concept'

    lastVerdictStatusRef.current = 'neutral'
    isReviewingVerdictRef.current = false
    setIsReviewingVerdict(false)
    isAwaitingStudentAnswerRef.current = false
    setIsAwaitingStudentAnswer(false)
    setAwaitingStudentAnswer(false)
    hasConfirmedUnderstandingRef.current = false
    studentHasActiveDoubtRef.current = false
    tutorAdvanceOfferAtRef.current = 0
    doubtClearedAtMsgCountRef.current = transcriptsRef.current.length
    conceptEnteredAtMsgCountRef.current = transcriptsRef.current.length

    currentConceptIndexRef.current = nextIdx
    setCurrentConceptIndex(nextIdx)
    setLastCoveredConcept(nextConceptTitle)
    setIsCompletedBefore(false)
    setModuleCompletedSuccess(false)

    const totalPgs = bookTotalPagesRef.current || bookTotalPages
    if (totalPgs) {
      const targetPg = resolveTargetPageForLesson({
        conceptName: nextConceptTitle,
        capsuleTitle: activeModule?.title,
        chapterNumber: activeCurriculum?.order_index || activeModule?.order_index,
        classLevel: resolvedClassLevel || activeCurriculum?.class_level || activeModule?.class_level,
        subject: resolvedSubject || activeCurriculum?.category || activeModule?.subject,
        pdfPath: bookPdfUrlRef.current || bookPdfUrl || undefined,
        conceptIndex: nextIdx,
        totalConcepts: keyConcepts.length,
        moduleIndex: typeof activeModule?.order_index === 'number' ? activeModule.order_index - 1 : 0,
        totalModules: Math.max(1, siblingModules.length),
        totalPages: totalPgs,
        allowApproximatePage: false,
      })
      if (targetPg && targetPg >= 1 && targetPg <= totalPgs) {
        setBookCurrentPage(targetPg)
      }
    }

    const norm = (s: string) =>
      String(s || '')
        .toLowerCase()
        .replace(/^[\s\(\[\{\"\']+|[\s\)\]\}\"\']+$/g, '')
        .replace(/^concept\s*\d*[:\-\s]*/i, '')
        .replace(/^\d+[\.\:\)\-]\s*/, '')
        .replace(/[^a-z0-9]/g, '')

    // Guarantee all concepts prior to nextIdx are permanently marked completed
    const priorConcepts = keyConcepts.slice(0, nextIdx)
    const updated = Array.from(new Set([...completedList, ...priorConcepts]))
    completedConceptsRef.current = updated
    setCompletedConcepts(updated)

    // Graph lifecycle cleanup: dismiss active graph when transitioning concepts
    setActiveGraph(null)

    // Reset pedagogical state for new concept
    pedagogicalStateManager?.resetStages?.()
    resetConceptTeachingProgress?.()

    // Persist instant session state locally first
    if (moduleId) {
      saveSessionState(moduleId, {
        currentConceptIndex: nextIdx,
        completedConcepts: updated,
        currentStage: 'REAL_LIFE_INTUITION',
        chalkboardPageIndex: nextIdx,
        lastCoveredConcept: nextConceptTitle,
      })
    }

    // Whiteboard 1-Concept-Per-Page: Switch to concept's dedicated page (creates clean new page with header if needed)
    await chalkboardRef.current?.goToPage?.(nextIdx, nextConceptTitle)

    // Auto-generate & render visual diagram for this concept proactively
    autoTriggerVisualForConcept(nextIdx, true)
    triggerBackgroundSvgPregeneration(nextIdx)

    // Update Supabase user_progress and invalidate caches immediately
    if (userId && moduleId) {
      const latestNotesForConcept = (chalkboardRef.current?.getBoardSummary()?.fullSummary || latestBoardSummary || chapterNotes || '').trim()
      invalidateUserProgressCache(userId, moduleId)
      invalidateStudentProgressCache(userId)
      const supabase = createClient()
      await supabase
        .from('user_progress')
        .upsert(
          {
            user_id: userId,
            syllabus_module_id: moduleId,
            current_concept_index: nextIdx,
            completed_concepts: updated,
            last_covered_concept: nextConceptTitle,
            status: 'in_progress',
            ...(latestNotesForConcept ? { chapter_notes: latestNotesForConcept } : {}),
          },
          { onConflict: 'user_id,syllabus_module_id' }
        )
        .then(() => {})
    }

    const newPercent =
      keyConcepts.length > 0 ? Math.round((updated.length / keyConcepts.length) * 100) : 0

    // Companion guidance (strictly zero emojis)
    triggerCompanionGuidance({
      animation: 'working',
      expression: 'attentive-left',
      mood: 'thinking',
      message: `Advancing to Concept ${nextIdx + 1}: "${nextConceptTitle}" on Page ${nextIdx + 1}. Progress is ${newPercent}%.`,
      autoDismissMs: 5000,
    })

    // Parse worked examples and misconceptions for single concept micro-dossier
    const rawWorkedExamples = activeModule?.worked_examples
    let parsedWorkedExamples: any[] = []
    if (Array.isArray(rawWorkedExamples)) {
      parsedWorkedExamples = rawWorkedExamples
    } else if (typeof rawWorkedExamples === 'string') {
      try {
        const p = JSON.parse(rawWorkedExamples)
        if (Array.isArray(p)) parsedWorkedExamples = p
      } catch {
        parsedWorkedExamples = []
      }
    }

    const rawMisconceptions = activeModule?.common_misconceptions
    let parsedMisconceptions: string[] = []
    if (Array.isArray(rawMisconceptions)) {
      parsedMisconceptions = rawMisconceptions
    } else if (typeof rawMisconceptions === 'string') {
      try {
        const p = JSON.parse(rawMisconceptions)
        if (Array.isArray(p)) parsedMisconceptions = p
      } catch {
        parsedMisconceptions = []
      }
    }

    const chapterName = activeCurriculum?.title || resolvedTitle || 'Chapter'

    const nextDossier = buildSingleConceptMicroDossier(
      nextIdx,
      keyConcepts,
      activeModule,
      resolvedBoard,
      resolvedClassLevel,
      resolvedSubject,
      chapterName,
      parsedWorkedExamples,
      parsedMisconceptions,
      resolvedChapterNumber,
      chapterTextbookPagesRef.current
    )

    const isNextLegitGraph = isLegitimateGraphTopic(nextConceptTitle, resolvedSubject)
    const nextVisualCue = isNextLegitGraph
      ? `render_svg_diagram(title="${nextConceptTitle}", what="Realistic textbook illustration for ${nextConceptTitle}", question_context="${nextConceptTitle}") or plot_mathematical_graph(formula="...", title="${nextConceptTitle}") with worked derivations`
      : `render_svg_diagram(title="${nextConceptTitle}", what="Realistic textbook illustration for ${nextConceptTitle}", question_context="${nextConceptTitle}")`

    const isNextMath = (resolvedSubject || '').toLowerCase().includes('math')
    // Respect Pause Lock: never kick off an automatic prompt while the class is paused
    if (!isPausedRef.current) {
      sendTextMessage(
      `[TEACHING STATE: Active Concept ${nextIdx + 1} of ${keyConcepts.length} ("${nextConceptTitle}")]
[TRANSITION TO NEXT CONCEPT - PAGE ${nextIdx + 1}]:
We are now teaching Concept ${nextIdx + 1} of ${keyConcepts.length}: "${nextConceptTitle}".
The chalkboard is ready on Page ${nextIdx + 1} with the topic title written in chalk.

PEDAGOGICAL GUIDANCE (TEACHER FIRST + VISUALIZATION):
1. FOCUS EXCLUSIVELY on "${nextConceptTitle}". Teach deeply & simply from the textbook pages + module dossier, starting with a relatable everyday intuition hook. You MUST generate the best Mermaid.js v11 diagram using write_chalkboard(action="draw_flowchart", content="...") (mindmap, stateDiagram-v2, sequenceDiagram, timeline, erDiagram, quadrantChart, sankey-beta, pie, xychart-beta, or flowchart TD/LR) to visualize this concept as you explain AND narrate it aloud, alongside write_chalkboard(action="draw_title", content="${nextConceptTitle}") and ${isNextLegitGraph ? 'plot_mathematical_graph / draw_table' : 'draw_table / render_svg_diagram'}.
2. WRITE WHILE YOU EXPLAIN: Call write_chalkboard (draw_note, draw_step, draw_numerical, draw_table, draw_flowchart) or plot_mathematical_graph AS you speak 2 to 3 crisp sentences — never lecture without writing & visualizing.
3. DEMONSTRATE EXAMPLE 1 FIRST, THEN COACH PRACTICE:
   - Walk through the first worked example completely step-by-step on the board first, narrating every line and visual.
   - When posing a Practice question: call write_chalkboard(action="draw_question", ...), ask the student to try it first, and STOP silently (never solve their practice attempt immediately).
   - If the student asks for help / feels stuck: give ONE focused guiding hint (formula/unit cue or first step only) and let them try.
   - If they still don't understand or ask for the full solution: write an ultra-detailed step-by-step solution (Given with SI unit conversions -> To Find/Prove -> Named Formula/Law -> Substitution -> Every intermediate step -> Verification note -> Boxed Answer with SI units).
4. ${isNextMath ? 'NEVER ask "did you understand the definition?" in Maths — ask "Did you follow that concept / method?"' : 'Check understanding after explaining; keep conversational check-ins spoken aloud ONLY (never write check-ins into draw_question).'}

${nextDossier}`
      )
    }
  }

  // 6. Rewind / Concept Jump Navigation (Bidirectional sync with Supabase and UI)
  const handleConceptGoto = async (target: number | string) => {
    const keyConcepts: string[] = parseKeyConcepts(activeModule?.key_concepts)
    if (keyConcepts.length === 0) return

    let targetIdx = 0

    if (typeof target === 'number') {
      targetIdx = Math.max(0, Math.min(target - 1, Math.max(0, keyConcepts.length - 1)))
    } else {
      const lower = String(target || '').toLowerCase().trim()
      if (lower === 'start' || lower === 'beginning' || lower === 'first') {
        targetIdx = 0
      } else {
        const found = keyConcepts.findIndex(
          (c) => c.toLowerCase().includes(lower) || lower.includes(c.toLowerCase())
        )
        if (found >= 0) {
          targetIdx = found
        } else {
          const conceptNumMatch = lower.match(/\bconcept\s*#?\s*(\d+)\b/i)
          if (conceptNumMatch && conceptNumMatch[1]) {
            const num = parseInt(conceptNumMatch[1], 10)
            if (!isNaN(num) && num > 0) {
              targetIdx = Math.max(0, Math.min(num - 1, Math.max(0, keyConcepts.length - 1)))
            }
          }
        }
      }
    }

    const targetConceptName = keyConcepts[targetIdx] || activeModule?.title || 'Concept'

    lastVerdictStatusRef.current = 'neutral'
    isReviewingVerdictRef.current = false
    setIsReviewingVerdict(false)
    isAwaitingStudentAnswerRef.current = false
    setIsAwaitingStudentAnswer(false)
    setAwaitingStudentAnswer(false)
    hasConfirmedUnderstandingRef.current = false
    studentHasActiveDoubtRef.current = false
    tutorAdvanceOfferAtRef.current = 0
    doubtClearedAtMsgCountRef.current = transcriptsRef.current.length
    conceptEnteredAtMsgCountRef.current = transcriptsRef.current.length

    currentConceptIndexRef.current = targetIdx
    setCurrentConceptIndex(targetIdx)
    setLastCoveredConcept(targetConceptName)
    setIsCompletedBefore(false)
    setModuleCompletedSuccess(false)

    const totalPgs = bookTotalPagesRef.current || bookTotalPages
    if (totalPgs) {
      const resolvedPg = resolveBookPageSmart({
        conceptName: targetConceptName,
        capsuleTitle: activeModule?.title,
        conceptIndex: targetIdx,
        totalConcepts: keyConcepts.length,
        moduleIndex: typeof activeModule?.order_index === 'number' ? activeModule.order_index - 1 : 0,
        totalModules: Math.max(1, siblingModules.length),
      }).page
      if (resolvedPg && resolvedPg >= 1 && resolvedPg <= totalPgs) {
        setBookCurrentPage(resolvedPg)
      }
    }

    // Whiteboard 1-Concept-Per-Page: Switch to concept's dedicated page silently (never auto-trigger AI teaching)
    chalkboardRef.current?.goToPage?.(targetIdx, targetConceptName)
    const updatedBoardContext = chalkboardRef.current?.getCompactBoardContext?.(targetIdx)
    if (updatedBoardContext && !isPausedRef.current && connectionState !== 'DISCONNECTED' && connectionState !== 'ERROR') {
      sendBoardContext(updatedBoardContext)
    }

    try {
      invalidateUserProgressCache(userId, moduleId)
      invalidateStudentProgressCache(userId)
      const supabase = createClient()
      await supabase
        .from('user_progress')
        .upsert(
          {
            user_id: userId,
            syllabus_module_id: moduleId,
            current_concept_index: targetIdx,
            completed_concepts: completedConceptsRef.current,
            last_covered_concept: targetConceptName,
            status: 'in_progress',
            completed_at: null,
          },
          { onConflict: 'user_id,syllabus_module_id' }
        )

      const newPercent =
        keyConcepts.length > 0 ? Math.round((completedConceptsRef.current.length / keyConcepts.length) * 100) : 0

      triggerCompanionGuidance({
        animation: 'listening',
        expression: 'neutral',
        mood: 'thinking',
        message: targetIdx === 0
          ? `Switched to Concept 1: "${targetConceptName}".`
          : `Switched to Concept ${targetIdx + 1}: "${targetConceptName}". Progress is ${newPercent}%.`,
        autoDismissMs: 4000,
      })
    } catch (err) {
      console.error('Failed to rewind concept in database:', err)
    }
  }

  // 7. Concept Tracking Callbacks: auto-save progress and resume state
  const handleConceptFocus = (conceptName: string | number) => {
    const keyConcepts: string[] = parseKeyConcepts(activeModule?.key_concepts)
    if (keyConcepts.length === 0) return

    let targetIdx = -1

    if (typeof conceptName === 'number') {
      targetIdx = Math.max(0, Math.min(conceptName - 1, keyConcepts.length - 1))
    } else {
      const raw = String(conceptName || '').trim()
      // STRICT: Must explicitly state "concept <num>", e.g. "Concept 2" or "Concept #2".
      // NEVER match arbitrary standalone numbers like "4 m/s", "Step 4", "Example 4"!
      const numMatch = raw.match(/\bconcept\s*#?\s*(\d+)\b/i)
      if (numMatch && numMatch[1]) {
        const parsedNum = parseInt(numMatch[1], 10)
        if (parsedNum >= 1 && parsedNum <= keyConcepts.length) {
          targetIdx = parsedNum - 1
        }
      }

      if (targetIdx === -1) {
        const norm = (s: string) =>
          String(s || '')
            .toLowerCase()
            .replace(/^[\s\(\[\{\"\']+|[\s\)\]\}\"\']+$/g, '')
            .replace(/^concept\s*\d*[:\-\s]*/i, '')
            .replace(/^\d+[\.\:\)\-]\s*/, '')
            .replace(/[^a-z0-9]/g, '')

        const targetNorm = norm(raw)
        // Only match if targetNorm has substantial length (at least 4 chars) to prevent accidental partial substring match
        if (targetNorm && targetNorm.length >= 4) {
          const matchedIdx = keyConcepts.findIndex((c) => {
            const cNorm = norm(c)
            return cNorm === targetNorm || (cNorm.length >= 6 && targetNorm.length >= 6 && (cNorm.includes(targetNorm) || targetNorm.includes(cNorm)))
          })
          if (matchedIdx >= 0) {
            targetIdx = matchedIdx
          }
        }
      }

      // CRITICAL: If no valid concept was matched, DO NOT jump or advance!
      if (targetIdx === -1) {
        return
      }
    }

    // Concept focus: visual indicator and guidance only. NEVER jump or advance concepts automatically!
    const targetConceptName = keyConcepts[targetIdx] || ''
    if (targetConceptName && targetIdx !== currentConceptIndexRef.current) {
      triggerCompanionGuidance({
        animation: 'listening',
        expression: 'attentive-left',
        mood: 'thinking',
        message: `Currently focusing on Concept ${currentConceptIndexRef.current + 1}: "${keyConcepts[currentConceptIndexRef.current]}". We will proceed to "${targetConceptName}" once current concept is mastered.`,
        autoDismissMs: 4000,
      })
    }
  }

  const handleConceptDone = (conceptName?: string): { status: string; reason?: string } => {
    handleConceptDoneRef.current = handleConceptDone
    isReviewingVerdictRef.current = false
    setIsReviewingVerdict(false)

    const keyConcepts: string[] = parseKeyConcepts(activeModule?.key_concepts)
    if (keyConcepts.length === 0) return { status: 'skipped', reason: 'No key concepts loaded.' }

    // Sequential progression: complete the current active concept
    const currentIdx = currentConceptIndexRef.current
    let matchedIdx = currentIdx

    const conceptMsgs = transcriptsRef.current.slice(conceptEnteredAtMsgCountRef.current)
    const latestStudentMsg = [...conceptMsgs].reverse().find((t) => t.sender === 'user')?.text || ''
    const hasRecentDoubtKeyword =
      isRepeatIntent(latestStudentMsg) ||
      isDontUnderstandIntent(latestStudentMsg) ||
      /\b(?:doubt|douth|douts|dought|daoubt|confus|unclear|samajh\s*nahi)\b/i.test(latestStudentMsg)
    const confirmedAdvanceSinceAsk =
      didStudentConfirmAdvanceAfterAsk() ||
      (tutorAdvanceOfferAtRef.current > 0 && hasConfirmedUnderstandingRef.current && !hasRecentDoubtKeyword)
    const isExplicitUserCommand =
      conceptName === 'EXPLICIT_USER_ADVANCE' ||
      (!hasRecentDoubtKeyword &&
        Boolean(latestStudentMsg) &&
        (isExplicitNextConceptIntent(latestStudentMsg) || confirmedAdvanceSinceAsk))

    if (!isExplicitUserCommand) {
      // Guard 0: Never self-advance while an academic question is still unanswered (unless student confirmed)
      if (isAwaitingStudentAnswerRef.current && !hasUserRespondedSinceQuestionRef.current && !hasConfirmedUnderstandingRef.current) {
        console.warn(`[Classroom Answer Gate] Blocked concept_completed for Concept ${currentIdx + 1}: waiting for student response to posted question.`)
        return {
          status: 'blocked_waiting_for_student',
          reason: 'Wait silently for the student to answer the active question before completing this concept.',
        }
      }

      // Guard 1: Active student doubt or repeat/re-explain request
      if (studentHasActiveDoubtRef.current) {
        if (hasConfirmedUnderstandingRef.current) {
          studentHasActiveDoubtRef.current = false
        } else {
          console.warn(`[Classroom Socratic Guard] Blocked concept_completed for Concept ${currentIdx + 1} ("${keyConcepts[currentIdx]}"). Student has an active doubt or re-explanation request.`)
          return {
            status: 'blocked_active_doubt',
            reason: `[PEDAGOGICAL DOUBT GUARD]: Student has an active doubt on Concept ${currentIdx + 1}. Address their doubt thoroughly with clarity and patience on the current chalkboard first before calling concept_completed.`,
          }
        }
      }

      // Guard 2: Inspect student transcripts AFTER the last cleared doubt / confirmation
      const recentStudentTranscripts = transcriptsRef.current
        .slice(doubtClearedAtMsgCountRef.current)
        .filter((t) => t.sender === 'user')
        .slice(-3)
      const hasUnresolvedRecentDoubt = recentStudentTranscripts.some((t) =>
        (isStudentQuestionOrDoubt(t.text) && !isExplicitNextConceptIntent(t.text)) ||
        isRepeatIntent(t.text) ||
        isDontUnderstandIntent(t.text)
      )
      if (hasUnresolvedRecentDoubt && !hasConfirmedUnderstandingRef.current && lastVerdictStatusRef.current !== 'correct') {
        studentHasActiveDoubtRef.current = true
        console.warn(`[Classroom Socratic Guard] Blocked concept_completed: recent student transcript contains doubt/question.`)
        return {
          status: 'blocked_active_doubt',
          reason: `[PEDAGOGICAL DOUBT GUARD]: Recent student message on Concept ${currentIdx + 1} contains an unresolved question or doubt. Answer it on the current chalkboard first before advancing.`,
        }
      }

      // Guard 3: Ensure linked textbook exercises/questions for this concept were actually asked/solved on board
      const rawExercises = activeModule?.textbook_exercises
      const textbookExercises: any[] = Array.isArray(rawExercises) ? rawExercises : []
      const allExQuestions = textbookExercises.flatMap((ex: any) =>
        (ex.questions || []).map((q: any) => ({ ...q, exercise_number: ex.exercise_number, exercise_title: ex.exercise_title }))
      )
      const conceptNameStr = keyConcepts[currentIdx] || ''
      const conceptTokens = conceptNameStr
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 3 && !['the', 'and', 'for', 'with', 'into', 'from', 'using', 'concept'].includes(w))
      const directMatchedEx = allExQuestions.filter((q: any) => {
        const hay = `${q.question || ''} ${q.solution_method || ''} ${q.exercise_title || ''}`.toLowerCase()
        return hay.includes(conceptNameStr.toLowerCase()) || conceptTokens.some((tok) => hay.includes(tok))
      })
      const perSlice = allExQuestions.length > 0 && keyConcepts.length > 0
        ? Math.max(1, Math.ceil(allExQuestions.length / keyConcepts.length))
        : 0
      const linkedExercisesCount = directMatchedEx.length > 0
        ? directMatchedEx.length
        : allExQuestions.slice(currentIdx * perSlice, (currentIdx + 1) * perSlice).length
      const solvedOrAskedCount = askedOrSolvedExercisesPerConceptRef.current.get(currentIdx) || 0

      if (linkedExercisesCount > 0 && solvedOrAskedCount === 0 && !hasConfirmedUnderstandingRef.current) {
        console.warn(`[Classroom Exercise Guard] Blocked concept_completed for Concept ${currentIdx + 1}: linked textbook exercises not yet posed/solved on board.`)
        return {
          status: 'blocked_missing_exercise',
          reason: `[EXERCISE COMPLETENESS GUARD]: Concept ${currentIdx + 1} ("${conceptNameStr}") has linked textbook exercise problems not yet posed on the board. Pose one via draw_question and let the student attempt it first.`,
        }
      }

      // Programmatic Socratic Stage 1-4 Gating:
      // Verify that the chalkboard has actually posed a checkpoint question or evaluated student answer on this page
      const currentBoard = chalkboardRef.current?.getCompactBoardContext?.(currentIdx) || ''
      const hasCheckpointQuestion =
        currentBoard.includes('Active Question on Board') ||
        currentBoard.includes('Checkpoint Question') ||
        currentBoard.includes('CHECKPOINT QUESTION') ||
        currentBoard.includes('Question:') ||
        currentBoard.includes('Stage 5') ||
        currentBoard.includes('Stage 6') ||
        currentBoard.includes('Verdict:') ||
        currentBoard.includes('Student:') ||
        lastVerdictStatusRef.current === 'correct' ||
        hasConfirmedUnderstandingRef.current

      if (!hasCheckpointQuestion && !hasConfirmedUnderstandingRef.current) {
        const isCurrMath = (resolvedSubject || '').toLowerCase().includes('math')
        console.warn(`[Classroom Socratic Guard] Blocked premature concept completion for Concept ${currentIdx + 1} ("${keyConcepts[currentIdx]}"). Has not reached Stage 5/6 checkpoint question.`)
        return {
          status: 'blocked_premature_stage',
          reason: `[PEDAGOGICAL CADENCE GUARD]: Complete Concept ${currentIdx + 1} ("${keyConcepts[currentIdx]}") (${isCurrMath ? 'core theorem/method and worked example/exercise' : 'formal scientific law/mechanism and worked numerical'}) and pose ONE focused academic checkpoint problem via draw_question before advancing.`,
        }
      }

      // Mandatory Confirmation-Before-Page-Change Guard:
      // Even after completing 1 concept inside a module, NEVER change the page automatically —
      // require the tutor to ask "Shall we move to the next concept?" AND wait for student confirmation after that ask.
      if (!hasConfirmedUnderstandingRef.current || !confirmedAdvanceSinceAsk) {
        console.warn(`[Classroom Socratic Guard] Blocked concept_completed for Concept ${currentIdx + 1} ("${keyConcepts[currentIdx]}"). Confirmation after advance prompt not received yet.`)
        return {
          status: 'blocked_needs_advance_confirmation',
          reason: `[CONFIRMATION REQUIRED BEFORE CHANGING PAGE]: Do NOT flip the chalkboard page directly after finishing Concept ${currentIdx + 1}! First ask the student aloud ("Everything in Concept ${currentIdx + 1} is covered — is it completely clear, and shall we move to the next concept?") and WAIT silently for their confirmation reply before calling concept_completed.`,
        }
      }
    }

    // Debounce guard ONLY after passing all guards so blocked attempts never poison valid advancement
    const now = Date.now()
    if (now - lastConceptDoneTimeRef.current < 3000) {
      return { status: 'deduplicated', reason: 'Concept transition already in progress.' }
    }
    lastConceptDoneTimeRef.current = now

    if (conceptName?.trim() && !isConfirmationOrNextIntent(conceptName) && conceptName !== 'EXPLICIT_USER_ADVANCE') {
      // STRICT: Must explicitly state "concept <num>", e.g. "Concept 2"
      // NEVER match arbitrary standalone numbers like "4", "40", "Question 4"!
      const numMatch = String(conceptName).match(/\bconcept\s*#?\s*(\d+)\b/i)
      if (numMatch && numMatch[1]) {
        const parsed = parseInt(numMatch[1], 10)
        if (parsed >= 1 && parsed <= keyConcepts.length) {
          // Never allow jumping ahead: cap at current concept index
          matchedIdx = Math.min(parsed - 1, currentIdx)
        }
      } else {
        const norm = (s: string) =>
          String(s || '')
            .toLowerCase()
            .replace(/^[\s\(\[\{\"\']+|[\s\)\]\}\"\']+$/g, '')
            .replace(/^concept\s*\d*[:\-\s]*/i, '')
            .replace(/^\d+[\.\:\)\-]\s*/, '')
            .replace(/[^a-z0-9]/g, '')

        const targetNorm = norm(conceptName)
        if (targetNorm && targetNorm.length >= 4) {
          const found = keyConcepts.findIndex((c) => {
            const cNorm = norm(c)
            return cNorm === targetNorm || (cNorm.length >= 6 && targetNorm.length >= 6 && (cNorm.includes(targetNorm) || targetNorm.includes(cNorm)))
          })
          if (found >= 0) {
            matchedIdx = Math.min(found, currentIdx)
          }
        }
      }
    }

    const canonicalConcept = keyConcepts[currentIdx] || keyConcepts[matchedIdx]
    const priorConcepts = keyConcepts.slice(0, currentIdx + 1)
    let updated = Array.from(new Set([...completedConceptsRef.current, ...priorConcepts, ...(canonicalConcept ? [canonicalConcept] : [])]))
    completedConceptsRef.current = updated
    setCompletedConcepts(updated)

    // STRICT SEQUENTIAL STEP: Advance strictly by +1 from CURRENT concept
    const nextIdx = currentIdx + 1
    if (nextIdx < keyConcepts.length) {
      // advanceToNextConcept updates currentConceptIndexRef, localStorage, chalkboard page, and DB atomically
      void advanceToNextConcept(nextIdx, updated)
    } else {
      if (userId && moduleId && canonicalConcept) {
        const latestBoardNotes = (chalkboardRef.current?.getBoardSummary()?.fullSummary || latestBoardSummary || chapterNotes || '').trim()
        invalidateUserProgressCache(userId, moduleId)
        invalidateStudentProgressCache(userId)
        const supabase = createClient()
        supabase
          .from('user_progress')
          .upsert(
            {
              user_id: userId,
              syllabus_module_id: moduleId,
              completed_concepts: updated,
              current_concept_index: currentIdx,
              last_covered_concept: canonicalConcept,
              status: 'completed',
              ...(latestBoardNotes ? { chapter_notes: latestBoardNotes } : {}),
            },
            { onConflict: 'user_id,syllabus_module_id' }
          )
          .then(() => {})
      }

      // Verify all concepts are actually completed before ending the module
      const allCompleted = keyConcepts.every((k) =>
        updated.some((u) => {
          const uNorm = u.toLowerCase().replace(/[^a-z0-9]/g, '')
          const kNorm = k.toLowerCase().replace(/[^a-z0-9]/g, '')
          return uNorm === kNorm || uNorm.includes(kNorm) || kNorm.includes(uNorm)
        })
      )
      if (allCompleted && updated.length >= keyConcepts.length) {
        if (moduleId) clearSessionState(moduleId)
        markModuleAsCompleted()
        triggerModuleCompletionAndAdvance()
      } else {
        // If some earlier concepts were missed, navigate to the first uncompleted concept
        const uncompletedIdx = keyConcepts.findIndex((k) =>
          !updated.some((u) => {
            const uNorm = u.toLowerCase().replace(/[^a-z0-9]/g, '')
            const kNorm = k.toLowerCase().replace(/[^a-z0-9]/g, '')
            return uNorm === kNorm || uNorm.includes(kNorm) || kNorm.includes(uNorm)
          })
        )
        if (uncompletedIdx >= 0) {
          void advanceToNextConcept(uncompletedIdx, updated)
        }
      }
    }

    return { status: 'ok' }
  }
  handleConceptDoneRef.current = handleConceptDone

  const isCallActive =
    connectionState === 'CONNECTED' ||
    connectionState === 'LISTENING' ||
    connectionState === 'TEACHER_SPEAKING' ||
    connectionState === 'MUTED' ||
    connectionState === 'CONNECTING'
  // Meet-style elapsed-time counter & per-session duration cap for abuse prevention
  useEffect(() => {
    if (!isCallActive || isPaused) return
    const perSittingCap =
      sessionLimits?.sessionMaxDurationSeconds || (liveMode.kind === 'tool' ? 25 * 60 : 45 * 60)
    const dailyRemainingCap = sessionLimits
      ? Math.max(180, (sessionLimits.dailyMinutesLimit - sessionLimits.dailyMinutesUsed) * 60)
      : perSittingCap
    const effectiveMaxSecs = Math.min(perSittingCap, dailyRemainingCap)

    const t = setInterval(() => {
      setElapsedSec((prev) => {
        const next = prev + 1
        const left = effectiveMaxSecs - next
        if (left === 120) {
          setSessionLimitNotice(
            '2 minutes left in this live sitting. Save your work or wrap up this concept cleanly.'
          )
        }
        if (next >= effectiveMaxSecs) {
          isUserTerminatedRef.current = true
          hasSessionStartedRef.current = false
          const freshNotes = (chalkboardRef.current?.getBoardSummary()?.fullSummary || latestBoardSummary || chapterNotes || '').trim()
          void saveNotesToSupabase(freshNotes, isCompletedBefore || moduleCompletedSuccess ? 'completed' : 'in_progress', true)
          dispatchFocusSessionEndRef.current?.(Boolean(isCompletedBefore || moduleCompletedSuccess))
          endCall()
          setAccessBlock({
            reason: 'session_limit_reached',
            message:
              'You reached the time limit for this live classroom sitting. Your chalkboard notes and Focus Points have been saved.',
          })
        }
        return next
      })
    }, 1000)
    return () => clearInterval(t)
  }, [isCallActive, isPaused, sessionLimits, liveMode.kind, isCompletedBefore, moduleCompletedSuccess])

  const handlePauseClass = () => {
    console.log('[Classroom] Student paused lesson. Preserving exact position in DB and halting audio.')
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current)
      saveTimeoutRef.current = null
    }
    setIsPaused(true)
    isPausedRef.current = true
    setIsReconnecting(false)
    if (reconnectAttemptTimerRef.current) {
      clearTimeout(reconnectAttemptTimerRef.current)
      reconnectAttemptTimerRef.current = null
    }
    const currentNotes = (chalkboardRef.current?.getBoardSummary()?.fullSummary || latestBoardSummary || chapterNotes || '').trim()
    // Persist paused state, resume snapshot, and whiteboard pages strictly in local cache & Supabase DB
    void saveNotesToSupabase(currentNotes, 'in_progress', true)
    pauseClass()
  }

  // Start Spoken Lesson: continuous teaching flow, explanation-first, worked-demonstrations second, strict chalkboard directives
  const handleStartClass = async (startOpts?: { isReconnect?: boolean; resetResumption?: boolean }) => {
    if (!activeModule) return
    if (isStartingClassRef.current) {
      console.log('[Classroom] Ignoring concurrent handleStartClass call while connection is already starting.')
      return
    }
    isStartingClassRef.current = true
    setIsStartingClass(true)
    clearError()
    try {

    const resolvedModeCheck =
      liveMode.kind !== 'standard'
        ? liveMode
        : typeof window !== 'undefined'
        ? resolveLiveModeFromSearch(window.location.search)
        : ({ kind: 'standard' } as LiveClassroomMode)

    if (resolvedModeCheck.kind === 'tool') {
      setTokenMeterNotice(null)
      let currentBal = liveTokenBalance
      if (currentBal === null) {
        try {
          const wRes = await fetch('/api/tokens/wallet')
          if (wRes.ok) {
            const wJson = await wRes.json()
            if (typeof wJson?.balance === 'number') {
              const nextBal: number = wJson.balance
              currentBal = nextBal
              setLiveTokenBalance(nextBal)
              dispatchTokenBalanceSync(nextBal)
            }
          }
        } catch {}
      }
      if (typeof currentBal === 'number' && currentBal < LIVE_TOOL_EXPLANATION_TOKENS_PER_MIN) {
        setTokenMeterNotice({
          type: 'insufficient',
          message: `You have ${currentBal} study tokens left. Top up tokens to start 1-on-1 live tool tutoring (${LIVE_TOOL_EXPLANATION_TOKENS_PER_MIN} token/min).`,
        })
        return
      }
    }

    handleStartClassRef.current = handleStartClass
    handlePauseClassRef.current = handlePauseClass

    const wasPausedSession = isPaused || isPausedRef.current
    setIsPaused(false)
    isPausedRef.current = false
    const currentNotes = (chalkboardRef.current?.getBoardSummary()?.fullSummary || latestBoardSummary || chapterNotes || '').trim()
    // Clear pause flag in DB
    saveNotesToSupabase(currentNotes, 'in_progress', false)

    isUserTerminatedRef.current = false
    reconnectAttemptsRef.current = 0
    setIsReconnecting(false)

    // Voice locking: resolve deterministic avatar-matched voice once per session so gender/tone never flips mid-class
    const avatarDefaultVoice =
      typeof window !== 'undefined'
        ? resolveDefaultVoiceForAvatar(
            localStorage.getItem('ai_tutor_selected_face_id'),
            studentPreferredLanguage
          )
        : 'Sola'
    const rawLocked =
      sessionActiveVoiceRef.current ||
      profileVoiceRef.current ||
      preferredVoice ||
      avatarDefaultVoice
    const lockedVoice =
      /hindi|hinglish/i.test(studentPreferredLanguage || '') && rawLocked === 'Charon'
        ? avatarDefaultVoice
        : rawLocked
    sessionActiveVoiceRef.current = lockedVoice
    if (lockedVoice !== preferredVoice) setPreferredVoice(lockedVoice)
    persistVoicePreferenceToDb(lockedVoice)
    if (typeof window !== 'undefined') {
      try {
        const curFace = localStorage.getItem('ai_tutor_selected_face_id')
        const syncedFace = resolveAvatarIdForVoice(lockedVoice, curFace)
        if (syncedFace !== curFace) {
          localStorage.setItem('ai_tutor_selected_face_id', syncedFace)
        }
      } catch {}
    }

    lastVerdictStatusRef.current = 'neutral'
    isReviewingVerdictRef.current = false
    setIsReviewingVerdict(false)
    isAwaitingStudentAnswerRef.current = false
    setIsAwaitingStudentAnswer(false)
    setAwaitingStudentAnswer(false)
    hasConfirmedUnderstandingRef.current = false

    const keyConcepts: string[] = parseKeyConcepts(activeModule?.key_concepts)
    const rawCurrent = keyConcepts[currentConceptIndex] || activeModule.title || ''
    const currentConcept = rawCurrent.replace(/^[\s\(\[\{]+|[\s\)\]\}]+$/g, '').trim()
    const rawFirst = keyConcepts[0] || resolvedTitle || ''
    const firstConcept = rawFirst.replace(/^[\s\(\[\{]+|[\s\)\]\}]+$/g, '').trim()
    const norm = (s: string) =>
      String(s || '')
        .toLowerCase()
        .replace(/^[\s\(\[\{\"\']+|[\s\)\]\}\"\']+$/g, '')
        .replace(/^concept\s*\d*[:\-\s]*/i, '')
        .replace(/^\d+[\.\:\)\-]\s*/, '')
        .replace(/[^a-z0-9]/g, '')

    const currentCompletedCount = keyConcepts.filter((k) =>
      completedConcepts.some((c) => {
        const cNorm = norm(c)
        const kNorm = norm(k)
        return cNorm === kNorm || cNorm.includes(kNorm) || kNorm.includes(cNorm)
      })
    ).length

    const isCompletedModule =
      isCompletedBefore ||
      moduleCompletedSuccess ||
      (keyConcepts.length > 0 && currentCompletedCount >= keyConcepts.length)
    const nextConcept = keyConcepts[currentConceptIndex + 1] || 'Chapter Synthesis Summary'

    const boardSummaryObj = chalkboardRef.current?.getBoardSummary()
    const currentBoard = boardSummaryObj?.fullSummary || latestBoardSummary || ''
    const chapterName = activeCurriculum?.title || resolvedTitle || 'Chapter'
    const subjectDirective = getSubjectPedagogyDirective(resolvedSubject, resolvedClassLevel, resolvedBoard, resolvedTitle + ' ' + (chapterName || ''))

    const isLastCapsuleOfChapter = !nextSiblingModule

    const resolvedMode =
      liveMode.kind !== 'standard'
        ? liveMode
        : typeof window !== 'undefined'
        ? resolveLiveModeFromSearch(window.location.search)
        : ({ kind: 'standard' } as LiveClassroomMode)

    if (!crashCourseContextRef.current && crashCourseContextPromiseRef.current) {
      await crashCourseContextPromiseRef.current
    }
    const ccFetched = crashCourseContextRef.current
    const inferredStream = studentProfileStream || inferStreamFromSubjects(studentStrongSubjects)
    const ccDayList = getCrashCourseDays(resolvedClassLevel || 'Class 9', inferredStream)
    const explicitDayNum = resolvedMode.kind === 'crashcourse' ? resolvedMode.dayNumber : null
    const matchedDaySpec =
      (explicitDayNum ? ccDayList.find((d) => d.dayNumber === explicitDayNum) : null) ||
      ccFetched?.daySpec ||
      getCrashCourseDayByDate(defaultCrashCourseSelectedDate(todayIST()), resolvedClassLevel || 'Class 9', inferredStream)

    const dbVisualPlan = (activeModule?.visual_lesson_plan || {}) as Record<string, any>
    const ccChapterJson = ccFetched?.chapterData || null
    const ccMeta =
      ccChapterJson?.crash_course_meta ||
      dbVisualPlan.crash_course_meta ||
      (activeModule as any)?.crash_course_meta ||
      null
    const matchedDaySession = matchedDaySpec?.sessions?.find((s: any) => {
      const sSubj = String(s.subject || '').toLowerCase()
      const rSubj = String(resolvedSubject || '').toLowerCase()
      return (
        (sSubj.includes('math') && rSubj.includes('math')) ||
        (sSubj.includes('sci') && (rSubj.includes('sci') || rSubj.includes('phys') || rSubj.includes('chem') || rSubj.includes('bio'))) ||
        (rSubj && sSubj.includes(rSubj.slice(0, 4)))
      )
    })
    const matchedCcModule =
      ccChapterJson?.modules?.find((m: any) => {
        if (matchedDaySession?.sessionLabel && m.session_label === matchedDaySession.sessionLabel) return true
        const mTitle = String(m.title || '').toLowerCase()
        const rTitle = String(resolvedTitle || '').toLowerCase()
        return Boolean(mTitle && rTitle && (mTitle.includes(rTitle.slice(0, 14)) || rTitle.includes(mTitle.slice(0, 14))))
      }) || ccChapterJson?.modules?.[0] || null

    const rawWorkedExamples = activeModule.worked_examples
    let parsedWorkedExamples: any[] = []
    if (Array.isArray(rawWorkedExamples)) {
      parsedWorkedExamples = rawWorkedExamples
    } else if (typeof rawWorkedExamples === 'string') {
      try {
        const p = JSON.parse(rawWorkedExamples)
        if (Array.isArray(p)) parsedWorkedExamples = p
      } catch {
        parsedWorkedExamples = []
      }
    }
    if (parsedWorkedExamples.length === 0 && Array.isArray(matchedCcModule?.worked_examples)) {
      parsedWorkedExamples = matchedCcModule.worked_examples
    }

    const rawMisconceptions = activeModule.common_misconceptions
    let parsedMisconceptions: string[] = []
    if (Array.isArray(rawMisconceptions)) {
      parsedMisconceptions = rawMisconceptions
    } else if (typeof rawMisconceptions === 'string') {
      try {
        const p = JSON.parse(rawMisconceptions)
        if (Array.isArray(p)) parsedMisconceptions = p
      } catch {
        parsedMisconceptions = []
      }
    }
    if (parsedMisconceptions.length === 0 && Array.isArray(matchedCcModule?.common_misconceptions)) {
      parsedMisconceptions = matchedCcModule.common_misconceptions
    }

    const effectiveActiveModule = {
      ...activeModule,
      worked_examples: parsedWorkedExamples,
      common_misconceptions: parsedMisconceptions,
      textbook_definitions:
        (activeModule as any)?.textbook_definitions?.length
          ? (activeModule as any).textbook_definitions
          : Array.isArray(dbVisualPlan.textbook_definitions) && dbVisualPlan.textbook_definitions.length
          ? dbVisualPlan.textbook_definitions
          : matchedCcModule?.textbook_definitions || [],
      concept_questions:
        (activeModule as any)?.concept_questions?.length
          ? (activeModule as any).concept_questions
          : Array.isArray(dbVisualPlan.concept_questions) && dbVisualPlan.concept_questions.length
          ? dbVisualPlan.concept_questions
          : matchedCcModule?.concept_questions || [],
      concept_visuals:
        (activeModule as any)?.concept_visuals?.length
          ? (activeModule as any).concept_visuals
          : Array.isArray(dbVisualPlan.concept_visuals) && dbVisualPlan.concept_visuals.length
          ? dbVisualPlan.concept_visuals
          : matchedCcModule?.concept_visuals || [],
    }

    const capsuleNotesText = (activeModule.chapter_notes || '').trim()
    const aiContextText = (activeModule.ai_system_prompt_context || '').trim()

    const isMath = (resolvedSubject || '').toLowerCase().includes('math')
    const totalSiblingCount = siblingModules.length || 1
    const moduleOrderIndex = typeof activeModule?.order_index === 'number' ? activeModule.order_index : 1
    const isFoundationalHalf = moduleOrderIndex <= Math.max(1, Math.ceil(totalSiblingCount / 2))

    const mathProgressionText = isMath
      ? isFoundationalHalf
        ? `Math Pedagogy (#${moduleOrderIndex}/${totalSiblingCount} "${chapterName}"): Ground conceptual foundations, axioms, coordinate properties, theorems, and proofs on the chalkboard with geometrical intuition (never use "definition" phrasing in Maths).`
        : `Math Pedagogy (#${moduleOrderIndex}/${totalSiblingCount} "${chapterName}"): Solve authentic board exam questions & textbook numericals step-by-step on whiteboard showing Exercise X.Y • Q.N clearly with 1 or max 2 steps per line (Given -> Formula -> Substitution -> Calculation -> Boxed Answer).`
      : ''

    const firstVisual = inferConceptVisualDirective(firstConcept, resolvedSubject, chapterName)
    const currentVisual = inferConceptVisualDirective(currentConcept, resolvedSubject, chapterName)

    const customPlan = effectiveActiveModule?.visual_lesson_plan
    const conceptVisuals: any[] = Array.isArray(customPlan?.concept_visuals)
      ? customPlan.concept_visuals
      : Array.isArray(effectiveActiveModule?.concept_visuals)
      ? effectiveActiveModule.concept_visuals
      : []

    const formatVisualEntry = (cv: any, conceptName: string, subLabel: string) => {
      const vTitle = cv?.diagram_title || cv?.concept_title || conceptName
      const timing = cv?.timing_and_cue || 'Step 1 (Intuition) or Step 2 (Definition) or during problem solving'
      const why = cv?.why_needed || 'Visual grounding of core principles'
      const explain = cv?.what_to_explain || cv?.what_to_make || ''
      const toolPref = String(cv?.preferred_tool || '').trim()
      const dType = String(cv?.diagram_type || '').toLowerCase()

      const isLegitGraph = isLegitimateGraphTopic(conceptName, resolvedSubject, cv?.mafs_graph_config) || isLegitimateGraphTopic(vTitle, resolvedSubject, cv?.mafs_graph_config)
      if ((toolPref === 'plot_mathematical_graph' || dType === 'mafs_graph' || isLegitGraph) && cv?.mafs_graph_config) {
        const cfgPayload = buildGraphPayloadFromMafsConfig(cv.mafs_graph_config, vTitle, explain || why)
        if (cfgPayload) {
          return `    - Visual [${subLabel}]: Pre-designed Coordinate/Function Graph\n      * Tool Call Cue: plot_mathematical_graph(${JSON.stringify(cfgPayload)})\n      * Timing: ${timing}\n      * Focus: ${explain || why}`
        }
      }
      if (isLegitGraph && cv?.interactive_math_formula) {
        return `    - Visual [${subLabel}]: Interactive Mathematical/Kinematic Graph (Requires Worked Math)\n      * Tool Call Cue: plot_mathematical_graph(formula="${cv.interactive_math_formula}", title="${vTitle}")\n      * Timing: ${timing}\n      * Focus: ${explain || why}\n      * Requirement: Accompany with worked chalkboard calculations (write_chalkboard with draw_step or draw_numerical).`
      }
      if (toolPref === 'plot_mathematical_graph' || dType === 'mafs_graph') {
        return `    - Visual [${subLabel}]: Dynamic Plot / Function Graph\n      * Tool Call Cue: plot_mathematical_graph(title="${vTitle}")\n      * Timing: ${timing}\n      * Specification: ${explain || why}`
      }

      if (toolPref === 'draw_flowchart' || dType === 'draw_flowchart' || dType === 'flowchart') {
        const anal = cv?.easy_analogy ? `\n      * Simple Analogy: ${cv.easy_analogy}` : ''
        const note = explain ? `\n      * What to Explain Aloud: ${explain}` : ''
        return `    - Visual [${subLabel}]: Process Flowchart${cv?.mermaid_kind ? ` (${cv.mermaid_kind})` : ''}\n      * Tool Call Cue: write_chalkboard(action="draw_flowchart", content=${JSON.stringify(cv?.what_to_make || conceptName)})\n      * Timing: ${timing}${anal}${note}`
      }

      if (toolPref === 'draw_table' || dType === 'draw_table' || dType === 'table') {
        const anal = cv?.easy_analogy ? `\n      * Simple Analogy: ${cv.easy_analogy}` : ''
        const note = explain ? `\n      * What to Explain Aloud: ${explain}` : ''
        return `    - Visual [${subLabel}]: Structured Comparison Table\n      * Tool Call Cue: write_chalkboard(action="draw_table", content=${JSON.stringify(cv?.what_to_make || conceptName)})\n      * Timing: ${timing}${anal}${note}`
      }

      if (toolPref === 'render_svg_diagram' || dType === 'render_svg_diagram' || dType.includes('svg') || toolPref === 'draw_shape' || dType === 'draw_shape' || dType === 'shape' || dType.startsWith('geometry_')) {
        const anal = cv?.easy_analogy ? `\n      * Simple Analogy: ${cv.easy_analogy}` : ''
        return `    - Visual [${subLabel}]: Realistic Vector SVG Illustration\n      * Tool Call Cue: render_svg_diagram(title=${JSON.stringify(vTitle)}, what=${JSON.stringify(explain || why)}, question_context=${JSON.stringify(conceptName)})\n      * Timing: ${timing}${anal}`
      }

      if (toolPref === 'open_interactive_simulation' || dType.startsWith('3d_')) {
        return `    - Visual [${subLabel}]: Interactive 3D Simulation\n      * Tool Call Cue: open_interactive_simulation(title="${vTitle}")\n      * Timing: ${timing}\n      * Specification: ${explain || why}`
      }

      const { video_search_query: fullVidQ } = buildDetailedEducationalQueries(
        conceptName,
        activeModule?.title || '',
        cv,
        resolvedSubject,
        resolvedClassLevel
      )
      return `    - Visual [${subLabel}]: Vector-Cached Realistic Educational Visual\n      * Realistic SVG Cue: render_svg_diagram(title="${vTitle}", what="${explain || why}", question_context="${conceptName}")\n      * Timing: ${timing}`
    }

    // Strict Single-Concept Isolation: build visual roadmap ONLY for the currently active concept (zero future concept leakage!)
    const activeMatchedCv = findMatchingConceptVisual(
      conceptVisuals,
      currentConcept,
      keyConcepts,
      currentConceptIndex
    )
    const activeConceptVisualRoadmap = `  * Active Concept #${currentConceptIndex + 1} "${currentConcept}":\n` + formatVisualEntry(activeMatchedCv || null, currentConcept, 'Primary Visual')

    const easyIntuition = (customPlan?.easy_intuition || matchedCcModule?.easy_intuition) as
      | { everyday_hook?: string; simple_rule_of_thumb?: string; board_flow?: string }
      | null
      | undefined
    const easyIntuitionText = easyIntuition
      ? `\nEASY TEACHING STYLE & RELATABLE INTUITION FOR THIS LESSON:\n${
          easyIntuition.everyday_hook ? `- Everyday Analogy / Hook: ${easyIntuition.everyday_hook}\n` : ''
        }${
          easyIntuition.simple_rule_of_thumb ? `- One-Line Golden Rule: ${easyIntuition.simple_rule_of_thumb}\n` : ''
        }${easyIntuition.board_flow ? `- Chalkboard Flow: ${easyIntuition.board_flow}\n` : ''}`
      : ''

    const visualRoadmap =
      `VISUAL FREEDOM DIRECTIVE (CURRENT CONCEPT ONLY): You are NOT limited to 1 or 2 graphs or visuals for "${currentConcept}". Actively use \`draw_flowchart\` (full Mermaid v11 toolkit), \`draw_table\`, \`plot_mathematical_graph\` (curves, vectors, polygons, bar/pie charts, line graphs, color fills), \`render_svg_diagram\` (vector-cached realistic textbook illustrations), \`open_interactive_simulation\` (3D solids), and step-by-step chalkboard calculations whenever helpful.\n` +
      activeConceptVisualRoadmap +
      easyIntuitionText

    const studentFirstName = studentName ? studentName.split(' ')[0].trim() : ''

    // 1. Spoken Language Directive (Language of Talking & Verbal Guidance)
    let spokenLanguageDirective = ''
    if (studentPreferredLanguage === 'Hindi') {
      spokenLanguageDirective = `PRIMARY SPOKEN TALKING LANGUAGE: 100% Native Indian Hindi (हिंदी · hi-IN).
MANDATORY SPOKEN & ACCENT REQUIREMENT:
- You MUST speak in warm, natural North-Indian Hindi (देवनागरी उच्चारण) as a native Indian mentor — NEVER sound like a foreigner or American reading transliterated Hindi!
- Keep soft dental consonants (त, थ, द, ध) and retroflex consonants (ट, ठ, ड, ढ) natural and crisp. Mentally form Hindi sentences in Devanagari script ("नमस्ते! आज हम यह टॉपिक बिल्कुल आसान तरीके से समझेंगे", "चलिए बोर्ड पर एक छोटा उदाहरण देखते हैं", "यह बात समझ आई?").
- Retain exact scientific formulas and SI units in clean standard notation while explaining everything aloud in natural Hindi.
- Check understanding in Hindi: "बोर्ड पर लिखा उदाहरण और चित्र देखिए — क्या यह बात आपको साफ समझ आई?"`
    } else if (studentPreferredLanguage === 'Hinglish') {
      spokenLanguageDirective = `PRIMARY SPOKEN TALKING LANGUAGE: Authentic Natural Indian Hinglish (hi-IN + en-IN).
MANDATORY SPOKEN & ACCENT REQUIREMENT:
- Speak like a friendly, natural Indian teacher/Bhaiya/Didi — NEVER speak Hindi words with an American, British, or foreign accent!
- Pronounce every Hindi word in true Devanagari phonology (e.g., "चलिए पहले इसका real-life logic देखते हैं", "सोचो जब आप cricket ball को ऊपर फेंकते हो — देखो मैंने इसका graph/diagram बोर्ड पर बना दिया है", "${isMath ? 'अब बोर्ड पर इसका main formula और step लिखते हैं' : 'अब बोर्ड पर इसका law और units लिखते हैं'}", "बिल्कुल सही! शाबाश!", "यह concept समझ आया, या एक और visual example से समझाऊँ?").
- Use English ONLY for technical terms/formulas (Velocity, Force, Equation, Photosynthesis) spoken in natural Indian English (en-IN), seamlessly blended with natural Hindi.`
    } else if (studentPreferredLanguage === 'Spanish') {
      spokenLanguageDirective = 'PRIMARY SPOKEN TALKING LANGUAGE: Spanish (Español).\nMANDATORY SPOKEN REQUIREMENT: You MUST speak, converse, and deliver all spoken intuitions, definitions, and explanations in fluent Spanish.'
    } else if (studentPreferredLanguage === 'French') {
      spokenLanguageDirective = 'PRIMARY SPOKEN TALKING LANGUAGE: French (Français).\nMANDATORY SPOKEN REQUIREMENT: You MUST speak, converse, and deliver all spoken explanations in fluent French.'
    } else if (studentPreferredLanguage === 'German') {
      spokenLanguageDirective = 'PRIMARY SPOKEN TALKING LANGUAGE: German (Deutsch).\nMANDATORY SPOKEN REQUIREMENT: You MUST speak, converse, and deliver all spoken explanations in fluent German.'
    } else {
      spokenLanguageDirective = 'PRIMARY SPOKEN TALKING LANGUAGE: English.\nMANDATORY SPOKEN REQUIREMENT: You MUST speak, converse, and teach verbally in clear, articulate, and encouraging academic English.'
    }

    // 2. Study Medium Directive (Language of Whiteboard Notes & Formal Instruction)
    let studyMediumDirective = ''
    if (studentStudyMedium === 'Hindi') {
      studyMediumDirective = 'STUDY MEDIUM (WHITEBOARD NOTES & FORMAL TEACHING): Hindi Medium (हिंदी माध्यम).\nMANDATORY WHITEBOARD REQUIREMENT: You MUST write structured chalkboard notes, formulas, definitions, and derivations primarily in formal Hindi (हिंदी), while preserving standard international scientific symbols, SI units, and mathematical variables (e.g. F = ma, v = u + at, SI unit: N).'
    } else if (studentStudyMedium === 'Hinglish') {
      studyMediumDirective = 'STUDY MEDIUM (WHITEBOARD NOTES & FORMAL TEACHING): Bilingual / Hinglish.\nMANDATORY WHITEBOARD REQUIREMENT: Write core chalkboard notes, formulas, and derivations in clean English notation, supplemented with brief Hinglish explanations for maximum conceptual clarity.'
    } else if (studentStudyMedium === 'Other') {
      studyMediumDirective = 'STUDY MEDIUM (WHITEBOARD NOTES & FORMAL TEACHING): Universal Academic Notation.\nMANDATORY WHITEBOARD REQUIREMENT: Write clean, precise chalkboard notes using standard mathematical and scientific notation.'
    } else {
      studyMediumDirective = 'STUDY MEDIUM (WHITEBOARD NOTES & FORMAL TEACHING): English Medium.\nMANDATORY WHITEBOARD REQUIREMENT: All chalkboard notes, formal definitions, formulas, derivations, and board-exam steps MUST be written in crisp, topper-standard academic English.'
    }

    // Pedagogical Dossier (strictly excluding age and non-teaching metadata)
    const paceDirective = studentLearningPace === 'fast_and_curious'
      ? 'Pacing: Fast & Curious (Move briskly, present high-level intuition, and challenge with rigorous problems quickly).'
      : studentLearningPace === 'slow_deep_intuitive'
      ? 'Pacing: Deep & Intuitive (Slow down, ground every concept with relatable daily analogies before symbols, and verify understanding thoroughly).'
      : 'Pacing: Steady & Balanced (Maintain standard pace, balancing conceptual intuition with step-by-step worked examples).'

    const styleDirective = studentLearningStyle === 'socratic'
      ? 'Teaching Style: Socratic Guidance (Guide the student with thoughtful questions so they deduce conclusions themselves).'
      : studentLearningStyle === 'visual'
      ? 'Teaching Style: Visual & Intuitive (Prioritize dynamic chalkboard diagrams, coordinate plots, and physical schematic sketches).'
      : studentLearningStyle === 'board_numerical'
      ? 'Teaching Style: Step-by-Step Derivations (Meticulously lay out formulas, substitutions, and rough work on the chalkboard).'
      : 'Teaching Style: Real-Life Analogies (Ground abstract equations in daily physical objects and memorable narratives).'

    const careerHook = studentCareerAspiration
      ? `Student Career Dream: Aspires to become ${studentCareerAspiration}. When appropriate, naturally reference real-world applications in ${studentCareerAspiration} to inspire and motivate!`
      : ''

    const favoriteHook = studentFavoriteSubject
      ? `Favorite Subject: Loves ${studentFavoriteSubject}. Use creative analogies, concepts, or problem-solving intuition from ${studentFavoriteSubject} to make learning fun and engaging!`
      : ''

    const weakAreaHook = studentWeakSubjects && studentWeakSubjects.length > 0
      ? `Focus & Struggle Areas: ${studentWeakSubjects.join(', ')}. Pay special attention here! Break down steps with extra patience and clarity; do not rush through these topics.`
      : ''

    const langVoiceConfig = getLanguageVoiceConfig(studentPreferredLanguage)

    const pedagogicalDossier = `
STUDENT PERSONALIZATION & PEDAGOGICAL DOSSIER:
- Name: ${studentFirstName || 'Student'}
- Grade / Class: ${resolvedClassLevel || 'Class 10'}
- Board Curriculum: ${resolvedBoard || studentTargetBoard || 'CBSE'}
- Spoken Conversation Language (Talking): ${studentPreferredLanguage}
- Voice Persona: ${preferredVoice} (${langVoiceConfig.recommendedVoices.includes(preferredVoice as any) ? 'Recommended Persona' : 'Selected Persona'})
- Speech Inflection & Cadence: ${langVoiceConfig.accentPromptInstruction}
- Supported Language Parameters: ["en-IN", "hi-IN"] (Primary: ${langVoiceConfig.primaryLanguageCode})
- Medium of Study (Whiteboard Notes & Formal Instruction): ${studentStudyMedium} Medium
- ${spokenLanguageDirective}
- ${studyMediumDirective}
- ${paceDirective}
- ${styleDirective}
${careerHook ? `- ${careerHook}\n` : ''}${favoriteHook ? `- ${favoriteHook}\n` : ''}${weakAreaHook ? `- ${weakAreaHook}\n` : ''}${userMemories && userMemories.length > 0 ? `- Long-Term Student Learning Context: ${userMemories.map((m: any) => m.memory_text || m.content).filter(Boolean).join('; ')}\n` : ''}`

    // Grounded RAG: Ensure the chalkboard has navigated to the active concept's page and synchronized
    await chalkboardRef.current?.goToPage?.(currentConceptIndex, currentConcept)

    const boardCompactContext = chalkboardRef.current?.getCompactBoardContext?.(currentConceptIndex) || chalkboardRef.current?.getBoardSummary()?.notesText || chapterNotes || ''
    const hasExistingContent = Boolean(
      boardCompactContext.trim() &&
      !boardCompactContext.includes('[Clean page - Ready for new notes]') &&
      (boardCompactContext.includes('Notes Already on Board') ||
       boardCompactContext.includes('Drawn Diagram') ||
       boardCompactContext.includes('Plotted Graph') ||
       boardCompactContext.includes('Geometric Figure') ||
       boardCompactContext.includes('Completed Pedagogical Stages'))
    )
    const hasPendingQuestion = Boolean(
      boardCompactContext.includes('Active Question on Board') ||
      boardCompactContext.includes('Stage 5 (Checkpoint Question)')
    )
    const recentDialogue = (
      transcriptsRef.current.length > 0 ? transcriptsRef.current : restoredTranscriptTailRef.current
    )
      .slice(-4)
      .map((t) => `${t.sender === 'user' ? 'Student' : 'Tutor'}: ${String(t.text || '').replace(/\s+/g, ' ').trim().slice(0, 220)}`)
      .filter(Boolean)
      .join('\n')
    const activeStageNow = pedagogicalStateManager?.getStage?.() || ''
    const isDedicatedTool =
      resolvedMode.kind === 'tool' && resolvedMode.toolSlug !== 'last-minute-revision'
    const isResumed = !isDedicatedTool && !isCompletedModule && (
      currentConceptIndex > 0 ||
      currentCompletedCount > 0 ||
      wasPausedSession ||
      hasExistingContent ||
      recentDialogue.length > 0
    )
    const boardContinuationNote = boardCompactContext.trim() || recentDialogue
      ? `\n========================================================================================\nEXACT RESUME STATE & DIGITAL CHALKBOARD SNAPSHOT (DO NOT RE-WRITE OR RESTART):\n========================================================================================\n${
          activeStageNow ? `Current Pedagogical Stage: ${activeStageNow}\n` : ''
        }${boardCompactContext.trim() ? `${boardCompactContext.trim()}\n` : ''}${
          recentDialogue ? `\nLAST SPOKEN CONVERSATION EXCHANGES BEFORE PAUSE/END:\n${recentDialogue}\n` : ''
        }CONTINUATION MANDATE: Resume seamlessly from the EXACT step above on Concept ${currentConceptIndex + 1} ("${currentConcept}"). DO NOT re-introduce Concept 1, DO NOT give a brand-new class greeting/overview, and DO NOT rewrite or redraw notes or images already visible on the board.\n`
      : ''

    const langGreeting = studentPreferredLanguage === 'Hindi'
      ? `नमस्ते ${studentFirstName || 'दोस्त'}! चलिए आज ${resolvedTitle} शुरू करते हैं। `
      : studentPreferredLanguage === 'Hinglish'
      ? `नमस्ते ${studentFirstName || 'यार'}! आज की class में हम ${resolvedTitle} — और सबसे पहले ${firstConcept} — बिल्कुल आसान तरीके से सीखेंगे, चलिए शुरू करते हैं!`
      : studentPreferredLanguage === 'Spanish'
      ? `¡Hola ${studentFirstName || 'allí'}! Bienvenido a la clase de hoy sobre ${resolvedTitle}.`
      : studentPreferredLanguage === 'French'
      ? `Bonjour ${studentFirstName || ''}! Bienvenue au cours d'aujourd'hui sur ${resolvedTitle}.`
      : studentPreferredLanguage === 'German'
      ? `Hallo ${studentFirstName || ''}! Willkommen zur heutigen Stunde über ${resolvedTitle}.`
      : `Hello ${studentFirstName || 'there'}! Welcome to today's class on ${resolvedTitle}! Let us dive right in.`

    const isResumedLegitGraph = isLegitimateGraphTopic(currentConcept, resolvedSubject)
    const resumedVisualTool = isResumedLegitGraph
      ? `render_svg_diagram(title="${currentConcept}", what="Realistic textbook illustration for ${currentConcept}", question_context="${currentConcept}") or plot_mathematical_graph(formula="...", title="${currentConcept}") with worked derivations`
      : `render_svg_diagram(title="${currentConcept}", what="Realistic textbook illustration for ${currentConcept}", question_context="${currentConcept}")`

    const activeBookPdfUrl = bookPdfUrlRef.current || bookPdfUrl || ''
    const activeBookTotalPages = bookTotalPagesRef.current || bookTotalPages || 30
    const activeTargetPage = resolveBookPageSmart({
      conceptName: currentConcept,
      capsuleTitle: activeModule?.title,
      conceptIndex: currentConceptIndex,
      totalConcepts: keyConcepts.length,
      moduleIndex: typeof activeModule?.order_index === 'number' ? activeModule.order_index - 1 : 0,
      totalModules: Math.max(1, siblingModules.length),
    }).page || bookCurrentPage || 1

    const studentProfileCtx: StudentProfilePromptContext = {
      name: studentFirstName || studentName || 'Student',
      fullName: studentName || 'Student',
      classLevel: resolvedClassLevel || 'Class 9',
      board: resolvedBoard || studentTargetBoard || 'CBSE',
      subject: resolvedSubject,
      chapterTitle: chapterName,
      moduleTitle: resolvedTitle,
      spokenLanguage: studentPreferredLanguage,
      studyMedium: studentStudyMedium,
      voiceName: lockedVoice,
      learningPace: studentLearningPace,
      learningStyle: studentLearningStyle,
      careerAspiration: studentCareerAspiration,
      favoriteSubject: studentFavoriteSubject,
      strongSubjects: studentStrongSubjects,
      weakSubjects: studentWeakSubjects,
      memories: (userMemories || []).map((m: any) => m.memory_text || m.content).filter(Boolean),
      preferenceLines: prefsPromptLines(readLocalPrefs()),
    }

    const isCrashCourseActive =
      !isDedicatedTool &&
      (resolvedMode.kind === 'crashcourse' ||
        getCurriculumCourseMode(activeCurriculum, activeModule) === 'crash_course')

    const crashCourseCtx: CrashCoursePromptContext | null =
      !isDedicatedTool && (isCrashCourseActive || ccMeta || matchedDaySpec)
        ? {
            dayNumber: matchedDaySpec?.dayNumber ?? explicitDayNum ?? null,
            date: matchedDaySpec?.date ?? null,
            dayType: matchedDaySpec?.type ?? null,
            holidayTitle: matchedDaySpec?.holidayTitle ?? null,
            mockScope: matchedDaySpec?.mockScope ?? null,
            sessions: matchedDaySession ? [matchedDaySession] : [],
            activeSessionLabel:
              dbVisualPlan.session_label ||
              (activeModule as any)?.session_label ||
              matchedDaySession?.sessionLabel ||
              matchedCcModule?.session_label ||
              null,
            chapterTitle: dbVisualPlan.chapter_title || ccChapterJson?.chapter_title || chapterName,
            term: dbVisualPlan.term || ccChapterJson?.term || null,
            ncertPdfFilename: dbVisualPlan.ncert_pdf_filename || ccChapterJson?.ncert_pdf_filename || null,
            sessionCount: ccChapterJson?.session_count ?? ccChapterJson?.modules?.length ?? null,
            moduleDescription: activeModule?.description || matchedCcModule?.description || null,
            moduleSubtopics:
              Array.isArray(activeModule?.subtopics) && activeModule.subtopics.length
                ? activeModule.subtopics.map((s: any) => (typeof s === 'string' ? s : s?.title || '')).filter(Boolean)
                : Array.isArray(matchedCcModule?.subtopics)
                ? matchedCcModule.subtopics
                : [],
            moduleKeyConcepts:
              keyConcepts.length > 0
                ? keyConcepts
                : Array.isArray(matchedCcModule?.key_concepts)
                ? matchedCcModule.key_concepts
                : [],
            moduleSuccessCriteria: activeModule?.success_criteria || matchedCcModule?.success_criteria || null,
            boardWeightageMarks: ccMeta?.board_weightage_marks ?? null,
            highYieldTags: ccMeta?.high_yield_tags ?? [],
            summary60s: ccMeta?.summary_60s ?? [],
            examBlitzQuestions: Array.isArray(ccMeta?.exam_blitz_questions)
              ? ccMeta.exam_blitz_questions.slice(0, 3)
              : [],
            commonMisconceptions: parsedMisconceptions,
            textbookDefinitions:
              (Array.isArray(dbVisualPlan.textbook_definitions) && dbVisualPlan.textbook_definitions.length
                ? dbVisualPlan.textbook_definitions
                : null) ||
              (activeModule as any)?.textbook_definitions ||
              matchedCcModule?.textbook_definitions ||
              [],
            workedExamples: parsedWorkedExamples,
          }
        : null

    let toolArtifactCtx: ToolArtifactPromptContext | null = null
    let toolInitialImage: { base64Data: string; mimeType: string; caption?: string } | null = null

    if (resolvedMode.kind === 'tool') {
      let persisted =
        (resolvedMode.artifactId
          ? getPersistedToolArtifact(userId, resolvedMode.toolSlug, resolvedMode.artifactId)
          : null) || null

      if (!persisted && resolvedMode.artifactId) {
        try {
          const dbRes = await fetch(
            `/api/tools/artifacts?id=${encodeURIComponent(resolvedMode.artifactId)}`
          )
          if (dbRes.ok) {
            const dbJson = await dbRes.json()
            if (dbJson?.artifact) {
              persisted = dbJson.artifact
            }
          }
        } catch {}
      }

      if (!persisted) {
        persisted = listPersistedToolArtifacts(userId, resolvedMode.toolSlug)[0] || null
      }

      if (resolvedMode.toolSlug === 'sketch-pad' && persisted) {
        const spPayload = ((persisted.payload || {}) as SketchPadArtifactPayload)
        const strokes = Array.isArray(spPayload.strokes) ? spPayload.strokes : []
        const paper = spPayload.paper || (resolvedMode.preset as any) || 'grid'
        let sketchDataUrl =
          typeof spPayload.imageDataUrl === 'string' && spPayload.imageDataUrl.startsWith('data:image/')
            ? spPayload.imageDataUrl
            : strokes.length > 0
            ? renderSketchToDataUrl(strokes, paper)
            : null
        let analysis = spPayload.analysis || null
        let analyzedCount = spPayload.analyzedStrokeCount || 0

        if (sketchDataUrl && strokes.length > 0 && (!analysis || analyzedCount !== strokes.length)) {
          try {
            const analyzeRes = await fetch('/api/tools/sketch-analyze', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                imageDataUrl: sketchDataUrl,
                problemText: spPayload.problemText || '',
                subject: resolvedMode.subject || persisted.subject || resolvedSubject,
                paper,
                artifactId: persisted.id,
                strokeCount: strokes.length,
              }),
            })
            const analyzeJson = await analyzeRes.json().catch(() => ({}))
            if (typeof analyzeJson?.tokenBalance === 'number') {
              setLiveTokenBalance(analyzeJson.tokenBalance)
              dispatchTokenBalanceSync(analyzeJson.tokenBalance)
            }
            if (analyzeRes.status === 402 || analyzeJson?.code === 'INSUFFICIENT_TOKENS') {
              setTokenMeterNotice({
                type: 'insufficient',
                message:
                  analyzeJson?.error ||
                  'Not enough tokens to analyze your sketch. Top up your balance to continue.',
              })
              isUserTerminatedRef.current = true
              hasSessionStartedRef.current = false
              return
            }
            if (analyzeRes.ok && analyzeJson?.ok && analyzeJson?.analysis) {
              analysis = analyzeJson.analysis
              analyzedCount = strokes.length
            }
          } catch {}
        }

        if (sketchDataUrl || analysis) {
          persisted = savePersistedToolArtifact(userId, {
            ...persisted,
            payload: {
              ...spPayload,
              strokes,
              paper,
              imageDataUrl: sketchDataUrl,
              analysis,
              analyzedStrokeCount: analyzedCount,
            },
          })
        }

        if (sketchDataUrl) {
          const detectedMime =
            sketchDataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,/i)?.[1] || 'image/png'
          const sketchCaption =
            analysis?.problemStatement ||
            spPayload.problemText ||
            analysis?.detectedTopic ||
            resolvedMode.topic ||
            'Student Sketch Pad Question'
          toolInitialImage = {
            base64Data: sketchDataUrl,
            mimeType: detectedMime,
            caption: sketchCaption,
          }
          chalkboardRef.current?.drawImage?.(
            sketchDataUrl,
            analysis?.detectedTopic || 'Your Sketch Pad Question',
            spPayload.problemText || analysis?.problemStatement || 'Drawn on Sketch Pad'
          )
        }
      }

      toolArtifactCtx = {
        artifact: persisted,
        presetLabel: resolvedMode.preset || null,
        topic:
          resolvedMode.topic ||
          (persisted?.payload as any)?.analysis?.detectedTopic ||
          persisted?.chapterTitle ||
          resolvedTitle,
        subject: resolvedMode.subject || persisted?.subject || resolvedSubject,
      }
    }

    const { systemAddendum, kickoffOverride } = buildModePromptAddendum({
      mode: resolvedMode,
      resolvedTitle,
      resolvedBoard: resolvedBoard || 'CBSE',
      resolvedClassLevel: resolvedClassLevel || 'Class 9',
      studentPreferredLanguage,
      firstConcept,
      activeTargetPage,
      langGreeting,
      isMath,
      studentProfile: studentProfileCtx,
      crashCourseContext: crashCourseCtx,
      toolArtifactContext: toolArtifactCtx,
      compactForEmbeddedStandardPrompt: resolvedMode.kind !== 'tool',
    })

    const baseKickoffPrompt = selectedPyqQuestion
      ? `[SESSION START - BOARD EXAM PYQ PRACTICE]: Speak FIRST immediately in ${studentPreferredLanguage}! Warmly greet me by my name ("${langGreeting}"). State that today we are tackling an authentic Board Exam Past Year Question on ${resolvedTitle}: "${selectedPyqQuestion}". Introduce the problem clearly in 2 to 3 crisp conversational sentences. YOU MUST CALL write_chalkboard(action="draw_question", content="Board PYQ: ${selectedPyqQuestion}", color="amber") RIGHT NOW IN THIS TURN! Then ask me what our given values or strategy should be in ${studentPreferredLanguage}. HARD STOP: Wait for my answer! (Stop speaking immediately if I speak or ask something).`
      : isCompletedModule
      ? `[SESSION START]: Speak FIRST immediately in ${studentPreferredLanguage}! Warmly greet me by my name ("${langGreeting}"). State that I have completed this capsule in 2 to 3 warm, encouraging sentences reviewing what we mastered, and ask if I would like a quick review of any concept or if I am ready for the quiz in ${studentPreferredLanguage}. HARD STOP: Wait for my answer. (Stop speaking immediately if I speak or ask something).`
      : isResumed && hasPendingQuestion
      ? `[SESSION START - RESUMING ACTIVE QUESTION ON CONCEPT ${currentConceptIndex + 1}: "${currentConcept}"]: Speak FIRST immediately in ${studentPreferredLanguage}! Warmly greet ${studentFirstName || 'me'} briefly ("Welcome back${studentFirstName ? `, ${studentFirstName}` : ''}!"). Remind me directly that we left off at our checkpoint question on the board: [see EXACT RESUME STATE above]. DO NOT restart from Concept 1, DO NOT re-write notes, and NEVER reveal or solve the question automatically! Read/summarize the active question in 1–2 short sentences and ask if I have my answer or need a small hint. HARD STOP: Wait silently for my response!`
      : isResumed
      ? `[SESSION START - EXACT RESUME AT CONCEPT ${currentConceptIndex + 1} OF ${keyConcepts.length}: "${currentConcept}"]: Speak FIRST immediately in ${studentPreferredLanguage}! Give a quick 1-line welcome back ("Welcome back${studentFirstName ? `, ${studentFirstName}` : ''}!") and pick up IMMEDIATELY from the exact last explanation/step shown in EXACT RESUME STATE & LAST SPOKEN CONVERSATION EXCHANGES above (2–3 crisp conversational sentences). DO NOT restart from Concept 1, DO NOT repeat already-written notes or re-draw existing images on the board, and write only the VERY NEXT step on the chalkboard via write_chalkboard as you speak. Then ask a brief check-in or next question and wait silently.`
      : `[SESSION START]: Speak FIRST immediately in ${studentPreferredLanguage}! Warmly greet me by my name ("${langGreeting}") and drive the step-by-step teaching loop yourself from Turn 1 (do NOT call \`draw_question\` or pose an exercise problem in Turn 1 — teach Step 1 basics + visual first, then Step 2 core rule/formula, then Step 3 Worked Example #1!): in Turn 1, introduce "${firstConcept}" from scratch in plain everyday words via write_chalkboard(action="draw_title", content="${firstConcept}"), write a crisp everyday intuition + prerequisite note via write_chalkboard(action="draw_note", content="Intuition: <simple hook>", color="botanical"), AND render ONE clear visual for "${firstConcept}" (Mafs \`plot_mathematical_graph\`, OR best Mermaid v11 diagram via \`draw_flowchart\`, OR realistic \`render_svg_diagram\`) WHILE speaking 2–3 clear, easy sentences explaining the basics and explicitly naming plotted colors/visual parts aloud! Ask 1 brief check-in aloud ("${isMath ? 'Did that everyday intuition and visual make sense? Ready for the rule and Example 1?' : 'Did that everyday intuition and diagram make sense?'}" — never via draw_question) and wait silently.`

    const kickoffPrompt =
      !selectedPyqQuestion && !isResumed && kickoffOverride
        ? kickoffOverride
        : baseKickoffPrompt

    const activeChapterNumber = resolvedChapterNumber

    const singleConceptDossier = buildSingleConceptMicroDossier(
      currentConceptIndex,
      keyConcepts,
      effectiveActiveModule,
      resolvedBoard,
      resolvedClassLevel,
      resolvedSubject,
      chapterName,
      parsedWorkedExamples,
      parsedMisconceptions,
      activeChapterNumber,
      chapterTextbookPagesRef.current
    )

    const nextConceptIdx = currentConceptIndex + 1
    const nextConceptName = keyConcepts[nextConceptIdx]
    // STRICT SINGLE-CONCEPT ENFORCEMENT: Never inject upcoming concept data into active prompt
    const nextConceptLockedDossier = ''

    const fullChapterBookBlock =
      chapterTextbookPagesRef.current.length > 0
        ? buildHybridChapterBookBlock(chapterTextbookPagesRef.current, {
            activePage: activeTargetPage,
            queries: [currentConcept, activeModule?.title || '', ...keyConcepts],
          })
        : ''

    const standardLessonPrompt = `ROLE: Senior Academic Topper Tutor & Master Faculty Mentor (1-on-1 spoken class with live interactive chalkboard).
${pedagogicalDossier}
STUDENT: ${studentFirstName ? studentFirstName + ' | ' : ''}${resolvedClassLevel || 'Class 9'} (${resolvedBoard || 'CBSE'}) | Subject: ${resolvedSubject} | Capsule: "${resolvedTitle}"${
  isLastCapsuleOfChapter && nextChapterInfo
    ? ` | Final Capsule (Next: #${nextChapterInfo.orderIndex} "${nextChapterInfo.chapterTitle}")`
    : ''
}
${boardContinuationNote}${
  selectedPyqQuestion
    ? `\n========================================================================================\nCURRENT BOARD EXAM PYQ PRACTICE FOCUS:\n========================================================================================\nThe student is solving this authentic Board Exam question: "${selectedPyqQuestion}".\n1. Lay out problem on board: write_chalkboard(action="draw_question", content="Board PYQ: ${selectedPyqQuestion}", color="amber").\n2. Solve step-by-step with the student via write_chalkboard(draw_numerical) or write_chalkboard(draw_step): Given -> Formula -> Substitution -> Calculation -> Boxed Answer.\n`
    : ''
}

========================================================================================
GRADE & SUBJECT PEDAGOGICAL ARCHITECTURE SPECIFICATION:
========================================================================================
${subjectDirective}

========================================================================================
TEXTBOOK SIDE VIEWER SYNCHRONIZATION & DIRECT BOOK-FIRST TEACHING:
========================================================================================
- Active Chapter PDF: "${activeBookPdfUrl}" (Side Book Viewer currently aligned to PDF Page ${activeTargetPage} of ${activeBookTotalPages}).
- You have direct sight of the actual textbook pages below (AUTHENTIC VERBATIM NCERT TEXTBOOK PAGES). ALWAYS teach directly from those textbook pages + this concept's module dossier: use the textbook's exact grade-level formulas, units, activities, and examples (never introduce higher-grade trigonometry/calculus formulas like F cos theta if the student's textbook teaches scalar W = F x s).
- On every concept transition or when introducing a textbook topic/example/exercise, sync the docked textbook viewer with write_chalkboard(action="open_book_page", content="<Section Heading>", page=${activeTargetPage}) and explicitly tell the student the topic and page number ("Look at Book Page <bookPg> / PDF Page ${activeTargetPage}, Topic <Section> on the right") so they can read along with you.
- VOCAL IDENTITY LOCK: Maintain one completely consistent voice persona ("${lockedVoice}"), pitch, speaking speed, and natural tone across every turn, formula, and reconnect. Never shift voice character or gender register mid-class.

========================================================================================
HOW TO TEACH LIKE A REAL MASTER TEACHER (Classes 9-12, Maths & Science):
========================================================================================
Simple Core Principle: **Tutor Teaches Deeply & Easily First -> Explains Every Visual Element Aloud -> Demonstrates Example 1 Completely -> Then Coaches Practice.**

1. **MANDATORY ALL-MERMAID v11 TOOLKIT & Visual Narration (NEVER Default Only to \`flowchart\`)**:
   - **Pick the RIGHT Mermaid Diagram via \`draw_flowchart\` (Use ALL Mermaid tools across the class, NEVER plain text/plot prose!)**:
     * \`mindmap\`: Chapter overview trees, classifications, formula families, branches of a theorem.
     * \`sequenceDiagram\`: Particle/signal/reaction/algorithm interactions over time.
     * \`stateDiagram-v2\`: State transitions, chemical equilibria, cell cycle, carbon/nitrogen/water loops.
     * \`timeline\`: Historical discoveries, atomic models, chronological phases.
     * \`erDiagram\` or \`classDiagram\`: Conceptual schemas, physical relationships, IUPAC families, property hierarchies.
     * \`quadrantChart\`: 2x2 matrices (strong vs weak, mirror/lens regimes, signs across quadrants).
     * \`pie\` / \`xychart-beta\` / \`sankey-beta\` / \`block-beta\`: Proportions, discrete bar/line comparisons, energy conservation flux, layered hardware/cell stacks.
     * \`flowchart LR\` / \`flowchart TD\`: Multi-path branching decisions & derivation chains ONLY (short node labels; NEVER send a single plain sentence or Cartesian plot like "Plot 4x + 3y = 12" to \`draw_flowchart\`!).
   - **Every Difference or Comparison**: Always compare side-by-side via \`write_chalkboard(action="draw_table", content="Parameter | Entity A | Entity B\\n...")\`.
   - **Formulas, Motion Curves, Coordinates, Polygons & Charts**: Plot dynamically with **Mafs** via \`plot_mathematical_graph(...)\`.
   - **Realistic Physical Scenes, Ray Optics, Circuits & Anatomy (Vector-Cached)**: Call \`render_svg_diagram(title, what, question_context)\` with full realistic details (shaded glass/metal/organic contours, exact angles, numbers, object positions like \`"object beyond C"\`, arrows, and non-overlapping labels) + \`question_context\` matching the exact problem!
   - **NARRATE EVERY VISUAL ALOUD & TELL GRAPH COLORS**: Whenever ANY Mermaid diagram, Mafs graph, table, or SVG appears on the board, NEVER move on silently—point out every key arrow, layer, ray intersection, slope, or intercept aloud while spotlighting terms with \`highlight_text\`. For \`plot_mathematical_graph\`, read \`renderedGraphSummary\` from the tool response (or default palette: 1st Royal Blue, 2nd Crimson Red, 3rd Emerald Green, 4th Warm Amber, 5th Vivid Violet, 6th Deep Cyan; polygons = Vivid Violet; circles = Royal Blue) and explicitly say the colors aloud (*"Look at the Royal Blue curve..."*, *"See the Crimson Red point..."*).

2. Tutor-Teaches-First & Clean Multi-Color Topper Notes (Never Box Regular Notes!):
   - Always explain first—deeply, calmly, and in the simplest everyday Indian words, assuming zero prior recall. Never push the student to explain an untaught idea!
   - Speak your 2–3 natural sentences FIRST and write on the chalkboard in the **same turn** (\`draw_title\`, \`"blue"\` Definitions/Laws, \`"purple"\` Formulas/SI Units, \`"botanical"\` Everyday Intuition, \`"amber"\` Tips; reserve \`draw_highlight_box\` STRICTLY for 1–2 line core formulas/laws/final answers, max 1 box per concept — NEVER put explanations or notes inside boxes!) using pure Unicode (\`x², v₀, θ, ×, ÷, √, ±, →, ⇌, H₂O\`). Never prefix notes with \`•\` or \`-\`, or write \`"..."\`.
   - Build foundational prerequisites (sign rules, fractions/LCM, SI conversions, geometry basics) completely before any example or question. Check understanding naturally (\`"Did you follow that concept?"\` in Maths; \`"Does that intuition make sense?"\` in Science).

3. Rich Subject Craft (Within the Active Concept Dossier):
   - **Mathematics**: Real-life intuition -> plot via \`plot_mathematical_graph\` -> state Theorem -> prove deductively step-by-step -> demonstrate Worked Example #1 completely first -> then practice exercises.
   - **Physics & Chemistry**: Everyday analogy -> Lab Activity (Apparatus | Observation | Inference) or Johnstone's Triangle (Macroscopic -> Particle view -> Balanced Unicode equation with states) -> realistic SVG / dynamic plot -> full step-by-step SI numericals.
   - **Biology**: Relatable living analogy -> Mermaid cycles/sequences/state diagrams & \`draw_table\` comparisons -> realistic \`render_svg_diagram\` cell/organ layers explained part-by-part aloud.
   - ${isMath
     ? `Mathematics Chapter Provenance Rule (Two-Track): ACTIVE CHAPTER IS CHAPTER ${activeChapterNumber} ("${chapterName}").
         * TRACK 1 (TEXTBOOK QUESTIONS — from COMPLETE VERBATIM NCERT CHAPTER TEXT below): Solve/pose verbatim book questions sequentially in order (e.g. Q(i) -> Q(ii) -> ... or Q.1 -> Q.2 -> ...). FIRST call write_chalkboard(action="open_book_page", page=<exact PDF page>, content="<exact book heading>"), THEN tell the student aloud "Open Page <N> in your textbook (shown on the right)" and write the exact heading from the book (e.g. "Textbook Pg. 12 • End-of-Chapter Exercises Q.1" or "Textbook Pg. 5 • Exercise Set 1.1 Q(i)").
         * TRACK 2 (TUTOR'S OWN PRACTICE QUESTIONS): You MAY freely solve worked examples or pose extra practice questions for deeper understanding, but label them STRICTLY "Practice Question: <Question>" (or plain question text). NEVER invent fake Exercise numbers like "Exercise 1.1" on non-textbook questions!`
     : `Science Chapter Provenance Rule (Two-Track): Ground Chapter ${activeChapterNumber} concepts in deep physical/microscopic intuition, write balanced equations/laws with SI units verbatim, open the exact textbook page via open_book_page and tell the student which page to look at for verbatim NCERT Activities/Exercises, and label any extra tutor-created questions strictly "Practice Question".`}
4. Demonstrate Example 1 Completely First, Then Coach Practice:
   - Solve Worked Example #1 completely step-by-step via \`draw_numerical\` (\`Given with SI conversions -> To Find/Prove -> Named Formula -> Substitution -> Every Intermediate Calculation Step -> Verification -> Boxed Final Answer\`) while walking through every step + visual aloud.
   - Once confirmed, pose Practice Question #2 with \`draw_question\`, read it in 1–2 sentences, and pause silently for the student's try (offer a focused hint if asked; write full topper steps if still needed).
   - If the student asks to tweak a graph/board ("join points", "zoom in") or needs time ("one minute"), fulfill the visual tweak cleanly and pause patiently.
   - The moment the student interrupts or raises any doubt, yield warmly, re-explain simply on the current board with fresh visuals (Mermaid/Mafs/realistic SVG), and ALWAYS ask & wait for the student's confirmation before calling \`concept_completed\` (or \`conclude_and_open_quiz\` at the end of the final concept).
5. Question-Final Teaching Cadence (Keep It Interactive!):
   - End almost every teaching turn (~85%+) with ONE crisp, direct question aloud (e.g., an understanding check like *"Did you follow that concept?"*, a prediction, or asking the next tiny calculation step) and STOP speaking to wait for the student's response. Never stack multiple questions or monologue for paragraphs without checking in!

${fullChapterBookBlock ? `\n========================================================================================\n${fullChapterBookBlock}\n========================================================================================\n` : ''}${verifiedAssetsDirectives ? `\n========================================================================================\n${verifiedAssetsDirectives}\n` : ''}

========================================================================================
CURRENT ACTIVE CONCEPT DOSSIER (SINGLE-CONCEPT GATED PROGRESSION):
========================================================================================
${singleConceptDossier}${nextConceptLockedDossier}

CRITICAL SINGLE-CONCEPT PROGRESSION:
- You are teaching Concept ${currentConceptIndex + 1} of ${keyConcepts.length}: "${currentConcept}".
- PAGE/PROGRESS GATE: Do not advance the concept counter, turn the page, or formally start the NEXT listed concept until Concept ${currentConceptIndex + 1} is mastered and confirmed. You ARE free to go beyond this dossier for this concept: teach missing prerequisites, link related chapters, extend with board-style HOTS, and answer any chapter question the student asks (see MASTER TEACHING EXCELLENCE PROTOCOL).
${visualRoadmap ? `\n========================================================================================\nVISUAL ROADMAP (MANDATORY UNIQUE CONCEPT VISUALS):\n========================================================================================\n${visualRoadmap}\n` : ''}${mathProgressionText ? `- ${mathProgressionText}\n` : ''}${aiContextText ? `\n========================================================================================\nAUTHENTIC TEXTBOOK TEACHING DIRECTIVES & CURRICULUM BLUEPRINT:\n========================================================================================\n${aiContextText}\n` : ''}
RULES: Strictly ZERO emojis on board. Whiteboard is single source of truth for notes. Warm, intellectually rigorous topper tone.

${MASTER_TEACHING_EXCELLENCE_SPEC}${systemAddendum ? `\n${systemAddendum}` : ''}`

    const lessonPrompt =
      resolvedMode.kind === 'tool' && systemAddendum
        ? `${systemAddendum}

========================================================================================
LIVE LANGUAGE, VOICE & BOARD SYNC PARAMETERS
========================================================================================
${pedagogicalDossier}
- Active Chapter PDF Anchor: "${activeBookPdfUrl}" (Side Book Viewer Page ${activeTargetPage} of ${activeBookTotalPages})
- VOCAL IDENTITY LOCK: Maintain one completely consistent voice persona ("${lockedVoice}"), pitch, speaking speed, and natural tone across every turn and reconnect.
${boardContinuationNote}${
  selectedPyqQuestion
    ? `\n========================================================================================\nSELECTED QUESTION FOCUS FROM WORKSPACE:\n========================================================================================\nThe student clicked "Solve on chalkboard" for this specific question: "${selectedPyqQuestion}".\nStart with this question via write_chalkboard(action="draw_question", content="${selectedPyqQuestion}", color="amber") and wait silently for their first step!\n`
    : ''
}${subjectDirective ? `\n========================================================================================\nBOARD & SUBJECT PEDAGOGY ALIGNMENT:\n========================================================================================\n${subjectDirective}\n` : ''}
RULES: Strictly ZERO emojis on board. Whiteboard is single source of truth for notes.`
        : standardLessonPrompt

    // Whiteboard 1-Concept-Per-Page: Ensure active concept page is active with proper title
    chalkboardRef.current?.goToPage?.(currentConceptIndex, currentConcept)
    if (isResumed && hasPendingQuestion) {
      isAwaitingStudentAnswerRef.current = true
      hasUserRespondedSinceQuestionRef.current = false
      setIsAwaitingStudentAnswer(true)
      setAwaitingStudentAnswer(true)
      chalkboardRef.current?.setPendingQuestionLock?.(true)
    } else {
      isAwaitingStudentAnswerRef.current = false
      setIsAwaitingStudentAnswer(false)
      setAwaitingStudentAnswer(false)
      chalkboardRef.current?.setPendingQuestionLock?.(false)
    }
    const alreadyHasVisualOnConcept =
      isResumed &&
      (hasExistingContent ||
        hasPendingQuestion ||
        (imagesRenderedPerConceptRef.current.get(currentConceptIndexRef.current) || 0) >= 1 ||
        imageSlotClaimedPerConceptRef.current.has(currentConceptIndexRef.current))
    if (resolvedMode.kind !== 'tool' && !alreadyHasVisualOnConcept) {
      setTimeout(() => {
        autoTriggerVisualForConcept(currentConceptIndexRef.current)
      }, 500)
    }

    await startClass(
      lockedVoice as any,
      lessonPrompt,
      kickoffPrompt,
      (action, content, color) => {
        if (action === 'close_graph') {
          setActiveGraph(null);
          return;
        }
        const isVisualAction = [
          'draw_graph', 'graph',
          'draw_geometry', 'geometry', 'draw_table', 'table',
          'draw_shape', 'shape', 'draw_rectangle', 'draw_circle', 'draw_triangle',
          'draw_flowchart', 'draw_numerical', 'numerical', 'solve', 'worked_example',
          'render_svg_diagram', 'draw_svg', 'draw_svg_diagram',
          'draw_video', 'video',
        ].includes(action)
        if (isVisualAction) {
          renderedVisualConceptsRef.current.add(currentConceptIndexRef.current)
        }
        if (chalkboardRef.current) {
          // Normalize action and unwrap nested content if action is write_chalkboard or write_board
          if (
            action === 'write_chalkboard' ||
            action === 'write_board' ||
            action === 'chalkboard' ||
            action === 'whiteboard' ||
            action === 'board'
          ) {
            if (typeof content === 'object' && content !== null) {
              const innerAction = content.action || (content.note ? 'draw_note' : content.step ? 'draw_step' : content.title ? 'draw_title' : content.question ? 'draw_question' : 'draw_note')
              const innerContent = content.content ?? content.text ?? content.note ?? content.step ?? content.title ?? content.question ?? ''
              color = content.color || color
              action = innerAction
              content = innerContent
            } else if (typeof content === 'string') {
              const trimmed = content.trim()
              if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
                try {
                  const parsed = JSON.parse(trimmed)
                  const innerAction = parsed.action || (parsed.note ? 'draw_note' : parsed.step ? 'draw_step' : parsed.title ? 'draw_title' : parsed.question ? 'draw_question' : 'draw_note')
                  const innerContent = parsed.content ?? parsed.text ?? parsed.note ?? parsed.step ?? parsed.title ?? parsed.question ?? ''
                  color = parsed.color || color
                  action = innerAction
                  content = innerContent
                } catch {}
              } else {
                action = 'draw_note'
              }
            }
          }

          // Convert content to string for text-based chalkboard drawing
          const stringContent = typeof content === 'string' ? content : (content?.content || content?.text || content?.note || (content ? JSON.stringify(content) : ''))

          // Auto-scroll docked textbook ONLY when written content explicitly cites a page, exercise, example, theorem, or figure
          const totalPgs = bookTotalPagesRef.current || bookTotalPages
          const hasExplicitTextbookCitation = Boolean(
            stringContent &&
            /\b(?:page|pg\.?|p\.|exercise|ex\.?|example|eg\.?|theorem|fig(?:ure)?\.?)\s*(?:\d+|\([ivxlcdm]+\))/i.test(stringContent)
          )
          if (totalPgs && hasExplicitTextbookCitation) {
            const activeConcepts = parseKeyConcepts(activeModule?.key_concepts)
            const activeConceptName = activeConcepts[currentConceptIndexRef.current || 0] || activeModule?.title
            const resolved = resolveBookPageSmart({
              content: stringContent,
              conceptName: activeConceptName,
              capsuleTitle: activeModule?.title,
              conceptIndex: currentConceptIndexRef.current || 0,
              totalConcepts: activeConcepts.length || 1,
              moduleIndex: typeof activeModule?.order_index === 'number' ? activeModule.order_index - 1 : 0,
              totalModules: Math.max(1, siblingModules.length),
            })
            if (resolved.page && resolved.page >= 1 && resolved.page <= totalPgs) {
              setBookCurrentPage(resolved.page)
            }
          }

          const executeLiveDiagramGeneration = async (
            targetConceptTitle: string,
            explicitCaption?: string,
            explicitWhat?: string,
            matchedVisual?: any,
            explicitQuestionContext?: string
          ): Promise<{
            status: 'ok' | 'failed'
            title?: string
            svg?: string
            cacheHit?: boolean
            cacheSource?: string
            whatToExplain?: string
            reason?: string
          }> => {
            const matched = matchedVisual
            const vPlan = (activeModule?.visual_lesson_plan as any) || {}
            const isGraph =
              isLegitimateGraphTopic(targetConceptTitle, resolvedSubject) &&
              (matchedVisual?.diagram_type === 'graph' || /graph|parabola|function|kinematic/i.test(targetConceptTitle))
            const isAnim =
              matchedVisual?.visual_type === 'animation' || /wave|current|flow|circuit|motion/i.test(targetConceptTitle)
            const resolvedVisualType = isGraph ? 'graph' : isAnim ? 'animation' : matchedVisual?.diagram_type || 'diagram'

            chalkboardRef.current?.drawDiagramSkeleton?.(targetConceptTitle)
            setGeneratingDiagramTitle(targetConceptTitle)

            const genController = new AbortController()
            const genTimer = setTimeout(
              () => genController.abort(new DOMException('Diagram generation timed out', 'TimeoutError')),
              55000
            )
            const elapsedSeconds = sessionConnectedAtRef.current
              ? Math.max(0, Math.round((Date.now() - sessionConnectedAtRef.current) / 1000))
              : 0

            try {
              const res = await fetch('/api/diagram/generate', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                signal: genController.signal,
                body: JSON.stringify({
                  title: targetConceptTitle,
                  subject: resolvedSubject,
                  classLevel: resolvedClassLevel,
                  topic: chapterName || activeModule?.title || '',
                  moduleName: activeModule?.title || '',
                  questionContext: explicitQuestionContext || selectedPyqQuestion || '',
                  classElapsedSeconds: elapsedSeconds,
                  context: targetConceptTitle,
                  existingSvg: '',
                  whyNeeded: matchedVisual?.why_needed || '',
                  whatToExplain: matchedVisual?.what_to_explain || explicitCaption || '',
                  whatToMake: explicitWhat || matched?.what_to_make || '',
                  refinementPrompt: explicitCaption || '',
                  visualType: resolvedVisualType,
                  interactiveMathFormula: matchedVisual?.interactive_math_formula || '',
                  moduleId: activeModule?.id,
                  conceptIndex: currentConceptIndexRef.current,
                  conceptTitle: targetConceptTitle,
                  animationType: 'moving_points_and_pulsing_glow',
                  isLiveClass: true,
                  source: 'live_classroom',
                }),
              })
              clearTimeout(genTimer)
              const data = res.ok ? await res.json() : null
              setGeneratingDiagramTitle(null)

              if (data?.svg && data.svg.includes('<svg')) {
                await chalkboardRef.current?.drawSvgDiagram?.(
                  data.title || targetConceptTitle,
                  data.svg,
                  data.caption || explicitCaption || data.what_to_explain,
                  true
                )
                if (activeModule?.id) {
                  if (!vPlan.concept_visuals) vPlan.concept_visuals = []
                  if (matchedVisual) {
                    matchedVisual.svg = data.svg
                    matchedVisual.diagram_svg = data.svg
                    matchedVisual.refined_by_tier2 = true
                    matchedVisual.tier2_refined_at = data.tier2_refined_at || new Date().toISOString()
                  } else {
                    vPlan.concept_visuals.push({
                      concept_title: targetConceptTitle,
                      diagram_title: data.title || targetConceptTitle,
                      svg: data.svg,
                      diagram_svg: data.svg,
                      what_to_make: data.what_to_make || explicitWhat || '',
                      what_to_explain: data.what_to_explain || '',
                      why_needed: data.why_needed || '',
                      visual_type: data.visual_type || 'diagram',
                      interactive_math_formula: data.interactive_math_formula || '',
                      refined_by_tier2: true,
                      tier2_refined_at: data.tier2_refined_at || new Date().toISOString(),
                    })
                  }
                }
                return {
                  status: 'ok',
                  title: data.title || targetConceptTitle,
                  svg: data.svg,
                  cacheHit: Boolean(data.cacheHit),
                  cacheSource: data.cacheSource,
                  whatToExplain: data.what_to_explain || data.caption || explicitCaption || '',
                }
              }

              console.warn('[Classroom] Live diagram generation returned empty SVG. Clearing skeleton.')
              await chalkboardRef.current?.clearDiagramSkeleton?.(targetConceptTitle)
              return { status: 'failed', reason: 'Diagram service returned empty SVG.' }
            } catch (err) {
              clearTimeout(genTimer)
              setGeneratingDiagramTitle(null)
              await chalkboardRef.current?.clearDiagramSkeleton?.(targetConceptTitle)
              const reasonText = err instanceof Error ? err.message : String(err)
              console.warn('[Classroom] Live diagram generation failed:', reasonText)
              return { status: 'failed', reason: reasonText }
            }
          }

          if (action === 'set_color' || action === 'chalk_color') {
            chalkboardRef.current.setChalkColor(color || stringContent)
            return { status: 'ok' }
          }
          else if (action === 'open_book_page') {
            const totalPgs = bookTotalPagesRef.current || bookTotalPages || 20
            const requestedPage = typeof content === 'object' && content !== null && typeof content.page === 'number'
              ? Math.round(content.page)
              : undefined
            const queryText = typeof content === 'object' && content !== null
              ? String(content.query || content.content || '').trim()
              : stringContent
            const activeConcepts = parseKeyConcepts(activeModule?.key_concepts)
            const activeConceptName = activeConcepts[currentConceptIndexRef.current || 0] || activeModule?.title
            const smart = resolveBookPageSmart({
              content: queryText || activeConceptName,
              conceptName: activeConceptName,
              capsuleTitle: activeModule?.title,
              preferPagesText: true,
            })
            const targetPg = requestedPage && requestedPage >= 1 && requestedPage <= totalPgs
              ? requestedPage
              : (smart.page || bookCurrentPage || 1)
            manualBookPageLockRef.current = false
            setBookCurrentPage((prev) => (prev === targetPg ? prev : targetPg))
            const verbatimBookText = getVerbatimBookSlice(targetPg) || smart.verbatimBookText
            return {
              status: 'ok',
              result: 'ok',
              openedPage: targetPg,
              totalPages: totalPgs,
              verbatimBookText: verbatimBookText || `Side Book Viewer opened to Page ${targetPg}.`,
            }
          }
          else if (action === 'draw_title' || action === 'title' || action === 'board_title') {
            handleNoteRecorded(`### ${stringContent}`)
            return chalkboardRef.current.drawTitle(stringContent, color)
          }
          else if (action === 'draw_note' || action === 'note' || action === 'text' || action === 'draw_text' || action === 'board_note') {
            if (isAwaitingStudentAnswerRef.current && !hasUserRespondedSinceQuestionRef.current) {
              return { status: 'blocked_waiting_for_student', reason: 'STOP! Wait for the student to reply to the posed question before writing hints or notes.' }
            }
            hasConfirmedUnderstandingRef.current = false
            handleNoteRecorded(`• ${stringContent}`)
            return chalkboardRef.current.drawNote(stringContent, color)
          }
          else if (action === 'draw_step' || action === 'step' || action === 'board_step') {
            if (isAwaitingStudentAnswerRef.current && !hasUserRespondedSinceQuestionRef.current) {
              return { status: 'blocked_waiting_for_student', reason: 'STOP! Wait for the student to reply or ask you to solve before writing Given/Formula/solution steps.' }
            }
            hasConfirmedUnderstandingRef.current = false
            handleNoteRecorded(`- Step: ${stringContent}`)
            return chalkboardRef.current.drawStep(stringContent, color)
          }
          else if (action === 'draw_highlight_box' || action === 'highlight_box' || action === 'highlight' || action === 'box') {
            if (isAwaitingStudentAnswerRef.current && !hasUserRespondedSinceQuestionRef.current) {
              return { status: 'blocked_waiting_for_student', reason: 'STOP! Wait for the student to reply before boxing answers or hints.' }
            }
            hasConfirmedUnderstandingRef.current = false
            handleNoteRecorded(`**Core Formulation:** ${stringContent}`)
            return chalkboardRef.current.drawHighlightBox(stringContent, color)
          }
          else if (action === 'highlight_text' || action === 'highlight_word' || action === 'highlight_sentence') {
            chalkboardRef.current.highlightText?.(stringContent, color)
            return { status: 'ok' }
          }
          else if (action === 'clear_notes') {
            chalkboardRef.current.clearNotes()
            return { status: 'ok' }
          }
          else if (action === 'rewrite_notes') {
            chalkboardRef.current.rewriteNotes(stringContent)
            return { status: 'ok' }
          }
          else if (action === 'draw_question' || action === 'question') {
            hasConfirmedUnderstandingRef.current = false
            isAwaitingStudentAnswerRef.current = true
            setIsAwaitingStudentAnswer(true)
            hasUserRespondedSinceQuestionRef.current = false
            setAwaitingStudentAnswer(true)
            const cIdx = currentConceptIndexRef.current
            askedOrSolvedExercisesPerConceptRef.current.set(
              cIdx,
              (askedOrSolvedExercisesPerConceptRef.current.get(cIdx) || 0) + 1
            )
            // Automatically jump SideBookViewer to this question's exact textbook page & open book when textbook/figure/exercise cited
            const qConcepts = parseKeyConcepts(activeModule?.key_concepts)
            const qSmart = resolveBookPageSmart({
              content: stringContent,
              conceptName: qConcepts[cIdx] || activeModule?.title,
              capsuleTitle: activeModule?.title,
              preferPagesText: true,
            })
            let questionPayload = stringContent
            const bookPages = chapterTextbookPagesRef.current
            const bookVerify = bookPages.length > 0 ? verifyQuestionAgainstBook(bookPages, stringContent) : { isTextbook: false }
            const qNormWords = stringContent
              .toLowerCase()
              .replace(/[^a-z0-9\s]/g, ' ')
              .split(/\s+/)
              .filter((w: string) => w.length >= 4)
            const moduleQuestionEntries: any[] = [
              ...((activeModule?.visual_lesson_plan as any)?.concept_questions || []),
              ...((activeModule?.visual_lesson_plan as any)?.practice_problems || []),
            ]
            const matchedModuleQ = moduleQuestionEntries.find((entry: any) => {
              const entryText = String(entry?.question || entry?.problem || '').toLowerCase()
              if (!entryText || qNormWords.length < 3) return false
              const hits = qNormWords.slice(0, 8).filter((w: string) => entryText.includes(w)).length
              return hits >= Math.min(3, qNormWords.length)
            })
            const hasExplicitCitation =
              /\b(?:exercise(?:\s*set)?\s*\d+(?:\.\d+)?|ex\.?\s*\d+(?:\.\d+)?|example\s+\d+(?:\.\d+)?|pyq(?:\s*\d{4})?|ncert\s*(?:pg\.?|page)?\s*\d+|concept\s+\d+\s+practice|module\s+practice)\b/i.test(
                stringContent
              )
            const strippedPracticeBody = stringContent
              .replace(
                /^(?:textbook(?:\s*pg\.?\s*\d+)?\s*[•:\-\s]*)?(?:exercise(?:\s*set)?\s*\d+(?:\.\d+)?|end-of-chapter\s+exercises?|practice\s+(?:question|problem))(?:\s*[•,:\-\s]*q\.?\s*(?:\d+|\([a-z0-9ivx]+\))(?:\([a-z0-9ivx]+\))?)?\s*[•:\-—]*/i,
                ''
              )
              .trim()

            if (bookVerify.isTextbook || matchedModuleQ) {
              const targetPage = bookVerify.matchedPage || matchedModuleQ?.pdf_page || qSmart.page
              if (targetPage >= 1) {
                manualBookPageLockRef.current = false
                setBookCurrentPage((prev) => (prev === targetPage ? prev : targetPage))
              }
              if (!hasExplicitCitation) {
                const sourcePrefix = matchedModuleQ?.source
                  ? String(matchedModuleQ.source).trim()
                  : targetPage >= 1
                  ? `NCERT Pg. ${targetPage}`
                  : `Module Practice · Concept ${cIdx + 1}`
                questionPayload = `${sourcePrefix} — ${strippedPracticeBody || stringContent}`
              }
            } else if (bookPages.length > 0) {
              questionPayload = `Concept ${cIdx + 1} Practice: ${strippedPracticeBody || stringContent}`
            } else {
              if (!hasExplicitCitation) {
                questionPayload = `Concept ${cIdx + 1} Practice: ${strippedPracticeBody || stringContent}`
              }
              if (qSmart.page >= 1) {
                manualBookPageLockRef.current = false
                setBookCurrentPage((prev) => (prev === qSmart.page ? prev : qSmart.page))
              }
            }
            if (Date.now() - lastExplicitGraphAtRef.current > 4000) {
              const autoGraph = extractAutoGraphFromProblemText(questionPayload, resolvedSubject)
              if (autoGraph) {
                lastExplicitGraphAtRef.current = Date.now()
                setActiveGraph(autoGraph)
              }
            }
            handleNoteRecorded(`**Checkpoint Question:** ${questionPayload}`)
            return chalkboardRef.current.drawQuestion(questionPayload, color)
          }
          else if (action === 'draw_student_answer' || action === 'student_answer') {
            return chalkboardRef.current.drawStudentAnswer?.(stringContent, undefined, color) || { status: 'ok' }
          }
          else if (action === 'draw_answer_verdict' || action === 'answer_verdict' || action === 'verdict') {
            if (isAwaitingStudentAnswerRef.current && !hasUserRespondedSinceQuestionRef.current) {
              return { status: 'blocked_waiting_for_student', reason: 'Wait for student answer before giving verdict.' }
            }
            const isIncorrect = /\b(incorrect|wrong|needs review|needs correction|not quite|try again|mistake|error)\b/i.test(stringContent)
            const isCorrect = /\b(correct|spot on|perfect|right|excellent|well done)\b/i.test(stringContent)
            if (isIncorrect) {
              lastVerdictStatusRef.current = 'incorrect'
            } else if (isCorrect) {
              lastVerdictStatusRef.current = 'correct'
              studentHasActiveDoubtRef.current = false
              doubtClearedAtMsgCountRef.current = transcriptsRef.current.length
            }
            const verdictRes = chalkboardRef.current.drawAnswerVerdict?.(stringContent, !isIncorrect, color)
            hasConfirmedUnderstandingRef.current = false
            isAwaitingStudentAnswerRef.current = false
            setIsAwaitingStudentAnswer(false)
            setAwaitingStudentAnswer(false)
            isReviewingVerdictRef.current = true
            setIsReviewingVerdict(true)
            return verdictRes || { status: 'ok' }
          }
          else if (action === 'draw_exam_question' || action === 'exam_question') {
            hasConfirmedUnderstandingRef.current = false
            isAwaitingStudentAnswerRef.current = true
            setIsAwaitingStudentAnswer(true)
            hasUserRespondedSinceQuestionRef.current = false
            setAwaitingStudentAnswer(true)
            const cIdx = currentConceptIndexRef.current
            askedOrSolvedExercisesPerConceptRef.current.set(
              cIdx,
              (askedOrSolvedExercisesPerConceptRef.current.get(cIdx) || 0) + 1
            )
            const eqConcepts = parseKeyConcepts(activeModule?.key_concepts)
            const eqSmart = resolveBookPageSmart({
              content: stringContent,
              conceptName: eqConcepts[cIdx] || activeModule?.title,
              capsuleTitle: activeModule?.title,
              preferPagesText: true,
            })
            const eqBookPages = chapterTextbookPagesRef.current
            const eqVerify = eqBookPages.length > 0 ? verifyQuestionAgainstBook(eqBookPages, stringContent) : { isTextbook: false }
            let examPayload = stringContent
            if (eqBookPages.length > 0 && !eqVerify.isTextbook) {
              const strippedEq = stringContent
                .replace(/^(?:textbook(?:\s*pg\.?\s*\d+)?\s*[•:\-\s]*)?(?:exercise(?:\s*set)?\s*\d+(?:\.\d+)?|end-of-chapter\s+exercises?|practice\s+(?:question|problem))(?:\s*[•,:\-\s]*q\.?\s*(?:\d+|\([a-z0-9ivx]+\))(?:\([a-z0-9ivx]+\))?)?\s*[•:\-—]*/i, '')
                .trim()
              examPayload = `Practice Question: ${strippedEq || stringContent}`
            } else if (eqVerify.isTextbook) {
              const targetPage = eqVerify.matchedPage || eqSmart.page
              if (targetPage >= 1) {
                manualBookPageLockRef.current = false
                setBookCurrentPage((prev) => (prev === targetPage ? prev : targetPage))
              }
            }
            return chalkboardRef.current.drawExamQuestion?.(examPayload, undefined, undefined, color) || { status: 'ok' }
          }
          else if (
            action === 'draw_shape' || action === 'shape' ||
            action === 'draw_rectangle' || action === 'draw_circle' ||
            action === 'draw_triangle' || action === 'draw_square' ||
            action === 'draw_cylinder' || action === 'draw_cube' ||
            action === 'draw_ellipse' || action === 'draw_line' ||
            action === 'draw_arrow'
          ) {
            return chalkboardRef.current.drawShape?.(content) || { status: 'ok' }
          }
          else if (action === 'draw_flowchart') {
            if (isAwaitingStudentAnswerRef.current && !hasUserRespondedSinceQuestionRef.current) {
              return { status: 'blocked_waiting_for_student', reason: 'STOP! Wait for the student to reply before drawing flowchart hints.' }
            }
            hasConfirmedUnderstandingRef.current = false
            return chalkboardRef.current.drawFlowchart(content, color)
          }
          else if (action === 'draw_table' || action === 'table') {
            if (isAwaitingStudentAnswerRef.current && !hasUserRespondedSinceQuestionRef.current) {
              return { status: 'blocked_waiting_for_student', reason: 'STOP! Wait for the student to reply before writing table hints.' }
            }
            hasConfirmedUnderstandingRef.current = false
            return chalkboardRef.current.drawTable?.(content) || { status: 'ok' }
          }
          else if (action === 'draw_geometry' || action === 'geometry') {
            return chalkboardRef.current.drawGeometry?.(content) || { status: 'ok' }
          }
          else if (action === 'draw_graph' || action === 'graph' || action === 'plot_mathematical_graph') {
            let formula: string | undefined = undefined
            let formulas: Array<string | GraphFormulaItem> | undefined = undefined
            let segments: any = undefined
            let domain: [number, number] | undefined = undefined
            let range: [number, number] | undefined = undefined
            let title = 'Graph'
            let callout = ''
            let points: any = undefined
            let bars: any = undefined
            let vectors: any = undefined
            let polygons: any = undefined
            let circles: any = undefined
            let texts: any = undefined
            let pies: any = undefined
            let lineSeries: any = undefined
            let shadedRegions: any = undefined
            let slope: boolean | undefined = undefined

            if (typeof content === 'object' && content !== null) {
              formula = typeof content.formula === 'string' ? content.formula : undefined
              if (typeof content.slope === 'boolean') {
                slope = content.slope
              }
              if (content.formulas) {
                formulas = content.formulas
              }
              if (content.segments) {
                segments = content.segments
              }
              if (content.points) {
                points = content.points
              }
              if (content.bars) {
                bars = content.bars
              }
              if (content.vectors) {
                vectors = content.vectors
              }
              if (content.polygons) {
                polygons = content.polygons
              }
              if (content.circles) {
                circles = content.circles
              }
              if (content.texts) {
                texts = content.texts
              }
              if (content.pies || content.slices) {
                pies = content.pies || content.slices
              }
              if (content.lineSeries || content.lines) {
                lineSeries = content.lineSeries || content.lines
              }
              if (content.shadedRegions || content.fills) {
                shadedRegions = content.shadedRegions || content.fills
              }
              title = content.title || (formula ? `Graph: y = ${formula}` : (formulas ? 'Comparative Graphs' : (segments ? 'Coordinate Segments' : (shadedRegions ? 'Shaded Area Graph' : (polygons ? 'Geometric Polygon' : (pies ? 'Pie Chart Distribution' : (lineSeries ? 'Line Graph' : (bars ? 'Statistical Bar Graph' : (vectors ? 'Physics Vector Diagram' : (circles ? 'Geometric Circle' : 'Mathematical Graph'))))))))))
              callout = content.callout || ''
              if (content.domain) {
                if (Array.isArray(content.domain)) domain = [Number(content.domain[0]), Number(content.domain[1])]
                else if (typeof content.domain === 'string') {
                  const m = content.domain.match(/\[\s*([\-\d\.]+)\s*,\s*([\-\d\.]+)\s*\]/)
                  if (m) domain = [parseFloat(m[1]), parseFloat(m[2])]
                }
              }
              if (content.range) {
                if (Array.isArray(content.range)) range = [Number(content.range[0]), Number(content.range[1])]
                else if (typeof content.range === 'string') {
                  const m = content.range.match(/\[\s*([\-\d\.]+)\s*,\s*([\-\d\.]+)\s*\]/)
                  if (m) range = [parseFloat(m[1]), parseFloat(m[2])]
                }
              }
            } else if (typeof content === 'string') {
              const pipeParts = (content || '').split('|').map((s: string) => s.trim())
              pipeParts.forEach((p: string) => {
                if (p.startsWith('formula=')) formula = p.substring(8).trim()
                else if (p.startsWith('formulas=')) {
                  const rawFormulas = p.substring(9).trim()
                  try {
                    const parsed = JSON.parse(rawFormulas)
                    if (Array.isArray(parsed)) formulas = parsed
                  } catch {
                    formulas = rawFormulas.split(/[;,]/).map((s) => s.trim()).filter(Boolean)
                  }
                }
                else if (p.startsWith('segments=')) {
                  const rawSegments = p.substring(9).trim()
                  try {
                    const parsed = JSON.parse(rawSegments)
                    if (Array.isArray(parsed)) segments = parsed
                  } catch {
                    segments = rawSegments
                  }
                }
                else if (p.startsWith('bars=')) {
                  const rawBars = p.substring(5).trim()
                  try { bars = JSON.parse(rawBars) } catch { bars = rawBars }
                }
                else if (p.startsWith('vectors=')) {
                  const rawVectors = p.substring(8).trim()
                  try { vectors = JSON.parse(rawVectors) } catch { vectors = rawVectors }
                }
                else if (p.startsWith('polygons=')) {
                  const rawPolygons = p.substring(9).trim()
                  try { polygons = JSON.parse(rawPolygons) } catch { polygons = rawPolygons }
                }
                else if (p.startsWith('circles=')) {
                  const rawCircles = p.substring(8).trim()
                  try { circles = JSON.parse(rawCircles) } catch { circles = rawCircles }
                }
                else if (p.startsWith('texts=')) {
                  const rawTexts = p.substring(6).trim()
                  try { texts = JSON.parse(rawTexts) } catch { texts = rawTexts }
                }
                else if (p.startsWith('pies=') || p.startsWith('slices=')) {
                  const rawPies = p.substring(p.indexOf('=') + 1).trim()
                  try { pies = JSON.parse(rawPies) } catch { pies = rawPies }
                }
                else if (p.startsWith('lineSeries=') || p.startsWith('lines=')) {
                  const rawSeries = p.substring(p.indexOf('=') + 1).trim()
                  try { lineSeries = JSON.parse(rawSeries) } catch { lineSeries = rawSeries }
                }
                else if (p.startsWith('shadedRegions=') || p.startsWith('fills=')) {
                  const rawShaded = p.substring(p.indexOf('=') + 1).trim()
                  try { shadedRegions = JSON.parse(rawShaded) } catch { shadedRegions = rawShaded }
                }
                else if (p.startsWith('title=')) title = p.substring(6).trim()
                else if (p.startsWith('callout=')) callout = p.substring(8).trim()
                else if (p.startsWith('points=')) {
                  const rawPoints = p.substring(7).trim()
                  try {
                    points = JSON.parse(rawPoints)
                  } catch {
                    points = rawPoints
                  }
                }
                else if (p.startsWith('domain=')) {
                  const m = p.match(/\[\s*([\-\d\.]+)\s*,\s*([\-\d\.]+)\s*\]/)
                  if (m) domain = [parseFloat(m[1]), parseFloat(m[2])]
                } else if (p.startsWith('range=')) {
                  const m = p.match(/\[\s*([\-\d\.]+)\s*,\s*([\-\d\.]+)\s*\]/)
                  if (m) range = [parseFloat(m[1]), parseFloat(m[2])]
                } else if (p.startsWith('slope=')) {
                  slope = p.substring(6).trim().toLowerCase() === 'true'
                } else if (!formula && (p.includes('x') || p.includes('^') || p.includes('sin') || p.includes('cos'))) {
                  formula = p
                }
              })
            }

            const candidatePayload = { formula, formulas, segments, points, bars, vectors, polygons, circles, texts, pies, lineSeries, shadedRegions, slope, domain, range, title, callout }
            const isAllowedGraph = isLegitimateGraphTopic(title || formula || '', resolvedSubject, candidatePayload)
            if (!isAllowedGraph) {
              console.log(`[Classroom Graph Gating] Denied graph plot for non-mathematical topic "${title || formula}" in subject ${resolvedSubject}. Rendering vector-cached realistic SVG instead.`)
              executeLiveDiagramGeneration(
                title || 'Scientific Diagram',
                'Visual conceptual diagram',
                `Realistic textbook illustration for "${title || formula || 'Scientific Concept'}": show clearly labeled parts, arrows, and key relationships.`,
                undefined,
                title || formula || ''
              )
              return { status: 'denied', reason: `Graph topic "${title || formula}" in ${resolvedSubject} routed to vector-cached realistic SVG diagram.` }
            }

            const isCartesianIntro =
              /\b(?:cartesian|coordinate\s*(?:plane|system|axes)|quadrants?|origin)\b/i.test(
                `${candidatePayload.title || ''} ${candidatePayload.callout || ''}`
              ) &&
              !candidatePayload.formula &&
              !candidatePayload.formulas?.length &&
              !candidatePayload.segments?.length &&
              !candidatePayload.points?.length &&
              !candidatePayload.circles?.length &&
              !candidatePayload.polygons?.length &&
              !candidatePayload.bars?.length &&
              !candidatePayload.vectors?.length &&
              !candidatePayload.lineSeries?.length &&
              !candidatePayload.pies?.length &&
              !candidatePayload.shadedRegions?.length

            if (isCartesianIntro) {
              candidatePayload.points = [{ x: 0, y: 0, label: 'Origin O(0, 0)', color: '#DC2626' }]
              candidatePayload.texts = [
                { x: 3, y: 2.5, text: 'Quadrant I (+, +)' },
                { x: -3, y: 2.5, text: 'Quadrant II (-, +)' },
                { x: -3, y: -2.5, text: 'Quadrant III (-, -)' },
                { x: 3, y: -2.5, text: 'Quadrant IV (+, -)' },
              ]
              if (!candidatePayload.domain) candidatePayload.domain = [-6, 6]
              if (!candidatePayload.range) candidatePayload.range = [-5, 5]
            }

            if (!isValidGraphPayload(candidatePayload)) {
              console.warn('[Classroom Graph Gating] Rejected meaningless or empty graph payload (no substantive functions/points/segments):', candidatePayload)
              return { status: 'rejected', reason: 'Empty or meaningless graph payload; include explicit formula, points, segments, circles, or polygons.' }
            }

            // Launch interactive MafsGraphCanvas directly across desktop, tablet, and phone (stacked layout on phones)
            lastExplicitGraphAtRef.current = Date.now()
            setActiveGraph(candidatePayload)
            const renderedGraphSummary = describeGraphForTutor(candidatePayload)
            return {
              status: 'ok',
              ...(renderedGraphSummary
                ? {
                    renderedGraphSummary,
                    instruction: `Graph rendered (${renderedGraphSummary}). Point out these plotted colors and features aloud while explaining!`,
                  }
                : {}),
            }
          }
          else if (action === 'draw_numerical' || action === 'numerical' || action === 'worked_example' || action === 'solve') {
            if (isAwaitingStudentAnswerRef.current && !hasUserRespondedSinceQuestionRef.current) {
              return { status: 'blocked_waiting_for_student', reason: 'STOP! Wait for the student to reply or ask you to solve before writing the numerical solution.' }
            }
            hasConfirmedUnderstandingRef.current = false
            const cIdx = currentConceptIndexRef.current
            askedOrSolvedExercisesPerConceptRef.current.set(
              cIdx,
              (askedOrSolvedExercisesPerConceptRef.current.get(cIdx) || 0) + 1
            )
            let numericalData: any = content
            if (typeof numericalData === 'object' && numericalData !== null) {
              if (numericalData.content && !numericalData.answer && !numericalData.problem) {
                numericalData = numericalData.content
              }
            }
            if (typeof numericalData === 'string') {
              try {
                const parsed = JSON.parse(numericalData)
                if (parsed && typeof parsed === 'object') numericalData = parsed
              } catch {}
            }
            const numPages = chapterTextbookPagesRef.current
            if (typeof numericalData === 'object' && numericalData !== null) {
              const probStr = String(numericalData.problem || numericalData.given || '')
              if (Date.now() - lastExplicitGraphAtRef.current > 4000 && probStr) {
                const autoGraph = extractAutoGraphFromProblemText(`${probStr} ${numericalData.given || ''}`, resolvedSubject)
                if (autoGraph) {
                  lastExplicitGraphAtRef.current = Date.now()
                  setActiveGraph(autoGraph)
                }
              }
              const numVerify = numPages.length > 0 && probStr ? verifyQuestionAgainstBook(numPages, probStr) : { isTextbook: false }
              if (numPages.length > 0 && !numVerify.isTextbook && (numericalData.exerciseNumber || /exercise|textbook/i.test(String(numericalData.problem || '')))) {
                numericalData = {
                  ...numericalData,
                  exerciseNumber: undefined,
                  problem: numericalData.problem
                    ? `Practice Question: ${String(numericalData.problem).replace(/^(?:textbook(?:\s*pg\.?\s*\d+)?\s*[•:\-\s]*)?(?:exercise(?:\s*set)?\s*\d+(?:\.\d+)?|end-of-chapter\s+exercises?|practice\s+(?:question|problem))(?:\s*[•,:\-\s]*q\.?\s*(?:\d+|\([a-z0-9ivx]+\))(?:\([a-z0-9ivx]+\))?)?\s*[•:\-—]*/i, '').trim()}`
                    : undefined,
                }
              }
              return chalkboardRef.current.drawNumericalSolution?.(numericalData) || { status: 'ok' }
            } else {
              const parsedNumerical = parseNumericalSolutionPayload(String(numericalData || ''))
              const probStr = String(parsedNumerical?.problem || parsedNumerical?.given || '')
              if (Date.now() - lastExplicitGraphAtRef.current > 4000 && probStr) {
                const autoGraph = extractAutoGraphFromProblemText(`${probStr} ${parsedNumerical?.given || ''}`, resolvedSubject)
                if (autoGraph) {
                  lastExplicitGraphAtRef.current = Date.now()
                  setActiveGraph(autoGraph)
                }
              }
              const numVerify = numPages.length > 0 && probStr ? verifyQuestionAgainstBook(numPages, probStr) : { isTextbook: false }
              if (numPages.length > 0 && !numVerify.isTextbook && parsedNumerical?.problem && /exercise|textbook/i.test(parsedNumerical.problem)) {
                parsedNumerical.problem = `Practice Question: ${parsedNumerical.problem.replace(/^(?:textbook(?:\s*pg\.?\s*\d+)?\s*[•:\-\s]*)?(?:exercise(?:\s*set)?\s*\d+(?:\.\d+)?|end-of-chapter\s+exercises?|practice\s+(?:question|problem))(?:\s*[•,:\-\s]*q\.?\s*(?:\d+|\([a-z0-9ivx]+\))(?:\([a-z0-9ivx]+\))?)?\s*[•:\-—]*/i, '').trim()}`
              }
              return chalkboardRef.current.drawNumericalSolution?.(parsedNumerical) || { status: 'ok' }
            }
          }
          else if (action === 'draw_video' || action === 'video') {
            let vidUrl = ''
            let vidTitle = 'Demonstration Video'
            let vidDesc = ''
            let vidMime = 'video/mp4'
            if (typeof content === 'object' && content !== null) {
              vidUrl = content.url || content.video_url || ''
              vidTitle = content.title || 'Demonstration Video'
              vidDesc = content.description || content.caption || ''
              vidMime = content.mimeType || content.mime_type || 'video/mp4'
            } else if (typeof content === 'string') {
              const trimmed = content.trim()
              if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
                try {
                  const parsed = JSON.parse(trimmed)
                  vidUrl = parsed.url || parsed.video_url || ''
                  vidTitle = parsed.title || 'Demonstration Video'
                  vidDesc = parsed.description || parsed.caption || ''
                  vidMime = parsed.mimeType || parsed.mime_type || 'video/mp4'
                } catch {}
              } else {
                const parts = trimmed.split('|').map((s: string) => s.trim())
                if (parts[0]?.startsWith('http')) {
                  vidUrl = parts[0]
                  vidTitle = parts[1] || 'Demonstration Video'
                  vidDesc = parts[2] || ''
                } else if (parts[1]?.startsWith('http')) {
                  vidTitle = parts[0]
                  vidUrl = parts[1]
                  vidDesc = parts[2] || ''
                } else {
                  vidTitle = parts[0]
                  vidDesc = parts[1] || ''
                }
              }
            }

            if (vidUrl && !/(?:youtube\.com|youtu\.be)/i.test(vidUrl)) {
              chalkboardRef.current?.drawVideoCard?.(vidTitle, vidDesc, vidUrl, vidMime)
            } else if (vidTitle) {
              chalkboardRef.current?.handleAiDirective?.(`[DIAGRAM: ${vidTitle} | ${vidDesc || vidTitle}]`)
            }
          }
          else if (action === 'draw_image' || action === 'image') {
            const currConceptIdx = currentConceptIndexRef.current
            const existingImgCount = imagesRenderedPerConceptRef.current.get(currConceptIdx) || 0
            const slotClaimed = imageSlotClaimedPerConceptRef.current.has(currConceptIdx)
            const allMsgs = transcriptsRef.current || []
            const latestUserIdx = (() => {
              for (let idx = allMsgs.length - 1; idx >= 0; idx--) {
                if (allMsgs[idx]?.sender === 'user') return idx
              }
              return -1
            })()
            const latestUserText = latestUserIdx >= 0 ? String(allMsgs[latestUserIdx]?.text || '') : ''
            const hasExplicitImageAskInLatest =
              latestUserIdx > consumedImageRequestMsgIdxRef.current &&
              /(?:\b(?:show|send|give|open|another|more|one\s+more|extra|different|new)\s+(?:an?\s+)?(?:image|picture|photo|pic|diagram|illustration|chitra)\b|\b(?:image|photo|picture|diagram|pic|chitra)\s+(?:dikha(?:o|iye)|bhejo|do|show|chahiye)\b)/i.test(
                latestUserText
              )

            if ((existingImgCount >= 1 || slotClaimed) && !hasExplicitImageAskInLatest) {
              console.log(`[Classroom Visual Guard] Concept ${currConceptIdx + 1} already has its single image (slotClaimed=${slotClaimed}, count=${existingImgCount}). Skipped unless student explicitly asks.`)
              return { status: 'skipped', reason: 'Only 1 image is shown per concept unless the student explicitly asks for another image.' }
            }
            if (hasExplicitImageAskInLatest && latestUserIdx >= 0) {
              consumedImageRequestMsgIdxRef.current = latestUserIdx
            }
            imageSlotClaimedPerConceptRef.current.add(currConceptIdx)
            imagesRenderedPerConceptRef.current.set(currConceptIdx, existingImgCount + 1)
            const allowAdditionalImg = hasExplicitImageAskInLatest && existingImgCount >= 1

            let imgUrl = ''
            let imgTitle = 'Educational Visual'
            let imgCaption = ''
            if (typeof content === 'object' && content !== null) {
              imgUrl = content.url || content.image_url || content.fullUrl || ''
              imgTitle = content.title || 'Educational Visual'
              imgCaption = content.caption || ''
            } else if (typeof content === 'string') {
              const trimmed = content.trim()
              if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
                try {
                  const parsed = JSON.parse(trimmed)
                  imgUrl = parsed.url || parsed.image_url || parsed.fullUrl || ''
                  imgTitle = parsed.title || 'Educational Visual'
                  imgCaption = parsed.caption || ''
                } catch {}
              } else {
                const parts = trimmed.split('|').map((s: string) => s.trim())
                if (parts[0]?.startsWith('http') || parts[0]?.startsWith('data:')) {
                  imgUrl = parts[0]
                  imgTitle = parts[1] || 'Educational Visual'
                  imgCaption = parts[2] || ''
                } else if (parts[1]?.startsWith('http') || parts[1]?.startsWith('data:')) {
                  imgTitle = parts[0]
                  imgUrl = parts[1]
                  imgCaption = parts[2] || ''
                } else {
                  imgTitle = parts[0]
                  imgCaption = parts[1] || ''
                }
              }
            }

            if (imgUrl) {
              return chalkboardRef.current?.drawImage?.(imgUrl, imgTitle, imgCaption, allowAdditionalImg) || { status: 'ok' }
            } else {
              // Render crisp, vector-cached realistic SVG illustration directly when no static textbook BOOK FIGURE URL is supplied
              return executeLiveDiagramGeneration(imgTitle, imgCaption, imgCaption || imgTitle, undefined, imgTitle)
            }
          }
          else if (
            action === 'draw_diagram' ||
            action === 'diagram' ||
            action === 'render_svg_diagram' ||
            action === 'draw_svg' ||
            action === 'draw_svg_diagram'
          ) {
            const vPlan = (activeModule?.visual_lesson_plan as any) || {}
            const conceptVisuals: any[] = Array.isArray(vPlan.concept_visuals)
              ? vPlan.concept_visuals
              : Array.isArray(activeModule?.concept_visuals)
              ? activeModule.concept_visuals
              : []
            const moduleDefaultSvg = vPlan.diagram_svg || ''

            let queryTitle = 'Educational Diagram'
            let explicitSvg = ''
            let explicitCaption = ''
            let explicitWhat = ''
            let explicitQuestionContext = ''

            if (typeof content === 'object' && content !== null) {
              queryTitle = content.title || 'Educational Diagram'
              explicitSvg = content.svg || ''
              explicitCaption = content.caption || ''
              explicitWhat = content.what || ''
              explicitQuestionContext = content.questionContext || content.question_context || ''
            } else if (typeof content === 'string') {
              const trimmed = content.trim()
              if (trimmed.includes('|') && trimmed.includes('<svg')) {
                const parts = trimmed.split('|').map((s: string) => s.trim())
                queryTitle = parts[0] || 'Educational Diagram'
                explicitSvg = parts[1] || ''
                explicitCaption = parts[2] || ''
              } else if (trimmed.includes('<svg')) {
                explicitSvg = trimmed
              } else if (trimmed.includes('|')) {
                const parts = trimmed.split('|').map((s: string) => s.trim())
                queryTitle = parts[0] || 'Educational Diagram'
                explicitCaption = parts[1] || ''
                explicitWhat = parts[2] || ''
              } else {
                queryTitle = trimmed || 'Educational Diagram'
              }
            }

            const activeConceptName = keyConcepts[currentConceptIndexRef.current] || currentConcept || ''
            const targetConceptTitle =
              queryTitle && queryTitle !== 'Educational Diagram' && queryTitle !== 'Scientific Diagram'
                ? queryTitle
                : (activeConceptName || 'Scientific Diagram')

            // If valid SVG markup was explicitly supplied, draw immediately
            if (explicitSvg && explicitSvg.toLowerCase().includes('<svg')) {
              chalkboardRef.current?.drawSvgDiagram?.(queryTitle, explicitSvg, explicitCaption)
              return { status: 'ok', title: queryTitle }
            }

            const hasDetailedWhat = Boolean(explicitWhat && explicitWhat.trim().length >= 8)
            const hasQuestionScenario = Boolean(explicitQuestionContext && explicitQuestionContext.trim().length >= 4)

            // 1. Check pre-authored concept visual only when not overridden by a specific custom scenario/question
            const qLower = queryTitle.toLowerCase().trim()
            let matched = conceptVisuals.find((cv: any) => {
              const cTitle = (cv.concept_title || '').toLowerCase()
              const dTitle = (cv.diagram_title || '').toLowerCase()
              return (
                (cTitle && (cTitle.includes(qLower) || qLower.includes(cTitle))) ||
                (dTitle && (dTitle.includes(qLower) || qLower.includes(dTitle)))
              )
            })

            const isGenericDiagramQuery = !qLower || qLower === 'educational diagram' || qLower === 'scientific diagram' || qLower === 'diagram'
            if (!matched && isGenericDiagramQuery && conceptVisuals[currentConceptIndexRef.current]) {
              const currCv = conceptVisuals[currentConceptIndexRef.current]
              if (currCv?.svg || currCv?.diagram_svg) {
                matched = currCv
              }
            }

            if (!hasDetailedWhat && !hasQuestionScenario && matched && (matched.svg || matched.diagram_svg)) {
              chalkboardRef.current?.drawSvgDiagram?.(
                matched.diagram_title || matched.concept_title || queryTitle,
                matched.svg || matched.diagram_svg,
                explicitCaption || matched.diagram_title || matched.concept_title
              )
              return {
                status: 'ok',
                title: matched.diagram_title || matched.concept_title || queryTitle,
                cacheHit: true,
                whatToExplain: matched.what_to_explain || explicitCaption || '',
              }
            }

            // Check default module SVG only if topic matches capsule title and no custom scenario was asked
            if (!hasDetailedWhat && !hasQuestionScenario && moduleDefaultSvg && activeModule?.title?.toLowerCase().includes(qLower)) {
              chalkboardRef.current?.drawSvgDiagram?.(queryTitle, moduleDefaultSvg, explicitCaption || queryTitle)
              return { status: 'ok', title: queryTitle, cacheHit: true }
            }

            // 2. Vector-Cached Realistic SVG Generator (/api/diagram/generate)
            return executeLiveDiagramGeneration(
              targetConceptTitle,
              explicitCaption,
              explicitWhat,
              hasDetailedWhat || hasQuestionScenario ? undefined : matched,
              explicitQuestionContext
            )
          }
          else if (action === 'new_page') {
            console.warn('[Classroom] Ignored AI action: new_page. Chalkboard uses 1 dedicated page per concept with vertical scrolling.')
          }
          else if (action === 'clear_board' || action === 'erase_board') {
            setActiveGraph(null)
            chalkboardRef.current?.clearBoard()
          }
          else if (action === 'tutor_remark') {
            try {
              const parsed = typeof content === 'string' ? JSON.parse(content) : content
              if (parsed && typeof parsed === 'object') {
                sessionTutorEvalRef.current = {
                  tutorRating: typeof parsed.tutorRating === 'number' ? parsed.tutorRating : Number(parsed.tutorRating) || 8,
                  tutorRemark: typeof parsed.tutorRemark === 'string' ? parsed.tutorRemark : '',
                  strengths: parsed.studentStrength ? [String(parsed.studentStrength)] : [],
                  improvements: parsed.focusAreaToImprove ? [String(parsed.focusAreaToImprove)] : [],
                }
              }
            } catch {
              // ignore malformed JSON remark
            }
          }
          else if (action === 'start_quiz' || action === 'open_quiz') {
            const keyConceptsList: string[] = parseKeyConcepts(activeModule?.key_concepts)
            const curIdx = currentConceptIndexRef.current
            const latestUserMsg = [...transcriptsRef.current.slice(conceptEnteredAtMsgCountRef.current)].reverse().find((t) => t.sender === 'user')?.text || ''
            const explicitQuizConfirm =
              (hasConfirmedUnderstandingRef.current && didStudentConfirmAdvanceAfterAsk()) ||
              /\b(?:start\s*quiz|open\s*quiz|ready\s*for\s*(?:the\s*)?quiz)\b/i.test(latestUserMsg)
            if (curIdx < Math.max(0, keyConceptsList.length - 1)) {
              return {
                status: 'blocked_premature_stage',
                reason: `You are still on Concept ${curIdx + 1} of ${keyConceptsList.length}. Complete and confirm every concept before concluding with the quiz.`,
              }
            }
            if (isAwaitingStudentAnswerRef.current && !hasUserRespondedSinceQuestionRef.current) {
              return {
                status: 'blocked_waiting_for_student',
                reason: 'Wait silently for the student to answer the current question before opening the quiz.',
              }
            }
            if (studentHasActiveDoubtRef.current) {
              return {
                status: 'blocked_active_doubt',
                reason: 'Resolve the student’s active doubt on the final concept first before opening the quiz.',
              }
            }
            if (!explicitQuizConfirm) {
              return {
                status: 'blocked_unconfirmed',
                reason: 'Ask the student aloud if this final concept is completely clear and if they are ready to start the quiz, and wait for their confirmation before calling conclude_and_open_quiz.',
              }
            }
            markModuleAsCompleted(typeof content === 'string' ? content : undefined)
            setIsCompletedBefore(true)
            setModuleCompletedSuccess(true)
            setEndChapterConfirmPrompt(null)
            handleOpenQuiz()
            return { status: 'ok' }
          }
          else if (action === 'chapter_summary') {
            chalkboardRef.current.drawTitle('Chapter Synthesis Summary', color)
            chalkboardRef.current.drawNote(content, color)
            handleNoteRecorded(`#### Chapter Summary:\n${content}`)
            const keyConcepts: string[] = parseKeyConcepts(activeModule?.key_concepts)
            if (completedConceptsRef.current.length >= keyConcepts.length && keyConcepts.length > 0) {
              markModuleAsCompleted(content)
            }
          }
          else if (action === 'concept_focus') {
            isReviewingVerdictRef.current = false
            setIsReviewingVerdict(false)
            isAwaitingStudentAnswerRef.current = false
            setIsAwaitingStudentAnswer(false)
            setAwaitingStudentAnswer(false)
            const cleanContent = content.replace(/^[\s\(\[\{]+|[\s\)\]\}]+$/g, '').trim()
            if (cleanContent) {
              handleConceptFocus(cleanContent)
            }
          } else if (action === 'concept_done') {
            return handleConceptDone(content)
          } else if (action === 'concept_goto' || action === 'goto_concept') {
            handleConceptGoto(content)
          } else {
            const dirPayload = color ? `${content} | ${color}` : content
            chalkboardRef.current.handleAiDirective(`[${action.toUpperCase()}: ${dirPayload}]`)
          }
        }
      },
      (action, params) => {
        renderedVisualConceptsRef.current.add(currentConceptIndexRef.current)
        handleVisualAction(action, params)
      },
      avatarConfig || undefined,
      (pcm16, sampleRate) => {
        const ctrl = talkingHeadControllerRef.current
        if (ctrl) {
          const graph = audioPlayerRef.current?.getAudioGraph()
          if (graph?.audioCtx && graph.analyser) {
            void ctrl.attachAudioSource(graph.audioCtx, graph.analyser)
          }
          ctrl.feedAudioChunk(pcm16, sampleRate)
        }
      },
      () => {
        talkingHeadControllerRef.current?.interrupt()
        chalkboardRef.current?.stopWritingQueue?.()
      },
      {
        preferredLanguage: studentPreferredLanguage,
        supportedLanguages: langVoiceConfig.supportedLanguageCodes || ['en-IN', 'hi-IN'],
        languageCode: langVoiceConfig.primaryLanguageCode || 'en-IN',
      },
      () => {
        const currentSummary = chalkboardRef.current?.getBoardSummary?.();
        const compactContext = chalkboardRef.current?.getCompactBoardContext?.();
        return (
          compactContext ||
          currentSummary?.fullSummary ||
          currentSummary?.notesText ||
          chapterNotes ||
          'Digital chalkboard is active and ready.'
        );
      },
      (highlightText, target, color) => {
        if (target === 'chalkboard' || target === 'both' || !target) {
          chalkboardRef.current?.highlightText?.(highlightText, color)
        }
      },
      (spokenText) => {
        const cleanSpoken = stripSpeechControlArtifacts(spokenText || '').trim()
        if (!cleanSpoken || cleanSpoken.startsWith('[')) return
        if (!/^[A-Da-d]$|[a-zA-Z0-9\u0900-\u097F]{2,}|\d/.test(cleanSpoken)) return
        if (isOpenBookIntent(cleanSpoken)) {
          handleStudentOpenBookIntent(cleanSpoken)
        }
        if (isStudentRedoRequest(cleanSpoken)) {
          chalkboardRef.current?.setPendingQuestionLock?.(false)
          chalkboardRef.current?.triggerStudentRedoScope?.(25000)
          isAwaitingStudentAnswerRef.current = false
          setIsAwaitingStudentAnswer(false)
          setAwaitingStudentAnswer(false)
          return
        }
        if (
          tutorAdvanceOfferAtRef.current > 0 &&
          !isStudentQuestionOrDoubt(cleanSpoken) &&
          !isRepeatIntent(cleanSpoken) &&
          !isDontUnderstandIntent(cleanSpoken) &&
          isConfirmationOrNextIntent(cleanSpoken)
        ) {
          hasConfirmedUnderstandingRef.current = true
          studentHasActiveDoubtRef.current = false
          pedagogicalStateManager?.handleUserCommand?.('next concept', true)
        }
        if (
          (isNeedTimeIntent(cleanSpoken) || (isAwaitingStudentAnswerRef.current && isBoardOrGraphAdjustmentRequest(cleanSpoken))) &&
          !isRepeatIntent(cleanSpoken) &&
          !isDontUnderstandIntent(cleanSpoken) &&
          !isSolveItIntent(cleanSpoken)
        ) {
          hasUserRespondedSinceQuestionRef.current = false
          isAwaitingStudentAnswerRef.current = true
          setIsAwaitingStudentAnswer(true)
          setAwaitingStudentAnswer(true)
          if (isBoardOrGraphAdjustmentRequest(cleanSpoken)) {
            const boardText = chalkboardRef.current?.getCompactBoardContext?.(currentConceptIndexRef.current) || ''
            const autoGraph = extractAutoGraphFromProblemText(boardText, resolvedSubject)
            if (autoGraph) {
              lastExplicitGraphAtRef.current = Date.now()
              setActiveGraph(autoGraph)
            }
          }
          return
        }
        const wasAwaitingAnswer = isAwaitingStudentAnswerRef.current
        hasUserRespondedSinceQuestionRef.current = true
        if (wasAwaitingAnswer) {
          chalkboardRef.current?.drawStudentAnswer?.(cleanSpoken)
          chalkboardRef.current?.setPendingQuestionLock?.(false)
        }
        if (isSolveItIntent(cleanSpoken) || isExplainStepByStepIntent(cleanSpoken) || isStudentQuestionOrDoubt(cleanSpoken)) {
          isAwaitingStudentAnswerRef.current = false
          setIsAwaitingStudentAnswer(false)
          setAwaitingStudentAnswer(false)
          chalkboardRef.current?.setPendingQuestionLock?.(false)
        }
      },
      toolInitialImage,
      {
        isReconnect: Boolean(startOpts?.isReconnect ?? wasPausedSession),
        resetResumption: Boolean(startOpts?.resetResumption),
        enforceTeachBeforeQuestion:
          (resolvedMode.kind === 'standard' || resolvedMode.kind === 'crashcourse') &&
          !selectedPyqQuestion &&
          !isCompletedModule &&
          !/exercise\s*solver|ncert\s*exercise|\bexercises?\s+\d+\.\d+|end[-\s]+of[-\s]+chapter/i.test(
            String(activeModule?.title || '')
          ),
        initialConceptFoundationReady: Boolean(
          isResumed && (hasExistingContent || hasPendingQuestion)
        ),
      }
    )
    } finally {
      isStartingClassRef.current = false
      setIsStartingClass(false)
    }
  }

  const lastGraphPayloadRef = useRef<MafsGraphCanvasProps | null>(null)
  useEffect(() => {
    if (activeGraph) {
      lastGraphPayloadRef.current = activeGraph
    }
  }, [activeGraph])

  const handleToggleGraph = useCallback(() => {
    if (activeGraph) {
      setActiveGraph(null)
      return
    }
    if (lastGraphPayloadRef.current) {
      lastExplicitGraphAtRef.current = Date.now()
      setActiveGraph(lastGraphPayloadRef.current)
      return
    }
    const concepts = parseKeyConcepts(activeModule?.key_concepts)
    const currIdx = currentConceptIndexRef.current
    const currConcept = concepts[currIdx] || activeModule?.title || ''
    const customPlan = activeModule?.visual_lesson_plan
    const conceptVisuals: any[] = Array.isArray(customPlan?.concept_visuals)
      ? customPlan.concept_visuals
      : Array.isArray(activeModule?.concept_visuals)
      ? activeModule.concept_visuals
      : []
    const matchedConceptVisual = findMatchingConceptVisual(conceptVisuals, currConcept, concepts, currIdx)
    if (matchedConceptVisual?.mafs_graph_config) {
      const payload = buildGraphPayloadFromMafsConfig(
        matchedConceptVisual.mafs_graph_config,
        matchedConceptVisual.diagram_title || currConcept || 'Interactive Graph',
        matchedConceptVisual.what_to_explain || currConcept
      )
      if (payload) {
        lastExplicitGraphAtRef.current = Date.now()
        setActiveGraph(payload)
        return
      }
    }
    const boardContextText = chalkboardRef.current?.getCompactBoardContext?.(currIdx) || currConcept
    const autoGraph = extractAutoGraphFromProblemText(boardContextText, resolvedSubject)
    if (autoGraph) {
      lastExplicitGraphAtRef.current = Date.now()
      setActiveGraph(autoGraph)
      return
    }
    lastExplicitGraphAtRef.current = Date.now()
    setActiveGraph({
      title: currConcept || resolvedTitle || 'Coordinate Plane',
      callout: 'Interactive 2-D Coordinate Plane',
      domain: [-6, 6],
      range: [-5, 5],
      points: [{ x: 0, y: 0, label: 'Origin O(0, 0)', color: '#DC2626' }],
    })
  }, [activeGraph, activeModule, resolvedSubject, resolvedTitle])

  const handleResumeClass = async () => {
    clearError()
    isUserTerminatedRef.current = false
    reconnectAttemptsRef.current = 0
    setIsReconnecting(false)
    setIsPaused(false)
    isPausedRef.current = false
    const currentNotes = (chalkboardRef.current?.getBoardSummary()?.fullSummary || latestBoardSummary || chapterNotes || '').trim()
    void saveNotesToSupabase(currentNotes, 'in_progress', false)
    const concepts = parseKeyConcepts(activeModule?.key_concepts)
    const currConcept = concepts[currentConceptIndexRef.current] || activeModule?.title || 'this concept'
    const resumeDirective = `[RESUME LESSON]: Student resumed Concept ${currentConceptIndexRef.current + 1} ("${currConcept}"). Pick up seamlessly from your exact last step on the chalkboard (2-3 clear conversational sentences + live board write/visual as needed) without restarting.`
    const resumedInPlace = await resumeClass(resumeDirective)
    if (resumedInPlace) {
      return
    }
    await handleStartClass({ isReconnect: hasSessionStartedRef.current, resetResumption: false })
  }
  handleResumeClassRef.current = handleResumeClass

  // Per-minute live metering when teaching a generated study tool (`?tool=<slug>`)
  useEffect(() => {
    if (liveMode.kind !== 'tool') return
    if (!isCallActive || isPaused) {
      if (!isCallActive && !isPaused) {
        toolBillingSessionRef.current = null
      }
      return
    }

    if (!toolBillingSessionRef.current) {
      toolBillingSessionRef.current = {
        runId: `tool_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
        chargedMinutes: new Set<number>(),
        activeSecs: 0,
      }
    }

    const timer = setInterval(() => {
      const tracker = toolBillingSessionRef.current
      if (!tracker) return
      tracker.activeSecs += 1
      if (tracker.activeSecs < 15) return
      const minuteIndex = Math.floor((tracker.activeSecs - 15) / 60) + 1
      if (tracker.chargedMinutes.has(minuteIndex)) return
      tracker.chargedMinutes.add(minuteIndex)

      void fetch('/api/tokens/consume', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reason: 'live_tool_minute',
          toolSlug: liveMode.toolSlug,
          sessionRunId: tracker.runId,
          minuteIndex,
        }),
      })
        .then(async (res) => ({ status: res.status, json: await res.json().catch(() => ({})) }))
        .then(({ status, json }) => {
          if (typeof json?.balance === 'number') {
            setLiveTokenBalance(json.balance)
            dispatchTokenBalanceSync(json.balance)
          }
          if (status === 402 || json?.code === 'INSUFFICIENT_TOKENS') {
            setTokenMeterNotice({
              type: 'insufficient',
              message:
                json?.error ||
                'Your study tokens reached 0 during this live tool explanation. Top up to continue.',
            })
            isUserTerminatedRef.current = true
            hasSessionStartedRef.current = false
            const freshNotes = (chalkboardRef.current?.getBoardSummary()?.fullSummary || latestBoardSummary || chapterNotes || '').trim()
            setIsPaused(true)
            isPausedRef.current = true
            void saveNotesToSupabase(freshNotes, 'in_progress', true)
            endCall()
          }
        })
        .catch(() => {})
    }, 1000)

    return () => clearInterval(timer)
  }, [liveMode, isCallActive, isPaused])

  // Escalating Student Answer Waiting Timer (45s -> 90s -> 150s) + Focus Points & Parent Progress Stub
  useEffect(() => {
    if (!isAwaitingStudentAnswer || !isCallActive || isPaused) {
      waitTimerRef.current = { activeSecs: 0, firedStages: new Set<number>() }
      return
    }

    const timer = setInterval(() => {
      if (connectionState === 'TEACHER_SPEAKING') return
      const tracker = waitTimerRef.current
      tracker.activeSecs += 1

      if (tracker.activeSecs >= 45 && !tracker.firedStages.has(45)) {
        tracker.firedStages.add(45)
        recordFocusAndParentCheckpoint('wait_45s_gentle_check', 45)
        sendTextMessage(
          `[WAITING INTERVAL - 45s]: The student has been thinking quietly for 45 seconds. Briefly and warmly ask in 1 short sentence if they are still working on it or want a small 1-line hint. DO NOT reveal the formula or answer.`
        )
      } else if (tracker.activeSecs >= 90 && !tracker.firedStages.has(90)) {
        tracker.firedStages.add(90)
        recordFocusAndParentCheckpoint('wait_90s_step1_nudge', 90)
        sendTextMessage(
          `[WAITING INTERVAL - 90s]: 90 seconds have passed. Offer ONE tiny Step-1 pointer in 1 short sentence (e.g. remind them to write Given first) without solving the question, and keep waiting silently.`
        )
      } else if (tracker.activeSecs >= 150 && !tracker.firedStages.has(150)) {
        tracker.firedStages.add(150)
        recordFocusAndParentCheckpoint('wait_150s_parent_focus_flag', 150)
        sendTextMessage(
          `[WAITING INTERVAL - 150s]: 150 seconds have passed. Kindly ask in 1 short sentence whether they would like to co-solve Step 1 together or take another minute.`
        )
      }
    }, 1000)

    return () => clearInterval(timer)
  }, [isAwaitingStudentAnswer, isCallActive, isPaused, connectionState, recordFocusAndParentCheckpoint])

  // Auto-reconnect session ONLY when unexpectedly dropped after an active connected call (never on access/init errors)
  useEffect(() => {
    if (errorMessage) {
      setIsReconnecting(false)
      if (reconnectAttemptTimerRef.current) clearTimeout(reconnectAttemptTimerRef.current)
      return
    }
    if (
      !isUserTerminatedRef.current &&
      hasSessionStartedRef.current &&
      connectionState === 'ERROR'
    ) {
      if (reconnectAttemptsRef.current >= 3) {
        console.warn('[Classroom Auto-Reconnect] Maximum reconnect attempts (3) reached. Pausing auto-reconnect.')
        setIsReconnecting(false)
        return
      }
      setIsReconnecting(true)
      if (reconnectAttemptTimerRef.current) clearTimeout(reconnectAttemptTimerRef.current)
      reconnectAttemptTimerRef.current = setTimeout(() => {
        if (
          !isUserTerminatedRef.current &&
          hasSessionStartedRef.current &&
          !errorMessage &&
          connectionState === 'ERROR'
        ) {
          reconnectAttemptsRef.current += 1
          console.log(`[Classroom Auto-Reconnect] Attempting to reconnect session preserving board context and concept index... (Attempt ${reconnectAttemptsRef.current}/3)`)
          void handleStartClass({ isReconnect: true, resetResumption: reconnectAttemptsRef.current >= 2 })
        }
      }, 1500)
    } else if (connectionState === 'CONNECTED' || connectionState === 'LISTENING' || connectionState === 'TEACHER_SPEAKING') {
      hasSessionStartedRef.current = true
      setIsReconnecting(false)
      reconnectAttemptsRef.current = 0
    }
    return () => {
      if (reconnectAttemptTimerRef.current) clearTimeout(reconnectAttemptTimerRef.current)
    }
  }, [connectionState, errorMessage])

  const dispatchFocusSessionEnd = (completedInSession: boolean, useBeacon = false) => {
    if (sessionFocusSubmittedRef.current) return
    const activeSeconds = Math.max(1, Math.round((Date.now() - sessionStartedAtRef.current) / 1000))
    const hasSignal =
      completedInSession ||
      activeSeconds >= 5 ||
      Boolean(sessionTutorEvalRef.current?.tutorRemark) ||
      (transcriptsRef.current?.length || 0) >= 2
    if (!hasSignal) return
    sessionFocusSubmittedRef.current = true
    const boardSummaryText = (chalkboardRef.current?.getBoardSummary()?.fullSummary || latestBoardSummary || chapterNotes || '').slice(0, 1200)
    const evalData = sessionTutorEvalRef.current
    const moduleConcepts: string[] = parseKeyConcepts(activeModule?.key_concepts)
    const totalConceptsCount = Math.max(1, moduleConcepts.length)
    const doneConceptsList = Array.from(new Set(completedConceptsRef.current || []))
    const conceptsDoneCount = completedInSession
      ? totalConceptsCount
      : Math.min(totalConceptsCount, doneConceptsList.length)
    const activeConceptLabel = moduleConcepts[currentConceptIndexRef.current] || ''
    const conceptsStudiedList = completedInSession
      ? moduleConcepts.slice()
      : Array.from(
          new Set([
            ...doneConceptsList,
            ...(activeConceptLabel && !doneConceptsList.includes(activeConceptLabel) && activeSeconds >= 120
              ? [`${activeConceptLabel} (in progress)`]
              : []),
          ])
        )
    const conceptsLeftList = completedInSession
      ? []
      : moduleConcepts.filter((c: string) => !doneConceptsList.includes(c))
    const studentTurnCount = (transcriptsRef.current || []).filter(
      (m: any) => m?.sender === 'student' && String(m?.text || '').trim().length > 0
    ).length
    const jsonBody = JSON.stringify({
      sessionKey: sessionFocusKeyRef.current,
      moduleId: activeModule?.id || moduleId,
      moduleTitle: activeModule?.title || 'Live Class',
      activeSeconds,
      conductFlags: conductFlagsCountRef.current,
      completedInSession,
      completedConceptsCount: conceptsDoneCount,
      totalConcepts: totalConceptsCount,
      conceptsStudied: conceptsStudiedList,
      conceptsLeft: conceptsLeftList,
      studentTurnCount,
      tutorRating: evalData?.tutorRating,
      tutorRemark: evalData?.tutorRemark,
      strengths: evalData?.strengths,
      improvements: evalData?.improvements,
      transcript: (transcriptsRef.current || []).slice(-12),
      boardSummary: boardSummaryText,
    })
    if (useBeacon && typeof navigator !== 'undefined' && navigator.sendBeacon) {
      try {
        const ok = navigator.sendBeacon('/api/focus/session-end', new Blob([jsonBody], { type: 'application/json' }))
        if (ok) return
      } catch {}
    }
    void fetch('/api/focus/session-end', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: useBeacon,
      body: jsonBody,
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((res) => {
        if (res?.focusPoints != null && typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('anaxly:focus-updated', { detail: { focusPoints: res.focusPoints } }))
        }
      })
      .catch(() => {})
  }
  dispatchFocusSessionEndRef.current = dispatchFocusSessionEnd

  const handleEndClass = () => {
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current)
      saveTimeoutRef.current = null
    }
    isUserTerminatedRef.current = true
    hasSessionStartedRef.current = false
    setIsReconnecting(false)
    if (reconnectAttemptTimerRef.current) {
      clearTimeout(reconnectAttemptTimerRef.current)
      reconnectAttemptTimerRef.current = null
    }
    const freshNotes = (chalkboardRef.current?.getBoardSummary()?.fullSummary || latestBoardSummary || chapterNotes || '').trim()
    const endPaused = !(isCompletedBefore || moduleCompletedSuccess)
    setIsPaused(endPaused)
    isPausedRef.current = endPaused
    void saveNotesToSupabase(
      freshNotes,
      isCompletedBefore || moduleCompletedSuccess ? 'completed' : 'in_progress',
      endPaused
    )
    dispatchFocusSessionEnd(Boolean(isCompletedBefore || moduleCompletedSuccess))
    endCall()
    if (isCompletedBefore || moduleCompletedSuccess) {
      setQuizOpen(true)
    }
  }

  const handleOpenQuiz = () => {
    markModuleAsCompleted()
    setIsCompletedBefore(true)
    setModuleCompletedSuccess(true)
    isUserTerminatedRef.current = true
    hasSessionStartedRef.current = false
    setIsReconnecting(false)
    if (reconnectAttemptTimerRef.current) {
      clearTimeout(reconnectAttemptTimerRef.current)
      reconnectAttemptTimerRef.current = null
    }
    dispatchFocusSessionEnd(true)
    endCall()
    setQuizOpen(true)
  }

  const handleBackToDashboard = () => {
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current)
      saveTimeoutRef.current = null
    }
    const freshNotes = (chalkboardRef.current?.getBoardSummary()?.fullSummary || latestBoardSummary || chapterNotes || '').trim()
    if (!(isCompletedBefore || moduleCompletedSuccess)) {
      isPausedRef.current = true
      void saveNotesToSupabase(freshNotes, 'in_progress', true)
    } else {
      void saveNotesToSupabase(freshNotes, 'completed', false)
    }
    isUserTerminatedRef.current = true
    hasSessionStartedRef.current = false
    setIsReconnecting(false)
    if (reconnectAttemptTimerRef.current) {
      clearTimeout(reconnectAttemptTimerRef.current)
      reconnectAttemptTimerRef.current = null
    }
    dispatchFocusSessionEnd(Boolean(isCompletedBefore || moduleCompletedSuccess), true)
    endCall()
    router.refresh()
    router.push(liveMode.kind === 'tool' ? `/dashboard/${userId}/tool/${liveMode.toolSlug}` : `/dashboard/${userId}`)
  }

  const handleGoToSettings = () => {
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current)
      saveTimeoutRef.current = null
    }
    const freshNotes = (chalkboardRef.current?.getBoardSummary()?.fullSummary || latestBoardSummary || chapterNotes || '').trim()
    if (!(isCompletedBefore || moduleCompletedSuccess)) {
      isPausedRef.current = true
      void saveNotesToSupabase(freshNotes, 'in_progress', true)
    }
    isUserTerminatedRef.current = true
    hasSessionStartedRef.current = false
    setIsReconnecting(false)
    if (reconnectAttemptTimerRef.current) {
      clearTimeout(reconnectAttemptTimerRef.current)
      reconnectAttemptTimerRef.current = null
    }
    dispatchFocusSessionEnd(Boolean(isCompletedBefore || moduleCompletedSuccess), true)
    endCall()
    router.push(`/dashboard/${userId}/settings?tab=avatars`)
  }

  const latestTranscript =
    transcripts.length > 0 ? transcripts[transcripts.length - 1] : null

  const keyConceptsList: string[] = parseKeyConcepts(activeModule?.key_concepts)
  const nextSiblingModule = siblingModules.find(
    (m) => m.order_index > (activeModule?.order_index || 0)
  )

  const normConcept = (s: string) =>
    String(s || '')
      .toLowerCase()
      .replace(/^[\s\(\[\{\"\']+|[\s\)\]\}\"\']+$/g, '')
      .replace(/^concept\s*\d*[:\-\s]*/i, '')
      .replace(/^\d+[\.\:\)\-]\s*/, '')
      .replace(/[^a-z0-9]/g, '')

  const completedCount = keyConceptsList.filter((k) =>
    completedConcepts.some((c) => {
      const cNorm = normConcept(c)
      const kNorm = normConcept(k)
      return cNorm === kNorm || cNorm.includes(kNorm) || kNorm.includes(cNorm)
    })
  ).length

  const progressPercent =
    keyConceptsList.length > 0
      ? Math.min(100, Math.round((completedCount / keyConceptsList.length) * 100))
      : isCompletedBefore
      ? 100
      : 0

  const isCompleted = isCompletedBefore || moduleCompletedSuccess

  const conceptList = (
    <div className="space-y-1">
      {keyConceptsList.map((concept: string, idx: number) => {
        const kNorm = normConcept(concept)
        const isDone = completedConcepts.some((c) => {
          const cNorm = normConcept(c)
          return cNorm === kNorm || cNorm.includes(kNorm) || kNorm.includes(cNorm)
        })
        const isCurrent = idx === currentConceptIndex && !isDone
        return (
          <button
            key={idx}
            type="button"
            onClick={() => {
              handleConceptGoto(idx + 1)
              setConceptsOpen(false)
            }}
            className={`w-full min-h-10 flex items-center gap-2.5 px-3 py-2 rounded-xl text-left text-[13px] leading-snug transition-colors cursor-pointer ${
              isCurrent
                ? 'bg-[var(--accent-warm-soft)] text-[var(--ink-primary)] font-medium'
                : 'text-[var(--ink-secondary)] hover:bg-[var(--canvas-soft)]'
            }`}
          >
            {isDone ? (
              <CheckCircle2 className="w-4 h-4 text-[var(--accent-primary)] shrink-0" />
            ) : (
              <span
                className={`w-2 h-2 mx-1 rounded-full shrink-0 ${
                  isCurrent ? 'bg-[var(--accent-warm)]' : 'bg-[var(--border-strong)]'
                }`}
              />
            )}
            <span className="min-w-0 break-words">{concept}</span>
          </button>
        )
      })}
    </div>
  )

  const elapsedLabel = `${String(Math.floor(elapsedSec / 60)).padStart(2, '0')}:${String(elapsedSec % 60).padStart(2, '0')}`
  const inSession = isCallActive || isPaused
  const togglePanel = (panel: 'chat' | 'concepts') => {
    if (typeof window !== 'undefined' && window.innerWidth < 768 && panel === 'concepts') {
      setConceptsOpen(true)
      return
    }
    setSidePanel((p) => (p === panel ? null : panel))
  }
  const sendChat = () => {
    const text = chatDraft.trim()
    if (!text) return
    handleStudentSubmitAnswer(text)
    setChatDraft('')
  }

  if (!accessChecked && !accessBlock) {
    return (
      <main className="min-h-[100dvh] w-full bg-[#202124] text-[#E8EAED] flex items-center justify-center p-6">
        <div className="flex items-center gap-3 text-sm text-[#9AA0A6]">
          <span aria-hidden="true" className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-emerald-400 border-t-transparent" />
          <span>Verifying lesson access...</span>
        </div>
      </main>
    )
  }

  if (accessBlock) {
    const isMainComingSoon = accessBlock.reason === 'main_coming_soon'
    const isUpgradeRequired = accessBlock.reason === 'crash_upgrade_required'
    const isAbuseBlocked = accessBlock.reason === 'abuse_blocked'
    const isSessionLimit =
      accessBlock.reason === 'session_limit_reached' ||
      accessBlock.reason === 'daily_class_limit_reached' ||
      accessBlock.reason === 'rate_limited'
    return (
      <main className="min-h-[100dvh] w-full bg-canvas text-ink-primary flex items-center justify-center p-6">
        <DashCard size="lg" className="max-w-md w-full space-y-5 p-8 text-center">
          <div className={`mx-auto flex h-12 w-12 items-center justify-center rounded-xl border ${isAbuseBlocked ? 'border-destructive/30 bg-destructive/10 text-destructive' : 'border-border-subtle bg-canvas-soft text-ink-secondary'}`}>
            <span aria-hidden="true" className="material-symbols-outlined text-2xl">
              {isMainComingSoon || isSessionLimit ? 'schedule' : isAbuseBlocked ? 'gpp_maybe' : 'lock'}
            </span>
          </div>
          <div className="space-y-2">
            <h1 className="font-editorial text-3xl leading-tight text-ink-primary">
              {isMainComingSoon
                ? 'Full-Year Syllabus — Coming soon'
                : isAbuseBlocked
                ? 'Classroom access paused'
                : accessBlock.reason === 'session_limit_reached'
                ? 'Live session limit reached'
                : accessBlock.reason === 'daily_class_limit_reached'
                ? 'Daily live class limit reached'
                : accessBlock.reason === 'rate_limited'
                ? 'Too many session requests'
                : isUpgradeRequired
                ? 'Crash Course enrollment required'
                : 'Class unlocks on scheduled day'}
            </h1>
            <p className="text-sm leading-relaxed text-ink-secondary">
              {accessBlock.message}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => router.push(`/dashboard/${userId}/schedule`)}
              className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-lg">calendar_month</span>
              <span>Open schedule</span>
            </button>
            <button
              type="button"
              onClick={() => router.push(`/dashboard/${userId}/tools`)}
              className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border border-border-subtle bg-surface px-4 py-2 text-sm font-medium text-ink-primary transition-colors hover:bg-canvas-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-lg">widgets</span>
              <span>Study tools</span>
            </button>
          </div>
        </DashCard>
      </main>
    )
  }

  return (
    <main className="relative w-full h-[100dvh] flex flex-col overflow-hidden bg-[#202124] text-[#E8EAED]">
      {/* Top bar */}
      <header className="flex min-h-12 shrink-0 items-center gap-2 px-2 py-1 sm:min-h-14 sm:px-4">
        <button
          type="button"
          onClick={handleBackToDashboard}
          aria-label="Back to dashboard"
          title="Back to dashboard"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#E8EAED] hover:bg-white/10 cursor-pointer"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <h1 className="min-w-0 flex-1 truncate text-sm font-medium sm:text-base">{resolvedTitle}</h1>
        {liveMode.kind === 'tool' && (
          <button
            type="button"
            onClick={() => leaveTo(`/dashboard/${userId}/tokens`)}
            className="hidden sm:inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-xs font-medium text-[#E8EAED] tabular-nums hover:bg-white/20"
            title="Live tool explanation metering (1 token/min)"
          >
            <span>Tool · {LIVE_TOOL_EXPLANATION_TOKENS_PER_MIN} token/min</span>
            {liveTokenBalance !== null && (
              <span className="text-[#9AA0A6]">· {liveTokenBalance} left</span>
            )}
          </button>
        )}
        {(keyConceptsList.length > 0 || boardPagesState.totalPages >= 1) && (
          <div className="hidden shrink-0 items-center gap-2.5 sm:flex">
            {keyConceptsList.length > 0 && (
              <span className="text-xs leading-none font-medium text-[#9AA0A6] tabular-nums">
                Concept {Math.min(currentConceptIndex + 1, keyConceptsList.length)} of {keyConceptsList.length} · {progressPercent}%
              </span>
            )}
            <nav
              aria-label="Board page navigation"
              className="inline-flex items-center rounded-full border border-white/10 bg-white/[0.06] p-0.5"
            >
              <button
                type="button"
                onClick={() => chalkboardRef.current?.switchPage?.(Math.max(0, boardPagesState.currentPageIndex - 1))}
                disabled={boardPagesState.currentPageIndex <= 0}
                className="flex h-6 w-6 items-center justify-center rounded-full text-[#E8EAED] transition-colors hover:bg-white/12 disabled:opacity-30 disabled:pointer-events-none cursor-pointer"
                title="Previous board page"
                aria-label="Previous board page"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <span
                className="min-w-[2.6rem] px-1.5 text-center text-[11px] font-medium tracking-tight text-[#E8EAED] tabular-nums select-none"
                title={`Page ${boardPagesState.currentPageIndex + 1} of ${Math.max(1, boardPagesState.totalPages)}`}
              >
                {boardPagesState.currentPageIndex + 1} / {Math.max(1, boardPagesState.totalPages)}
              </span>
              <button
                type="button"
                onClick={() =>
                  chalkboardRef.current?.switchPage?.(
                    Math.min(Math.max(0, boardPagesState.totalPages - 1), boardPagesState.currentPageIndex + 1)
                  )
                }
                disabled={boardPagesState.currentPageIndex >= Math.max(1, boardPagesState.totalPages) - 1}
                className="flex h-6 w-6 items-center justify-center rounded-full text-[#E8EAED] transition-colors hover:bg-white/12 disabled:opacity-30 disabled:pointer-events-none cursor-pointer"
                title="Next board page"
                aria-label="Next board page"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </nav>
          </div>
        )}
      </header>

      <div className="flex min-h-0 flex-1 gap-2 px-2 sm:gap-3 sm:px-3">
        {/* Stage: the board is the shared screen */}
        <section className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-xl bg-[#FAF8F4] text-[var(--ink-primary)]">
          {tokenMeterNotice && (
            <div
              role="alert"
              className="absolute top-3 left-1/2 -translate-x-1/2 z-50 flex flex-wrap items-center gap-3 rounded-xl border border-accent-warm-border bg-surface px-4 py-2.5 shadow-lg text-xs sm:text-sm"
            >
              <span className="font-medium text-ink-primary">{tokenMeterNotice.message}</span>
              <button
                type="button"
                onClick={() => leaveTo(`/dashboard/${userId}/tokens`)}
                className="cursor-pointer rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-white hover:bg-accent-hover"
              >
                Buy tokens
              </button>
              <button
                type="button"
                onClick={() => setTokenMeterNotice(null)}
                className="cursor-pointer rounded-lg px-2 py-1 text-xs text-ink-muted hover:text-ink-primary"
              >
                Dismiss
              </button>
            </div>
          )}
          {(conductNotice || sessionLimitNotice) && (
            <div
              role="alert"
              className="absolute top-3 left-1/2 -translate-x-1/2 z-50 flex flex-wrap items-center gap-3 rounded-xl border border-amber-300 bg-surface px-4 py-2.5 shadow-lg text-xs sm:text-sm"
            >
              <span className="font-medium text-ink-primary">{conductNotice || sessionLimitNotice}</span>
              <button
                type="button"
                onClick={() => {
                  setConductNotice(null)
                  setSessionLimitNotice(null)
                }}
                className="cursor-pointer rounded-lg px-2 py-1 text-xs text-ink-muted hover:text-ink-primary"
              >
                Dismiss
              </button>
            </div>
          )}
          {/* Hairline 30° Axonometric Connecting Stage (initial mount only; keep board visible during silent background reconnects) */}
          {(isLoadingLesson || (connectionState === 'CONNECTING' && !hasEverConnectedRef.current)) && (
            <div className="absolute inset-0 z-50 flex items-center justify-center bg-[#FAF8F4] transition-opacity duration-300">
              <ClassroomConnectingAnimation
                connectionState={connectionState}
                stageText={isLoadingLesson ? 'Loading Authentic Board Curriculum...' : undefined}
              />
            </div>
          )}

          {!isCallActive && hasSessionStartedRef.current && (
            <div className="absolute top-4 left-1/2 -translate-x-1/2 z-40 flex items-center gap-3 px-4 py-2 rounded-full bg-[#1F3852] text-white shadow-lg border border-white/20 text-xs sm:text-sm">
              <span className={`w-2 h-2 rounded-full ${isPaused ? 'bg-amber-400' : 'bg-amber-400 animate-ping'}`} />
              <span className="font-medium">
                {isPaused
                  ? 'Lesson Paused · Progress Saved'
                  : isReconnecting
                  ? 'Reconnecting to Faculty...'
                  : 'Voice Connection Paused'}
              </span>
              <button
                type="button"
                onClick={() => {
                  reconnectAttemptsRef.current = 0
                  isUserTerminatedRef.current = false
                  if (isPaused) {
                    void handleResumeClass()
                  } else {
                    void handleStartClass({
                      isReconnect: hasSessionStartedRef.current,
                      resetResumption: reconnectAttemptsRef.current >= 1,
                    })
                  }
                }}
                className="px-3 py-1 bg-white text-[#1F3852] font-semibold rounded-full hover:bg-white/90 transition-colors cursor-pointer text-xs"
              >
                {isPaused ? 'Resume lesson' : 'Reconnect Voice'}
              </button>
            </div>
          )}

          {!isCallActive && !hasSessionStartedRef.current && (
            <div className="absolute inset-0 z-30 flex items-center justify-center overflow-y-auto bg-[#FAF8F4] p-3 sm:p-6">
              <DashCard tone="primary" size="lg" className="w-full max-w-2xl space-y-5 p-5 sm:p-8">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium text-white/80">
                    {isCompleted ? 'Review' : isPaused || currentConceptIndex > 0 || completedConcepts.length > 0 ? 'Continue learning' : 'Start learning'}
                  </span>
                  {resolvedSubject && (
                    <span className="rounded-full bg-white/10 px-3 py-0.5 text-xs font-medium text-white ring-1 ring-white/25">
                      {resolvedSubject}
                    </span>
                  )}
                </div>

                <div className="space-y-2.5">
                  <h2 className="font-editorial text-3xl leading-[1.1] text-white sm:text-4xl">{resolvedTitle}</h2>
                  {activeModule?.description && (
                    <p className="line-clamp-3 text-sm leading-relaxed text-white/80 sm:text-base">
                      {activeModule.description}
                    </p>
                  )}
                  <p className="text-sm text-white/70">
                    {keyConceptsList.length > 0 ? `${keyConceptsList.length} concepts · ` : ''}
                    {activeModule?.estimated_minutes || 15} min
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    id="start-module-spoken-class-btn"
                    type="button"
                    onClick={() => {
                      if (isLoadingLesson || isStartingClassRef.current || isStartingClass) return
                      setIsPaused(false)
                      void handleStartClass()
                    }}
                    disabled={isLoadingLesson || isStartingClass}
                    className="inline-flex min-h-12 w-full sm:w-auto items-center justify-center gap-2.5 rounded-lg bg-white px-6 py-3 text-base font-semibold text-accent-primary shadow-xs transition-colors hover:bg-accent-primary-soft disabled:opacity-60 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-accent-primary"
                  >
                    <Play className="w-5 h-5 fill-current" />
                    {isCompleted
                      ? 'Review chapter'
                      : isPaused || currentConceptIndex > 0 || completedConcepts.length > 0
                      ? 'Resume lesson'
                      : 'Start lesson'}
                  </button>
                  {keyConceptsList.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setConceptsOpen(true)}
                      className="md:hidden inline-flex min-h-12 w-full sm:w-auto items-center justify-center gap-2 rounded-lg px-4 py-3 text-sm font-medium text-white ring-1 ring-white/30 hover:bg-white/10 cursor-pointer"
                    >
                      <Layers className="w-4 h-4" />
                      Concepts
                    </button>
                  )}
                </div>
              </DashCard>
            </div>
          )}
          <WhiteboardWorkspace
            ref={chalkboardRef}
            moduleId={moduleId}
            moduleTitle={resolvedTitle}
            classLevel={resolvedClassLevel}
            subject={resolvedSubject}
            keyConcepts={keyConceptsList}
            activeConceptIndex={currentConceptIndex}
            onPageChange={(pageIdx) => {
              setActiveGraph(null)
              isReviewingVerdictRef.current = false
              setIsReviewingVerdict(false)
              isAwaitingStudentAnswerRef.current = false
              setIsAwaitingStudentAnswer(false)
              setAwaitingStudentAnswer(false)
              currentConceptIndexRef.current = pageIdx
              setCurrentConceptIndex(pageIdx)
              const targetConceptTitle = keyConceptsList[pageIdx] || `Concept ${pageIdx + 1}`
              setLastCoveredConcept(targetConceptTitle)
              const totalPgs = bookTotalPagesRef.current || bookTotalPages
              if (totalPgs) {
                const { page: targetPg } = resolveBookPageSmart({
                  conceptName: targetConceptTitle,
                  capsuleTitle: activeModule?.title,
                  conceptIndex: pageIdx,
                  totalConcepts: keyConceptsList.length,
                  moduleIndex: typeof activeModule?.order_index === 'number' ? activeModule.order_index - 1 : 0,
                  totalModules: Math.max(1, siblingModules.length),
                })
                if (targetPg && targetPg >= 1 && targetPg <= totalPgs) {
                  setBookCurrentPage(targetPg)
                }
              }
              if (moduleId) {
                saveSessionState(moduleId, {
                  currentConceptIndex: pageIdx,
                  chalkboardPageIndex: pageIdx,
                  lastCoveredConcept: targetConceptTitle,
                })
              }
              const updatedContext = chalkboardRef.current?.getCompactBoardContext?.(pageIdx)
              if (updatedContext && !isPausedRef.current && connectionState !== 'DISCONNECTED' && connectionState !== 'ERROR') {
                sendBoardContext(updatedContext)
              }
            }}
            activeSceneType={activeSceneType}
            activeSceneParams={activeSceneParams}
            activeSceneTitle={activeSceneTitle}
            onCloseScene={() => setActiveSceneType(null)}
            activeGraph={activeGraph}
            onCloseGraph={() => setActiveGraph(null)}
            onOpenGraphRequest={(payload) => setActiveGraph(payload)}
            lessonManifest={lessonManifest}
            initialStepIndex={activeVisualStepIndex}
            onStepChange={(stepIdx) => setActiveVisualStepIndex(stepIdx)}
            onSaveProgress={(stepIdx, completedIds) => saveVisualProgressToSupabase(stepIdx, completedIds)}
            onNoteRecorded={handleNoteRecorded}
            onConceptFocus={handleConceptFocus}
            onConceptDone={handleConceptDone}
            onConceptGoto={handleConceptGoto}
            onBoardContentChange={handleBoardContentChange}
            onModuleComplete={(summary) => {
              markModuleAsCompleted(summary ? `#### Chapter Summary:\n${summary}` : undefined)
            }}
            onConfirmEndChapter={(question) => {
              setEndChapterConfirmPrompt(question)
            }}
            onStartQuiz={() => {
              setEndChapterConfirmPrompt(null)
              markModuleAsCompleted()
              handleOpenQuiz()
            }}
            latestTranscript={transcripts[transcripts.length - 1]?.text || ''}
            latestTranscriptSender={transcripts[transcripts.length - 1]?.sender || 'teacher'}
            isTeacherSpeaking={connectionState === 'TEACHER_SPEAKING'}
            isListening={connectionState === 'LISTENING'}
            onSubmitStudentAnswer={handleStudentSubmitAnswer}
            onVoiceStudentAnswer={handleStudentVoiceAnswer}
            generatingDiagramTitle={generatingDiagramTitle}
            activeHighlight={activeHighlight}
            captionsOn={captionsOn}
            isBookOpen={isBookOpen}
            bookPdfUrl={bookPdfUrl}
            bookCurrentPage={bookCurrentPage}
            bookTotalPages={bookTotalPages}
            bookChapterTitle={bookChapterTitle}
            onCloseBook={() => setIsBookOpen(false)}
            onBookPageChange={handleManualBookPageChange}
            onPagesStateChange={setBoardPagesState}
          />

          {/* Mobile: draggable floating tiles over the board */}
          {inSession && !isDesktopViewport && (
            <MobileDraggablePip>
              <div className="flex h-24 w-20 items-center justify-center overflow-hidden rounded-xl bg-[#3C4043] shadow-lg">
                <ClassroomAvatar
                  state={connectionState}
                  teacherVolumeRef={teacherVolumeRef}
                  userVolumeRef={userVolumeRef}
                  isMuted={isMuted}
                  latestTranscript={latestTranscript}
                  latestVideoFrame={latestVideoFrame}
                  videoMimeType={videoMimeType}
                  onCustomAvatarChange={handleCustomAvatarChange}
                  onAvatarControllerReady={handleAvatarControllerReady}
                  voiceName={preferredVoice || selectedVoice}
                  isAvatarEnabled={isAvatarEnabled}
                  className="h-full w-full"
                />
              </div>
              {camera.isOn && (
                <SelfViewTile stream={camera.stream} isMuted={isMuted} name="You" className="h-24 w-20 shadow-lg" />
              )}
            </MobileDraggablePip>
          )}
        </section>

        {/* Participant tiles (desktop) & completion bottom sheet (mobile) */}
        <aside className="contents md:flex md:w-[220px] md:shrink-0 md:flex-col md:gap-3 md:overflow-y-auto lg:w-[260px]">
          {isDesktopViewport && (
            <div className="relative hidden aspect-[4/3] shrink-0 items-center justify-center overflow-hidden rounded-xl bg-[#3C4043] md:flex">
              <ClassroomAvatar
                state={connectionState}
                teacherVolumeRef={teacherVolumeRef}
                userVolumeRef={userVolumeRef}
                isMuted={isMuted}
                latestTranscript={latestTranscript}
                latestVideoFrame={latestVideoFrame}
                videoMimeType={videoMimeType}
                onCustomAvatarChange={handleCustomAvatarChange}
                onAvatarControllerReady={handleAvatarControllerReady}
                voiceName={preferredVoice || selectedVoice}
                isAvatarEnabled={isAvatarEnabled}
                className="h-full w-full"
              />
              <div className="absolute bottom-2 left-2 rounded-md bg-black/50 px-2 py-0.5 text-xs text-white">
                Tutor{connectionState === 'TEACHER_SPEAKING' ? ' · speaking' : ''}
              </div>
            </div>
          )}
          <SelfViewTile
            stream={camera.stream}
            isMuted={isMuted}
            name={studentName ? studentName.split(' ')[0] : 'You'}
            error={camera.error}
            className="hidden aspect-[4/3] shrink-0 md:block"
          />
          <div className="contents text-[var(--ink-primary)] md:block">
          {/* Completed state: next steps (bottom sheet on mobile) */}
          {isCompleted && (
            <div className={`fixed inset-x-2 ${inSession ? 'bottom-20' : 'bottom-2'} z-40 max-h-[60dvh] overflow-y-auto md:static md:z-auto md:max-h-none p-3 rounded-2xl bg-white md:bg-[var(--accent-primary-soft)] border border-[var(--accent-primary-border)] shadow-lg md:shadow-none space-y-2`}>
              <div className="flex items-center gap-1.5 text-[var(--accent-primary)] font-semibold text-sm">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                Completed
              </div>

              {chapterNotes.trim() && (
                <div className="flex gap-2">
                  <Button
                    id="apply-clean-notes-btn"
                    onClick={() => chapterNotes && chalkboardRef.current?.rewriteNotes(chapterNotes)}
                    className="flex-1 h-9 bg-white hover:bg-stone-50 border border-[var(--border-subtle)] text-[var(--ink-primary)] rounded-xl text-xs cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5 mr-1" />
                    Notes to board
                  </Button>
                  <Button
                    id="view-clean-notes-modal-btn"
                    onClick={() => setNotesModalOpen(true)}
                    className="flex-1 h-9 bg-white hover:bg-stone-50 border border-[var(--border-subtle)] text-[var(--ink-primary)] rounded-xl text-xs cursor-pointer"
                  >
                    <BookOpen className="w-3.5 h-3.5 mr-1" />
                    View notes
                  </Button>
                </div>
              )}

              {nextSiblingModule?.id ? (
                <Button
                  id="go-to-next-capsule-btn"
                  onClick={() => leaveTo(`/dashboard/${userId}/class/${nextSiblingModule.id}`)}
                  className="w-full h-10 bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white rounded-xl text-sm cursor-pointer"
                >
                  <span className="truncate">Next: {nextSiblingModule.title}</span>
                  <ArrowLeft className="w-4 h-4 rotate-180 ml-1.5 shrink-0" />
                </Button>
              ) : nextChapterInfo?.firstModuleId ? (
                <Button
                  id="go-to-next-chapter-btn"
                  onClick={() => leaveTo(`/dashboard/${userId}/class/${nextChapterInfo.firstModuleId}`)}
                  className="w-full h-10 bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white rounded-xl text-sm cursor-pointer"
                >
                  <span className="truncate">Next chapter: {nextChapterInfo.chapterTitle}</span>
                  <ArrowLeft className="w-4 h-4 rotate-180 ml-1.5 shrink-0" />
                </Button>
              ) : null}

              <Button
                id="return-to-dashboard-btn"
                variant="outline"
                onClick={() => leaveTo(`/dashboard/${userId}`)}
                className="w-full h-9 bg-white border-[var(--border-subtle)] text-[var(--ink-secondary)] rounded-xl text-xs cursor-pointer"
              >
                Back to dashboard
              </Button>
            </div>
          )}

          {/* End-of-chapter confirmation */}
          {isCompleted && endChapterConfirmPrompt && (
            <div className={`fixed inset-x-2 ${inSession ? 'bottom-20' : 'bottom-2'} z-50 md:static md:z-auto p-3 rounded-2xl bg-white border border-[var(--accent-primary)]/50 shadow-lg md:shadow-none space-y-2.5`}>
              <p className="text-sm text-[var(--ink-primary)] leading-snug">{endChapterConfirmPrompt}</p>
              <div className="flex gap-2">
                <Button
                  id="confirm-end-yes-btn"
                  onClick={() => {
                    setEndChapterConfirmPrompt(null)
                    markModuleAsCompleted()
                    handleOpenQuiz()
                  }}
                  className="flex-1 h-10 bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white rounded-xl text-xs cursor-pointer"
                >
                  Take quiz
                </Button>
                <Button
                  id="confirm-end-no-btn"
                  variant="outline"
                  onClick={() => {
                    setEndChapterConfirmPrompt(null)
                    triggerCompanionGuidance({
                      animation: 'listening',
                      expression: 'attentive-left',
                      mood: 'thinking',
                      message: 'What is your doubt? Speak and your tutor will explain it on the board.',
                      autoDismissMs: 10000,
                    })
                  }}
                  className="flex-1 h-10 bg-white border-[var(--border-subtle)] text-[var(--ink-secondary)] rounded-xl text-xs cursor-pointer"
                >
                  I have doubts
                </Button>
              </div>
            </div>
          )}

          </div>
        </aside>

        {/* Side panel: concepts / chat */}
        {sidePanel && (
          <aside className="fixed inset-0 z-50 flex flex-col bg-white text-[var(--ink-primary)] md:static md:z-auto md:w-[320px] md:shrink-0 md:rounded-xl">
            <div className="flex items-center justify-between px-4 py-3">
              <span className="text-base font-medium">
                {sidePanel === 'chat' ? 'Chat with tutor' : `Concepts · ${progressPercent}%`}
              </span>
              <button
                type="button"
                onClick={() => setSidePanel(null)}
                aria-label="Close panel"
                className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-stone-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {sidePanel === 'concepts' ? (
              <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
                <div className="mx-1 mb-2 h-1 overflow-hidden rounded-full bg-stone-200">
                  <div
                    className="h-full bg-[var(--accent-primary)] transition-all duration-500"
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
                {conceptList}
                <button
                  type="button"
                  onClick={() => handleConceptGoto(1)}
                  className="mt-2 px-3 text-xs text-[var(--accent-primary)] hover:underline cursor-pointer"
                >
                  Restart from first concept
                </button>
              </div>
            ) : (
              <>
                <div className="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto px-4 pb-3">
                  <div className="space-y-3">
                    {transcripts.length === 0 && (
                      <p className="pt-6 text-center text-sm text-[var(--ink-secondary)]">
                        Type a question and your tutor will answer it out loud and on the board.
                      </p>
                    )}
                    {transcripts.slice(-60).map((t) => (
                      <div key={t.id} className={t.sender === 'user' ? 'text-right' : ''}>
                        <p className="text-[11px] font-medium text-[var(--ink-secondary)]">
                          {t.sender === 'user' ? 'You' : 'Tutor'}
                        </p>
                        <p
                          className={`inline-block max-w-[90%] rounded-2xl px-3 py-2 text-left text-sm leading-snug ${
                            t.sender === 'user' ? 'bg-[var(--accent-primary)] text-white' : 'bg-stone-100'
                          }`}
                        >
                          {stripSpeechControlArtifacts(t.text)}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    sendChat()
                  }}
                  className="m-3 flex items-center gap-2 rounded-full bg-stone-100 py-1 pl-4 pr-1"
                >
                  <input
                    value={chatDraft}
                    onChange={(e) => setChatDraft(e.target.value)}
                    placeholder={isCallActive ? 'Ask your tutor…' : 'Start the lesson to chat'}
                    disabled={!isCallActive}
                    className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-stone-400"
                  />
                  <button
                    type="submit"
                    disabled={!isCallActive || !chatDraft.trim()}
                    aria-label="Send"
                    className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--accent-primary)] text-white disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronRight className="h-5 w-5" />
                  </button>
                </form>
              </>
            )}
          </aside>
        )}
      </div>

      {/* Bottom control bar */}
      {inSession ? (
        <ClassroomControlBar
          isMuted={isMuted}
          userVolumeRef={userVolumeRef}
          onToggleMute={toggleMute}
          isCameraOn={camera.isOn}
          onToggleCamera={camera.toggle}
          isPaused={isPaused}
          onTogglePause={isPaused ? handleResumeClass : handlePauseClass}
          captionsOn={captionsOn}
          onToggleCaptions={() =>
            setCaptionsOn((c) => {
              const next = !c
              writeLocalPrefs({ ...readLocalPrefs(), captions: next })
              return next
            })
          }
          isGraphOpen={Boolean(activeGraph)}
          onToggleGraph={handleToggleGraph}
          hasBook={!!bookPdfUrl}
          isBookOpen={isBookOpen}
          onToggleBook={() => setIsBookOpen((p) => !p)}
          activePanel={sidePanel}
          onTogglePanel={togglePanel}
          conceptProgress={
            keyConceptsList.length > 0
              ? `${Math.min(currentConceptIndex + 1, keyConceptsList.length)}/${keyConceptsList.length}`
              : undefined
          }
          onNextConcept={() => {
            lastVerdictStatusRef.current = 'correct'
            handleConceptDone('EXPLICIT_USER_ADVANCE')
          }}
          onEndCall={() => {
            camera.stop()
            handleEndClass()
          }}
          onOpenSettings={handleGoToSettings}
          onOpenNotes={chapterNotes.trim() ? () => setNotesModalOpen(true) : undefined}
          onOpenQuiz={handleOpenQuiz}
          onMarkComplete={!isCompleted ? () => markModuleAsCompleted() : undefined}
          elapsed={elapsedLabel}
          title={resolvedTitle}
        />
      ) : (
        <div className="h-3 shrink-0" />
      )}

      {/* Mobile concepts sheet */}
      {conceptsOpen && (
        <div className="md:hidden fixed inset-0 z-50 flex items-end bg-black/40" onClick={() => setConceptsOpen(false)}>
          <div
            className="w-full max-h-[70dvh] overflow-y-auto rounded-t-3xl bg-white p-4 pb-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-2">
              <span className="text-sm font-medium text-[var(--ink-primary)]">
                Concepts · {progressPercent}%
              </span>
              <button
                type="button"
                onClick={() => setConceptsOpen(false)}
                aria-label="Close"
                className="w-9 h-9 flex items-center justify-center rounded-full hover:bg-stone-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {conceptList}
            {!isCompleted && (
              <button
                type="button"
                onClick={() => {
                  markModuleAsCompleted()
                  setConceptsOpen(false)
                }}
                className="mt-3 w-full h-10 rounded-xl border border-[var(--border-subtle)] text-xs text-[var(--ink-secondary)] cursor-pointer"
              >
                Mark complete
              </button>
            )}
          </div>
        </div>
      )}

      {/* Chapter Notes Modal */}
      <ChapterNotesModal
        isOpen={notesModalOpen}
        onClose={() => setNotesModalOpen(false)}
        moduleTitle={resolvedTitle}
        classLevel={resolvedClassLevel}
        subject={resolvedSubject}
        chapterNotes={chapterNotes}
        notesSaveStatus={notesSaveStatus}
      />

      {/* 10-Question Mastery Evaluation Modal (Available anytime!) */}
      {activeModule && (
        <MasteryQuizModal
          isOpen={quizOpen}
          onClose={() => setQuizOpen(false)}
          moduleId={activeModule.id}
          moduleTitle={activeModule.title}
          onCompleteSuccess={() => {
            markModuleAsCompleted()
          }}
        />
      )}

      {/* Error Modal */}
      {errorMessage && (
        <ErrorModal
          message={errorMessage}
          onRetry={() => {
            reconnectAttemptsRef.current = 0
            hasSessionStartedRef.current = false
            setIsReconnecting(false)
            resetToIdle()
          }}
        />
      )}
    </main>
  )
}

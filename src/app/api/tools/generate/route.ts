import { NextResponse } from 'next/server'
import crypto from 'crypto'
import { GoogleGenAI, Type } from '@google/genai'
import { createClient } from '@/utils/supabase/server'
import { enforceApiRateLimit } from '@/lib/rateLimit'
import { checkAndRecordPayloadAbuse } from '@/lib/abuseAndSessionLimits'
import { resilientJsonParse } from '@/lib/geminiResilientGenerate'
import { generateWithCachedChapterPdf } from '@/lib/gemini/ncertPdfCache'
import { hybridRetrieveTextbookChunks } from '@/lib/rag/textbookRag'
import { CrashCourseChapterJson, findMatchingCrashCourseJson } from '@/lib/crashCourseData'
import { getToolGenerationCost } from '@/lib/tokens/tokenPricing'
import { chargeUserTokens, ensureAndGetUserWallet } from '@/lib/tokens/serverTokenWallet'
import { createToolArtifactId, resolveCanonicalToolSlug } from '@/lib/tools/toolsCatalog'
import { runChapterPracticePaperPipeline } from '@/lib/tools/chapterPaperPipeline'
import { checkAndRecordTokenWaste } from '@/lib/focus/focusPointsEngine'
import { invalidateUserToolArtifactsCache } from '@/lib/cache/dataCache'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const TOOL_MODEL_CASCADE = [
  'gemini-2.5-flash',
  'gemini-3.5-flash-lite',
  'gemini-2.5-flash-lite',
]

const FLOWCHART_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    chapterTitle: { type: Type.STRING },
    subject: { type: Type.STRING },
    complexity: { type: Type.STRING },
    diagramKind: {
      type: Type.STRING,
      enum: [
        'flowchart',
        'mindmap',
        'stateDiagram-v2',
        'sequenceDiagram',
        'timeline',
        'erDiagram',
        'classDiagram',
        'quadrantChart',
        'sankey-beta',
        'pie',
        'xychart-beta',
        'block-beta',
      ],
    },
    summary: { type: Type.STRING },
    chalkboardSyntax: { type: Type.STRING },
    keyFormulas: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    examTraps: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    nodes: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING },
          label: { type: Type.STRING },
          detail: { type: Type.STRING },
          role: { type: Type.STRING, enum: ['focal', 'standard', 'outcome'] },
          row: { type: Type.INTEGER },
          col: { type: Type.INTEGER },
        },
        required: ['id', 'label', 'detail', 'role', 'row', 'col'],
      },
    },
    edges: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          from: { type: Type.STRING },
          to: { type: Type.STRING },
          label: { type: Type.STRING },
        },
        required: ['from', 'to', 'label'],
      },
    },
  },
  required: ['chapterTitle', 'subject', 'diagramKind', 'summary', 'chalkboardSyntax', 'nodes', 'edges'],
}

const FLASHCARDS_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    chapterTitle: { type: Type.STRING },
    subject: { type: Type.STRING },
    detailing: { type: Type.STRING },
    cards: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          front: { type: Type.STRING },
          back: { type: Type.STRING },
          tag: { type: Type.STRING },
          formulaOrKey: { type: Type.STRING },
        },
        required: ['front', 'back', 'tag'],
      },
    },
  },
  required: ['chapterTitle', 'subject', 'cards'],
}

const QUICK_PRACTICE_CARDS_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    chapterTitle: { type: Type.STRING },
    subject: { type: Type.STRING },
    detailing: { type: Type.STRING },
    cards: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING },
          question: { type: Type.STRING },
          options: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Include 4 crisp MCQ options on conceptual/1-mark cards; leave [] on open numerical/reasoning cards.',
          },
          answer: { type: Type.STRING },
          marks: { type: Type.INTEGER },
          topicTag: { type: Type.STRING },
          timeLimitSec: { type: Type.INTEGER },
          markingKey: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
        },
        required: ['id', 'question', 'options', 'answer', 'markingKey'],
      },
    },
  },
  required: ['chapterTitle', 'subject', 'cards'],
}

function buildFallbackPayload(
  tool: string,
  chapterTitle: string,
  subject: string,
  classLevel: string,
  ccDoc: CrashCourseChapterJson | null,
  studentNotes: string,
  ragExcerpts: string[]
) {
  const cleanTitle = chapterTitle || ccDoc?.chapter_title || `${subject} Core Chapter`
  const tags = ccDoc?.crash_course_meta?.high_yield_tags || [
    'Core Axiom & Properties',
    'Standard Formula & SI Units',
    'Board Numerical Method',
    'Graphical / Geometric Interpretation',
    'Competency Application',
  ]

  if (tool === 'chapter-flowcharts') {
    const modConcepts =
      ccDoc?.modules?.flatMap((m) => m.key_concepts || []).slice(0, 6) || tags.slice(0, 5)
    const nodes = [
      { id: 'root', label: cleanTitle, detail: `${classLevel} · ${subject}`, role: 'focal', row: 0, col: 1 },
      ...modConcepts.slice(0, 5).map((c, idx) => ({
        id: `n${idx + 1}`,
        label: c,
        detail:
          ccDoc?.modules?.[Math.min(idx, (ccDoc?.modules?.length || 1) - 1)]?.subtopics?.[0] ||
          'Key conceptual pillar & board exam checkpoint',
        role: idx === 0 ? 'focal' : 'standard',
        row: Math.floor(idx / 2) + 1,
        col: idx % 2 === 0 ? 0 : 2,
      })),
      {
        id: 'exam',
        label: 'Board Exam Synthesis & Topper Layout',
        detail: 'Given → Formula / Theorem → Substitution → Boxed Answer',
        role: 'outcome',
        row: 4,
        col: 1,
      },
    ]
    const edges = [
      ...(nodes[1] ? [{ from: 'root', to: 'n1', label: 'Foundation' }] : []),
      ...(nodes[2] ? [{ from: 'root', to: 'n2', label: 'Core Rule' }] : []),
      ...(nodes[3] ? [{ from: 'n1', to: 'n3', label: 'Leads to' }] : []),
      ...(nodes[4] ? [{ from: 'n2', to: 'n4', label: 'Applies to' }] : []),
      ...(nodes[5] ? [{ from: 'n3', to: 'n5', label: 'Verification' }] : []),
      { from: nodes[nodes.length - 2]?.id || 'root', to: 'exam', label: 'Exam Mastery' },
    ]
    return {
      chapterTitle: cleanTitle,
      subject,
      summary:
        ccDoc?.crash_course_meta?.summary_60s?.[0] ||
        `Structured whole-chapter concept map connecting foundational principles, formulas, and board numerical methods in ${cleanTitle}.`,
      chalkboardSyntax: `${cleanTitle} -> ${modConcepts.slice(0, 3).join(' -> ')} -> Board Exam Application`,
      nodes,
      edges,
    }
  }

  if (tool === 'flashcards') {
    const defCards =
      ccDoc?.modules?.flatMap((m) =>
        (m.textbook_definitions || []).map((d) => ({
          front: `Define / State: ${d.concept}`,
          back: `${d.definition}${d.si_units ? ` (Units: ${d.si_units})` : ''}`,
          tag: m.title || 'Core Concept',
        }))
      ) || []
    const exampleCards =
      ccDoc?.modules?.flatMap((m) =>
        (m.worked_examples || []).slice(0, 2).map((w) => ({
          front: `Solve / Approach: ${String(w.problem || '').slice(0, 140)}`,
          back: `${w.formula ? `Formula: ${w.formula} | ` : ''}Final Answer: ${w.finalAnswer || ''}${w.unit ? ` ${w.unit}` : ''}`,
          tag: m.title || 'Worked Example',
        }))
      ) || []
    const trapCards =
      ccDoc?.modules?.flatMap((m) =>
        (m.common_misconceptions || []).slice(0, 1).map((trap) => ({
          front: `Common Trap in ${m.title}: What mistake should you avoid?`,
          back: trap,
          tag: 'Exam Trap',
        }))
      ) || []
    const synthesized = [...defCards, ...exampleCards, ...trapCards]
    if (synthesized.length >= 4) {
      return { chapterTitle: cleanTitle, subject, cards: synthesized.slice(0, 12) }
    }
    return {
      chapterTitle: cleanTitle,
      subject,
      cards: tags.map((t, i) => ({
        front: `Key principle ${i + 1} in ${cleanTitle}: ${t}?`,
        back:
          studentNotes.split('\n').filter(Boolean)[i] ||
          ragExcerpts[i] ||
          `Verify given quantities, state the governing relation for ${t}, substitute in standard units, and box the final result.`,
        tag: t,
      })),
    }
  }

  if (tool === 'quick-practice-cards') {
    const blitz = ccDoc?.crash_course_meta?.exam_blitz_questions || []
    if (blitz.length > 0) {
      return {
        chapterTitle: cleanTitle,
        subject,
        cards: blitz.map((b, i) => ({
          id: `qpc-${i + 1}`,
          question: b.question,
          answer: b.answer,
          timeLimitSec: b.time_limit_sec || 45,
          markingKey: b.marking_key || ['Identify formula (0.5m)', `Final answer: ${b.answer} (0.5m)`],
        })),
      }
    }
    return {
      chapterTitle: cleanTitle,
      subject,
      cards: [
        {
          id: 'qpc-1',
          question: `State the primary condition or formula governing ${tags[0]} in ${cleanTitle} and identify one common sign/unit trap.`,
          answer: ccDoc?.crash_course_meta?.summary_60s?.[0] || `Write exact formula with standard units before substituting values.`,
          timeLimitSec: 45,
          markingKey: ['Exact governing relation stated (0.5m)', 'Correct unit / sign condition noted (0.5m)'],
        },
        {
          id: 'qpc-2',
          question: `In a 2-mark competency problem on ${cleanTitle} (${tags[1] || 'Core Method'}), how do you verify your final numerical answer?`,
          answer: 'Substitute back into the original equation / geometric condition and check dimensional consistency.',
          timeLimitSec: 45,
          markingKey: ['Reverse substitution check (1m)', 'Boxed answer with unit (1m)'],
        },
      ],
    }
  }

  if (tool === 'practice-paper') {
    return {
      chapterTitle: cleanTitle,
      subject,
      totalMarks: 40,
      durationMinutes: 90,
      stages: {
        categorizedTopics: {
          coreConcepts: tags.slice(0, 3),
          theoremsAndLaws: ccDoc?.modules?.flatMap((m) => (m.textbook_definitions || []).map((d) => d.concept)).slice(0, 4) || ['Core Law & Conditions', 'Converse & Special Cases'],
          numericalModels: ['Direct Formula Application (2m)', 'Multi-Step Reversal Problem (3m)', 'Case-Study Synthesis (4m)'],
        },
        samplePaperAnalysis: {
          competencySharePercent: 50,
          boardWeightageMarks: ccDoc?.crash_course_meta?.board_weightage_marks || 8,
          keyInsights: [
            '50% NEP 2020 competency & assertion-reason items test conceptual traps rather than rote recall.',
            'Step-marking awards 0.5–1 mark for writing Given & Formula even before arithmetic simplification.',
          ],
        },
        patternBlueprint: [
          { section: 'Section A', itemType: 'MCQs & Assertion-Reason', count: 6, marksEach: 1, totalMarks: 6 },
          { section: 'Section B', itemType: 'Very Short Answer (VSA)', count: 3, marksEach: 2, totalMarks: 6 },
          { section: 'Section C', itemType: 'Short Answer (SA)', count: 4, marksEach: 3, totalMarks: 12 },
          { section: 'Section D', itemType: 'Long Answer (LA)', count: 2, marksEach: 5, totalMarks: 10 },
          { section: 'Section E', itemType: 'Case-Study Competency', count: 1, marksEach: 6, totalMarks: 6 },
        ],
      },
      sections: [
        {
          name: 'Section A — Objective & Assertion-Reason (1 Mark Each)',
          questions: (ccDoc?.crash_course_meta?.exam_blitz_questions || []).slice(0, 4).map((b, i) => ({
            qNo: i + 1,
            marks: 1,
            prompt: b.question,
            markingScheme: (b.marking_key || [b.answer]).join(' · '),
          })),
        },
        {
          name: 'Section B & C — Short & Analytical Problems (2–3 Marks Each)',
          questions: (ccDoc?.modules?.flatMap((m) => m.worked_examples || []) || []).slice(0, 4).map((w, i) => ({
            qNo: i + 5,
            marks: i < 2 ? 2 : 3,
            prompt: w.problem,
            markingScheme: `Given: ${w.given || '—'} | Formula: ${w.formula || '—'} | Answer: ${w.finalAnswer || '—'}`,
          })),
        },
      ],
    }
  }

  if (tool === 'last-minute-revision') {
    return {
      chapterTitle: cleanTitle,
      subject,
      highYieldTags: tags,
      summary60s:
        ccDoc?.crash_course_meta?.summary_60s || [
          `Focus on ${tags.slice(0, 3).join(', ')} as the primary scoring backbone of ${cleanTitle}.`,
          'Always state Given quantities, governing Formula/Theorem, and standard units before calculation.',
          ...(ragExcerpts.slice(0, 2).length ? ragExcerpts.slice(0, 2) : []),
        ],
      formulasAndRules:
        ccDoc?.modules?.flatMap((m) =>
          (m.textbook_definitions || []).map((d) => ({
            title: d.concept,
            expression: d.definition,
          }))
        ).slice(0, 6) || tags.map((t) => ({ title: t, expression: `Core exam property & application rule for ${t}` })),
      commonTraps:
        ccDoc?.modules?.flatMap((m) => m.common_misconceptions || []).slice(0, 4) || [
          'Skipping units or sign conventions during substitution.',
          'Confusing converse conditions with the forward theorem.',
        ],
      fromYourNotes: studentNotes ? studentNotes.slice(0, 700) : '',
      textbookReferences: ragExcerpts.slice(0, 4),
    }
  }

  // Default: 3-hour mock test
  return {
    examTitle: `CBSE ${classLevel} Crash Course 3-Hour Mock Examination`,
    durationMinutes: 180,
    maxMarks: 80,
    scope: cleanTitle,
    sections: [
      {
        sectionId: 'A',
        title: 'Section A — Multiple Choice & Assertion-Reason (1 Mark × 6 Sampled)',
        questions: [
          {
            id: 'm-a1',
            marks: 1,
            kind: 'mcq',
            question: 'The perpendicular distance of P(−5, 12) from the origin O(0, 0) on the Cartesian plane is:',
            options: ['7 units', '13 units', '17 units', '√119 units'],
            correctIndex: 1,
            markingScheme: 'OP = √[(−5)² + 12²] = √(25 + 144) = √169 = 13 units (1m).',
          },
          {
            id: 'm-a2',
            marks: 1,
            kind: 'mcq',
            question: 'If p(x) = 3x − 12, the zero of the linear polynomial p(x) is:',
            options: ['−4', '0', '4', '12'],
            correctIndex: 2,
            markingScheme: '3x − 12 = 0 ⇒ 3x = 12 ⇒ x = 4 (1m).',
          },
          {
            id: 'm-a3',
            marks: 1,
            kind: 'mcq',
            question: 'Which cell organelle possesses its own circular DNA and ribosomes, enabling semi-autonomous protein synthesis?',
            options: ['Golgi apparatus', 'Mitochondria', 'Lysosome', 'Vacuole'],
            correctIndex: 1,
            markingScheme: 'Mitochondria (and plastids) contain circular DNA and 70S ribosomes (1m).',
          },
          {
            id: 'm-a4',
            marks: 1,
            kind: 'mcq',
            question: 'The slope of a velocity–time (v–t) graph for uniformly accelerated rectilinear motion represents:',
            options: ['Displacement', 'Distance', 'Acceleration', 'Momentum'],
            correctIndex: 2,
            markingScheme: 'Slope Δv / Δt = acceleration (m/s²) (1m).',
          },
          {
            id: 'm-a5',
            marks: 1,
            kind: 'mcq',
            question: 'If midpoint M(2, −3) bisects A(6, −1) and B(a, b), then (a, b) equals:',
            options: ['(−2, −5)', '(4, −2)', '(−2, 5)', '(8, −4)'],
            correctIndex: 0,
            markingScheme: '(6 + a)/2 = 2 ⇒ a = −2; (−1 + b)/2 = −3 ⇒ b = −5 (1m).',
          },
          {
            id: 'm-a6',
            marks: 1,
            kind: 'mcq',
            question: 'Assertion (A): Passengers tend to fall forward when a moving bus stops suddenly. Reason (R): Due to inertia of motion, the upper body continues moving forward even after the lower body stops with the bus.',
            options: [
              'Both A and R are true, and R is the correct explanation of A',
              'Both A and R are true, but R is not the correct explanation of A',
              'A is true, but R is false',
              'A is false, but R is true',
            ],
            correctIndex: 0,
            markingScheme: 'Inertia of motion resists sudden deceleration (Newton’s First Law) (1m).',
          },
        ],
      },
      {
        sectionId: 'B',
        title: 'Section B — Very Short Answer Questions (2 Marks Each)',
        questions: [
          {
            id: 'm-b1',
            marks: 2,
            kind: 'subjective',
            question: 'Prove whether the points A(1, 2), B(3, 6), and C(5, 10) are collinear using the Distance Formula.',
            markingScheme: 'AB = √20 = 2√5 (0.5m), BC = √20 = 2√5 (0.5m), AC = √80 = 4√5 (0.5m). Since AB + BC = AC, points are collinear (0.5m).',
          },
          {
            id: 'm-b2',
            marks: 2,
            kind: 'subjective',
            question: 'A car accelerates uniformly from 18 km/h to 54 km/h in 5 seconds. Calculate (i) acceleration in m/s² and (ii) distance covered.',
            markingScheme: 'u = 5 m/s, v = 15 m/s (0.5m); a = (15 − 5)/5 = 2 m/s² (0.5m); s = ut + ½at² = 25 + 25 = 50 m (1m).',
          },
        ],
      },
      {
        sectionId: 'C',
        title: 'Section C — Short Answer Questions (3 Marks Each)',
        questions: [
          {
            id: 'm-c1',
            marks: 3,
            kind: 'subjective',
            question: 'Expand (2x − 3y + 4z)² using the appropriate algebraic identity and evaluate its value at x = 1, y = 1, z = −1.',
            markingScheme: 'Identity (a+b+c)² = a²+b²+c²+2ab+2bc+2ca (1m) → 4x² + 9y² + 16z² − 12xy − 24yz + 16xz (1m) → Value at (1,1,−1) = 25 (1m).',
          },
          {
            id: 'm-c2',
            marks: 3,
            kind: 'subjective',
            question: 'Differentiate between parenchyma, collenchyma, and sclerenchyma plant tissues on the basis of cell wall structure, intercellular spaces, and primary function.',
            markingScheme: '1 mark per tissue across all three comparison parameters in a structured 3-column table (3m).',
          },
        ],
      },
      {
        sectionId: 'D',
        title: 'Section D — Long Answer Questions (5 Marks Each)',
        questions: [
          {
            id: 'm-d1',
            marks: 5,
            kind: 'subjective',
            question: 'A solid iron cylinder of radius 7 cm and height 20 cm is melted and recast into solid cones each of radius 3.5 cm and height 10 cm. Find (i) volume of the cylinder, (ii) number of cones formed, and (iii) curved surface area of the original cylinder.',
            markingScheme: 'V_cyl = πr²h = (22/7)×49×20 = 3080 cm³ (2m); V_cone = (1/3)π(3.5)²(10) = 385/3 cm³ (1m); N = 3080 ÷ (385/3) = 24 cones (1m); CSA = 2πrh = 880 cm² (1m).',
          },
        ],
      },
    ],
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json()
    const rawTool = String(body.tool || '').trim()
    const tool = resolveCanonicalToolSlug(rawTool) || rawTool
    const subject = String(body.subject || 'Mathematics').trim()
    const chapterTitle = String(body.chapterTitle || 'Core Chapter').trim()
    const classLevel = String(body.classLevel || 'Class 9').trim()
    const studentNotes = String(body.studentNotes || '').trim()
    const focusTopic = String(body.focusTopic || '').trim()
    const complexity = (['simple', 'medium', 'detailed'].includes(String(body.complexity))
      ? String(body.complexity)
      : 'medium') as 'simple' | 'medium' | 'detailed'
    const detailing = (['crisp', 'standard', 'deep', 'rapid'].includes(String(body.detailing))
      ? String(body.detailing)
      : 'standard') as 'crisp' | 'standard' | 'deep' | 'rapid'
    const difficulty = String(body.difficulty || 'Board Exam Mix').trim()
    const cardCount = Math.min(25, Math.max(6, Number(body.cardCount) || 12))
    const variationSeed = String(body.variationSeed || '').trim()
    const excludeItems: string[] = Array.isArray(body.excludeItems)
      ? body.excludeItems.map((x: any) => String(x || '').trim()).filter(Boolean).slice(0, 24)
      : []
    const rawModules: Array<{ title?: string; summary?: string }> = Array.isArray(body.modules)
      ? body.modules.slice(0, 14)
      : []
    const questionCount = Math.min(30, Math.max(6, Number(body.questionCount) || 12))
    const questionTypes: string[] = Array.isArray(body.questionTypes)
      ? body.questionTypes.map((x: any) => String(x)).filter(Boolean)
      : []
    const paperPattern = String(body.paperPattern || '').trim()
    const targetMarks = body.targetMarks ? Math.min(100, Math.max(10, Number(body.targetMarks))) : undefined

    if (tool === 'mock-test') {
      return NextResponse.json(
        { error: '3-Hour Mock Test is coming soon and currently locked.' },
        { status: 403 }
      )
    }
    if (tool === 'last-minute-revision') {
      return NextResponse.json(
        { error: 'Last Minute Revision opens directly in the live classroom.' },
        { status: 400 }
      )
    }

    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const limited = await enforceApiRateLimit({
      req,
      routeKey: 'tools_generate',
      userId: user.id,
      ipLimit: 25,
      userLimit: 12,
      windowSeconds: 60,
      errorMessage: 'Please wait a moment before generating another study artifact.',
    })
    if (limited) return limited

    const abuseGuard = await checkAndRecordPayloadAbuse({
      userId: user.id,
      text: [studentNotes, focusTopic, chapterTitle].filter(Boolean).join('\n'),
      source: `tool:${tool}`,
    })
    if (!abuseGuard.allowed) {
      return NextResponse.json(
        { success: false, error: abuseGuard.message, code: abuseGuard.reason },
        { status: abuseGuard.status }
      )
    }

    const tokenCost = getToolGenerationCost(tool)
    // Always minted server-side: a client-chosen id could be replayed to hit the
    // "already processed" path and receive a fresh generation without being charged.
    const requestId = crypto.randomUUID()

    let currentTokenBalance: number | undefined
    if (user && tokenCost > 0) {
      const wallet = await ensureAndGetUserWallet(user)
      currentTokenBalance = wallet.balance
      if (wallet.balance < tokenCost) {
        return NextResponse.json(
          {
            success: false,
            code: 'INSUFFICIENT_TOKENS',
            error: `Need ${tokenCost} tokens for ${tool.replace(/-/g, ' ')} (current balance: ${wallet.balance}).`,
            requiredTokens: tokenCost,
            tokenBalance: wallet.balance,
          },
          { status: 402 }
        )
      }
    }

    const ccDoc = findMatchingCrashCourseJson(classLevel, subject, chapterTitle)

    // Load full detailed chapter + syllabus_modules from Supabase DB so Gemini always receives
    // complete module definitions, subtopics, worked examples, misconceptions, and notes.
    let dbModulesDetailed: any[] = []
    let dbCurriculumMeta: any = null
    try {
      const sLow = subject.toLowerCase()
      const subjNorm = sLow.includes('math')
        ? 'Mathematics'
        : sLow === 'science' || sLow === 'sci'
        ? 'Science'
        : sLow.includes('phys')
        ? 'Physics'
        : sLow.includes('chem')
        ? 'Chemistry'
        : sLow.includes('bio')
        ? 'Biology'
        : sLow.includes('econ')
        ? 'Economics'
        : sLow.includes('account')
        ? 'Accountancy'
        : sLow.includes('business')
        ? 'Business Studies'
        : subject
      const { data: currList } = await supabase
        .from('curriculums')
        .select('id, title, category, class_level, board, order_index, notes_summary, notes_source_filename, course_mode')
        .eq('class_level', classLevel)
        .eq('category', subjNorm)
        .order('order_index', { ascending: true })

      const chNumMatch = chapterTitle.match(/ch(?:apter)?\.?\s*0?(\d+)/i)
      const targetChNum = chNumMatch ? Number(chNumMatch[1]) : ccDoc?.chapter_number ?? null
      const normText = (s: string) =>
        String(s || '')
          .toLowerCase()
          .replace(/^ch(?:apter)?\.?\s*\d+[:.\-\s]*/i, '')
          .replace(/[^a-z0-9]+/g, ' ')
          .trim()
      const targetNorm = normText(chapterTitle)

      const list = Array.isArray(currList) ? currList : []
      // Prefer crash_course chapter when available, else full_syllabus
      const sortedList = [...list].sort((a: any, b: any) =>
        a.course_mode === b.course_mode ? 0 : a.course_mode === 'crash_course' ? -1 : 1
      )
      dbCurriculumMeta =
        (targetChNum != null
          ? sortedList.find((c: any) => Number(c.order_index) === targetChNum)
          : null) ||
        sortedList.find((c: any) => {
          const ct = normText(c.title)
          return targetNorm && ct && (ct.includes(targetNorm) || targetNorm.includes(ct))
        }) ||
        null

      if (dbCurriculumMeta?.id) {
        const { data: dbMods } = await supabase
          .from('syllabus_modules')
          .select(
            'order_index, title, description, key_concepts, success_criteria, subtopics, worked_examples, common_misconceptions, visual_lesson_plan, chapter_notes'
          )
          .eq('curriculum_id', dbCurriculumMeta.id)
          .order('order_index', { ascending: true })
        if (Array.isArray(dbMods)) {
          dbModulesDetailed = dbMods
        }
      }
    } catch {}

    // Retrieve textbook RAG excerpts for Last Minute Revision (Option 3) & chapter synthesis
    let ragExcerpts: string[] = []
    if (tool === 'last-minute-revision' || tool === 'practice-paper' || tool === 'flashcards') {
      try {
        const chMatch = chapterTitle.match(/ch(?:apter)?\s*0?(\d+)/i)
        const chunks = await hybridRetrieveTextbookChunks({
          query: `${subject} ${chapterTitle}`,
          classLevel,
          subject,
          chapterNumber: chMatch ? Number(chMatch[1]) : ccDoc?.chapter_number,
          limit: 4,
        })
        ragExcerpts = chunks.map((c) => `${c.sectionTitle}${c.pageNumber ? ` (p. ${c.pageNumber})` : ''}: ${c.content.slice(0, 260)}`)
      } catch {}
    }

    const fallback = buildFallbackPayload(
      tool,
      chapterTitle,
      subject,
      classLevel,
      ccDoc,
      studentNotes,
      ragExcerpts
    )

    // The built-in deck must honour the deck size the student picked, like the AI deck does.
    if (tool === 'flashcards' && Array.isArray((fallback as any)?.cards)) {
      ;(fallback as any).cards = (fallback as any).cards.slice(0, cardCount)
    }

    const apiKey = process.env.GEMINI_API_KEY
    if (!apiKey) {
      return NextResponse.json({ success: true, data: fallback, source: 'crash-course-local' })
    }

    const ai = new GoogleGenAI({ apiKey })
    const formatModuleFullDetail = (m: any, idx: number, sourceKind: 'db' | 'json') => {
      const plan = (m.visual_lesson_plan || {}) as Record<string, any>
      const title = (m as any).module_title || m.title || `Module ${idx + 1}`
      const desc = String((m as any).concept_in_brief || m.description || '').trim()
      const concepts = Array.isArray(m.key_concepts) ? m.key_concepts : []
      const subtopics = Array.isArray(m.subtopics)
        ? m.subtopics.map((s: any) => (typeof s === 'string' ? s : s?.title || '')).filter(Boolean)
        : []
      const defs = Array.isArray(sourceKind === 'db' ? plan.textbook_definitions : m.textbook_definitions)
        ? (sourceKind === 'db' ? plan.textbook_definitions : m.textbook_definitions)
            .map((d: any) => `${d.concept}: ${d.definition}${d.si_units ? ` [${d.si_units}]` : ''}`)
        : []
      const examples = Array.isArray(m.worked_examples)
        ? m.worked_examples.map(
            (w: any) =>
              `${w.problem || ''}${w.formula ? ` (Formula: ${w.formula})` : ''}${
                w.finalAnswer ? ` -> Ans: ${w.finalAnswer}${w.unit ? ` ${w.unit}` : ''}` : ''
              }`
          )
        : []
      const traps = Array.isArray(m.common_misconceptions) ? m.common_misconceptions : []
      const successCrit = m.success_criteria || ''

      return [
        `### Module ${idx + 1}: ${title}`,
        desc ? `Description: ${desc}` : '',
        concepts.length ? `Key Concepts: ${concepts.join(' | ')}` : '',
        subtopics.length ? `Subtopics: ${subtopics.join(' · ')}` : '',
        defs.length ? `Core Laws & Definitions:\n  - ${defs.join('\n  - ')}` : '',
        examples.length ? `Worked Examples:\n  - ${examples.slice(0, 4).join('\n  - ')}` : '',
        traps.length ? `Common Misconceptions & Traps:\n  - ${traps.join('\n  - ')}` : '',
        successCrit ? `Success Criteria: ${successCrit}` : '',
      ]
        .filter(Boolean)
        .join('\n')
    }

    const detailedModuleList =
      dbModulesDetailed.length > 0
        ? dbModulesDetailed.map((m, idx) => formatModuleFullDetail(m, idx, 'db'))
        : ccDoc?.modules && ccDoc.modules.length > 0
        ? ccDoc.modules.map((m, idx) => formatModuleFullDetail(m, idx, 'json'))
        : rawModules.map(
            (m, idx) =>
              `### Module ${idx + 1}: ${String(m.title || `Module ${idx + 1}`)}${
                m.summary ? `\nDetails: ${String(m.summary).slice(0, 300)}` : ''
              }`
          )

    const modulesContext = detailedModuleList.length
      ? `\nCHAPTER MODULES COVERED (FULL DETAILED MODULE SPECIFICATIONS):\n${detailedModuleList.join('\n\n')}`
      : ''
    const ccContext =
      ccDoc || dbCurriculumMeta
        ? `OFFICIAL CHAPTER OVERVIEW:\nTitle: ${ccDoc?.chapter_title || dbCurriculumMeta?.title || chapterTitle}\nHigh-Yield Tags: ${(ccDoc?.crash_course_meta?.high_yield_tags || []).join(', ')}${
            ccDoc?.crash_course_meta?.summary_60s?.length
              ? `\nChapter Key Takeaways:\n${ccDoc.crash_course_meta.summary_60s.join('\n')}`
              : dbCurriculumMeta?.notes_summary
              ? `\nChapter Key Takeaways:\n${String(dbCurriculumMeta.notes_summary).slice(0, 1200)}`
              : ''
          }${modulesContext}`
        : modulesContext
    const notesContext = studentNotes
      ? `\nSTUDENT SAVED CHALKBOARD NOTES:\n${studentNotes.slice(0, 1800)}`
      : ''
    const ragContext = ragExcerpts.length
      ? `\nNCERT TEXTBOOK RAG EXCERPTS:\n${ragExcerpts.join('\n')}`
      : ''
    const focusContext = focusTopic
      ? `\nSTUDENT REQUESTED FOCUS ANGLE:\n${focusTopic}`
      : ''
    const rawCrashCourseJsonContext = ccDoc
      ? `\nFULL CRASH COURSE JSON STRUCTURE (Use every module, definition, worked example, and trap as source material for original active synthesis):\n${JSON.stringify(ccDoc).slice(0, 11000)}`
      : ''

    // Check previously generated sets for this (user, tool, chapter) so clicking "New" produces distinct sets & numbered titles
    let existingSetCount = 0
    const priorItemsSet = new Set<string>(excludeItems)
    try {
      const { data: priorRows } = await supabase
        .from('user_tool_artifacts')
        .select('id, payload')
        .eq('user_id', user.id)
        .eq('tool_slug', tool)
        .eq('chapter_title', chapterTitle)
        .order('created_at', { ascending: false })
        .limit(6)
      if (Array.isArray(priorRows)) {
        existingSetCount = priorRows.length
        for (const r of priorRows.slice(0, 3)) {
          const p = (r as any)?.payload || {}
          if (Array.isArray(p.cards)) {
            for (const c of p.cards.slice(0, 10)) {
              const txt = String(c?.front || c?.question || '').trim()
              if (txt && priorItemsSet.size < 28) priorItemsSet.add(txt.slice(0, 110))
            }
          } else if (Array.isArray(p.nodes)) {
            for (const n of p.nodes.slice(0, 8)) {
              const txt = String(n?.label || '').trim()
              if (txt && priorItemsSet.size < 20) priorItemsSet.add(txt.slice(0, 80))
            }
          }
        }
      }
    } catch {}
    const setNumber = existingSetCount + 1
    const setAngleHint =
      setNumber === 2
        ? 'Focus Angle (Set #2): Prioritize numerical reversals, application scenarios, graphs/coordinates, and board competency traps rather than basic recall.'
        : setNumber === 3
        ? 'Focus Angle (Set #3): Prioritize edge cases, multi-concept synthesis, HOTS ("what happens if..."), and common exam deductions.'
        : setNumber >= 4
        ? `Focus Angle (Set #${setNumber}): Synthesize fresh real-world contexts, unseen variations, and trickier board-exam angles.`
        : ''
    const priorExclusionBlock =
      priorItemsSet.size > 0
        ? `\nSTRICT NON-REPETITION MANDATE (Set #${setNumber}): Do NOT repeat, copy, or lightly rephrase ANY of these previously generated items from earlier sets for this chapter:\n- ${Array.from(priorItemsSet).join('\n- ')}\n`
        : ''

    // Helper: persist generated artifact in Supabase DB so dedicated routes (/flowchart/[id], /exam/[id], /flashcards/[id], /quick-practice-cards/[id]) load directly from DB
    const persistArtifactInDb = async (
      artifactId: string,
      artifactTitle: string,
      payload: any
    ) => {
      try {
        await supabase.from('user_tool_artifacts').upsert(
          {
            id: artifactId,
            user_id: user.id,
            tool_slug: tool,
            title: artifactTitle,
            subject,
            chapter_title: chapterTitle,
            class_level: classLevel,
            complexity: tool === 'chapter-flowcharts' ? complexity : null,
            detailing:
              tool === 'flashcards' || tool === 'quick-practice-cards' ? detailing : null,
            difficulty: tool === 'practice-paper' ? difficulty : null,
            card_count:
              tool === 'flashcards' || tool === 'quick-practice-cards'
                ? cardCount
                : tool === 'practice-paper'
                ? questionCount
                : null,
            payload,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'id' }
        )
        invalidateUserToolArtifactsCache(user.id)
      } catch (dbErr) {
        console.warn('[Tools API] Failed to persist artifact in user_tool_artifacts:', dbErr)
      }
    }

    // Practice Paper uses dedicated 3-stage CBSE PDF pipeline (DB bank first -> Files API & Cache -> Structured output)
    if (tool === 'practice-paper') {
      const pipelineResult = await runChapterPracticePaperPipeline({
        userId: user.id,
        classLevel,
        subject,
        chapterTitle,
        difficulty,
        questionCount,
        questionTypes,
        paperPattern,
        targetMarks,
        focusTopic,
        fallbackContextText: `${ccContext}${notesContext}${ragContext}`,
      })

      let charged = 0
      if (tokenCost > 0) {
        const charge = await chargeUserTokens({
          user,
          amount: tokenCost,
          idempotencyKey: `tool_gen:${user.id}:${tool}:${requestId}`,
          metadata: {
            reason: 'tool_generate',
            toolSlug: tool,
            subject,
            chapterTitle: chapterTitle.slice(0, 100),
          },
        })
        currentTokenBalance = charge.balance
        charged = charge.charged
        if (!charge.ok) {
          return NextResponse.json(
            {
              success: false,
              error: charge.insufficient
                ? 'Not enough tokens for this tool.'
                : 'Could not charge tokens. Please try again.',
              insufficientTokens: Boolean(charge.insufficient),
              code: charge.insufficient ? 'INSUFFICIENT_TOKENS' : 'TOKEN_CHARGE_FAILED',
              requiredTokens: tokenCost,
              tokenBalance: charge.balance,
            },
            { status: charge.insufficient ? 402 : 503 }
          )
        }
      }

      const paperMarksResolved = Number(pipelineResult.paperData?.total_marks) || targetMarks || 40
      const paperSetName = `Paper #${setNumber} · ${difficulty} · ${questionCount} Qs (${paperMarksResolved}m)${focusTopic ? ` · ${focusTopic.slice(0, 22)}` : ''}`
      pipelineResult.paperData.setName = paperSetName
      pipelineResult.paperData.setNumber = setNumber
      const paperTitle = `${subject}: ${chapterTitle} — ${paperSetName}`
      await persistArtifactInDb(pipelineResult.paperId, paperTitle, pipelineResult.paperData)
      void checkAndRecordTokenWaste(user.id).catch(() => {})

      return NextResponse.json({
        success: true,
        artifactId: pipelineResult.paperId,
        data: pipelineResult.paperData,
        pipelineStats: pipelineResult.pipelineStats,
        source: 'cbse-pdf-pipeline',
        tokensCharged: charged,
        tokenBalance: currentTokenBalance,
      })
    }

    let prompt = ''
    let activeSchema: any = undefined
    if (tool === 'chapter-flowcharts') {
      const complexitySpec =
        complexity === 'simple'
          ? 'SIMPLE OVERVIEW (6 to 8 high-level nodes): Capture only the core conceptual backbone, primary cause-effect backbone, and final exam outcome. Ideal for 60-second visual recall.'
          : complexity === 'detailed'
          ? 'DEEP EXHAUSTIVE ARCHITECTURE (14 to 22 nodes): Capture EVERY module, theorem, condition, sub-branch, derivation transition, boundary exception, and exam trap in rich technical detail.'
          : 'BALANCED BOARD ARCHITECTURE (9 to 13 nodes): Cover every major module, key formulas/laws, worked relationships, and core problem-solving path without overcrowding.'
      activeSchema = FLOWCHART_SCHEMA
      prompt = `ROLE: Master Academic Diagram Architect and Senior CBSE Curriculum Designer.
TASK: Synthesize a complete, pedagogy-first Mermaid v11 concept architecture and structured node outline for ${classLevel} Subject "${subject}", Chapter "${chapterTitle}".
SELECTED COMPLEXITY: ${complexity.toUpperCase()} — ${complexitySpec}

CHOOSE THE SINGLE BEST MERMAID v11 DIAGRAM TYPE FOR THIS CHAPTER ("diagramKind" MUST match the header on line 1 of "chalkboardSyntax" — DO NOT default everything to flowchart TD!):
- "mindmap": Classifications, kingdoms, formula trees, whole-chapter taxonomy maps.
- "stateDiagram-v2": Cycles, reversible equilibria, cell cycle, phase changes, market equilibrium transitions.
- "sequenceDiagram": Enzyme/synapse signaling, electrochemical electron transfer, multiplier/money creation interactions over time.
- "timeline": Chronological phases, atomic models, 1947-1991 economic policy evolution.
- "erDiagram" / "classDiagram": Concept property hierarchies, biomolecules, IUPAC families, theorem-property links.
- "sankey-beta": Energy flow, circular flow of income, budget allocations, loss breakdown.
- "quadrantChart": 2x2 strategic comparisons (market forms, strong vs weak, solubility vs strength).
- "pie" / "xychart-beta" / "block-beta": Composition shares, discrete trends, anatomical/apparatus stacks.
- "flowchart" ("flowchart TD" / "flowchart LR"): Multi-path decision logic or derivation steps (quote ALL labels like A["Label (x, y)"] -->|"Rule"| B["Result"], never unquoted parentheses inside [...]).

CONSTRAINTS:
1. Ground strictly in the cached NCERT chapter PDF (if attached), syllabus modules, formulas, definitions, and student notes below.
2. Output authentic Unicode mathematics/chemistry ONLY (², ³, √, ×, ÷, π, Δ, θ, →, ⇌, ≤, ≥, ≠, ±, °, H₂O). NEVER use raw markdown asterisks (*, **), carets (^), or LaTeX dollar delimiters ($). Zero emojis.
3. Also populate "nodes" (with topological row/col/role) & "edges", "keyFormulas" (all critical laws/formulas), and "examTraps" (top 3-5 board traps) so the AI tutor can teach branch-by-branch live.${setAngleHint ? `\n4. ${setAngleHint}` : ''}${priorExclusionBlock}

${ccContext}${notesContext}${ragContext}`
    } else if (tool === 'flashcards') {
      const detailingSpec =
        detailing === 'crisp'
          ? 'CRISP: Ultra-tight 1-line recall prompts on front; punchy 1–2 sentence core formula, keyword, or fact on back for speed.'
          : detailing === 'deep'
          ? 'DEEP: Rich conceptual "why/when/exception" prompts on front; complete derivation logic, edge conditions, SI units, and counter-example contrast on back.'
          : 'STANDARD: Balanced CBSE board-exam recall — definitions, theorem conditions, visual intuition, and trap checks.'
      activeSchema = FLASHCARDS_SCHEMA
      prompt = `ROLE: Cognitive Science & CBSE Board Memory Coach.
TASK: Read the full Crash Course chapter module JSON below, synthesize it with your own pedagogical reasoning, and generate EXACTLY ${cardCount} original active-recall flashcards for ${classLevel} Subject "${subject}", Chapter "${chapterTitle}".
DETAILING LEVEL: ${detailing.toUpperCase()} — ${detailingSpec}

CONSTRAINTS:
1. Do NOT copy textbook definitions or Crash Course bullets verbatim — transform them into thought-provoking recall questions, "what happens if..." probes, formula-condition checks, graph/diagram intuition prompts, and common trap comparisons spread across ALL modules of the chapter.
2. Output clean Unicode math (², ³, √, ×, ÷, π, Δ, θ, →, ≤, ≥, ≠, ±, °) with zero raw *, ^, or LaTeX $ delimiters. Zero emojis.
3. Return EXACTLY ${cardCount} cards in the "cards" array.${variationSeed || setNumber > 1 ? `\n4. Fresh Deck Pass (Set #${setNumber}${variationSeed ? ` · ${variationSeed}` : ''}): ${setAngleHint || 'Use completely fresh numbers, examples, and angles.'}` : ''}${priorExclusionBlock}

${rawCrashCourseJsonContext || ccContext}${focusContext}${notesContext}${ragContext}`
    } else if (tool === 'quick-practice-cards') {
      const qDetailingSpec =
        detailing === 'rapid' || detailing === 'crisp'
          ? 'RAPID: 1-mark & 2-mark sharp conceptual traps, quick mental calculations, and one-step formula flips.'
          : detailing === 'deep'
          ? 'DEEP: Multi-step numericals, "find the flaw", assertion-reason logic, and 3-mark mini-derivations with complete step marking.'
          : 'STANDARD: Balanced mix of fast numericals, formula reversals, and CBSE board competency checks.'
      activeSchema = QUICK_PRACTICE_CARDS_SCHEMA
      prompt = `ROLE: Senior CBSE Board Examiner & Rapid Drill Coach.
TASK: Use the Crash Course chapter modules below and generate EXACTLY ${cardCount} Quick Last-Minute Question & Answer Practice Cards for ${classLevel} Subject "${subject}", Chapter "${chapterTitle}".
DETAILING LEVEL: ${detailing.toUpperCase()} — ${qDetailingSpec}

CONSTRAINTS:
1. Each card MUST pose an authentic, self-contained exam question on "question" (with clear numbers, units, or assertion) and provide the exact worked answer on "answer" plus granular "markingKey" steps (e.g. ["Formula: v = u + at (0.5m)", "Substitution & unit: 24 m/s (1m)"]).
2. On at least HALF (~50%) of cards (conceptual checks, assertion/value picks, 1-mark items), populate "options" with 4 distinct multiple-choice strings and ensure "answer" matches one of those 4 options cleanly; set "options": [] for open numerical calculation cards.
3. Cover all modules and common exam traps evenly across the ${cardCount} cards.
4. Use pure Unicode math (², ³, √, ×, ÷, π, Δ, θ, →, ≤, ≥, ≠, ±, °) — zero raw *, ^, or LaTeX $. Zero emojis.
5. Set appropriate "marks" (1, 2, or 3) and "timeLimitSec" (30 to 90).${variationSeed || setNumber > 1 ? `\n6. Fresh Drill Set (Set #${setNumber}${variationSeed ? ` · ${variationSeed}` : ''}): ${setAngleHint || 'Use fresh numbers, equations, and conceptual angles.'}` : ''}${priorExclusionBlock}

${rawCrashCourseJsonContext || ccContext}${focusContext}${notesContext}`
    } else {
      const artifactId = createToolArtifactId(tool)
      return NextResponse.json({
        success: true,
        artifactId,
        data: fallback,
        source: 'crash-course-preset',
        tokensCharged: 0,
        tokenBalance: currentTokenBalance,
      })
    }

    const resolvedOrderIndex =
      typeof dbCurriculumMeta?.order_index === 'number'
        ? dbCurriculumMeta.order_index
        : ccDoc?.chapter_number ?? null
    const resolvedPdfFilename =
      dbCurriculumMeta?.notes_source_filename || ccDoc?.ncert_pdf_filename || null

    try {
      const { text, cacheHit: pdfCacheHit, cachedTokens } = await generateWithCachedChapterPdf({
        ai,
        chapterRef: {
          classLevel,
          subject,
          chapterTitle,
          chapterOrderIndex: resolvedOrderIndex,
          notesSourceFilename: resolvedPdfFilename,
        },
        prompt,
        preferredFallbackModels: TOOL_MODEL_CASCADE,
        config: {
          responseMimeType: 'application/json',
          ...(activeSchema ? { responseSchema: activeSchema } : {}),
          maxOutputTokens: 8192,
          temperature:
            tool === 'flashcards' || tool === 'quick-practice-cards'
              ? variationSeed || setNumber > 1
                ? 0.72
                : 0.5
              : variationSeed || setNumber > 1
              ? 0.55
              : 0.35,
        },
        timeoutMs: 32_000,
        label: `Tool:${tool}`,
      })
      const parsed = resilientJsonParse<any>(text, `Tool:${tool}`)
      if (
        (tool === 'flashcards' || tool === 'quick-practice-cards') &&
        (!Array.isArray(parsed?.cards) || parsed.cards.length === 0)
      ) {
        throw new Error(`Gemini returned empty cards array for ${tool}`)
      }
      if (
        tool === 'chapter-flowcharts' &&
        (!Array.isArray(parsed?.nodes) || parsed.nodes.length === 0)
      ) {
        throw new Error('Gemini returned empty flowchart nodes array')
      }
      const merged = { ...fallback, ...parsed, complexity, detailing, setNumber }
      const setLabel =
        tool === 'chapter-flowcharts'
          ? `Map #${setNumber} · ${complexity}${parsed?.diagramKind && parsed.diagramKind !== 'flowchart' ? ` · ${parsed.diagramKind}` : ''}${Array.isArray(merged.nodes) ? ` (${merged.nodes.length} nodes)` : ''}`
          : `Set #${setNumber} · ${detailing} (${Array.isArray(merged.cards) ? merged.cards.length : cardCount} ${tool === 'quick-practice-cards' ? 'Qs' : 'cards'})${focusTopic ? ` · ${focusTopic.slice(0, 22)}` : ''}`
      merged.setName = setLabel

      let charged = 0
      if (user && tokenCost > 0) {
        const charge = await chargeUserTokens({
          user,
          amount: tokenCost,
          idempotencyKey: `tool_gen:${user.id}:${tool}:${requestId}`,
          metadata: {
            reason: 'tool_generate',
            toolSlug: tool,
            subject,
            chapterTitle: chapterTitle.slice(0, 100),
          },
        })
        currentTokenBalance = charge.balance
        charged = charge.charged
        if (!charge.ok) {
          return NextResponse.json(
            {
              success: false,
              error: charge.insufficient ? 'Not enough tokens for this tool.' : 'Could not charge tokens. Please try again.',
              insufficientTokens: Boolean(charge.insufficient),
              code: charge.insufficient ? 'INSUFFICIENT_TOKENS' : 'TOKEN_CHARGE_FAILED',
              requiredTokens: tokenCost,
              tokenBalance: charge.balance,
            },
            { status: charge.insufficient ? 402 : 503 }
          )
        }
      }

      const artifactId = createToolArtifactId(tool)
      const artifactTitle = `${subject}: ${chapterTitle} — ${setLabel}`
      await persistArtifactInDb(artifactId, artifactTitle, merged)
      void checkAndRecordTokenWaste(user.id).catch(() => {})

      return NextResponse.json({
        success: true,
        artifactId,
        data: merged,
        source: 'gemini',
        pdfContextCached: pdfCacheHit,
        cachedTokens,
        tokensCharged: charged,
        tokenBalance: currentTokenBalance,
      })
    } catch (genErr) {
      console.warn(`[Tools API] Falling back to deterministic chapter data for ${tool}:`, genErr)
      const artifactId = createToolArtifactId(tool)
      const artifactTitle = `${subject}: ${chapterTitle}`
      await persistArtifactInDb(artifactId, artifactTitle, fallback)
      return NextResponse.json({
        success: true,
        artifactId,
        data: fallback,
        source: 'crash-course-fallback',
        tokensCharged: 0,
        tokenBalance: currentTokenBalance,
      })
    }
  } catch (err: any) {
    console.error('[Tools API] Error:', err)
    return NextResponse.json(
      { error: err?.message || 'Failed to generate tool content' },
      { status: 500 }
    )
  }
}

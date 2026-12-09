import { NextResponse } from 'next/server'
import crypto from 'crypto'
import { GoogleGenAI } from '@google/genai'
import { createClient } from '@/utils/supabase/server'
import { checkRateLimit } from '@/lib/rateLimit'
import { resilientGenerateContent, resilientJsonParse } from '@/lib/geminiResilientGenerate'
import { hybridRetrieveTextbookChunks } from '@/lib/rag/textbookRag'
import { CrashCourseChapterJson, findMatchingCrashCourseJson } from '@/lib/crashCourseData'
import { getToolGenerationCost } from '@/lib/tokens/tokenPricing'
import { chargeUserTokens, ensureAndGetUserWallet } from '@/lib/tokens/serverTokenWallet'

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

  if (tool === 'question-generator') {
    const worked = ccDoc?.modules?.flatMap((m) => m.worked_examples || []) || []
    if (worked.length > 0) {
      return {
        chapterTitle: cleanTitle,
        subject,
        questions: worked.slice(0, 6).map((w, idx) => ({
          id: `qg-${idx + 1}`,
          marks: idx < 2 ? 2 : idx < 4 ? 3 : 5,
          type: idx % 2 === 0 ? 'Numerical / Problem' : 'Competency-Based',
          question: w.problem,
          given: w.given || 'Refer to problem statement',
          formula: w.formula || 'Standard textbook theorem / relation',
          steps: [w.substitution, w.calculation].filter(Boolean) as string[],
          finalAnswer: w.finalAnswer || 'Verified as per textbook solution',
        })),
      }
    }
    return {
      chapterTitle: cleanTitle,
      subject,
      questions: [
        {
          id: 'qg-1',
          marks: 2,
          type: 'Short Answer',
          question: `Explain the core principle of ${tags[0]} in ${cleanTitle} with a concrete example.`,
          given: `Topic: ${tags[0]}`,
          formula: 'Core chapter relation',
          steps: ['State the principle clearly in two crisp sentences.', 'Illustrate with a numerical or physical example.'],
          finalAnswer: 'Complete 2-mark board response with labelled example.',
        },
        {
          id: 'qg-2',
          marks: 3,
          type: 'Board Numerical / Proof',
          question: `Apply ${tags[1] || tags[0]} from ${cleanTitle} to solve a multi-step board problem and justify each transition.`,
          given: 'Standard board parameters in SI / Cartesian units',
          formula: 'Governing chapter theorem / equation',
          steps: ['Write Given quantities with symbols.', 'State Formula / Theorem explicitly.', 'Substitute and simplify step-by-step.'],
          finalAnswer: 'Boxed final value with standard units.',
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
    const tool = String(body.tool || '').trim()
    const subject = String(body.subject || 'Mathematics').trim()
    const chapterTitle = String(body.chapterTitle || 'Core Chapter').trim()
    const classLevel = String(body.classLevel || 'Class 9').trim()
    const studentNotes = String(body.studentNotes || '').trim()
    const focusTopic = String(body.focusTopic || '').trim()
    const cardCount = Math.min(16, Math.max(6, Number(body.cardCount) || 10))
    const variationSeed = String(body.variationSeed || '').trim()
    const rawModules: Array<{ title?: string; summary?: string }> = Array.isArray(body.modules)
      ? body.modules.slice(0, 14)
      : []
    const questionCount = Math.min(12, Math.max(3, Number(body.questionCount) || 6))
    const questionType = String(body.questionType || 'Mixed Board Pattern').trim()

    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const rateKey = `tool-gen:${user.id}`
    const rl = checkRateLimit({ key: rateKey, maxRequests: 15, windowMs: 60_000 })
    if (!rl.success) {
      return NextResponse.json(
        { error: 'Please wait a moment before generating another study artifact.' },
        { status: 429 }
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
      const subjNorm = subject.toLowerCase().includes('math')
        ? 'Mathematics'
        : subject.toLowerCase().includes('sci')
        ? 'Science'
        : subject
      const { data: currList } = await supabase
        .from('curriculums')
        .select('id, title, category, class_level, board, order_index, notes_summary, course_mode')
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

    let prompt = ''
    if (tool === 'chapter-flowcharts') {
      prompt = `Generate a whole-chapter CBSE (${classLevel}) concept architecture using Mermaid.js syntax for Subject "${subject}", Chapter "${chapterTitle}".
${ccContext}${notesContext}
Return ONLY valid JSON with exact shape:
{
  "chapterTitle": "${chapterTitle}",
  "subject": "${subject}",
  "summary": "2-sentence synthesis of how the chapter flows",
  "chalkboardSyntax": "Valid Mermaid.js diagram string (flowchart TD, mindmap, timeline, stateDiagram-v2, or erDiagram with quoted labels e.g. n1[\\"Concept Title\\"] -->|\\"...\\"| n2[\\"...\\"])",
  "nodes": [
    { "id": "n1", "label": "concise node title (max 8 words)", "detail": "formula or key rule in Unicode math (no raw * or ^)", "role": "focal|standard|outcome", "row": 0, "col": 1 }
  ],
  "edges": [
    { "from": "n1", "to": "n2", "label": "relation" }
  ]
}
Include 6 to 10 nodes covering every major section/cycle/relationship of the chapter, zero emojis, authentic Unicode math (², ³, √, ×, ÷, π, Δ, →).`
    } else if (tool === 'question-generator') {
      prompt = `Generate ${questionCount} authentic CBSE (${classLevel}) questions (${questionType}) for Subject "${subject}", Chapter "${chapterTitle}".
${ccContext}${notesContext}
Return ONLY valid JSON:
{
  "chapterTitle": "${chapterTitle}",
  "subject": "${subject}",
  "questions": [
    {
      "id": "qg-1",
      "marks": 3,
      "type": "Numerical / Proof / Competency",
      "question": "clear board-pattern problem in Unicode math",
      "given": "all given quantities with units",
      "formula": "exact theorem or formula name & Unicode expression",
      "steps": ["step 1", "step 2", "step 3"],
      "finalAnswer": "boxed final answer with units"
    }
  ]
}`
    } else if (tool === 'practice-paper') {
      prompt = `Execute the 5-Stage CBSE (${classLevel}) Practice Paper Design Pipeline for Subject "${subject}", Chapter "${chapterTitle}" (40 Marks, 90 Minutes):
Stage 1 (Chapter Scope) -> Stage 2 (Categorize Topics) -> Stage 3 (Analyze Sample Papers) -> Stage 4 (Find Pattern Blueprint) -> Stage 5 (Design Full Paper with Marking Scheme).
${ccContext}${ragContext}
Return ONLY valid JSON:
{
  "chapterTitle": "${chapterTitle}",
  "subject": "${subject}",
  "totalMarks": 40,
  "durationMinutes": 90,
  "stages": {
    "categorizedTopics": {
      "coreConcepts": ["string"],
      "theoremsAndLaws": ["string"],
      "numericalModels": ["string"]
    },
    "samplePaperAnalysis": {
      "competencySharePercent": 50,
      "boardWeightageMarks": 8,
      "keyInsights": ["string", "string"]
    },
    "patternBlueprint": [
      { "section": "Section A", "itemType": "MCQs & Assertion-Reason", "count": 6, "marksEach": 1, "totalMarks": 6 }
    ]
  },
  "sections": [
    {
      "name": "Section A — Objective & Assertion-Reason (1 Mark Each)",
      "questions": [
        { "qNo": 1, "marks": 1, "prompt": "question text", "markingScheme": "step-by-step marking key" }
      ]
    }
  ]
}
Include Sections A, B, C, D, E totaling 40 marks, zero emojis, pure Unicode math.`
    } else if (tool === 'flashcards') {
      prompt = `Generate ${cardCount} fresh, custom (non-fixed, varied across modules) active-recall flashcards for ${classLevel} Subject "${subject}", Chapter "${chapterTitle}".
Do NOT repeat static textbook glossaries verbatim—craft crisp board-exam recall prompts covering definitions/theorems, formulas/conditions, graph/diagram visual intuition, and common student traps distributed across the chapter modules below.${variationSeed ? `\nGeneration pass: ${variationSeed} — vary card angles and numerical scenarios.` : ''}
${ccContext}${modulesContext && !ccContext.includes('CHAPTER MODULES') ? modulesContext : ''}${focusContext}${notesContext}${ragContext}
Return ONLY valid JSON:
{
  "chapterTitle": "${chapterTitle}",
  "subject": "${subject}",
  "cards": [
    { "front": "concise active-recall question or scenario (include module focus)", "back": "precise formula, theorem, reasoning, or answer in clean Unicode math", "tag": "Module / Subtopic tag" }
  ]
}`
    } else if (tool === 'quick-practice-cards') {
      prompt = `Generate 6 rapid 45-second last-minute sprint practice cards for CBSE (${classLevel}) Subject "${subject}", Chapter "${chapterTitle}".
${ccContext}
Return ONLY valid JSON:
{
  "chapterTitle": "${chapterTitle}",
  "subject": "${subject}",
  "cards": [
    {
      "id": "qpc-1",
      "question": "rapid numerical or conceptual trap question",
      "answer": "concise final answer",
      "timeLimitSec": 45,
      "markingKey": ["0.5m step", "0.5m final answer"]
    }
  ]
}`
    } else if (tool === 'last-minute-revision') {
      prompt = `Create a Rapid Last-Minute Revision Sheet (Option 3 — decoupled from detailed teaching modules) for CBSE (${classLevel}) Subject "${subject}", Chapter "${chapterTitle}", synthesized directly from student notes, NCERT book RAG excerpts, and board exam essentials:
${ccContext}${notesContext}${ragContext}
Return ONLY valid JSON:
{
  "chapterTitle": "${chapterTitle}",
  "subject": "${subject}",
  "highYieldTags": ["tag1", "tag2", "tag3", "tag4"],
  "summary60s": ["crisp bullet 1", "crisp bullet 2", "crisp bullet 3", "crisp bullet 4", "crisp bullet 5"],
  "formulasAndRules": [
    { "title": "Formula / Theorem Name", "expression": "Unicode formula and meaning of symbols" }
  ],
  "commonTraps": ["exam mistake to avoid 1", "exam mistake to avoid 2", "exam mistake to avoid 3"]
}`
    } else if (tool === 'mock-test') {
      prompt = `Generate an authentic CBSE (${classLevel}) 3-Hour 80-Mark Mock Examination covering Mathematics & Science ONLY (NEVER include Social Studies / SST / History / Civics / Geography / Economics). Scope: "${chapterTitle}".
Return ONLY valid JSON with exact shape:
{
  "examTitle": "CBSE ${classLevel} Crash Course 3-Hour Mock Examination",
  "durationMinutes": 180,
  "maxMarks": 80,
  "scope": "${chapterTitle}",
  "sections": [
    {
      "sectionId": "A",
      "title": "Section A — MCQs & Assertion-Reason (1 Mark Each)",
      "questions": [
        { "id": "m-a1", "marks": 1, "kind": "mcq", "question": "...", "options": ["A", "B", "C", "D"], "correctIndex": 0, "markingScheme": "step mark breakdown" }
      ]
    },
    {
      "sectionId": "B",
      "title": "Section B — Very Short Answer Questions (2 Marks Each)",
      "questions": [
        { "id": "m-b1", "marks": 2, "kind": "subjective", "question": "...", "markingScheme": "0.5m given + formula, 1.5m steps & boxed unit" }
      ]
    },
    {
      "sectionId": "C",
      "title": "Section C — Short Answer Questions (3 Marks Each)",
      "questions": [
        { "id": "m-c1", "marks": 3, "kind": "subjective", "question": "...", "markingScheme": "3m step breakdown" }
      ]
    },
    {
      "sectionId": "D",
      "title": "Section D — Long Answer & Competency Proofs (5 Marks Each)",
      "questions": [
        { "id": "m-d1", "marks": 5, "kind": "subjective", "question": "...", "markingScheme": "5m full board scheme" }
      ]
    }
  ]
}
Include 6 MCQs (including 1 Assertion-Reason) in Section A, 3 questions in Section B, 3 questions in Section C, and 2 questions in Section D. Use pure Unicode math (², ³, √, ×, ÷, π, Δ, →) with zero raw * or ^.`
    } else {
      return NextResponse.json({
        success: true,
        data: fallback,
        source: 'crash-course-preset',
        tokensCharged: 0,
        tokenBalance: currentTokenBalance,
      })
    }

    try {
      const { text } = await resilientGenerateContent(ai, {
        contents: prompt,
        ...(tool === 'flashcards'
          ? {
              preferredModels: [
                'gemini-3.5-flash',
                'gemini-3.8-flash',
                'gemini-3-flash-preview',
                'gemini-2.5-flash',
                'gemini-3.5-flash-lite',
                'gemini-2.5-flash-lite',
              ],
            }
          : {}),
        config: {
          responseMimeType: 'application/json',
          maxOutputTokens: 6144,
          temperature: tool === 'flashcards' ? 0.55 : 0.35,
        },
        timeoutMs: 25_000,
        maxRounds: 1,
        label: `Tool:${tool}`,
      })
      const parsed = resilientJsonParse<any>(text, `Tool:${tool}`)
      if (tool === 'flashcards' && (!Array.isArray(parsed?.cards) || parsed.cards.length === 0)) {
        throw new Error('Gemini returned empty flashcards array')
      }
      const merged =
        tool === 'last-minute-revision'
          ? {
              ...fallback,
              ...parsed,
              fromYourNotes: studentNotes ? studentNotes.slice(0, 700) : '',
              textbookReferences: ragExcerpts.slice(0, 4),
            }
          : { ...fallback, ...parsed }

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

      return NextResponse.json({
        success: true,
        data: merged,
        source: 'gemini',
        tokensCharged: charged,
        tokenBalance: currentTokenBalance,
      })
    } catch (genErr) {
      console.warn(`[Tools API] Falling back to deterministic chapter data for ${tool}:`, genErr)
      return NextResponse.json({
        success: true,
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

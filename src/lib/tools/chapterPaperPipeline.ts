import crypto from 'node:crypto'
import { createPartFromUri, GoogleGenAI, Type } from '@google/genai'
import { createAdminClient } from '@/utils/supabase/admin'
import { resilientJsonParse } from '@/lib/geminiResilientGenerate'
import { findChapterPdfCandidate } from '@/lib/localPdfFinder'
import {
  CONTEXT_CACHE_MODEL,
  generateWithCachedChapterPdf,
  getOrCreateChapterPdfContext,
  type ChapterPdfContextResult,
} from '@/lib/gemini/ncertPdfCache'
import { getOrCreateSamplePaperPdfContexts } from '@/lib/exam/samplePaperAndPracticeLoader'

export const PRACTICE_PAPER_MODEL_CASCADE = [
  CONTEXT_CACHE_MODEL,
  'gemini-3.8-flash',
  'gemini-3.6-flash',
]

const CBSE_PDF_SYSTEM_INSTRUCTION = `Senior CBSE Board Exam paper setter. Return ONLY valid compact JSON matching schema.
RULES:
1. Ground every question in the attached NCERT/CBSE chapter PDF (exercises, examples, activities, concepts). Cite short ref like "p.14 Ex 1.2".
2. Use crisp Unicode math ONLY (x², √, θ, Δ, π, →, ×, ÷, ≤, ≥, ≠, ±, °). No *, **, ^, or $ delimiters. Zero filler prose.
3. For MCQ / Assertion-Reason: supply exactly 4 concise "options" and set "correct_answer" to the matching option text. For subjective types, set "options": [].
4. Keep "explanation" concise & topper-complete (Given -> Formula -> Key Steps -> Final Answer with unit). Keep marking_scheme short (max 3 brief steps).`

const QUESTION_BATCH_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    questions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          question_type: {
            type: Type.STRING,
            enum: ['MCQ', 'Assertion-Reason', 'VSA', 'SA', 'LA', 'Case-Based'],
          },
          marks: { type: Type.INTEGER },
          topic: { type: Type.STRING },
          difficulty: {
            type: Type.STRING,
            enum: ['Easy', 'Medium', 'Hard'],
          },
          question_text: { type: Type.STRING },
          options: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          correct_answer: { type: Type.STRING },
          explanation: { type: Type.STRING },
          marking_scheme: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                step: { type: Type.STRING },
                marks: { type: Type.NUMBER },
              },
              required: ['step', 'marks'],
            },
          },
          page_reference: { type: Type.STRING },
        },
        required: [
          'question_type',
          'marks',
          'topic',
          'difficulty',
          'question_text',
          'options',
          'correct_answer',
          'explanation',
          'marking_scheme',
          'page_reference',
        ],
      },
    },
  },
  required: ['questions'],
}

export interface GeneratedBankQuestion {
  id?: string
  question_type: 'MCQ' | 'Assertion-Reason' | 'VSA' | 'SA' | 'LA' | 'Case-Based'
  marks: number
  topic: string
  difficulty: string
  question_text: string
  options?: string[]
  correct_answer: string
  explanation?: string
  step_by_step_solution?: string
  marking_scheme: { step: string; marks: number }[]
  page_reference: string
}

export interface PracticePaperPipelineInput {
  userId: string
  classLevel: string
  subject: string
  chapterTitle: string
  difficulty?: string
  questionCount?: number
  questionTypes?: string[]
  paperPattern?: string
  targetMarks?: number
  focusTopic?: string
  fallbackContextText?: string
}

export interface PracticePaperPipelineOutput {
  paperId: string
  paperData: any
  pipelineStats: {
    chapterKey: string
    pdfSource: string
    cacheHit: boolean
    servedFromBankCount: number
    newlyGeneratedCount: number
    pageReferencesIncluded: boolean
  }
}

function hashQuestion(chapterKey: string, qText: string): string {
  const norm = `${chapterKey}::${qText.toLowerCase().replace(/\s+/g, ' ').trim()}`
  return crypto.createHash('sha256').update(norm).digest('hex').slice(0, 32)
}

/**
 * Stage 2: Structured Output generation strictly grounded in the cached CBSE/NCERT PDF.
 * Caps each request to <= 8 questions with concise topper fields so output never truncates.
 */
async function generateChapterQuestionsBatch(params: {
  ai: GoogleGenAI
  classLevel: string
  subject: string
  chapterTitle: string
  difficulty: string
  questionTypes: string[]
  batchSize: number
  paperPattern?: string
  targetMarks?: number
  focusTopic?: string
  batchSeedLabel?: string
  pdfContext: ChapterPdfContextResult | null
  samplePdfParts?: any[]
  fallbackContextText?: string
}): Promise<GeneratedBankQuestion[]> {
  const {
    ai,
    classLevel,
    subject,
    chapterTitle,
    difficulty,
    questionTypes,
    batchSize,
    paperPattern,
    targetMarks,
    focusTopic,
    batchSeedLabel,
    pdfContext,
    samplePdfParts,
    fallbackContextText,
  } = params

  const patternDirective =
    paperPattern === 'objective'
      ? 'Use ONLY 1-mark MCQs, 1-mark Assertion-Reason, and 4-mark Case-Based items.'
      : paperPattern === 'subjective'
      ? 'Use ONLY 2-mark VSA, 3-mark SA, and 5-mark LA derivations/numericals.'
      : paperPattern === 'case_study'
      ? 'Focus heavily on 4-mark Case-Based competency passages, 3-mark SA, and conceptual MCQs.'
      : 'Use balanced CBSE mix (~35% MCQ 1m, ~15% Assertion-Reason 1m, ~20% VSA 2m, ~15% SA 3m, ~10% LA 5m, ~5-10% Case-Based 4m).'

  const sampleDirective =
    samplePdfParts && samplePdfParts.length > 0
      ? `STYLE MATCH: Mirror the attached Official Sample Paper PDF's Moderate-to-Hard question framing (multi-step reasoning, Assertion-Reason traps, observation tables, case studies).`
      : `Match CBSE 2026-27 Moderate-to-Hard competency board framing.`

  const prompt = [
    `Generate EXACTLY ${batchSize} CBSE ${classLevel} ${subject} questions for "${chapterTitle}"${batchSeedLabel ? ` (${batchSeedLabel})` : ''}.`,
    `Difficulty: ${difficulty} | Types: ${questionTypes.join(', ')}${targetMarks ? ` | Scaled toward ~${targetMarks} total paper marks` : ''}`,
    `Mix: ${patternDirective}`,
    sampleDirective,
    focusTopic ? `STUDENT CUSTOM FOCUS: ${focusTopic}` : '',
    `TOKEN EFFICIENCY: Keep question_text sharp, options=["A","B","C","D"] ONLY for MCQ/Assertion-Reason ([] for VSA/SA/LA/Case-Based), and concise topper steps in explanation.`,
    pdfContext?.fileUri
      ? `Ground strictly in the attached NCERT/CBSE PDF chapter; cite page_reference cleanly (e.g. "p. 14, Ex 1.2 Q3").`
      : `Ground strictly in these chapter syllabus notes:\n${(fallbackContextText || '').slice(0, 4500)}`,
  ]
    .filter(Boolean)
    .join('\n')

  const normalizeRawQuestions = (list: any[]): GeneratedBankQuestion[] =>
    list.map((q) => {
      const expl = String(q.explanation || q.step_by_step_solution || '').trim()
      return {
        ...q,
        explanation: expl,
        step_by_step_solution: expl,
      }
    })

  const response = await generateWithCachedChapterPdf({
    ai,
    chapterRef: { classLevel, subject, chapterTitle },
    preResolvedCtx: pdfContext,
    extraPdfParts: samplePdfParts,
    prompt,
    taskSystemInstruction: CBSE_PDF_SYSTEM_INSTRUCTION,
    preferredFallbackModels: PRACTICE_PAPER_MODEL_CASCADE,
    timeoutMs: 36000,
    label: 'practice-paper-stage2',
    config: {
      responseMimeType: 'application/json',
      responseSchema: QUESTION_BATCH_RESPONSE_SCHEMA,
      temperature: 0.35,
      maxOutputTokens: 16384,
    },
  })

  const parsed = resilientJsonParse<any>(response?.text || '', 'practice-paper-stage2')
  return Array.isArray(parsed?.questions) ? normalizeRawQuestions(parsed.questions) : []
}

function assembleUntimedExamPaper(params: {
  paperId: string
  classLevel: string
  subject: string
  chapterTitle: string
  difficulty: string
  selectedQuestions: GeneratedBankQuestion[]
}) {
  const { paperId, classLevel, subject, chapterTitle, difficulty, selectedQuestions } = params

  const bucketA = selectedQuestions.filter(
    (q) => q.question_type === 'MCQ' || q.question_type === 'Assertion-Reason'
  )
  const bucketB = selectedQuestions.filter((q) => q.question_type === 'VSA')
  const bucketC = selectedQuestions.filter((q) => q.question_type === 'SA')
  const bucketD = selectedQuestions.filter((q) => q.question_type === 'LA')
  const bucketE = selectedQuestions.filter((q) => q.question_type === 'Case-Based')

  const mapQ = (q: GeneratedBankQuestion, idx: number, qNum: number) => {
    const sol = q.explanation || q.step_by_step_solution || ''
    return {
      id: q.id || `${paperId}-q-${qNum}`,
      q_no: qNum,
      type: q.question_type,
      marks: q.marks || 1,
      difficulty: q.difficulty || difficulty,
      topic: q.topic || chapterTitle,
      question: q.question_text,
      question_text: q.question_text,
      options:
        Array.isArray(q.options) && q.options.length > 0
          ? q.options
          : q.question_type === 'MCQ' || q.question_type === 'Assertion-Reason'
          ? ['Option A', 'Option B', 'Option C', 'Option D']
          : undefined,
      answer: q.correct_answer,
      correct_answer: q.correct_answer,
      solution: sol,
      explanation: sol,
      marking_scheme: q.marking_scheme || [{ step: sol, marks: q.marks || 1 }],
      page_reference: q.page_reference || 'NCERT reference',
    }
  }

  let counter = 1
  const sections: any[] = []
  const addSection = (id: string, title: string, instructions: string, items: GeneratedBankQuestion[]) => {
    if (items.length === 0) return
    const totalMarks = items.reduce((s, q) => s + (q.marks || 1), 0)
    const mapped = items.map((q, i) => mapQ(q, i, counter++))
    sections.push({
      id,
      title,
      instructions,
      total_marks: totalMarks,
      questions: mapped,
    })
  }

  addSection(
    'A',
    'Section A · Objective & Assertion-Reason (1 mark each)',
    'Choose the single best option. No time limit.',
    bucketA
  )
  addSection(
    'B',
    'Section B · Very Short Answer (2 marks each)',
    'Write concise steps, formulas, and units.',
    bucketB
  )
  addSection(
    'C',
    'Section C · Short Answer (3 marks each)',
    'Show full working and cite theorems where applicable.',
    bucketC
  )
  addSection(
    'D',
    'Section D · Long Answer (5 marks each)',
    'Write complete board-topper derivations or multi-part proofs.',
    bucketD
  )
  addSection(
    'E',
    'Section E · Case-Based & Source Questions (4 marks each)',
    'Answer each part based on the scenario and NCERT principles.',
    bucketE
  )

  const totalMarks = sections.reduce((sum, s) => sum + (s.total_marks || 0), 0)

  return {
    paperId,
    title: `${chapterTitle} · Chapter Practice Paper`,
    subject,
    classLevel,
    difficulty,
    mode: 'practice',
    time_limit_minutes: null,
    total_marks: totalMarks,
    question_count: counter - 1,
    general_instructions: [
      `Untimed CBSE ${classLevel} ${subject} practice paper strictly grounded in NCERT ${chapterTitle}.`,
      'Solve at your own pace — your answers and progress auto-save.',
      'Submit anytime to unlock step-by-step solutions, marking schemes, and NCERT page references.',
    ],
    sections,
  }
}

export async function runChapterPracticePaperPipeline(
  input: PracticePaperPipelineInput
): Promise<PracticePaperPipelineOutput> {
  const apiKey = process.env.GEMINI_API_KEY
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured')
  }

  const difficulty = input.difficulty || 'Board Exam Mix'
  const requestedCount = Math.min(30, Math.max(6, input.questionCount || 12))
  const questionTypes =
    input.questionTypes && input.questionTypes.length > 0
      ? input.questionTypes
      : ['MCQ', 'Assertion-Reason', 'VSA', 'SA', 'LA', 'Case-Based']
  const hasCustomFocus = Boolean(input.focusTopic?.trim())
  const hasCustomPattern = Boolean(input.paperPattern && input.paperPattern !== 'balanced')

  const candidate = findChapterPdfCandidate({
    classLevel: input.classLevel,
    subject: input.subject,
    chapterTitle: input.chapterTitle,
  })

  const admin = createAdminClient()

  // Stage 3 Check First: pull unseen questions from DB for this chapter (skip bank if student gave custom focus/pattern)
  const { data: seenRows } = await admin
    .from('user_seen_bank_questions')
    .select('question_id')
    .eq('user_id', input.userId)
    .eq('chapter_key', candidate.chapterKey)

  const seenSet = new Set((seenRows || []).map((r: any) => String(r.question_id)))

  let unseenFromDb: any[] = []
  if (!hasCustomFocus) {
    let bankQuery = admin
      .from('chapter_question_bank')
      .select('*')
      .eq('chapter_key', candidate.chapterKey)
      .order('created_at', { ascending: false })
      .limit(80)

    if (difficulty && difficulty !== 'Board Exam Mix') {
      bankQuery = bankQuery.eq('difficulty', difficulty)
    }
    if (hasCustomPattern && questionTypes.length > 0) {
      bankQuery = bankQuery.in('question_type', questionTypes)
    }

    const { data: bankRows } = await bankQuery
    unseenFromDb = (bankRows || []).filter((r: any) => !seenSet.has(String(r.id)))
  }

  let servedFromBankCount = 0
  let newlyGeneratedCount = 0
  let cacheHit = false
  let pdfSource = candidate.filename
  let selectedRows: GeneratedBankQuestion[] = []

  if (unseenFromDb.length >= requestedCount) {
    selectedRows = unseenFromDb.slice(0, requestedCount)
    servedFromBankCount = selectedRows.length
    cacheHit = true
  } else {
    // Stage 1: Ensure chapter PDF + Official Sample Paper PDF are cached in Gemini Files API
    const ai = new GoogleGenAI({ apiKey })
    const [pdfCtx, samplePdfContexts] = await Promise.all([
      getOrCreateChapterPdfContext({
        ai,
        chapterRef: {
          classLevel: input.classLevel,
          subject: input.subject,
          chapterTitle: input.chapterTitle,
        },
      }),
      getOrCreateSamplePaperPdfContexts({
        ai,
        classLevel: input.classLevel,
        subjects: [input.subject],
      }),
    ])
    const samplePdfParts = samplePdfContexts.map((s) =>
      createPartFromUri(s.fileUri, 'application/pdf')
    )
    cacheHit = pdfCtx.cacheHit
    if (!pdfCtx.fileUri) {
      pdfSource = 'Syllabus & Crash Course Context'
    }

    // Stage 2: Generate ONLY what is needed (never inflate to 20), chunked into <= 8 Qs/batch to prevent JSON truncation
    const remainingNeeded = hasCustomFocus
      ? requestedCount
      : Math.max(1, requestedCount - unseenFromDb.length)
    const MAX_Q_PER_BATCH = 8
    const batchCounts: number[] = []
    let left = remainingNeeded
    while (left > 0) {
      const take = Math.min(MAX_Q_PER_BATCH, left)
      batchCounts.push(take)
      left -= take
    }

    const batchResults = await Promise.all(
      batchCounts.map((count, bIdx) =>
        generateChapterQuestionsBatch({
          ai,
          classLevel: input.classLevel,
          subject: input.subject,
          chapterTitle: input.chapterTitle,
          difficulty,
          questionTypes,
          batchSize: count,
          paperPattern: input.paperPattern,
          targetMarks: input.targetMarks,
          focusTopic: input.focusTopic,
          batchSeedLabel: batchCounts.length > 1 ? `Part ${bIdx + 1} of ${batchCounts.length}` : undefined,
          pdfContext: pdfCtx,
          samplePdfParts,
          fallbackContextText: input.fallbackContextText,
        })
      )
    )
    const generatedBatch = batchResults.flat()

    // Stage 3 Persist batch into chapter_question_bank
    const rowsToInsert = generatedBatch
      .filter((q) => q.question_text && (q.explanation || q.step_by_step_solution))
      .map((q) => {
        const sol = q.explanation || q.step_by_step_solution || ''
        return {
          chapter_key: candidate.chapterKey,
          class_level: input.classLevel,
          subject: input.subject,
          chapter_title: input.chapterTitle,
          topic: q.topic || input.chapterTitle,
          difficulty: q.difficulty || (difficulty === 'Board Exam Mix' ? 'Medium' : difficulty),
          question_type: q.question_type || 'MCQ',
          marks: Number(q.marks) || 1,
          question_text: q.question_text,
          options: Array.isArray(q.options) && q.options.length > 0 ? q.options : null,
          correct_answer: q.correct_answer || '',
          step_by_step_solution: sol,
          marking_scheme: Array.isArray(q.marking_scheme) ? q.marking_scheme : [],
          page_reference: q.page_reference || `NCERT ${input.chapterTitle}`,
          question_hash: hashQuestion(candidate.chapterKey, q.question_text),
        }
      })

    if (rowsToInsert.length > 0) {
      await admin.from('chapter_question_bank').upsert(rowsToInsert, {
        onConflict: 'chapter_key,question_hash',
        ignoreDuplicates: true,
      })
    }

    if (hasCustomFocus) {
      selectedRows = generatedBatch.slice(0, requestedCount)
      newlyGeneratedCount = selectedRows.length
      servedFromBankCount = 0
    } else {
      // Combine unseen bank rows + newly inserted rows with real UUIDs
      let qRefresh = admin
        .from('chapter_question_bank')
        .select('*')
        .eq('chapter_key', candidate.chapterKey)
        .order('created_at', { ascending: false })
        .limit(80)
      if (hasCustomPattern && questionTypes.length > 0) {
        qRefresh = qRefresh.in('question_type', questionTypes)
      }
      const { data: refreshedRows } = await qRefresh

      const freshUnseen = (refreshedRows || []).filter((r: any) => !seenSet.has(String(r.id)))
      selectedRows = freshUnseen.slice(0, requestedCount)

      if (selectedRows.length < requestedCount && refreshedRows && refreshedRows.length > 0) {
        const used = new Set(selectedRows.map((r: any) => String(r.id)))
        for (const row of refreshedRows) {
          if (selectedRows.length >= requestedCount) break
          if (!used.has(String(row.id))) {
            selectedRows.push(row)
            used.add(String(row.id))
          }
        }
      }

      newlyGeneratedCount = rowsToInsert.length
      servedFromBankCount = Math.max(0, selectedRows.length - Math.min(selectedRows.length, rowsToInsert.length))
    }
  }

  // Mark chosen questions as seen for this student
  const seenInserts = selectedRows
    .filter((q) => Boolean(q.id))
    .map((q) => ({
      user_id: input.userId,
      question_id: String(q.id),
      chapter_key: candidate.chapterKey,
    }))
  if (seenInserts.length > 0) {
    await admin.from('user_seen_bank_questions').upsert(seenInserts, {
      onConflict: 'user_id,question_id',
      ignoreDuplicates: true,
    })
  }

  const paperId = `paper-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
  const paperData = assembleUntimedExamPaper({
    paperId,
    classLevel: input.classLevel,
    subject: input.subject,
    chapterTitle: input.chapterTitle,
    difficulty,
    selectedQuestions: selectedRows,
  })

  return {
    paperId,
    paperData,
    pipelineStats: {
      chapterKey: candidate.chapterKey,
      pdfSource,
      cacheHit,
      servedFromBankCount,
      newlyGeneratedCount,
      pageReferencesIncluded: true,
    },
  }
}

import type { CohortStreamKey, WeekTestChapterSpec } from '@/lib/schedule/crashCourseSchedule'

export interface CbseFormatSpec {
  questionCount: number
  totalMarks: number
  durationMinutes: number
  blueprintText: string
}

/**
 * Researched CBSE 2026-27 NEP 2020 Question Paper Design across Classes 9-12:
 * - Overall 50% Competency-Focused + 20% Select-Response Objective (MCQ / A-R) + 30% Constructed SA/LA.
 * - Classes 9-10 (Math & Science): 5-Section (A: 1m MCQ/A-R, B: 2m VSA, C: 3m SA, D: 5m LA, E: 4m Case Study).
 * - Classes 11-12 Science (PCM / PCB): 5-Section (A: 1m MCQ/A-R, B: 2m VSA, C: 3m SA, D: 4m Case Study, E: 5m LA).
 * - Classes 11-12 Commerce (Acc 055 / BST 054 / Eco 030 [+ Maths]): Official 4-Section 1m/3m/4m/6m structure!
 */
export function buildCbseWeeklyExamFormatPrompt(params: {
  classLevel: string
  stream: CohortStreamKey
  weekNumber: number
  isFinalMock: boolean
  chapters: WeekTestChapterSpec[]
}): CbseFormatSpec {
  const isCommerce =
    params.stream === 'commerce_maths' || params.stream === 'commerce_no_maths'
  const isSenior = /11|12/.test(params.classLevel)
  const chapterList = params.chapters
    .map((c, i) => `${i + 1}. [${c.subject}] ${c.chapterLabel}`)
    .join('\n')

  if (isCommerce) {
    const questionCount = params.isFinalMock ? 30 : 25
    const totalMarks = params.isFinalMock ? 80 : 65
    const durationMinutes = params.isFinalMock ? 180 : 90
    const blueprintText = `OFFICIAL CBSE 2026–27 COMMERCE BLUEPRINT (${params.classLevel} · Week ${params.weekNumber} Combined Test):
- NEP 2020 Split: 50% competency/application/case-based, 20% objective MCQs + Assertion-Reason / Statement I & II, 30% analytical short & long problems.
- Mix EVERY subject and chapter taught this week proportionally across every section:
${chapterList}
- Exact Question Count = ${questionCount} questions (${totalMarks} total marks, ${durationMinutes} min):
  * Section A (${params.isFinalMock ? '16' : '12'} × 1 mark): Objective MCQs, Statement I/II questions, and Assertion-Reason (4 options A–D). Zero trivial definitions; test concepts, ledger impacts, RBI tools, ratios, or Indian economy dates/reforms.
  * Section B (${params.isFinalMock ? '5' : '5'} × 3 marks): Short Analytical / Numerical questions (60–80 words or brief journal/ratio/cost workings).
  * Section C (${params.isFinalMock ? '5' : '5'} × 4 marks): Case-Based & Applied Practical questions (realistic Indian business/macro scenarios ~120 words, accounting adjustments, demand/multiplier numericals).
  * Section D (${params.isFinalMock ? '4' : '3'} × 6 marks): Official CBSE Commerce **6-mark** comprehensive questions (partnership/company accounts or cash flow step-tables, BST multi-principle case evaluation, Economics 6-mark numerical/diagrammatic equilibrium).`
    return { questionCount, totalMarks, durationMinutes, blueprintText }
  }

  if (isSenior) {
    const questionCount = params.isFinalMock ? 30 : 25
    const totalMarks = params.isFinalMock ? 70 : 55
    const durationMinutes = params.isFinalMock ? 180 : 90
    const blueprintText = `OFFICIAL CBSE 2026–27 SENIOR SECONDARY SCIENCE BLUEPRINT (${params.classLevel} ${params.stream.toUpperCase()} · Week ${params.weekNumber} Combined Test):
- NEP 2020 Split: 50% Competency-focused (numerical application, graph/data interpretation, case-study passages), 20% Select-Response Objective (MCQs + Assertion-Reason), 30% Constructed SA/LA proofs, mechanisms, and derivations.
- Mix EVERY subject and chapter taught this week evenly:
${chapterList}
- Exact Question Count = ${questionCount} questions (${totalMarks} total marks, ${durationMinutes} min):
  * Section A (${params.isFinalMock ? '15' : '12'} × 1 mark): Conceptual MCQs & Assertion-Reason (exactly 4 options A–D using CBSE standard A–R choices when type is assertion_reason).
  * Section B (${params.isFinalMock ? '5' : '4'} × 2 marks): Very Short Answer (VSA) — crisp 2-step derivations, SI comparisons, IUPAC/balanced equations, or key biological distinctions.
  * Section C (${params.isFinalMock ? '5' : '4'} × 3 marks): Short Answer (SA) — board numericals with formula + substitution + units, mechanisms, or multi-part NCERT conceptual proofs.
  * Section D (${params.isFinalMock ? '2' : '2'} × 4 marks): Case-Based / Source-Based Integrated Units (1 realistic vignette + 3 sub-parts (i) 1m, (ii) 1m, (iii) 2m in the prompt, with sub-answers inside solution).
  * Section E (${params.isFinalMock ? '3' : '3'} × 5 marks): Long Answer (LA) — 1 full 5-mark question per subject (rigorous derivation + numerical, named organic/electrochemistry multi-step, or physiological/mathematical capstone).`
    return { questionCount, totalMarks, durationMinutes, blueprintText }
  }

  // Classes 9 & 10 (CBSE Maths & Science 5-Section A–E Blueprint)
  const questionCount = params.isFinalMock ? 30 : 25
  const totalMarks = params.isFinalMock ? 80 : 54
  const durationMinutes = params.isFinalMock ? 180 : 90
  const blueprintText = `OFFICIAL CBSE 2026–27 SECONDARY BLUEPRINT (${params.classLevel} Maths & Science · Week ${params.weekNumber} Combined Test):
- NEP 2020 Split: 50% Competency-focused (real-world application, case studies, conceptual twists), 20% MCQs & Assertion-Reason, 30% Constructed Proofs, Derivations & Lab/Reasoning Questions.
- Mix EVERY chapter covered this week across both Mathematics and Science:
${chapterList}
- Exact Question Count = ${questionCount} questions (${totalMarks} total marks, ${durationMinutes} min):
  * Section A (${params.isFinalMock ? '16' : '12'} × 1 mark): Objective MCQs (${params.isFinalMock ? '12' : '9'}) & Assertion-Reason (${params.isFinalMock ? '4' : '3'}) mixing Maths & Science chapters equally. Always provide 4 concise options.
  * Section B (${params.isFinalMock ? '4' : '4'} × 2 marks): Very Short Answer (VSA) — 2 Maths + 2 Science concise calculations or reasoning questions.
  * Section C (${params.isFinalMock ? '4' : '4'} × 3 marks): Short Answer (SA) — 2 Maths + 2 Science step-marked proofs/numericals.
  * Section D (${params.isFinalMock ? '3' : '2'} × 5 marks): Long Answer (LA) — balanced across Maths & Science (full derivation, theorem proof + rider, or 5-mark numerical + conceptual explanation).
  * Section E (${params.isFinalMock ? '3' : '3'} × 4 marks): Competency Case-Based Integrated Questions (real-life passage followed by (i) 1m, (ii) 1m, (iii) 2m subparts in prompt).`
  return { questionCount, totalMarks, durationMinutes, blueprintText }
}

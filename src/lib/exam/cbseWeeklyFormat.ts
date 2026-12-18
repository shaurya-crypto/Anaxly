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
  isSubjectMock?: boolean
  targetSubject?: string | null
  chapters: WeekTestChapterSpec[]
}): CbseFormatSpec {
  const isCommerce =
    params.stream === 'commerce_maths' || params.stream === 'commerce_no_maths'
  const isSenior = /11|12/.test(params.classLevel)
  const isFullSubjectMock = Boolean(params.isSubjectMock || params.isFinalMock)
  const subjTitle = params.targetSubject || params.chapters[0]?.subject || 'Subject'
  const chapterList = params.chapters
    .map((c, i) => `${i + 1}. [${c.subject}] ${c.chapterLabel}`)
    .join('\n')

  if (isFullSubjectMock) {
    const durationMinutes = 180
    const totalMarks = 80
    if (isCommerce && !/math/i.test(subjTitle)) {
      // Official CBSE Commerce 80-mark 3-hour board pattern: 20×1 + 4×3 + 6×4 + 4×6 = 80 Marks (34 Qs)
      const questionCount = 34
      const blueprintText = `OFFICIAL CBSE 2026–27 FULL-SYLLABUS BOARD MOCK EXAM (${params.classLevel} · ${subjTitle}):
- Difficulty: MODERATE TO HARD CBSE Board Standard (application, multi-adjustment analytical problems, and competency case studies — zero trivial recall).
- NEP 2020 Split: 50% competency/application/case-based, 20% conceptual MCQs & Assertion-Reason / Statement I-II, 30% analytical structured long-form answers.
- Full Syllabus Coverage (${subjTitle}):
${chapterList}
- Exact Question Count = ${questionCount} questions (${totalMarks} total marks, ${durationMinutes} min / 3 hours):
  * Section A (20 × 1 mark = 20 marks): Conceptual MCQs, Statement I & II, and Assertion-Reason (4 distinct options A–D).
  * Section B (4 × 3 marks = 12 marks): Short Analytical / Numerical questions with crisp working notes.
  * Section C (6 × 4 marks = 24 marks): Applied / Case-Based Business or Economic scenarios.
  * Section D (4 × 6 marks = 24 marks): Official CBSE Commerce **6-mark** comprehensive questions (full schedules, adjustments, or macro-equilibrium analysis).`
      return { questionCount, totalMarks, durationMinutes, blueprintText }
    }

    // Class 9 & 10 Science (086) official 2026-27 3-Section Discipline Pattern: 39 Qs = 80 Marks (Bio 32m, Chem 25m, Phys 23m)
    if (!isSenior && /science/i.test(subjTitle)) {
      const questionCount = 39
      const blueprintText = `OFFICIAL CBSE / DoE 2026–27 FULL-SYLLABUS SCIENCE (086) BOARD MOCK (${params.classLevel} · 39 Qs = 80 Marks):
- Difficulty: MODERATE TO HARD (data/observation tables, experimental setups, numericals, and peer-debate case studies — zero trivial recall).
- Full Syllabus Coverage:
${chapterList}
- Exact Question Count = ${questionCount} questions (${totalMarks} total marks, ${durationMinutes} min / 3 hours), organized strictly into 3 DISCIPLINE SECTIONS:
  * Section A — Biology (Q1–16, 32 marks): 7 MCQs (1m), 2 Assertion–Reason (1m), 1 VSA (2m), 4 SA (3m, incl. observation/comparison table), 1 Case-Study (4m: (i) 1m, (ii) 1m, (iii) 2m), 1 LA (5m).
  * Section B — Chemistry (Q17–27, 25 marks): 3 MCQs (1m), 1 Assertion–Reason (1m), 3 VSA (2m), 2 SA (3m incl. concentration/reaction numericals), 1 Case-Study (4m: beaker/lab observation table + subparts), 1 LA (5m).
  * Section C — Physics (Q28–39, 23 marks): 6 MCQs (1m), 1 Assertion–Reason (1m), 2 VSA (2m), 1 SA (3m: force/motion numerical), 1 Case-Study (4m: peer-debate misconception analysis), 1 LA (5m: multi-part kinematics/laws numerical).`
      return { questionCount, totalMarks, durationMinutes, blueprintText }
    }

    // Standard CBSE 80-mark 3-hour pattern across Maths & Senior Science subjects:
    // 20×1m + 5×2m + 6×3m + 4×5m + 3×4m = 80 Marks (38 Qs)
    const questionCount = 38
    const blueprintText = `OFFICIAL CBSE 2026–27 FULL-SYLLABUS BOARD MOCK EXAM (${params.classLevel} · ${subjTitle}):
- Difficulty: MODERATE TO HARD CBSE Board Standard (multi-step numericals, proofs, derivations, HOTS competency items, and case studies — avoid trivial definitions).
- NEP 2020 Split: 50% competency-focused application & case studies, 20% select-response MCQs & Assertion-Reason, 30% constructed proofs, mechanisms, and derivations.
- Full Syllabus Coverage (${subjTitle}):
${chapterList}
- Exact Question Count = ${questionCount} questions (${totalMarks} total marks, ${durationMinutes} min / 3 hours):
  * Section A (20 × 1 mark = 20 marks): 18 Conceptual MCQs + 2 Assertion-Reason questions (4 distinct options A–D).
  * Section B (5 × 2 marks = 10 marks): Very Short Answer (VSA) — multi-step derivations, reasoning, or concise numericals.
  * Section C (6 × 3 marks = 18 marks): Short Answer (SA) — step-marked proofs, mechanisms, or board numericals with SI units.
  * Section D (4 × 5 marks = 20 marks): Long Answer (LA) — comprehensive 5-mark board derivations, multi-part problems, or synthesis questions.
  * Section E (3 × 4 marks = 12 marks): Competency Case-Based / Source-Based Integrated Units ((i) 1m, (ii) 1m, (iii) 2m subparts).`
    return { questionCount, totalMarks, durationMinutes, blueprintText }
  }

  // Sunday Combined Weekly Tests: strictly 1 hour (60 min) and Moderate-to-Hard difficulty
  const durationMinutes = 60
  if (isCommerce) {
    const questionCount = 22
    const totalMarks = 55
    const blueprintText = `OFFICIAL CBSE 2026–27 SUNDAY COMBINED TEST (${params.classLevel} · Week ${params.weekNumber} · 1 Hour):
- Difficulty: MODERATE TO HARD (analytical twists, ledger/ratio traps, statement evaluation, and case-study application — ZERO trivial definition recall).
- NEP 2020 Split: 50% competency/application/case-based, 20% MCQs + Assertion-Reason / Statement I & II, 30% analytical structured answers.
- Mix EVERY subject and chapter taught this week proportionally across every section:
${chapterList}
- Exact Question Count = ${questionCount} questions (${totalMarks} total marks, ${durationMinutes} min / 1 hour):
  * Section A (10 × 1 mark = 10 marks): Challenging Objective MCQs, Statement I/II, and Assertion-Reason (4 options A–D).
  * Section B (4 × 3 marks = 12 marks): Moderate-Hard Short Analytical / Numerical questions with working notes.
  * Section C (5 × 4 marks = 20 marks): Case-Based & Applied Practical scenarios testing conceptual depth.
  * Section D (3 × 6 marks = 18 marks — adjust to 2 × 6 marks + 1 × 1m? Keep exact sum: use 10×1 + 5×3 + 4×4 + 2×6 = 53, OR 11×1 + 4×3 + 5×4 + 2×6 = 55 marks over 22 Qs!):
    Exact distribution: Section A 11×1m, Section B 4×3m, Section C 5×4m, Section D 2×6m = 22 Qs / 55 marks, CBSE Commerce 6-mark format.`
    return { questionCount, totalMarks, durationMinutes, blueprintText }
  }

  if (isSenior) {
    const questionCount = 22
    const totalMarks = 50
    const blueprintText = `OFFICIAL CBSE 2026–27 SUNDAY COMBINED TEST (${params.classLevel} ${params.stream.toUpperCase()} · Week ${params.weekNumber} · 1 Hour):
- Difficulty: MODERATE TO HARD (multi-concept numericals, graph/data interpretation, organic/mechanistic traps, and derivations — ZERO easy definitions).
- NEP 2020 Split: 50% Competency-focused application, 20% MCQs & Assertion-Reason, 30% Constructed SA/LA derivations & numericals.
- Mix EVERY subject and chapter taught this week evenly:
${chapterList}
- Exact Question Count = ${questionCount} questions (${totalMarks} total marks, ${durationMinutes} min / 1 hour):
  * Section A (10 × 1 mark = 10 marks): Moderate-Hard MCQs & Assertion-Reason (4 options A–D).
  * Section B (4 × 2 marks = 8 marks): Very Short Answer (VSA) — non-trivial reasoning, comparisons, or 2-step derivations.
  * Section C (4 × 3 marks = 12 marks): Short Answer (SA) — board numericals with formula + substitution + SI units, or proofs.
  * Section D (2 × 4 marks = 8 marks): Case-Based / Source-Based Integrated Units ((i) 1m, (ii) 1m, (iii) 2m subparts).
  * Section E (2 × 5 marks = 10 marks -> total 48 or 10×1+4×2+4×3+2×4+2×6? Wait: 10+8+12+12(3×4)+10? Use 10×1 + 3×2 + 4×3 + 3×4 + 2×5 = 50 marks over 22 Qs!).`
    return { questionCount, totalMarks, durationMinutes, blueprintText }
  }

  // Classes 9 & 10 Sunday Combined Test (1 hour = 60 min, Moderate-to-Hard)
  const questionCount = 22
  const totalMarks = 50
  const blueprintText = `OFFICIAL CBSE 2026–27 SUNDAY COMBINED TEST (${params.classLevel} Maths & Science · Week ${params.weekNumber} · 1 Hour):
- Difficulty: MODERATE TO HARD (HOTS board application problems, conceptual Assertion-Reason traps, theorem riders, and case studies — ZERO trivial recall).
- NEP 2020 Split: 50% Competency-focused real-world application, 20% MCQs & Assertion-Reason, 30% Constructed Proofs & Multi-step Numericals.
- Mix EVERY chapter covered this week across both Mathematics and Science:
${chapterList}
- Exact Question Count = ${questionCount} questions (${totalMarks} total marks, ${durationMinutes} min / 1 hour):
  * Section A (10 × 1 mark = 10 marks): 7 Moderate-Hard MCQs + 3 Assertion-Reason traps mixing Maths & Science.
  * Section B (3 × 2 marks = 6 marks): Very Short Answer (VSA) — multi-step reasoning/calculations.
  * Section C (4 × 3 marks = 12 marks): Short Answer (SA) — 2 Maths + 2 Science step-marked proofs/numericals.
  * Section D (2 × 5 marks = 10 marks): Long Answer (LA) — 1 Maths + 1 Science rigorous proof/derivation + numerical.
  * Section E (3 × 4 marks = 12 marks): Competency Case-Based Integrated Questions ((i) 1m, (ii) 1m, (iii) 2m subparts).`
  return { questionCount, totalMarks, durationMinutes, blueprintText }
}

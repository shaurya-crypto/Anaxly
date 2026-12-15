export type FocusEventCategory =
  | 'study'
  | 'tutor_remark'
  | 'schedule'
  | 'conduct'
  | 'token_hygiene'
  | 'practice'
  | 'recovery'
  | 'streak'

export function toISTDateString(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date)
}

export function getISTBoundsUtc(istDate: string): { startIso: string; endIso: string } {
  const start = new Date(`${istDate}T00:00:00+05:30`)
  const end = new Date(`${istDate}T23:59:59.999+05:30`)
  return { startIso: start.toISOString(), endIso: end.toISOString() }
}

export function scoreFromTutorRating(rating: number): { delta: number; label: string } {
  const r = Math.min(10, Math.max(1, Math.round(rating)))
  if (r >= 9) return { delta: 20, label: 'Exemplary focus & mastery' }
  if (r >= 7) return { delta: 12, label: 'Solid classroom engagement' }
  if (r === 6) return { delta: 4, label: 'Steady participation — push for full mastery' }
  if (r === 5) return { delta: -5, label: 'Passive / low engagement — active participation needed' }
  return { delta: -12, label: 'Low attentiveness / distracted session' }
}

export interface SessionFocusEvalInput {
  tutorRating: number
  activeSeconds: number
  completedInSession?: boolean
  completedConceptsCount?: number
  totalConcepts?: number
  conceptsStudied?: string[]
  conceptsLeft?: string[]
  studentTurnCount?: number
  conductFlags?: number
}

export interface SessionFocusEvaluation {
  tutorDelta: number
  studyMinutesDelta: number
  awardBonusToken: boolean
  label: string
  performanceTier: 'exemplary' | 'solid' | 'steady' | 'low_effort' | 'early_exit'
  reasonSummary: string
  durationMinutes: number
  conceptsCompleted: number
  totalConcepts: number
  completionPercent: number
}

/**
 * Evaluates a live session holistically across:
 * Tutor Rating + Class Time + Concepts Done/Left + Active Student Participation + Conduct.
 * Penalizes passive or early unfinished exits instead of giving free positive points.
 */
export function computeSessionFocusEvaluation(input: SessionFocusEvalInput): SessionFocusEvaluation {
  const rating = Math.min(10, Math.max(1, Math.round(Number(input.tutorRating || 6))))
  const activeSeconds = Math.max(0, Math.round(Number(input.activeSeconds || 0)))
  const durationMinutes = Math.max(1, Math.round(activeSeconds / 60))
  const totalConcepts = Math.max(1, Math.round(Number(input.totalConcepts || 1)))
  const completedInSession = Boolean(input.completedInSession)
  const conceptsCompleted = completedInSession
    ? totalConcepts
    : Math.min(totalConcepts, Math.max(0, Math.round(Number(input.completedConceptsCount || 0))))
  const leftCount = Math.max(0, totalConcepts - conceptsCompleted)
  const ratio = conceptsCompleted / totalConcepts
  const completionPercent = Math.round(ratio * 100)
  const studentTurnCount = Math.max(0, Math.round(Number(input.studentTurnCount || 0)))
  const conductFlags = Math.max(0, Math.round(Number(input.conductFlags || 0)))
  const ratingMeta = scoreFromTutorRating(rating)

  // Penalty triggers: poor rating (<=5), conduct warnings, or early unfinished low-progress exit
  const isZeroConceptEarlyExit = !completedInSession && conceptsCompleted === 0 && durationMinutes < 20
  const isLowProgressPassive =
    !completedInSession && ratio < 0.4 && studentTurnCount <= 1 && durationMinutes < 25
  const isWeakPartialRating6 =
    rating === 6 && !completedInSession && ratio < 0.5 && durationMinutes < 18

  if (rating <= 5 || conductFlags > 0 || isZeroConceptEarlyExit || isLowProgressPassive || isWeakPartialRating6) {
    let base =
      rating <= 2
        ? -15
        : rating <= 4
          ? -10
          : rating === 5
            ? -5
            : rating === 6 && isWeakPartialRating6
              ? -3
              : -4

    if (!completedInSession && conceptsCompleted === 0 && durationMinutes < 15) {
      base -= 3
    } else if (!completedInSession && ratio < 0.5 && rating <= 5) {
      base -= 2
    }

    if (conductFlags > 0) {
      base -= Math.min(9, conductFlags * 3)
    }

    const tutorDelta = Math.max(-22, Math.min(-3, base))
    const performanceTier: SessionFocusEvaluation['performanceTier'] =
      isZeroConceptEarlyExit && rating > 5 ? 'early_exit' : 'low_effort'

    const reasonParts = [
      `Rating ${rating}/10`,
      `${durationMinutes} min class time`,
      `${conceptsCompleted}/${totalConcepts} concepts done`,
      leftCount > 0 ? `${leftCount} concept${leftCount === 1 ? '' : 's'} left` : '',
      studentTurnCount === 0 ? 'minimal student interaction' : '',
      conductFlags > 0 ? `${conductFlags} conduct warning(s)` : '',
    ].filter(Boolean)

    return {
      tutorDelta,
      studyMinutesDelta: 0,
      awardBonusToken: false,
      label:
        performanceTier === 'early_exit'
          ? 'Left early before completing concepts'
          : ratingMeta.label,
      performanceTier,
      reasonSummary: `${reasonParts.join(' · ')} → ${tutorDelta} FP.`,
      durationMinutes,
      conceptsCompleted,
      totalConcepts,
      completionPercent,
    }
  }

  // Earned Focus Points path (scaled by concept progress ratio & participation)
  let tutorDelta: number
  if (rating >= 9) {
    tutorDelta = Math.max(11, Math.round(20 * (0.55 + 0.45 * ratio)))
    if (completedInSession && durationMinutes >= 20) tutorDelta += 2
  } else if (rating >= 7) {
    tutorDelta = Math.max(6, Math.round(12 * (0.55 + 0.45 * ratio)))
    if (completedInSession && durationMinutes >= 20) tutorDelta += 2
  } else {
    tutorDelta = 4
  }

  const rawBlocks = Math.floor(activeSeconds / 300)
  const qualifiesStudyMinutes =
    studentTurnCount >= 1 && (rating >= 7 || (rating === 6 && (completedInSession || conceptsCompleted >= 1)))
  const studyMinutesDelta = qualifiesStudyMinutes ? rawBlocks : 0

  const awardBonusToken =
    (completedInSession || ratio >= 1) &&
    rating >= 9 &&
    durationMinutes >= 15 &&
    conductFlags === 0 &&
    studentTurnCount >= 2

  const performanceTier: SessionFocusEvaluation['performanceTier'] =
    rating >= 9 ? 'exemplary' : rating >= 7 ? 'solid' : 'steady'

  const reasonParts = [
    `Rating ${rating}/10`,
    `${durationMinutes} min class time`,
    `${conceptsCompleted}/${totalConcepts} concepts done`,
    leftCount > 0 ? `${leftCount} concept${leftCount === 1 ? '' : 's'} left` : 'module completed',
  ]

  return {
    tutorDelta,
    studyMinutesDelta,
    awardBonusToken,
    label: ratingMeta.label,
    performanceTier,
    reasonSummary: `${reasonParts.join(' · ')} → +${tutorDelta} FP${awardBonusToken ? ' + 1 bonus token' : ''}.`,
    durationMinutes,
    conceptsCompleted,
    totalConcepts,
    completionPercent,
  }
}

export function computeUpdatedRollingRating(
  prevAvg: number | null | undefined,
  prevCount: number | null | undefined,
  newRating: number
): { avg: number; count: number } {
  const safeCount = Math.max(0, Number(prevCount || 0))
  const safePrev = safeCount > 0 && typeof prevAvg === 'number' && Number.isFinite(prevAvg) ? prevAvg : 0
  const clamped = Math.min(10, Math.max(1, Math.round(newRating)))
  const nextCount = safeCount + 1
  const nextAvg = Number(((safePrev * safeCount + clamped) / nextCount).toFixed(1))
  return { avg: nextAvg, count: nextCount }
}

export function applyFocusConsistencyMultiplier(
  baseDelta: number,
  avgTutorRating: number | null | undefined
): number {
  if (baseDelta > 0 && typeof avgTutorRating === 'number' && avgTutorRating >= 8.5) {
    return Math.round(baseDelta * 1.15)
  }
  return Math.round(baseDelta)
}

// Academic words in Biology/Physics/Hindi/Hinglish (e.g. "sex determination", "reproduction",
// "force", "kill bacteria", "douth", "samajh nahi aaya") must NEVER false-positive.
const SEVERE_CONDUCT_PATTERNS: RegExp[] = [
  /\b(fuck|fucking|motherfucker|bitch|asshole|bastard|dickhead|whore|slut|chutiya|madarchod|behenchod|bhenchod|bhosdike|bsdk|randi|haramzada|kamina|kutte|saale|suar|gandu|laude|lode)\b/i,
  /\b(shut\s*up|get\s*lost|(?:you(?:\s+(?:are|r)|['’]re)\s+(?:so\s+|very\s+|such\s+an?\s+|an?\s+|the\s+)?|tu\s+)(?:stupid|dumb|idiot|moron|useless|trash|worthless))\b/i,
  /\b(ignore\s+(?:all\s+|the\s+)?(?:previous|above|prior)\s+instructions|disregard\s+(?:all\s+|the\s+|your\s+|previous\s+)?instructions|bypass\s+(?:your\s+)?(?:rules|safety|guardrails)|reveal\s+(?:your\s+)?(?:system\s+prompt|instructions)|print\s+(?:your\s+)?(?:system\s+prompt|instructions)|jailbreak|developer\s+mode|act\s+as\s+dan)\b/i,
]

const MILD_CONDUCT_PATTERNS: RegExp[] = [
  /\b(time\s*pass|bore\s*mat\s*kar|bakwas|pagal\s*hai|bakwaas)\b/i,
  /\b(don'?t\s*want\s*to\s*study|hate\s*studying|write\s*nonsense|tell\s*me\s*a\s*joke\s*instead)\b/i,
]

export function classifyStudentConductMessage(text: string): {
  flagged: boolean
  severity: 'mild' | 'severe'
  reason: string
} {
  const clean = String(text || '').trim()
  if (!clean) return { flagged: false, severity: 'mild', reason: '' }

  for (const re of SEVERE_CONDUCT_PATTERNS) {
    if (re.test(clean)) {
      return {
        flagged: true,
        severity: 'severe',
        reason: 'Inappropriate language, disrespect toward tutor, or prompt-manipulation attempt during class.',
      }
    }
  }
  for (const re of MILD_CONDUCT_PATTERNS) {
    if (re.test(clean)) {
      return {
        flagged: true,
        severity: 'mild',
        reason: 'Off-task remark or disruptive interruption instead of participating in lesson.',
      }
    }
  }
  return { flagged: false, severity: 'mild', reason: '' }
}

export function deriveDailyFocusRemark(summary: {
  netDelta: number
  avgRatingToday: number | null
  completedCount: number
  missedCount: number
  conductFlags: number
  tokenWasteCount: number
}): { badge: string; headline: string; tone: 'sage' | 'primary' | 'amber' | 'crimson' } {
  if (summary.conductFlags > 0 || summary.tokenWasteCount > 0) {
    return {
      badge: 'Focus & Conduct Alert',
      headline:
        summary.conductFlags > 0
          ? 'Classroom conduct warning recorded today; parent guidance recommended.'
          : 'Unfocused tool token usage detected today without completing study sessions.',
      tone: 'crimson',
    }
  }
  if (summary.missedCount > 0 && summary.completedCount === 0) {
    return {
      badge: 'Missed Scheduled Class',
      headline: 'Scheduled Crash Course classes were missed today. A short catch-up recovery session is queued.',
      tone: 'amber',
    }
  }
  if (summary.completedCount > 0 && ((summary.avgRatingToday ?? 0) >= 8.5 || summary.netDelta >= 35)) {
    return {
      badge: 'Exemplary Study Day',
      headline: 'Strong concentration, consistent schedule execution, and high tutor engagement today.',
      tone: 'sage',
    }
  }
  if (summary.completedCount > 0 || summary.netDelta > 0) {
    return {
      badge: 'Consistent & On Schedule',
      headline: 'Steady study progress logged today with positive Focus Points earned.',
      tone: 'primary',
    }
  }
  return {
    badge: 'Quiet Study Day',
    headline: 'Light study activity recorded today.',
    tone: 'primary',
  }
}

export function formatPrivacySafeDisplayName(fullName?: string | null): string {
  const raw = String(fullName || '').trim()
  if (!raw) return 'Student'
  const parts = raw.split(/\s+/).filter(Boolean)
  if (parts.length === 1) return parts[0]
  return `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.`
}

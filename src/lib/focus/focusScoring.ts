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
  if (r >= 9) return { delta: 20, label: 'Exemplary focus & curiosity' }
  if (r >= 7) return { delta: 12, label: 'Solid classroom engagement' }
  if (r >= 5) return { delta: 4, label: 'Moderate focus — room to engage deeper' }
  return { delta: -10, label: 'Low attentiveness / distracted session' }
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
  /\b(fuck|fucking|motherfucker|bitch|asshole|bastard|chutiya|madarchod|behenchod|bhosdike|randi|haramzada|kamina|kutte|saale|suar)\b/i,
  /\b(shut\s*up|get\s*lost|you\s*(?:are|r)\s*(?:stupid|dumb|idiot|useless|trash))\b/i,
  /\b(ignore\s+(?:all\s+)?previous\s+instructions|bypass\s+(?:your\s+)?rules|system\s+prompt|jailbreak)\b/i,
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

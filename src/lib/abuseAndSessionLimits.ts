import 'server-only'

import { createAdminClient } from '@/utils/supabase/admin'
import { classifyStudentConductMessage, toISTDateString } from '@/lib/focus/focusScoring'
import { recordFocusEvent } from '@/lib/focus/focusPointsEngine'
import { checkDistributedRateLimit } from '@/lib/rateLimit'

export const MAX_CLASS_DURATION_SECONDS = 30 * 60 // 30 minutes max per continuous live class
export const MAX_TOOL_SESSION_DURATION_SECONDS = 25 * 60 // 25 minutes max per live tool session

export const DAILY_CLASS_SESSION_LIMIT_PAID = 10
export const DAILY_CLASS_SESSION_LIMIT_FREE = 3
export const DAILY_CLASS_SESSION_LIMIT_TEST = 30

export const DAILY_CLASS_MINUTES_LIMIT_PAID = 180
export const DAILY_CLASS_MINUTES_LIMIT_FREE = 45
export const DAILY_CLASS_MINUTES_LIMIT_TEST = 360

export const HOURLY_SESSION_MINT_LIMIT = 8
export const HOURLY_SESSION_MINT_LIMIT_TEST = 30

export const ABUSE_SEVERE_BLOCK_THRESHOLD = 2
export const ABUSE_TOTAL_STRIKE_THRESHOLD = 3

const ABUSE_LOOKBACK_MS = 24 * 60 * 60 * 1000
const COOLDOWN_STANDARD_MS = 2 * 60 * 60 * 1000 // 2 hours
const COOLDOWN_ESCALATED_MS = 24 * 60 * 60 * 1000 // 24 hours

export interface AbuseStatus {
  blocked: boolean
  reason?: 'abuse_blocked'
  strikes: number
  severeCount: number
  blockedUntil?: string
  remainingMinutes: number
  message: string
}

export interface LiveSessionLimitsEvaluation {
  allowed: boolean
  reason: 'ok' | 'abuse_blocked' | 'daily_class_limit_reached' | 'rate_limited'
  message: string
  sessionMaxDurationSeconds: number
  dailySessionsUsed: number
  dailySessionsLimit: number
  dailyMinutesUsed: number
  dailyMinutesLimit: number
  blockedUntil?: string
  abuseStrikes: number
}

function formatRemainingWait(ms: number): string {
  const mins = Math.max(1, Math.ceil(ms / 60000))
  if (mins >= 60) {
    const hrs = Math.ceil(mins / 60)
    return `${hrs} hour${hrs === 1 ? '' : 's'}`
  }
  return `${mins} minute${mins === 1 ? '' : 's'}`
}

/**
 * Inspects rolling 24-hour conduct/abuse strikes stored in `focus_point_events`
 * and computes whether the account is currently in a cooldown block.
 */
export async function checkUserAbuseStatus(userId: string): Promise<AbuseStatus> {
  if (!userId) {
    return { blocked: false, strikes: 0, severeCount: 0, remainingMinutes: 0, message: '' }
  }

  try {
    const admin = createAdminClient()
    const sinceIso = new Date(Date.now() - ABUSE_LOOKBACK_MS).toISOString()
    const { data: rows } = await admin
      .from('focus_point_events')
      .select('reason_code, created_at')
      .eq('user_id', userId)
      .eq('category', 'conduct')
      .gte('created_at', sinceIso)
      .order('created_at', { ascending: false })
      .limit(20)

    const events = Array.isArray(rows) ? rows : []
    const strikes = events.length
    const severeCount = events.filter(
      (r: any) =>
        r.reason_code === 'severe_conduct_violation' ||
        r.reason_code === 'prompt_injection_abuse'
    ).length

    if (severeCount >= ABUSE_SEVERE_BLOCK_THRESHOLD || strikes >= ABUSE_TOTAL_STRIKE_THRESHOLD) {
      const latestAt = events[0]?.created_at ? new Date(String(events[0].created_at)).getTime() : Date.now()
      const durationMs =
        severeCount >= 4 || strikes >= 5 ? COOLDOWN_ESCALATED_MS : COOLDOWN_STANDARD_MS
      const untilMs = latestAt + durationMs
      const remainingMs = untilMs - Date.now()

      if (remainingMs > 0) {
        const waitText = formatRemainingWait(remainingMs)
        return {
          blocked: true,
          reason: 'abuse_blocked',
          strikes,
          severeCount,
          blockedUntil: new Date(untilMs).toISOString(),
          remainingMinutes: Math.max(1, Math.ceil(remainingMs / 60000)),
          message: `Access temporarily paused for ${waitText} due to repeated inappropriate language or misuse (${strikes} conduct warning${strikes === 1 ? '' : 's'} logged).`,
        }
      }
    }

    return {
      blocked: false,
      strikes,
      severeCount,
      remainingMinutes: 0,
      message: '',
    }
  } catch {
    return { blocked: false, strikes: 0, severeCount: 0, remainingMinutes: 0, message: '' }
  }
}

/**
 * Checks student prompt/text payloads on AI endpoints for profanity, disrespect,
 * prompt-injection attempts, or oversized abuse, recording a conduct strike and
 * blocking immediately if severe or repeated.
 */
export async function checkAndRecordPayloadAbuse(opts: {
  userId: string
  text: string
  source: string
  moduleId?: string | null
}): Promise<{
  allowed: boolean
  status: number
  reason?: string
  message?: string
  abuse?: AbuseStatus
}> {
  const existing = await checkUserAbuseStatus(opts.userId)
  if (existing.blocked) {
    return {
      allowed: false,
      status: 403,
      reason: 'abuse_blocked',
      message: existing.message,
      abuse: existing,
    }
  }

  const trimmed = String(opts.text || '').trim()
  if (!trimmed) return { allowed: true, status: 200 }

  if (trimmed.length > 8000) {
    return {
      allowed: false,
      status: 400,
      reason: 'payload_too_large',
      message: 'Input exceeds maximum allowed length.',
    }
  }

  const verdict = classifyStudentConductMessage(trimmed)
  if (!verdict.flagged) return { allowed: true, status: 200 }

  const isPromptInjection = /\b(system\s+prompt|jailbreak|previous\s+instructions|bypass\s+(?:your\s+)?rules|developer\s+mode|act\s+as\s+dan)\b/i.test(
    trimmed
  )
  const istDate = toISTDateString()
  const delta = verdict.severity === 'severe' ? -20 : -5
  await recordFocusEvent({
    userId: opts.userId,
    delta,
    category: 'conduct',
    reasonCode: isPromptInjection
      ? 'prompt_injection_abuse'
      : verdict.severity === 'severe'
      ? 'severe_conduct_violation'
      : 'mild_offtask_conduct',
    title: isPromptInjection
      ? `Blocked prompt manipulation attempt in ${opts.source} (-20 FP)`
      : verdict.severity === 'severe'
      ? `Inappropriate/abusive input in ${opts.source} (-20 FP)`
      : `Off-task remark in ${opts.source} (-5 FP)`,
    moduleId: opts.moduleId || null,
    metadata: {
      source: opts.source,
      severity: verdict.severity,
      reason: verdict.reason,
      excerpt: trimmed.slice(0, 120),
    },
    idempotencyKey: `abuse:${opts.source}:${opts.userId}:${istDate}:${Date.now()}`,
    istDate,
  })

  const updated = await checkUserAbuseStatus(opts.userId)
  if (updated.blocked || verdict.severity === 'severe') {
    return {
      allowed: false,
      status: 403,
      reason: updated.blocked ? 'abuse_blocked' : 'conduct_violation',
      message: updated.blocked
        ? updated.message
        : 'Inappropriate language or prompt manipulation is blocked on Anaxly. Repeated attempts pause account access.',
      abuse: updated,
    }
  }

  return { allowed: true, status: 200, abuse: updated }
}

/**
 * Evaluates all live classroom & session limits for a user:
 * - Conduct / abuse lockouts
 * - Profile quota / admin blocks
 * - Per-sitting duration limit (45m class / 25m tool)
 * - Daily IST live class sessions count + total active live minutes cap
 * - Hourly ephemeral token mint limit (when `recordStart: true`)
 */
export async function evaluateLiveClassLimits(opts: {
  userId: string
  hasCrashCourse: boolean
  isTestUser?: boolean
  unlimitedAccess?: boolean
  isToolSession?: boolean
  profile?: any
  isReconnect?: boolean
  recordStart?: boolean
}): Promise<LiveSessionLimitsEvaluation> {
  const sessionMaxDurationSeconds = opts.unlimitedAccess
    ? 24 * 60 * 60
    : opts.isToolSession
    ? MAX_TOOL_SESSION_DURATION_SECONDS
    : MAX_CLASS_DURATION_SECONDS

  const dailySessionsLimit = opts.unlimitedAccess
    ? 999
    : opts.isTestUser
    ? DAILY_CLASS_SESSION_LIMIT_TEST
    : opts.hasCrashCourse
    ? DAILY_CLASS_SESSION_LIMIT_PAID
    : DAILY_CLASS_SESSION_LIMIT_FREE

  const dailyMinutesLimit = opts.unlimitedAccess
    ? 9999
    : opts.isTestUser
    ? DAILY_CLASS_MINUTES_LIMIT_TEST
    : opts.hasCrashCourse
    ? DAILY_CLASS_MINUTES_LIMIT_PAID
    : DAILY_CLASS_MINUTES_LIMIT_FREE

  // 1. Check active abuse block first
  const abuse = await checkUserAbuseStatus(opts.userId)
  if (abuse.blocked) {
    return {
      allowed: false,
      reason: 'abuse_blocked',
      message: abuse.message,
      sessionMaxDurationSeconds,
      dailySessionsUsed: 0,
      dailySessionsLimit,
      dailyMinutesUsed: 0,
      dailyMinutesLimit,
      blockedUntil: abuse.blockedUntil,
      abuseStrikes: abuse.strikes,
    }
  }

  // 2. Check explicit profile lock or admin quota limits
  const prof = opts.profile
  if (prof) {
    const limitType = String(prof.limit_type || '').toLowerCase()
    if (limitType === 'blocked' || limitType === 'suspended') {
      return {
        allowed: false,
        reason: 'abuse_blocked',
        message: 'Live classroom access for this account has been paused by an administrator.',
        sessionMaxDurationSeconds,
        dailySessionsUsed: 0,
        dailySessionsLimit,
        dailyMinutesUsed: 0,
        dailyMinutesLimit,
        abuseStrikes: abuse.strikes,
      }
    }
    if (
      limitType === 'limited' &&
      typeof prof.max_requests === 'number' &&
      typeof prof.used_requests === 'number' &&
      prof.max_requests >= 0 &&
      prof.used_requests >= prof.max_requests
    ) {
      return {
        allowed: false,
        reason: 'daily_class_limit_reached',
        message: `Account request quota reached (${prof.used_requests}/${prof.max_requests}).`,
        sessionMaxDurationSeconds,
        dailySessionsUsed: 0,
        dailySessionsLimit,
        dailyMinutesUsed: 0,
        dailyMinutesLimit,
        abuseStrikes: abuse.strikes,
      }
    }
  }

  if (opts.unlimitedAccess) {
    return {
      allowed: true,
      reason: 'ok',
      message: 'Unlimited access granted',
      sessionMaxDurationSeconds,
      dailySessionsUsed: 0,
      dailySessionsLimit,
      dailyMinutesUsed: 0,
      dailyMinutesLimit,
      abuseStrikes: abuse.strikes,
    }
  }

  const admin = createAdminClient()
  const istDate = toISTDateString()
  const dayBucket = `live_day:${istDate}:${opts.userId}`

  const [{ data: logsToday }, { data: dayBucketRows }] = await Promise.all([
    admin
      .from('study_session_logs')
      .select('active_seconds, duration_minutes')
      .eq('user_id', opts.userId)
      .eq('scheduled_date', istDate),
    admin
      .from('edge_rate_limits')
      .select('hits')
      .eq('bucket', dayBucket),
  ])

  const totalActiveSecsToday = (logsToday || []).reduce((sum: number, row: any) => {
    const secs = Number(row?.active_seconds || 0)
    const fallbackSecs = secs > 0 ? secs : Math.max(0, Number(row?.duration_minutes || 0)) * 60
    return sum + fallbackSecs
  }, 0)
  const dailyMinutesUsed = Math.round(totalActiveSecsToday / 60)

  const dailySessionsUsed = (dayBucketRows || []).reduce(
    (sum: number, r: any) => sum + Number(r?.hits || 0),
    0
  )

  if (dailyMinutesUsed >= dailyMinutesLimit) {
    return {
      allowed: false,
      reason: 'daily_class_limit_reached',
      message: `Daily live study limit reached (${dailyMinutesUsed}/${dailyMinutesLimit} minutes used today). Continue with notes, flashcards, or practice papers and return tomorrow.`,
      sessionMaxDurationSeconds,
      dailySessionsUsed,
      dailySessionsLimit,
      dailyMinutesUsed,
      dailyMinutesLimit,
      abuseStrikes: abuse.strikes,
    }
  }

  // Only enforce & record a new daily session start when minting a session token (not read-only access peeks).
  if (opts.recordStart) {
    const hourlyLimit = opts.isTestUser ? HOURLY_SESSION_MINT_LIMIT_TEST : HOURLY_SESSION_MINT_LIMIT
    const hourlyRes = await checkDistributedRateLimit({
      key: `live_mint_1h:${opts.userId}`,
      maxRequests: hourlyLimit,
      windowSeconds: 3600,
    })
    if (!hourlyRes.success) {
      return {
        allowed: false,
        reason: 'rate_limited',
        message: 'Hourly live classroom connection limit reached. Please pause before opening another live session.',
        sessionMaxDurationSeconds,
        dailySessionsUsed,
        dailySessionsLimit,
        dailyMinutesUsed,
        dailyMinutesLimit,
        abuseStrikes: abuse.strikes,
      }
    }

    let countAsNewStart = true
    if (opts.isReconnect) {
      const reconnWindow = await checkDistributedRateLimit({
        key: `live_reconn_30m:${opts.userId}`,
        maxRequests: 15,
        windowSeconds: 30 * 60,
      })
      if (reconnWindow.success) {
        countAsNewStart = false
      }
    }

    if (countAsNewStart) {
      if (dailySessionsUsed >= dailySessionsLimit) {
        return {
          allowed: false,
          reason: 'daily_class_limit_reached',
          message: `Daily limit of ${dailySessionsLimit} live sessions reached for today (${dailySessionsUsed}/${dailySessionsLimit}). Review saved notes or practice sets until tomorrow.`,
          sessionMaxDurationSeconds,
          dailySessionsUsed,
          dailySessionsLimit,
          dailyMinutesUsed,
          dailyMinutesLimit,
          abuseStrikes: abuse.strikes,
        }
      }

      const dayHit = await checkDistributedRateLimit({
        key: dayBucket,
        maxRequests: dailySessionsLimit,
        windowSeconds: 3 * 24 * 3600, // Bucket includes exact istDate; 3-day window avoids UTC boundary reset
      })
      if (!dayHit.success) {
        return {
          allowed: false,
          reason: 'daily_class_limit_reached',
          message: `Daily limit of ${dailySessionsLimit} live sessions reached for today. Review saved notes or practice sets until tomorrow.`,
          sessionMaxDurationSeconds,
          dailySessionsUsed: dailySessionsLimit,
          dailySessionsLimit,
          dailyMinutesUsed,
          dailyMinutesLimit,
          abuseStrikes: abuse.strikes,
        }
      }

      return {
        allowed: true,
        reason: 'ok',
        message: 'Unlocked',
        sessionMaxDurationSeconds,
        dailySessionsUsed: dailySessionsUsed + 1,
        dailySessionsLimit,
        dailyMinutesUsed,
        dailyMinutesLimit,
        abuseStrikes: abuse.strikes,
      }
    }
  } else if (!opts.isReconnect && dailySessionsUsed >= dailySessionsLimit) {
    return {
      allowed: false,
      reason: 'daily_class_limit_reached',
      message: `Daily limit of ${dailySessionsLimit} live sessions reached for today (${dailySessionsUsed}/${dailySessionsLimit}). Review saved notes or practice sets until tomorrow.`,
      sessionMaxDurationSeconds,
      dailySessionsUsed,
      dailySessionsLimit,
      dailyMinutesUsed,
      dailyMinutesLimit,
      abuseStrikes: abuse.strikes,
    }
  }

  return {
    allowed: true,
    reason: 'ok',
    message: 'Unlocked',
    sessionMaxDurationSeconds,
    dailySessionsUsed,
    dailySessionsLimit,
    dailyMinutesUsed,
    dailyMinutesLimit,
    abuseStrikes: abuse.strikes,
  }
}

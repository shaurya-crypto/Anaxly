import { formatPrivacySafeDisplayName, toISTDateString } from '@/lib/focus/focusScoring'
import { getDashboardTokenPack } from '@/lib/tokens/tokenPricing'

export type NotificationCategory =
  | 'focus_drop'
  | 'focus_gain'
  | 'leaderboard'
  | 'token_usage'
  | 'parent_alert'
  | 'tutor_remark'
  | 'exam_score'
  | 'tip'

export type NotificationFilterId = 'all' | NotificationCategory

export type NotificationSeverity = 'alert' | 'warning' | 'positive' | 'neutral'

export interface NotificationDetailRow {
  label: string
  value: string
  tone?: 'default' | 'danger' | 'success' | 'warning'
}

export interface NotificationItem {
  id: string
  category: NotificationCategory
  severity: NotificationSeverity
  title: string
  summary: string
  timestamp: string
  istDate?: string
  deltaLabel?: string
  reasonHeadline: string
  reasonExplanation: string
  details: NotificationDetailRow[]
  bullets?: string[]
  actionLabel?: string
  actionHref?: string
}

export interface NotificationsSummary {
  focusPoints: number
  weeklyFocusPoints: number
  tokenBalance: number
  tokensUsedTotal: number
  rank: number
  totalPeers: number
  cohortLabel: string
  avgTutorRating: number | null
  streakDays: number
  focusDrops7d: number
  tokensUsed7d: number
  parentEmailsSent: number
  activeRecoveryQuest: {
    subject: string
    chapterLabel: string
    istDate: string
    bonusPoints: number
  } | null
}

export interface NotificationsFeedPayload {
  ok: boolean
  items: NotificationItem[]
  counts: Record<NotificationFilterId, number>
  summary: NotificationsSummary
}

export function formatTimeAgo(iso: string, nowMs: number = Date.now()): string {
  const ts = new Date(iso).getTime()
  if (!Number.isFinite(ts) || ts <= 0) return 'Recently'
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000))
  if (diffSec < 60) return 'Just now'
  const diffMin = Math.floor(diffSec / 60)
  if (diffMin < 60) return `${diffMin}m ago`
  const diffHr = Math.floor(diffMin / 60)
  if (diffHr < 24) return `${diffHr}h ago`
  const diffDay = Math.floor(diffHr / 24)
  if (diffDay === 1) return 'Yesterday'
  if (diffDay < 7) return `${diffDay}d ago`
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
  }).format(new Date(ts))
}

export function formatISTDateTime(iso: string): string {
  const ts = new Date(iso).getTime()
  if (!Number.isFinite(ts) || ts <= 0) return '—'
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(ts))
}

export function buildFocusEventNotification(
  ev: {
    id: string
    ist_date?: string | null
    delta: number
    category?: string | null
    reason_code?: string | null
    title?: string | null
    module_id?: string | null
    metadata?: Record<string, any> | null
    created_at: string
  },
  userId: string
): NotificationItem {
  const delta = Math.round(Number(ev.delta || 0))
  const isDrop = delta < 0
  const meta = (ev.metadata && typeof ev.metadata === 'object' ? ev.metadata : {}) as Record<string, any>
  const reasonCode = String(ev.reason_code || '')
  const rawTitle = String(ev.title || (isDrop ? 'Focus Points reduced' : 'Focus Points earned'))
  const cleanTitle = rawTitle.replace(/\s*\([+-]?\d+\s*FP\)\s*$/i, '').trim() || rawTitle
  const deltaLabel = `${delta >= 0 ? `+${delta}` : delta} FP`

  let reasonHeadline = isDrop ? 'Why your Focus Points dropped' : 'How you earned these Focus Points'
  let reasonExplanation = rawTitle
  const details: NotificationDetailRow[] = [
    {
      label: 'Point impact',
      value: deltaLabel,
      tone: isDrop ? 'danger' : 'success',
    },
    {
      label: 'Category',
      value: String(ev.category || 'study').replace(/_/g, ' '),
    },
  ]
  if (ev.ist_date) {
    details.push({ label: 'Study date (IST)', value: String(ev.ist_date) })
  }

  let bullets: string[] | undefined
  let actionLabel: string | undefined = 'View Focus ledger'
  let actionHref: string | undefined = `/dashboard/${userId}/leaderboard`

  if (reasonCode === 'missed_scheduled_lecture') {
    const subj = String(meta.subject || 'Crash Course')
    const chap = String(meta.chapterLabel || 'scheduled session')
    const dayLabel = meta.dayNumber ? `Day ${meta.dayNumber}` : 'today'
    reasonHeadline = 'Missed scheduled Crash Course session'
    reasonExplanation =
      delta <= -15
        ? `No study activity was logged for ${subj} (${chap}) on ${dayLabel}, triggering a ${delta} FP schedule penalty.`
        : `You studied other material on ${dayLabel}, but ${subj} (${chap}) remained incomplete, resulting in ${delta} FP.`
    details.push({ label: 'Subject', value: subj })
    details.push({ label: 'Chapter', value: chap })
    if (meta.dayNumber) details.push({ label: 'Schedule day', value: `Day ${meta.dayNumber}` })
    bullets = [
      `Complete ${subj} (${chap}) and score 75% or more on its mastery check within 48 hours to unlock a +10 FP Recovery Quest bonus.`,
    ]
    actionLabel = 'Open schedule'
    actionHref = `/dashboard/${userId}/schedule`
  } else if (reasonCode === 'schedule_drift') {
    reasonHeadline = 'Studied off-schedule before planned session'
    reasonExplanation = `You completed an unscheduled lesson before finishing your planned Day ${meta.dayNumber || ''} Crash Course class, which deducted ${Math.abs(delta)} FP.`.replace(/\s+/g, ' ')
    if (meta.dayNumber) details.push({ label: 'Schedule day', value: `Day ${meta.dayNumber}` })
    actionLabel = 'Open schedule'
    actionHref = `/dashboard/${userId}/schedule`
  } else if (reasonCode === 'mild_offtask_conduct' || reasonCode === 'severe_conduct_violation') {
    const isSevere = reasonCode === 'severe_conduct_violation' || meta.severity === 'severe'
    reasonHeadline = isSevere ? 'Classroom conduct violation' : 'Off-task classroom remark'
    reasonExplanation = String(
      meta.reason ||
        (isSevere
          ? 'Inappropriate language, disrespect toward the AI tutor, or a prompt-manipulation attempt was flagged during your live class.'
          : 'An off-task or disruptive message was flagged during your live classroom session.')
    )
    if (meta.severity) details.push({ label: 'Severity', value: String(meta.severity), tone: 'danger' })
    if (meta.excerpt) details.push({ label: 'Flagged message', value: `"${String(meta.excerpt)}"` })
    bullets = ['Keep classroom conversation focused on concepts, doubts, and worked problems to maintain your consistency multiplier.']
  } else if (reasonCode === 'rapid_unopened_tool_spam') {
    const count = Number(meta.recentGenerationsIn5m || 3)
    reasonHeadline = 'Rapid study tool generations without studying'
    reasonExplanation = `You triggered ${count} study tool generations within 5 minutes without completing practice attempts or studying, costing ${Math.abs(delta)} FP.`
    details.push({ label: 'Generations in 5m', value: String(count), tone: 'warning' })
    bullets = ['Open and complete your generated flashcards or practice paper before generating new ones.']
    actionLabel = 'Open study tools'
    actionHref = `/dashboard/${userId}/tools`
  } else if (reasonCode === 'rapid_session_quits' || reasonCode === 'rapid_session_abandon') {
    reasonHeadline = 'Live class exited too quickly'
    reasonExplanation =
      reasonCode === 'rapid_session_quits'
        ? `You started and exited ${meta.quitsToday || 3} live classes within 60 seconds today.`
        : `You left a live classroom session abruptly after ${meta.activeSeconds || 0}s while a conduct flag was active.`
    if (meta.quitsToday) details.push({ label: 'Quick exits today', value: String(meta.quitsToday), tone: 'danger' })
    if (typeof meta.activeSeconds === 'number') details.push({ label: 'Session length', value: `${meta.activeSeconds}s` })
    actionLabel = 'Open schedule'
    actionHref = `/dashboard/${userId}/schedule`
  } else if (reasonCode === 'abandoned_attempt') {
    reasonHeadline = 'Exam or practice paper left unfinished'
    reasonExplanation = `You worked on this paper for over 3 minutes and left it in progress for more than 2 hours without submitting.`
    if (meta.examKey) {
      details.push({ label: 'Paper ID', value: String(meta.examKey) })
      actionLabel = 'Resume paper'
      actionHref = `/dashboard/${userId}/exam/${encodeURIComponent(String(meta.examKey))}`
    }
  } else if (reasonCode === 'tutor_session_remark') {
    const rating = Number(meta.rating || 0)
    const durationMin = Number(meta.durationMinutes || (meta.activeSeconds ? Math.max(1, Math.round(Number(meta.activeSeconds) / 60)) : 0))
    const done = typeof meta.conceptsCompleted === 'number' ? meta.conceptsCompleted : null
    const total = typeof meta.totalConcepts === 'number' ? meta.totalConcepts : null
    const pct = typeof meta.completionPercent === 'number' ? meta.completionPercent : null
    const studiedList = Array.isArray(meta.conceptsStudied) ? meta.conceptsStudied.filter(Boolean).map(String) : []
    const leftList = Array.isArray(meta.conceptsLeft) ? meta.conceptsLeft.filter(Boolean).map(String) : []

    reasonHeadline = isDrop ? `Low classroom focus rating (${rating}/10)` : `Tutor session rating (${rating}/10)`
    reasonExplanation = String(
      meta.remark ||
        meta.reasonSummary ||
        (isDrop
          ? `Your live session engagement was rated ${rating}/10, deducting ${Math.abs(delta)} FP.`
          : `Your live session engagement earned ${rating}/10, adding ${delta} FP.`)
    )
    if (rating > 0) details.push({ label: 'Session rating', value: `${rating}/10`, tone: isDrop ? 'danger' : 'success' })
    if (durationMin > 0) details.push({ label: 'Class time', value: `${durationMin} min` })
    if (done !== null && total !== null && total > 0) {
      details.push({
        label: 'Concepts done',
        value: `${done} of ${total}${pct !== null ? ` (${pct}%)` : ''}`,
        tone: done === 0 ? 'warning' : done >= total ? 'success' : 'default',
      })
    }
    if (studiedList.length > 0) {
      details.push({
        label: 'What studied',
        value: studiedList.slice(0, 3).join(', ') + (studiedList.length > 3 ? ` (+${studiedList.length - 3} more)` : ''),
      })
    } else if (done === 0) {
      details.push({ label: 'What studied', value: 'None completed' })
    }
    if (leftList.length > 0) {
      details.push({
        label: 'Concepts left',
        value: leftList.slice(0, 3).join(', ') + (leftList.length > 3 ? ` (+${leftList.length - 3} more)` : ''),
        tone: isDrop ? 'warning' : 'default',
      })
    }
    if (meta.rollingAvg) details.push({ label: '7-day avg rating', value: `${meta.rollingAvg}/10` })
    if (Array.isArray(meta.improvements) && meta.improvements.length > 0) {
      bullets = meta.improvements.map((s: any) => `Focus next on: ${String(s)}`)
    }
    if (ev.module_id) {
      actionLabel = 'Review lesson'
      actionHref = `/dashboard/${userId}/class/${ev.module_id}`
    }
  } else if (reasonCode === 'early_class_walkout') {
    const durationMin = Number(meta.durationMinutes || 1)
    const total = Number(meta.totalConcepts || 1)
    const leftList = Array.isArray(meta.conceptsLeft) ? meta.conceptsLeft.filter(Boolean).map(String) : []
    reasonHeadline = 'Left live class early before completing any concept'
    reasonExplanation = `You exited after ${durationMin} min with 0 of ${total} concepts mastered, deducting ${Math.abs(delta)} FP.`
    details.push({ label: 'Class time', value: `${durationMin} min`, tone: 'warning' })
    details.push({ label: 'Concepts done', value: `0 of ${total} (0%)`, tone: 'danger' })
    if (leftList.length > 0) {
      details.push({
        label: 'Concepts left',
        value: leftList.slice(0, 3).join(', ') + (leftList.length > 3 ? ` (+${leftList.length - 3} more)` : ''),
      })
    }
    if (ev.module_id) {
      actionLabel = 'Finish lesson'
      actionHref = `/dashboard/${userId}/class/${ev.module_id}`
    }
  } else if (reasonCode === 'daily_checkin_reward') {
    reasonHeadline = `Daily check-in streak (Day ${meta.streak || 1})`
    reasonExplanation = `You checked in on Day ${meta.streak || 1} of your streak${meta.tokens ? ` and unlocked +${meta.tokens} Study Token(s)` : ''}.`
    if (meta.streak) details.push({ label: 'Streak day', value: `Day ${meta.streak}`, tone: 'success' })
    if (meta.tokens) details.push({ label: 'Bonus tokens', value: `+${meta.tokens}`, tone: 'success' })
    actionLabel = 'View streak & progress'
    actionHref = `/dashboard/${userId}/progress`
  } else if (reasonCode === 'recovery_quest_bonus') {
    reasonHeadline = 'Recovery Quest completed'
    reasonExplanation = `You caught up on your missed class from ${meta.recoveredFromDate || 'earlier'} with 75%+ mastery and recovered ${delta} FP.`
  } else if (reasonCode === 'mock_exam_submitted' || reasonCode === 'practice_paper_submitted' || reasonCode === 'quick_practice_cards_completed') {
    const pct = meta.scorePercent ?? meta.accuracy
    reasonHeadline = 'Practice submission rewarded'
    reasonExplanation = `Submitting your practice work${typeof pct === 'number' ? ` (${pct}%)` : ''} earned +${delta} FP.`
    if (typeof pct === 'number') details.push({ label: 'Score', value: `${pct}%`, tone: 'success' })
    if (meta.examKey) {
      actionLabel = 'View paper'
      actionHref = `/dashboard/${userId}/exam/${encodeURIComponent(String(meta.examKey))}`
    } else {
      actionLabel = 'Open practice'
      actionHref = `/dashboard/${userId}/practice`
    }
  } else if (reasonCode === 'active_class_minutes') {
    const durationMin = Number(meta.durationMinutes || (meta.activeSeconds ? Math.max(1, Math.round(Number(meta.activeSeconds) / 60)) : 0))
    const done = typeof meta.conceptsCompleted === 'number' ? meta.conceptsCompleted : null
    const total = typeof meta.totalConcepts === 'number' ? meta.totalConcepts : null
    const studiedList = Array.isArray(meta.conceptsStudied) ? meta.conceptsStudied.filter(Boolean).map(String) : []
    const leftList = Array.isArray(meta.conceptsLeft) ? meta.conceptsLeft.filter(Boolean).map(String) : []
    reasonHeadline = 'Active classroom study time'
    reasonExplanation = `Sustained interactive learning (${durationMin || 5} min${done !== null && total !== null ? `, ${done}/${total} concepts` : ''}) earned +${delta} FP.`
    if (durationMin > 0) {
      details.push({ label: 'Class time', value: `${durationMin} min` })
    } else if (meta.activeSeconds) {
      details.push({ label: 'Class time', value: `${Math.max(1, Math.round(Number(meta.activeSeconds) / 60))} min` })
    }
    if (done !== null && total !== null && total > 0) {
      details.push({ label: 'Concepts done', value: `${done} of ${total}` })
    }
    if (studiedList.length > 0) {
      details.push({ label: 'What studied', value: studiedList.slice(0, 3).join(', ') })
    }
    if (leftList.length > 0) {
      details.push({ label: 'Concepts left', value: leftList.slice(0, 3).join(', ') })
    }
    if (ev.module_id) {
      actionLabel = 'Open lesson'
      actionHref = `/dashboard/${userId}/class/${ev.module_id}`
    }
  } else if (reasonCode === 'module_completed' || reasonCode === 'mastery_quiz') {
    const score = typeof meta.score === 'number' ? Math.round(meta.score) : null
    reasonHeadline = reasonCode === 'module_completed' ? 'Chapter module completed' : 'Mastery quiz completed'
    reasonExplanation =
      reasonCode === 'module_completed'
        ? `Finishing this chapter module${score !== null ? ` with ${score}% mastery` : ''} awarded +${delta} FP.`
        : `Scoring ${score !== null ? `${score}%` : ''} on the chapter mastery quiz awarded +${delta} FP.`
    if (score !== null) {
      details.push({ label: 'Quiz score', value: `${score}%`, tone: score >= 75 ? 'success' : 'default' })
    }
    if (ev.module_id) {
      actionLabel = 'Review lesson'
      actionHref = `/dashboard/${userId}/class/${ev.module_id}`
    }
  } else if (reasonCode === 'daily_streak_bonus') {
    reasonHeadline = `${meta.streak || 3}-day active study streak`
    reasonExplanation = `Studying consistently for ${meta.streak || 3} consecutive days earned a +${delta} FP bonus.`
    if (meta.streak) details.push({ label: 'Streak length', value: `${meta.streak} days`, tone: 'success' })
    actionLabel = 'View streak & progress'
    actionHref = `/dashboard/${userId}/progress`
  } else if (reasonCode === 'same_day_schedule_match') {
    reasonHeadline = 'Completed scheduled class on time'
    reasonExplanation = `Finishing your planned Day ${meta.dayNumber || ''} session on schedule earned +${delta} FP.`.replace(/\s+/g, ' ')
    if (meta.dayNumber) details.push({ label: 'Schedule day', value: `Day ${meta.dayNumber}`, tone: 'success' })
    actionLabel = 'Open schedule'
    actionHref = `/dashboard/${userId}/schedule`
  }

  return {
    id: `fp:${ev.id}`,
    category: isDrop ? 'focus_drop' : 'focus_gain',
    severity: isDrop ? 'alert' : 'positive',
    title: cleanTitle,
    summary: isDrop ? `Focus Points reduced by ${Math.abs(delta)} FP — click to inspect reason` : `Earned ${deltaLabel} toward your class standing`,
    timestamp: ev.created_at,
    istDate: ev.ist_date || undefined,
    deltaLabel,
    reasonHeadline,
    reasonExplanation,
    details,
    bullets,
    actionLabel,
    actionHref,
  }
}

export function buildTokenNotification(
  tx: {
    id: string
    transaction_type: 'grant' | 'expire' | 'spend' | 'refund' | string
    token_delta: number
    metadata?: Record<string, any> | null
    created_at: string
  },
  userId: string
): NotificationItem {
  const delta = Math.round(Number(tx.token_delta || 0))
  const absDelta = Math.abs(delta)
  const meta = (tx.metadata && typeof tx.metadata === 'object' ? tx.metadata : {}) as Record<string, any>
  const unit = absDelta === 1 ? 'token' : 'tokens'
  const deltaLabel = `${delta > 0 ? `+${delta}` : delta} ${unit}`

  const txType = String(tx.transaction_type || (delta >= 0 ? 'grant' : 'spend'))
  const isExpire = txType === 'expire'
  const isRefund = txType === 'refund'

  let title = isExpire
    ? 'Study tokens expired'
    : isRefund
      ? 'Study tokens refunded'
      : delta > 0
        ? 'Study tokens credited'
        : 'Study tokens used'
  let summary = isExpire
    ? `${absDelta} ${unit} from a time-limited grant expired`
    : isRefund
      ? `${absDelta} ${unit} returned to your wallet`
      : `${absDelta} ${unit} ${delta > 0 ? 'added to' : 'deducted from'} your wallet`
  let reasonHeadline = isExpire
    ? 'Expired token grant'
    : isRefund
      ? 'Token refund issued'
      : delta > 0
        ? 'Token credit details'
        : 'Where your tokens were used'
  let reasonExplanation = summary
  const details: NotificationDetailRow[] = [
    { label: 'Token change', value: deltaLabel, tone: delta > 0 ? 'success' : isExpire ? 'warning' : 'default' },
    { label: 'Transaction type', value: txType },
  ]

  if (meta.reason === 'crash_course_included_20_tokens') {
    title = 'Crash Course welcome tokens'
    summary = '+20 starter study tokens activated'
    reasonHeadline = 'Crash Course included token grant'
    reasonExplanation = 'Your Crash Course enrollment automatically unlocked 20 starter Study Tokens for flashcards, practice papers, and live tool coaching.'
  } else if (meta.pack_id) {
    const pack = getDashboardTokenPack(meta.pack_id)
    title = pack ? `${pack.name} purchased` : 'Token pack purchased'
    summary = `+${absDelta} tokens credited via Razorpay`
    reasonHeadline = 'Verified Razorpay token top-up'
    reasonExplanation = `${pack ? pack.name : 'Your token pack'} added ${absDelta} non-expiring Study Tokens to your account.`
    if (meta.payment_id) details.push({ label: 'Payment ID', value: String(meta.payment_id) })
    if (meta.order_id) details.push({ label: 'Order ID', value: String(meta.order_id) })
  } else if (meta.reason === 'live_tool_minute') {
    const slug = String(meta.toolSlug || 'study tool').replace(/-/g, ' ')
    title = `Live tutor · ${slug}`
    summary = `${absDelta} ${unit} used for minute ${meta.minuteIndex || 1} live explanation`
    reasonHeadline = 'Live interactive tool coaching'
    reasonExplanation = `1 token per minute was billed for live 1-on-1 AI tutor explanation on ${slug} (minute ${meta.minuteIndex || 1}).`
    details.push({ label: 'Study tool', value: slug })
    if (meta.minuteIndex) details.push({ label: 'Session minute', value: `Minute ${meta.minuteIndex}` })
  } else if (meta.reason === 'sketch_vision') {
    title = 'Sketch Pad AI Vision scan'
    summary = `${absDelta} ${unit} used to analyze your sketch`
    reasonHeadline = 'Handwritten sketch & diagram OCR'
    reasonExplanation = 'Your Sketch Pad drawing or handwritten problem was analyzed by AI Vision to extract steps and solutions.'
    details.push({ label: 'Feature', value: 'Sketch Pad AI Vision' })
  } else if (meta.reason === 'tool_generate') {
    const slug = String(meta.toolSlug || 'study tool').replace(/-/g, ' ')
    title = `Generated ${slug}`
    summary = `${absDelta} ${unit} used${meta.chapterTitle ? ` · ${String(meta.chapterTitle)}` : ''}`
    reasonHeadline = 'Study tool generation'
    reasonExplanation = `Generated ${slug}${meta.chapterTitle ? ` for ${String(meta.chapterTitle)}` : ''}, using ${absDelta} ${unit}.`
    details.push({ label: 'Study tool', value: slug })
    if (meta.chapterTitle) details.push({ label: 'Chapter', value: String(meta.chapterTitle) })
  } else if (meta.reason === 'daily_streak_reward') {
    title = 'Daily streak token reward'
    summary = `Earned +${absDelta} ${unit} on Day ${meta.streak || 11}`
    reasonHeadline = 'Day 11+ consistency reward'
    reasonExplanation = `Maintaining your daily study streak unlocked +${absDelta} bonus ${unit}.`
    if (meta.streak) details.push({ label: 'Streak day', value: `Day ${meta.streak}`, tone: 'success' })
  } else if (meta.reason === 'exemplary_class_mastery') {
    title = 'Exemplary class token reward'
    summary = `Earned +${absDelta} ${unit} for ${meta.rating || 9}/10 full-module mastery`
    reasonHeadline = 'Outstanding class performance bonus'
    reasonExplanation = `Completing all concepts in ${meta.moduleTitle || 'your session'} with a ${meta.rating || 9}/10 tutor rating unlocked +${absDelta} bonus ${unit}.`
    if (meta.moduleTitle) details.push({ label: 'Module', value: String(meta.moduleTitle) })
    if (meta.rating) details.push({ label: 'Tutor rating', value: `${meta.rating}/10`, tone: 'success' })
  }

  return {
    id: `tok:${tx.id}`,
    category: 'token_usage',
    severity: delta > 0 ? 'positive' : isExpire ? 'warning' : 'neutral',
    title,
    summary,
    timestamp: tx.created_at,
    deltaLabel,
    reasonHeadline,
    reasonExplanation,
    details,
    actionLabel: 'Open token wallet',
    actionHref: `/dashboard/${userId}/tokens`,
  }
}

export function buildParentNotificationItem(
  pn: {
    id: string
    kind?: string | null
    module_title?: string | null
    score?: number | null
    sent_to?: string | null
    status?: string | null
    ist_date?: string | null
    metadata?: Record<string, any> | null
    created_at: string
  },
  userId: string
): NotificationItem {
  const kind = String(pn.kind || 'score')
  const status = String(pn.status || 'sent')
  const isFailed = status === 'failed'
  const isDaily = kind === 'daily_digest' || kind === 'daily_digest_preview'
  const isTest = kind === 'test' || kind === 'daily_digest_preview'
  const meta = (pn.metadata && typeof pn.metadata === 'object' ? pn.metadata : {}) as Record<string, any>

  const title = isDaily
    ? `Daily 8:00 PM parent report ${status === 'sent' ? 'sent' : status}`
    : isTest
      ? `Test parent alert ${status === 'sent' ? 'sent' : status}`
      : `Parent notified of ${typeof pn.score === 'number' ? `${pn.score}% score` : 'progress'}`

  const summary = pn.sent_to
    ? `${pn.module_title ? `${pn.module_title} · ` : ''}To ${pn.sent_to}`
    : pn.module_title || 'Parent email update'

  const details: NotificationDetailRow[] = [
    { label: 'Delivery status', value: status.charAt(0).toUpperCase() + status.slice(1), tone: isFailed ? 'danger' : 'success' },
    { label: 'Recipient', value: String(pn.sent_to || 'Parent email') },
  ]
  if (pn.module_title) details.push({ label: 'Subject / Topic', value: String(pn.module_title) })
  if (typeof pn.score === 'number') details.push({ label: 'Reported score', value: `${pn.score}%` })
  if (typeof meta.focusPoints === 'number') details.push({ label: 'Focus Points snapshot', value: String(meta.focusPoints) })
  if (typeof meta.netFocusDelta === 'number') {
    details.push({
      label: 'Daily Focus delta',
      value: `${meta.netFocusDelta >= 0 ? `+${meta.netFocusDelta}` : meta.netFocusDelta} FP`,
      tone: meta.netFocusDelta >= 0 ? 'success' : 'danger',
    })
  }
  if (typeof meta.totalMinutesToday === 'number') details.push({ label: 'Study time reported', value: `${meta.totalMinutesToday} min` })
  if (typeof meta.tokensUsedToday === 'number') details.push({ label: 'Tokens used reported', value: String(meta.tokensUsedToday) })

  return {
    id: `parent:${pn.id}`,
    category: 'parent_alert',
    severity: isFailed ? 'warning' : 'neutral',
    title,
    summary,
    timestamp: pn.created_at,
    istDate: pn.ist_date || undefined,
    deltaLabel: status === 'sent' ? 'Sent' : status === 'failed' ? 'Failed' : 'Skipped',
    reasonHeadline: isDaily ? 'Automated 8:00 PM IST Parent Summary' : 'Parent Score Notification Receipt',
    reasonExplanation: isFailed
      ? `Attempted to email ${pn.sent_to || 'your parent'} but delivery failed. Check mail settings or parent email address.`
      : `Sent ${isDaily ? 'your daily study summary' : 'a score update'} to ${pn.sent_to || 'your verified parent email'}.`,
    details,
    actionLabel: 'Manage parent updates',
    actionHref: `/dashboard/${userId}/settings?tab=parent`,
  }
}

export function buildLeaderboardNotifications(params: {
  userId: string
  cohortLabel: string
  myRank: number
  myWeeklyFp: number
  myFocusPoints: number
  cohortRows: Array<{
    id: string
    full_name?: string | null
    weekly_focus_points?: number | null
    focus_points?: number | null
    avg_tutor_rating?: number | null
    current_streak?: number | null
    updated_at?: string | null
  }>
  recentNegativeEvents?: Array<{ delta: number; title: string; created_at: string }>
  meUpdatedAt?: string | null
}): NotificationItem[] {
  const { userId, cohortLabel, myRank, myWeeklyFp, myFocusPoints, cohortRows, recentNegativeEvents = [], meUpdatedAt } = params
  if (!cohortRows.length) return []

  const items: NotificationItem[] = []
  const latestDrop = recentNegativeEvents[0] || null
  const recentThresholdMs = Date.now() - 72 * 60 * 60 * 1000

  if (myRank > 1) {
    // Immediate peer directly ahead (rank myRank - 1) plus up to 1 other close rival ahead
    const peersAhead = cohortRows.slice(0, Math.min(cohortRows.length, myRank - 1))
    const directAhead = peersAhead[peersAhead.length - 1]
    const candidates = [directAhead]
    if (peersAhead.length >= 2) {
      const twoAhead = peersAhead[peersAhead.length - 2]
      const twoUpdated = twoAhead.updated_at ? new Date(twoAhead.updated_at).getTime() : 0
      if (twoUpdated >= recentThresholdMs) {
        candidates.push(twoAhead)
      }
    }

    candidates.forEach((peer, idx) => {
      if (!peer) return
      const peerRank = myRank - 1 - idx
      const peerName = formatPrivacySafeDisplayName(peer.full_name)
      const peerWeekly = Number(peer.weekly_focus_points ?? 0)
      const peerTotal = Number(peer.focus_points ?? 100)
      const weeklyGap = Math.max(0, peerWeekly - myWeeklyFp)
      const totalGap = Math.max(0, peerTotal - myFocusPoints)
      const peerUpdatedAt = peer.updated_at || meUpdatedAt || new Date().toISOString()
      const hadDrop = Boolean(latestDrop && new Date(latestDrop.created_at).getTime() >= recentThresholdMs)
      const peerRecentlyActive = Boolean(
        peer.updated_at &&
          new Date(peer.updated_at).getTime() >= recentThresholdMs &&
          (!meUpdatedAt || new Date(peer.updated_at).getTime() > new Date(meUpdatedAt).getTime())
      )
      const isSurpassed = idx === 0 && (hadDrop || peerRecentlyActive)
      const isTiedWeekly = weeklyGap === 0
      const gapBadge = isTiedWeekly ? `#${peerRank} (Tie)` : `#${peerRank} (+${weeklyGap} FP)`
      const gapPhrase = isTiedWeekly
        ? `tied at ${peerWeekly} weekly FP (leads by ${totalGap} all-time FP)`
        : `${weeklyGap} FP ahead`
      const pointsToPass = isTiedWeekly ? 1 : weeklyGap + 1

      items.push({
        id: `lb:ahead:${peerRank}:${peerName}`,
        category: 'leaderboard',
        severity: idx === 0 ? 'warning' : 'neutral',
        title: isSurpassed
          ? `${peerName} surpassed you to #${peerRank}`
          : `${peerName} is ahead at #${peerRank}`,
        summary: isTiedWeekly
          ? `Tied at ${peerWeekly} weekly FP in ${cohortLabel} · You are #${myRank}`
          : `${weeklyGap} FP ahead in ${cohortLabel} · You are #${myRank}`,
        timestamp: hadDrop && latestDrop ? latestDrop.created_at : peerUpdatedAt,
        deltaLabel: gapBadge,
        reasonHeadline: hadDrop
          ? 'Leaderboard position shifted after Focus drop'
          : peerRecentlyActive
            ? 'Classmate gained Focus Points ahead of you'
            : 'Live class leaderboard gap',
        reasonExplanation: hadDrop && latestDrop
          ? `After losing ${Math.abs(latestDrop.delta)} FP (${latestDrop.title}), ${peerName} sits at #${peerRank} with ${peerWeekly} weekly FP (${gapPhrase} vs your ${myWeeklyFp} FP).`
          : `${peerName} currently holds rank #${peerRank} in ${cohortLabel} with ${peerWeekly} weekly FP (${gapPhrase} vs your #${myRank} standing).`,
        details: [
          { label: 'Peer ahead', value: `${peerName} (#${peerRank})` },
          { label: 'Your rank', value: `#${myRank}` },
          {
            label: 'Weekly gap',
            value: isTiedWeekly ? `Tied at ${myWeeklyFp} FP (all-time tiebreaker)` : `${weeklyGap} FP to overtake`,
            tone: 'warning',
          },
          { label: 'All-time FP', value: `${peerTotal} vs your ${myFocusPoints} (${totalGap > 0 ? `${totalGap} behind` : 'you lead all-time'})` },
          ...(peer.avg_tutor_rating != null ? [{ label: 'Peer avg rating', value: `${Number(peer.avg_tutor_rating).toFixed(1)}/10` }] : []),
        ],
        bullets: [
          `Earn ${pointsToPass} Focus Point${pointsToPass === 1 ? '' : 's'} via a focused live class (+12–20 FP) or 80%+ practice paper (+15 FP) to overtake #${peerRank}.`,
        ],
        actionLabel: 'Open leaderboard',
        actionHref: `/dashboard/${userId}/leaderboard`,
      })
    })
  } else if (cohortRows.length > 1) {
    const second = cohortRows[1]
    const secondName = formatPrivacySafeDisplayName(second.full_name)
    const lead = Math.max(0, myWeeklyFp - Number(second.weekly_focus_points ?? 0))
    const anchorTs = meUpdatedAt || second.updated_at || `${toISTDateString()}T08:00:00+05:30`
    items.push({
      id: `lb:leader:${cohortLabel}`,
      category: 'leaderboard',
      severity: 'positive',
      title: `You lead ${cohortLabel} at #1`,
      summary: `${lead} FP ahead of #2 (${secondName})`,
      timestamp: anchorTs,
      deltaLabel: '#1 Rank',
      reasonHeadline: 'Top of your class leaderboard',
      reasonExplanation: `You hold #1 in ${cohortLabel} with ${myWeeklyFp} weekly Focus Points, leading ${secondName} by ${lead} FP.`,
      details: [
        { label: 'Your rank', value: `#1 of ${cohortRows.length}`, tone: 'success' },
        { label: 'Weekly Focus Points', value: String(myWeeklyFp) },
        { label: 'Lead over #2', value: `+${lead} FP` },
      ],
      actionLabel: 'View leaderboard',
      actionHref: `/dashboard/${userId}/leaderboard`,
    })
  }

  return items
}

export function buildTutorRemarkNotification(
  log: {
    id: string
    syllabus_module_id?: string | null
    notes?: string | null
    tutor_rating?: number | null
    tutor_remark?: string | null
    strengths?: string[] | null
    improvements?: string[] | null
    conduct_flags?: number | null
    duration_minutes?: number | null
    metadata?: Record<string, any> | null
    completed_at?: string | null
  },
  userId: string
): NotificationItem {
  const rating = Number(log.tutor_rating || 0)
  const isLow = rating > 0 && rating <= 5
  const remark = String(log.tutor_remark || '').trim()
  const strengths = Array.isArray(log.strengths) ? log.strengths.filter(Boolean) : []
  const improvements = Array.isArray(log.improvements) ? log.improvements.filter(Boolean) : []
  const meta = (log.metadata && typeof log.metadata === 'object' ? log.metadata : {}) as Record<string, any>
  const done = typeof meta.conceptsCompleted === 'number' ? meta.conceptsCompleted : null
  const total = typeof meta.totalConcepts === 'number' ? meta.totalConcepts : null
  const pct = typeof meta.completionPercent === 'number' ? meta.completionPercent : null
  const studiedList = Array.isArray(meta.conceptsStudied) ? meta.conceptsStudied.filter(Boolean).map(String) : []
  const leftList = Array.isArray(meta.conceptsLeft) ? meta.conceptsLeft.filter(Boolean).map(String) : []

  const details: NotificationDetailRow[] = []
  if (rating > 0) {
    details.push({
      label: 'Tutor rating',
      value: `${rating}/10`,
      tone: rating >= 8 ? 'success' : isLow ? 'danger' : 'default',
    })
  }
  if (log.duration_minutes) {
    details.push({ label: 'Class time', value: `${log.duration_minutes} min` })
  }
  if (done !== null && total !== null && total > 0) {
    details.push({
      label: 'Concepts done',
      value: `${done} of ${total}${pct !== null ? ` (${pct}%)` : ''}`,
      tone: done === 0 ? 'warning' : done >= total ? 'success' : 'default',
    })
  }
  if (studiedList.length > 0) {
    details.push({
      label: 'What studied',
      value: studiedList.slice(0, 3).join(', ') + (studiedList.length > 3 ? ` (+${studiedList.length - 3} more)` : ''),
    })
  } else if (done === 0) {
    details.push({ label: 'What studied', value: 'None completed' })
  }
  if (leftList.length > 0) {
    details.push({
      label: 'Concepts left',
      value: leftList.slice(0, 3).join(', ') + (leftList.length > 3 ? ` (+${leftList.length - 3} more)` : ''),
    })
  }
  if (log.conduct_flags && log.conduct_flags > 0) {
    details.push({ label: 'Conduct warnings', value: String(log.conduct_flags), tone: 'danger' })
  }

  const bullets: string[] = [
    ...strengths.map((s) => `Strength: ${s}`),
    ...improvements.map((s) => `Improve next: ${s}`),
  ]

  return {
    id: `remark:${log.id}`,
    category: 'tutor_remark',
    severity: isLow ? 'warning' : rating >= 8 ? 'positive' : 'neutral',
    title: rating > 0 ? `Tutor remark · Rated ${rating}/10` : 'End-of-class tutor remark',
    summary: remark || String(log.notes || 'Session evaluation saved'),
    timestamp: log.completed_at || new Date().toISOString(),
    deltaLabel: rating > 0 ? `${rating}/10` : undefined,
    reasonHeadline: 'Live class evaluation from your AI tutor',
    reasonExplanation: remark || 'Your tutor logged feedback for this classroom session.',
    details,
    bullets: bullets.length > 0 ? bullets : undefined,
    actionLabel: log.syllabus_module_id ? 'Open lesson' : 'View progress',
    actionHref: log.syllabus_module_id
      ? `/dashboard/${userId}/class/${log.syllabus_module_id}`
      : `/dashboard/${userId}/progress`,
  }
}

export function buildExamAttemptNotification(
  attempt: {
    id: string
    exam_key: string
    exam_title?: string | null
    subject?: string | null
    mode?: string | null
    status?: string | null
    score_percent?: number | null
    earned_marks?: number | null
    started_at?: string | null
    submitted_at?: string | null
    updated_at?: string | null
  },
  userId: string,
  nowMs: number = Date.now()
): NotificationItem | null {
  const title = String(attempt.exam_title || attempt.exam_key || 'Practice paper')
  const modeLabel = attempt.mode === 'exam' ? 'Mock exam' : 'Practice paper'

  if (attempt.status === 'submitted') {
    const score = typeof attempt.score_percent === 'number' ? Math.round(attempt.score_percent) : null
    const isStrong = score !== null && score >= 75
    const isLow = score !== null && score < 50
    const details: NotificationDetailRow[] = [
      { label: 'Paper', value: title },
      { label: 'Type', value: modeLabel },
    ]
    if (attempt.subject) details.push({ label: 'Subject', value: attempt.subject })
    if (score !== null) {
      details.push({ label: 'Score', value: `${score}%`, tone: isStrong ? 'success' : isLow ? 'danger' : 'default' })
    }
    if (typeof attempt.earned_marks === 'number') {
      details.push({ label: 'Marks earned', value: String(attempt.earned_marks) })
    }

    return {
      id: `exam:${attempt.id}`,
      category: 'exam_score',
      severity: isStrong ? 'positive' : isLow ? 'warning' : 'neutral',
      title: `${modeLabel} scored${score !== null ? ` · ${score}%` : ''}`,
      summary: `${title}${attempt.subject ? ` (${attempt.subject})` : ''}`,
      timestamp: attempt.submitted_at || attempt.updated_at || new Date().toISOString(),
      deltaLabel: score !== null ? `${score}%` : 'Submitted',
      reasonHeadline: `${modeLabel} result recorded`,
      reasonExplanation:
        score !== null
          ? `You scored ${score}% on ${title}. ${score >= 80 ? 'High accuracy awarded +15 Focus Points.' : 'Submitting earned +8 Focus Points.'}`
          : `${title} was submitted and saved to your exam history.`,
      details,
      actionLabel: 'Review paper',
      actionHref: `/dashboard/${userId}/exam/${encodeURIComponent(attempt.exam_key)}`,
    }
  }

  // Warn if an in-progress paper has been sitting idle > 30m so the student avoids -5 FP abandonment
  const updatedMs = attempt.updated_at ? new Date(attempt.updated_at).getTime() : 0
  if (attempt.status === 'in_progress' && updatedMs > 0 && nowMs - updatedMs >= 30 * 60 * 1000) {
    return {
      id: `exam:wip:${attempt.id}`,
      category: 'exam_score',
      severity: 'warning',
      title: `Finish ${title} before idle penalty`,
      summary: 'Attempt left in progress — submit to keep Focus Points',
      timestamp: attempt.updated_at || new Date().toISOString(),
      deltaLabel: 'In progress',
      reasonHeadline: 'Unfinished attempt reminder',
      reasonExplanation: `Your ${modeLabel.toLowerCase()} "${title}" is still in progress. Idle attempts over 2 hours risk a -5 FP abandonment deduction.`,
      details: [
        { label: 'Paper', value: title },
        { label: 'Status', value: 'In progress', tone: 'warning' },
      ],
      actionLabel: 'Resume paper',
      actionHref: `/dashboard/${userId}/exam/${encodeURIComponent(attempt.exam_key)}`,
    }
  }

  return null
}

export function buildTipNotifications(params: {
  userId: string
  activeRecoveryQuest: NotificationsSummary['activeRecoveryQuest']
  tokenBalance: number
  streakDays: number
  claimedCheckinToday: boolean
  hasParentEmail: boolean
  improvements: string[]
  memories: Array<{ id: string; content?: string; memory_text?: string; memory_type?: string; created_at: string }>
  todayIst?: string
  recoveryTimestamp?: string | null
  latestRemarkTimestamp?: string | null
  latestTokenTimestamp?: string | null
  profileUpdatedAt?: string | null
  needsReviewModules?: Array<{ id: string; syllabus_module_id: string; title: string; updatedAt: string }>
}): NotificationItem[] {
  const tips: NotificationItem[] = []
  const istDay = params.todayIst || toISTDateString()
  const dayStartIst = `${istDay}T06:00:00+05:30`

  if (params.activeRecoveryQuest) {
    tips.push({
      id: `tip:recovery:${params.activeRecoveryQuest.istDate}`,
      category: 'tip',
      severity: 'warning',
      title: `Tip: Recover +${params.activeRecoveryQuest.bonusPoints} Focus Points`,
      summary: `Finish ${params.activeRecoveryQuest.subject} (${params.activeRecoveryQuest.chapterLabel}) within 48h`,
      timestamp: params.recoveryTimestamp || `${params.activeRecoveryQuest.istDate}T20:00:00+05:30`,
      deltaLabel: `+${params.activeRecoveryQuest.bonusPoints} FP quest`,
      reasonHeadline: '48-hour Recovery Quest available',
      reasonExplanation: `Completing your missed ${params.activeRecoveryQuest.subject} session and scoring 75%+ on its quiz within 48 hours restores +${params.activeRecoveryQuest.bonusPoints} Focus Points.`,
      details: [
        { label: 'Subject', value: params.activeRecoveryQuest.subject },
        { label: 'Chapter', value: params.activeRecoveryQuest.chapterLabel },
        { label: 'Reward', value: `+${params.activeRecoveryQuest.bonusPoints} FP`, tone: 'success' },
      ],
      actionLabel: 'Go to schedule',
      actionHref: `/dashboard/${params.userId}/schedule`,
    })
  }

  if (!params.claimedCheckinToday) {
    tips.push({
      id: `tip:checkin:${istDay}`,
      category: 'tip',
      severity: 'neutral',
      title: 'Tip: Claim today’s daily check-in',
      summary:
        params.streakDays >= 10
          ? `Day ${params.streakDays + 1} unlocks Focus Points + Study Tokens`
          : `Keep your ${params.streakDays}d streak alive (${Math.max(1, 11 - params.streakDays)}d to token rewards)`,
      timestamp: dayStartIst,
      deltaLabel: 'Daily reward',
      reasonHeadline: 'Daily streak momentum',
      reasonExplanation:
        'Claiming your check-in on Progress keeps your consecutive streak unbroken. Starting Day 11, every daily check-in also awards free Study Tokens.',
      details: [
        { label: 'Current streak', value: `${params.streakDays} day(s)` },
        { label: 'Token unlock', value: params.streakDays >= 11 ? 'Active' : `Day 11 (${Math.max(0, 11 - params.streakDays)}d left)` },
      ],
      actionLabel: 'Claim on Progress',
      actionHref: `/dashboard/${params.userId}/progress`,
    })
  }

  if (params.tokenBalance <= 3) {
    tips.push({
      id: 'tip:low-tokens',
      category: 'tip',
      severity: 'warning',
      title: `Tip: Low token balance (${params.tokenBalance} left)`,
      summary: 'Top up or reach an 11-day streak before generating papers',
      timestamp: params.latestTokenTimestamp || params.profileUpdatedAt || dayStartIst,
      deltaLabel: `${params.tokenBalance} tokens`,
      reasonHeadline: 'Study token balance running low',
      reasonExplanation: `You currently have ${params.tokenBalance} Study Token(s). Practice papers take 3 tokens and live tool explanations take 1 token/minute.`,
      details: [{ label: 'Remaining balance', value: `${params.tokenBalance} tokens`, tone: 'warning' }],
      actionLabel: 'Open token store',
      actionHref: `/dashboard/${params.userId}/tokens`,
    })
  }

  if (params.improvements.length > 0) {
    const topImprovements = Array.from(new Set(params.improvements)).slice(0, 3)
    tips.push({
      id: `tip:tutor-improvements:${topImprovements[0].slice(0, 24)}`,
      category: 'tip',
      severity: 'neutral',
      title: 'Tip: Tutor’s top focus areas for you',
      summary: topImprovements[0],
      timestamp: params.latestRemarkTimestamp || dayStartIst,
      deltaLabel: `${topImprovements.length} focus area${topImprovements.length > 1 ? 's' : ''}`,
      reasonHeadline: 'Based on your recent live tutor remarks',
      reasonExplanation: 'Your AI tutor flagged these specific habits or concepts to sharpen in your next study block.',
      details: [{ label: 'Source', value: 'Recent classroom evaluations' }],
      bullets: topImprovements,
      actionLabel: 'Practice weak topics',
      actionHref: `/dashboard/${params.userId}/practice`,
    })
  }

  if (params.needsReviewModules && params.needsReviewModules.length > 0) {
    const firstMod = params.needsReviewModules[0]
    tips.push({
      id: `tip:needs-review:${firstMod.syllabus_module_id}`,
      category: 'tip',
      severity: 'warning',
      title: `Tip: Revise ${firstMod.title}`,
      summary: 'Marked as needing review — a quick recap locks in mastery',
      timestamp: firstMod.updatedAt || dayStartIst,
      deltaLabel: 'Revision due',
      reasonHeadline: 'Chapter flagged for revision',
      reasonExplanation: `${firstMod.title} is currently marked for review. Revisit the chalkboard notes and complete the mastery quiz to boost your Focus Points.`,
      details: [{ label: 'Module', value: firstMod.title }],
      actionLabel: 'Revise chapter',
      actionHref: `/dashboard/${params.userId}/class/${firstMod.syllabus_module_id}`,
    })
  }

  const latestMemory = params.memories[0]
  if (latestMemory) {
    const text = String(latestMemory.memory_text || latestMemory.content || '').trim()
    if (text) {
      tips.push({
        id: `tip:memory:${latestMemory.id}`,
        category: 'tip',
        severity: 'neutral',
        title: 'Tutor insight remembered from class',
        summary: text.length > 110 ? `${text.slice(0, 107)}...` : text,
        timestamp: latestMemory.created_at || dayStartIst,
        deltaLabel: 'Memory',
        reasonHeadline: 'Pinned AI Tutor observation',
        reasonExplanation: text,
        details: [
          { label: 'Type', value: String(latestMemory.memory_type || 'learning insight').replace(/_/g, ' ') },
        ],
        actionLabel: 'Open tools',
        actionHref: `/dashboard/${params.userId}/tools`,
      })
    }
  }

  if (!params.hasParentEmail) {
    tips.push({
      id: 'tip:parent-email',
      category: 'tip',
      severity: 'neutral',
      title: 'Tip: Enable 8:00 PM parent study reports',
      summary: 'Add a parent email in Settings for daily Focus & score summaries',
      timestamp: params.profileUpdatedAt || dayStartIst,
      deltaLabel: 'Optional',
      reasonHeadline: 'Parent notifications are currently off',
      reasonExplanation: 'Adding and verifying a parent email enables automatic 8:00 PM IST progress reports and quiz score alerts.',
      details: [{ label: 'Current status', value: 'Not configured' }],
      actionLabel: 'Configure in Settings',
      actionHref: `/dashboard/${params.userId}/settings?tab=parent`,
    })
  }

  return tips
}

export function computeNotificationCounts(
  items: NotificationItem[]
): Record<NotificationFilterId, number> {
  const counts: Record<NotificationFilterId, number> = {
    all: items.length,
    focus_drop: 0,
    focus_gain: 0,
    leaderboard: 0,
    token_usage: 0,
    parent_alert: 0,
    tutor_remark: 0,
    exam_score: 0,
    tip: 0,
  }
  for (const item of items) {
    counts[item.category] = (counts[item.category] || 0) + 1
  }
  return counts
}

export function sortNotifications(items: NotificationItem[]): NotificationItem[] {
  return [...items].sort((a, b) => {
    const ta = new Date(a.timestamp).getTime() || 0
    const tb = new Date(b.timestamp).getTime() || 0
    if (tb !== ta) return tb - ta
    // Keep alerts first on identical timestamps
    if (a.severity === 'alert' && b.severity !== 'alert') return -1
    if (b.severity === 'alert' && a.severity !== 'alert') return 1
    return a.id.localeCompare(b.id)
  })
}

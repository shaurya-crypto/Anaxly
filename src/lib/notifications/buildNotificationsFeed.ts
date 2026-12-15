import 'server-only'

import { createAdminClient } from '@/utils/supabase/admin'
import { toISTDateString } from '@/lib/focus/focusScoring'
import {
  buildExamAttemptNotification,
  buildFocusEventNotification,
  buildLeaderboardNotifications,
  buildParentNotificationItem,
  buildTipNotifications,
  buildTokenNotification,
  buildTutorRemarkNotification,
  computeNotificationCounts,
  sortNotifications,
  type NotificationItem,
  type NotificationsFeedPayload,
} from './notificationTypes'

function shiftISTDate(istDate: string, deltaDays: number): string {
  const dt = new Date(`${istDate}T00:00:00+05:30`)
  dt.setUTCDate(dt.getUTCDate() + deltaDays)
  return toISTDateString(dt)
}

export async function buildNotificationsFeed(user: {
  id: string
  email?: string | null
}): Promise<NotificationsFeedPayload> {
  const admin = createAdminClient()
  const email = (user.email || '').trim().toLowerCase()
  const todayIst = toISTDateString()
  const twoDaysAgoIst = shiftISTDate(todayIst, -2)
  const sevenDaysAgoIso = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()

  const { data: meProfile, error: meErr } = await admin
    .from('profiles')
    .select(
      'id, full_name, class_level, target_board, focus_points, weekly_focus_points, avg_tutor_rating, current_streak, token_balance, parent_email, updated_at'
    )
    .eq('id', user.id)
    .maybeSingle()

  if (meErr) {
    console.warn('[NotificationsFeed] profile query error:', meErr.message)
  }

  const classLevel = meProfile?.class_level || null
  const board = meProfile?.target_board || null

  let cohortQuery = admin
    .from('profiles')
    .select(
      'id, full_name, class_level, target_board, focus_points, weekly_focus_points, avg_tutor_rating, current_streak, updated_at'
    )
    .order('weekly_focus_points', { ascending: false })
    .order('focus_points', { ascending: false })
    .limit(50)

  if (classLevel) cohortQuery = cohortQuery.eq('class_level', classLevel)
  if (board) cohortQuery = cohortQuery.eq('target_board', board)

  const safeEmail = email.replace(/[",()]/g, '')
  const tokenFilter = safeEmail ? `user_id.eq.${user.id},email.eq."${safeEmail}"` : `user_id.eq.${user.id}`

  const [
    focusRes,
    tokenRes,
    totalSpendRes,
    parentRes,
    remarksRes,
    examsRes,
    quizProgressRes,
    memoriesRes,
    cohortRes,
  ] = await Promise.all([
    admin
      .from('focus_point_events')
      .select('id, ist_date, delta, category, reason_code, title, module_id, metadata, created_at')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(40),
    admin
      .from('waitlist_token_transactions')
      .select('id, transaction_type, token_delta, metadata, created_at')
      .or(tokenFilter)
      .order('created_at', { ascending: false })
      .limit(25),
    admin
      .from('waitlist_token_transactions')
      .select('token_delta')
      .or(tokenFilter)
      .lt('token_delta', 0),
    admin
      .from('parent_notifications')
      .select('id, kind, module_id, module_title, score, sent_to, status, ist_date, metadata, created_at')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(20),
    admin
      .from('study_session_logs')
      .select(
        'id, syllabus_module_id, scheduled_date, duration_minutes, notes, tutor_rating, tutor_remark, strengths, improvements, conduct_flags, metadata, completed_at'
      )
      .eq('user_id', user.id)
      .not('tutor_remark', 'is', null)
      .order('completed_at', { ascending: false })
      .limit(15),
    admin
      .from('mock_exam_attempts')
      .select(
        'id, exam_key, exam_title, subject, mode, status, score_percent, earned_marks, started_at, submitted_at, updated_at'
      )
      .eq('user_id', user.id)
      .order('updated_at', { ascending: false })
      .limit(15),
    admin
      .from('user_progress')
      .select('id, syllabus_module_id, status, score, completed_at, started_at, struggle_areas, syllabus_modules(title)')
      .eq('user_id', user.id)
      .or('score.not.is.null,status.eq.needs_review')
      .order('completed_at', { ascending: false, nullsFirst: false })
      .limit(15),
    admin
      .from('ai_user_memories')
      .select('*')
      .eq('user_id', user.id)
      .order('importance_score', { ascending: false })
      .limit(8),
    cohortQuery,
  ])

  const focusEvents = focusRes.data || []
  const tokenTxs = tokenRes.data || []
  const totalSpendRows = totalSpendRes.data || []
  const parentNotifs = parentRes.data || []
  const sessionRemarks = remarksRes.data || []
  const examAttempts = examsRes.data || []
  const quizProgress = quizProgressRes.data || []
  const memories = memoriesRes.data || []
  const cohortRows = cohortRes.data || []

  for (const [label, res] of [
    ['focus', focusRes],
    ['tokens', tokenRes],
    ['tokens_total', totalSpendRes],
    ['parent', parentRes],
    ['remarks', remarksRes],
    ['exams', examsRes],
    ['progress', quizProgressRes],
    ['memories', memoriesRes],
    ['cohort', cohortRes],
  ] as const) {
    if (res.error) {
      console.warn(`[NotificationsFeed] ${label} query error:`, res.error.message)
    }
  }

  // Detect active Recovery Quest & whether today's daily check-in was claimed
  const sortedFocusAsc = [...focusEvents].sort(
    (a: any, b: any) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
  )
  let activeRecoveryQuest: {
    subject: string
    chapterLabel: string
    istDate: string
    bonusPoints: number
  } | null = null
  let recoveryTimestamp: string | null = null
  let claimedCheckinToday = false
  for (const ev of sortedFocusAsc) {
    if (ev.reason_code === 'daily_checkin_reward' && ev.ist_date === todayIst) {
      claimedCheckinToday = true
    }
    if (ev.reason_code === 'missed_scheduled_lecture' && ev.ist_date >= twoDaysAgoIst) {
      activeRecoveryQuest = {
        subject: String(ev.metadata?.subject || 'Crash Course'),
        chapterLabel: String(ev.metadata?.chapterLabel || ev.title),
        istDate: ev.ist_date,
        bonusPoints: 10,
      }
      recoveryTimestamp = ev.created_at || null
    } else if (ev.reason_code === 'recovery_quest_bonus') {
      activeRecoveryQuest = null
      recoveryTimestamp = null
    }
  }

  let myRank = cohortRows.findIndex((r: any) => r.id === user.id) + 1
  if (myRank === 0) {
    myRank = meProfile ? cohortRows.length + 1 : Math.max(1, cohortRows.length)
  }
  const cohortLabel = [classLevel, board].filter(Boolean).join(' · ') || 'All students'

  const items: NotificationItem[] = []

  for (const ev of focusEvents) {
    items.push(buildFocusEventNotification(ev, user.id))
  }

  for (const tx of tokenTxs) {
    items.push(buildTokenNotification(tx, user.id))
  }

  for (const pn of parentNotifs) {
    items.push(buildParentNotificationItem(pn, user.id))
  }

  for (const log of sessionRemarks) {
    items.push(buildTutorRemarkNotification(log, user.id))
  }

  for (const attempt of examAttempts) {
    const built = buildExamAttemptNotification(attempt, user.id)
    if (built) items.push(built)
  }

  // Include mastery quiz scores from user_progress (module-level quizzes)
  for (const qp of quizProgress) {
    if (typeof qp.score !== 'number') continue
    const modRel = Array.isArray(qp.syllabus_modules) ? qp.syllabus_modules[0] : qp.syllabus_modules
    const modTitle = modRel?.title || 'Chapter mastery quiz'
    const score = Math.round(qp.score)
    items.push({
      id: `quiz:${qp.id}`,
      category: 'exam_score',
      severity: score >= 75 ? 'positive' : score < 50 ? 'warning' : 'neutral',
      title: `Mastery quiz scored · ${score}%`,
      summary: modTitle,
      timestamp: qp.completed_at || qp.started_at || new Date().toISOString(),
      deltaLabel: `${score}%`,
      reasonHeadline: 'Chapter mastery quiz result',
      reasonExplanation: `You scored ${score}% on the mastery quiz for ${modTitle}.`,
      details: [
        { label: 'Module', value: modTitle },
        { label: 'Quiz score', value: `${score}%`, tone: score >= 75 ? 'success' : score < 50 ? 'danger' : 'default' },
      ],
      actionLabel: 'Open lesson',
      actionHref: `/dashboard/${user.id}/class/${qp.syllabus_module_id}`,
    })
  }

  const recentNegativeEvents = focusEvents
    .filter((e: any) => Number(e.delta || 0) < 0)
    .map((e: any) => ({ delta: Number(e.delta), title: String(e.title || ''), created_at: String(e.created_at) }))

  items.push(
    ...buildLeaderboardNotifications({
      userId: user.id,
      cohortLabel,
      myRank,
      myWeeklyFp: Number(meProfile?.weekly_focus_points ?? 0),
      myFocusPoints: Number(meProfile?.focus_points ?? 100),
      cohortRows,
      recentNegativeEvents,
      meUpdatedAt: focusEvents[0]?.created_at || null,
    })
  )

  const recentImprovements: string[] = [
    ...sessionRemarks.flatMap((l: any) => (Array.isArray(l.improvements) ? l.improvements : [])),
    ...quizProgress.flatMap((q: any) => (Array.isArray(q.struggle_areas) ? q.struggle_areas : [])),
  ]
    .map((s) => String(s || '').trim())
    .filter(Boolean)

  const needsReviewModules = quizProgress
    .filter((q: any) => q.status === 'needs_review' && q.syllabus_module_id)
    .map((q: any) => {
      const modRel = Array.isArray(q.syllabus_modules) ? q.syllabus_modules[0] : q.syllabus_modules
      return {
        id: String(q.id),
        syllabus_module_id: String(q.syllabus_module_id),
        title: String(modRel?.title || 'Chapter module'),
        updatedAt: String(q.completed_at || q.started_at || ''),
      }
    })

  items.push(
    ...buildTipNotifications({
      userId: user.id,
      activeRecoveryQuest,
      tokenBalance: Number(meProfile?.token_balance ?? 0),
      streakDays: Number(meProfile?.current_streak ?? 0),
      claimedCheckinToday,
      hasParentEmail: Boolean(meProfile?.parent_email),
      improvements: recentImprovements,
      memories,
      todayIst,
      recoveryTimestamp,
      latestRemarkTimestamp: sessionRemarks[0]?.completed_at || null,
      latestTokenTimestamp: tokenTxs[0]?.created_at || null,
      profileUpdatedAt: focusEvents[0]?.created_at || tokenTxs[0]?.created_at || null,
      needsReviewModules,
    })
  )

  const sorted = sortNotifications(items)
  const counts = computeNotificationCounts(sorted)

  const focusDrops7d = focusEvents.filter(
    (e: any) => Number(e.delta || 0) < 0 && e.created_at >= sevenDaysAgoIso
  ).length
  const tokensUsed7d = tokenTxs
    .filter((t: any) => Number(t.token_delta || 0) < 0 && t.created_at >= sevenDaysAgoIso)
    .reduce((sum: number, t: any) => sum + Math.abs(Number(t.token_delta || 0)), 0)
  const tokensUsedTotal =
    totalSpendRows.length > 0
      ? totalSpendRows.reduce((sum: number, t: any) => sum + Math.abs(Number(t.token_delta || 0)), 0)
      : tokensUsed7d
  const parentEmailsSent = parentNotifs.filter((p: any) => p.status === 'sent').length

  return {
    ok: true,
    items: sorted,
    counts,
    summary: {
      focusPoints: Number(meProfile?.focus_points ?? 100),
      weeklyFocusPoints: Number(meProfile?.weekly_focus_points ?? 0),
      tokenBalance: Number(meProfile?.token_balance ?? 0),
      tokensUsedTotal,
      rank: myRank,
      totalPeers: Math.max(cohortRows.length, myRank),
      cohortLabel,
      avgTutorRating: meProfile?.avg_tutor_rating != null ? Number(meProfile.avg_tutor_rating) : null,
      streakDays: Number(meProfile?.current_streak ?? 0),
      focusDrops7d,
      tokensUsed7d,
      parentEmailsSent,
      activeRecoveryQuest,
    },
  }
}

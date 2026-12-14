import 'server-only'

import { createAdminClient } from '@/utils/supabase/admin'
import { sendEmail } from '@/lib/email/sendEmail'
import { parentUnsubscribeToken } from '@/lib/parent/parentNotifications'
import { getCrashCourseDayByDate } from '@/lib/schedule/crashCourseSchedule'
import {
  deriveDailyFocusRemark,
  evaluateAbandonedAttempts,
  evaluateMissedScheduledSessionsForDate,
  getISTBoundsUtc,
  toISTDateString,
} from '@/lib/focus/focusPointsEngine'

const esc = (s: string) =>
  String(s || '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

function siteUrl(): string {
  return (
    process.env.NEXT_PUBLIC_SITE_URL ||
    (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '') ||
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : '') ||
    (process.env.NODE_ENV === 'production' ? 'https://anaxly.in' : 'http://localhost:3000')
  ).replace(/\/$/, '')
}

function shiftISTDate(istDate: string, deltaDays: number): string {
  const dt = new Date(`${istDate}T00:00:00+05:30`)
  dt.setUTCDate(dt.getUTCDate() + deltaDays)
  return toISTDateString(dt)
}

function isSundayIST(istDate: string): boolean {
  const dt = new Date(`${istDate}T12:00:00+05:30`)
  return dt.getUTCDay() === 0
}

export interface DailyReportResult {
  userId: string
  status: 'sent' | 'skipped' | 'failed'
  reason?: string
}

export async function buildAndSendDailyParentReport(params: {
  userId: string
  istDate?: string
  isPreview?: boolean
}): Promise<DailyReportResult> {
  const admin = createAdminClient()
  const istDate = params.istDate || toISTDateString()
  const isPreview = Boolean(params.isPreview)

  const { data: profile, error: profErr } = await admin
    .from('profiles')
    .select(
      'id, full_name, class_level, target_board, parent_name, parent_email, parent_alert_mode, daily_digest_enabled, focus_points, weekly_focus_points, avg_tutor_rating, current_streak'
    )
    .eq('id', params.userId)
    .maybeSingle()

  if (profErr || !profile) {
    return { userId: params.userId, status: 'failed', reason: 'profile_not_found' }
  }
  if (!profile.parent_email) {
    return { userId: params.userId, status: 'skipped', reason: 'no_parent_email' }
  }
  if (!isPreview && profile.daily_digest_enabled === false) {
    return { userId: params.userId, status: 'skipped', reason: 'daily_digest_disabled' }
  }

  // Dedupe cron sends per user + IST day
  if (!isPreview) {
    const { data: existingDigest } = await admin
      .from('parent_notifications')
      .select('id, status')
      .eq('user_id', params.userId)
      .eq('kind', 'daily_digest')
      .eq('ist_date', istDate)
      .maybeSingle()

    if (existingDigest?.status === 'sent') {
      return { userId: params.userId, status: 'skipped', reason: 'already_sent_today' }
    }

    // Evaluate any missed scheduled classes for today before composing the 8 PM report
    await evaluateMissedScheduledSessionsForDate(
      params.userId,
      profile.class_level || 'Class 9',
      istDate
    ).catch(() => {})
    await evaluateAbandonedAttempts(params.userId).catch(() => {})
  }

  const { startIso, endIso } = getISTBoundsUtc(istDate)
  const sevenDaysAgoIso = getISTBoundsUtc(shiftISTDate(istDate, -6)).startIso
  const sundayRollup = isSundayIST(istDate)

  const [
    { data: sessionLogs },
    { data: progressToday },
    { data: examsToday },
    { data: tokenTxsToday },
    { data: focusEventsToday },
    { data: weeklyLogs },
    { data: weeklyEvents },
    { data: lastWeekEvents },
    { count: cohortAhead },
  ] = await Promise.all([
    admin
      .from('study_session_logs')
      .select('id, duration_minutes, notes, tutor_rating, tutor_remark, strengths, improvements, conduct_flags, metadata, completed_at')
      .eq('user_id', params.userId)
      .neq('status', 'skipped')
      .eq('scheduled_date', istDate)
      .order('completed_at', { ascending: true }),
    admin
      .from('user_progress')
      .select('syllabus_module_id, status, score, completed_at, started_at, syllabus_modules(title, curriculums(title, category))')
      .eq('user_id', params.userId)
      .or(`and(completed_at.gte.${startIso},completed_at.lte.${endIso}),and(started_at.gte.${startIso},started_at.lte.${endIso})`),
    admin
      .from('mock_exam_attempts')
      .select('exam_title, subject, mode, status, score_percent, submitted_at')
      .eq('user_id', params.userId)
      .eq('status', 'submitted')
      .gte('submitted_at', startIso)
      .lte('submitted_at', endIso),
    admin
      .from('waitlist_token_transactions')
      .select('amount, metadata')
      .eq('user_id', params.userId)
      .lt('amount', 0)
      .gte('created_at', startIso)
      .lte('created_at', endIso),
    admin
      .from('focus_point_events')
      .select('delta, category, reason_code, title, created_at')
      .eq('user_id', params.userId)
      .eq('ist_date', istDate)
      .order('created_at', { ascending: true }),
    sundayRollup
      ? admin
          .from('study_session_logs')
          .select('duration_minutes, tutor_rating, improvements')
          .eq('user_id', params.userId)
          .neq('status', 'skipped')
          .gte('completed_at', sevenDaysAgoIso)
          .lte('completed_at', endIso)
      : Promise.resolve({ data: [] as any[] }),
    sundayRollup
      ? admin
          .from('focus_point_events')
          .select('delta, reason_code')
          .eq('user_id', params.userId)
          .gte('created_at', sevenDaysAgoIso)
          .lte('created_at', endIso)
      : Promise.resolve({ data: [] as any[] }),
    sundayRollup
      ? admin
          .from('focus_point_events')
          .select('delta')
          .eq('user_id', params.userId)
          .gte('created_at', getISTBoundsUtc(shiftISTDate(istDate, -13)).startIso)
          .lt('created_at', sevenDaysAgoIso)
      : Promise.resolve({ data: [] as any[] }),
    sundayRollup
      ? admin
          .from('profiles')
          .select('id', { count: 'exact', head: true })
          .eq('class_level', profile.class_level || 'Class 9')
          .gt('weekly_focus_points', Number(profile.weekly_focus_points ?? 0))
      : Promise.resolve({ count: 0 } as any),
  ])

  const daySchedule = getCrashCourseDayByDate(istDate, profile.class_level || 'Class 9')
  const logs = sessionLogs || []
  const prog = progressToday || []
  const exams = examsToday || []
  const txs = tokenTxsToday || []
  const fpEvents = focusEventsToday || []

  const totalMinutesToday =
    logs.reduce((acc: number, l: any) => acc + Math.max(0, Number(l.duration_minutes || 0)), 0) ||
    prog.length * 20
  const tokensUsedToday = txs.reduce((acc: number, t: any) => acc + Math.abs(Number(t.amount || 0)), 0)

  const netFocusDelta = fpEvents.reduce((acc: number, e: any) => acc + Number(e.delta || 0), 0)
  const earnedFpToday = fpEvents.filter((e: any) => Number(e.delta) > 0).reduce((a: number, e: any) => a + Number(e.delta), 0)
  const lostFpToday = fpEvents.filter((e: any) => Number(e.delta) < 0).reduce((a: number, e: any) => a + Math.abs(Number(e.delta)), 0)

  const ratingsToday = logs
    .map((l: any) => Number(l.tutor_rating || 0))
    .filter((r: number) => r > 0)
  const avgRatingToday =
    ratingsToday.length > 0
      ? Number((ratingsToday.reduce((a: number, b: number) => a + b, 0) / ratingsToday.length).toFixed(1))
      : null

  const missedCount = fpEvents.filter((e: any) => e.reason_code === 'missed_scheduled_lecture').length
  const conductFlags = fpEvents.filter((e: any) => e.category === 'conduct').length
  const tokenWasteCount = fpEvents.filter((e: any) => e.category === 'token_hygiene').length

  const dailySummaryVerdict = deriveDailyFocusRemark({
    netDelta: netFocusDelta,
    avgRatingToday,
    completedCount: prog.filter((p: any) => p.status === 'completed').length + logs.length,
    missedCount,
    conductFlags,
    tokenWasteCount,
  })

  const studentFirst = String(profile.full_name || 'Your child').trim().split(' ')[0]
  const parentGreeting = profile.parent_name ? `Dear ${esc(profile.parent_name)},` : 'Hello,'
  const readableDate = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(`${istDate}T12:00:00+05:30`))

  const scheduleRowsHtml =
    daySchedule && daySchedule.sessions?.length > 0
      ? daySchedule.sessions
          .map((s) => {
            const subjShort = s.subject.toLowerCase().slice(0, 4)
            const touched =
              prog.some((p: any) => {
                const mod = Array.isArray(p.syllabus_modules) ? p.syllabus_modules[0] : p.syllabus_modules
                const cur = Array.isArray(mod?.curriculums) ? mod.curriculums[0] : mod?.curriculums
                return `${cur?.category || ''} ${cur?.title || ''} ${mod?.title || ''}`.toLowerCase().includes(subjShort)
              }) ||
              logs.some((l: any) => String(l.notes || '').toLowerCase().includes(subjShort))
            const statusLabel = touched ? 'Completed / Studied' : isPreview ? 'Scheduled' : 'Missed'
            const statusColor = touched ? '#15803D' : isPreview ? '#475569' : '#B91C1C'
            return `<tr>
              <td style="padding:8px 10px;border-bottom:1px solid #EFECE6;font-size:13px;color:#1F3852">${esc(s.subject)} — ${esc(s.chapterLabel)}</td>
              <td style="padding:8px 10px;border-bottom:1px solid #EFECE6;font-size:12px;color:#64748B;text-align:center">${esc(s.sessionLabel || '')}</td>
              <td style="padding:8px 10px;border-bottom:1px solid #EFECE6;font-size:12px;font-weight:600;color:${statusColor};text-align:right">${statusLabel}</td>
            </tr>`
          })
          .join('')
      : `<tr><td colspan="3" style="padding:10px;font-size:13px;color:#64748B">No scheduled weekday Crash Course classes on ${esc(readableDate)}.</td></tr>`

  const remarksHtml =
    logs.filter((l: any) => l.tutor_remark).length > 0
      ? logs
          .filter((l: any) => l.tutor_remark)
          .map((l: any) => {
            const meta = (l.metadata && typeof l.metadata === 'object' ? l.metadata : {}) as Record<string, any>
            const hasCounts = typeof meta.conceptsCompleted === 'number' && typeof meta.totalConcepts === 'number'
            const conceptSummary = hasCounts
              ? ` · Concepts: ${meta.conceptsCompleted}/${meta.totalConcepts} mastered`
              : ''
            const leftList = Array.isArray(meta.conceptsLeft) ? meta.conceptsLeft.filter(Boolean).map(String) : []
            const pendingHtml =
              leftList.length > 0
                ? `<div style="margin-top:4px;font-size:12px;color:#64748B">Pending: ${esc(leftList.slice(0, 3).join(', '))}${leftList.length > 3 ? ` (+${leftList.length - 3} more)` : ''}</div>`
                : ''
            return `<div style="padding:10px 12px;border:1px solid #E5E0D5;border-radius:10px;background:#FAF8F3;margin-top:8px">
              <div style="font-size:12px;font-weight:600;color:#1F3852">Tutor Rating: ${Number(l.tutor_rating || 0)}/10 · ${Number(l.duration_minutes || 0)} min${esc(conceptSummary)}</div>
              <p style="margin:4px 0 0;font-size:13px;line-height:1.5;color:#334155">${esc(l.tutor_remark)}</p>
              ${pendingHtml}
            </div>`
          })
          .join('')
      : `<p style="margin:6px 0 0;font-size:13px;color:#64748B">No live tutor remark recorded today.</p>`

  const studiedItemsHtml = [
    ...prog.map((p: any) => {
      const mod = Array.isArray(p.syllabus_modules) ? p.syllabus_modules[0] : p.syllabus_modules
      const cur = Array.isArray(mod?.curriculums) ? mod.curriculums[0] : mod?.curriculums
      const title = mod?.title || 'Module'
      const chap = cur?.title ? `${cur.title} · ` : ''
      const scoreText = typeof p.score === 'number' ? ` · Quiz: ${Math.round(p.score)}%` : ''
      return `<li style="margin:4px 0;font-size:13px;color:#334155">${esc(chap)}${esc(title)} (${p.status === 'completed' ? 'Completed' : 'In progress'}${scoreText})</li>`
    }),
    ...exams.map(
      (ex: any) =>
        `<li style="margin:4px 0;font-size:13px;color:#334155">${esc(ex.exam_title)} (${ex.mode === 'exam' ? 'Mock Exam' : 'Practice Paper'}${typeof ex.score_percent === 'number' ? ` · ${ex.score_percent}%` : ''})</li>`
    ),
  ]

  const focusEventsHtml =
    fpEvents.length > 0
      ? fpEvents
          .map(
            (e: any) =>
              `<li style="margin:4px 0;font-size:13px;color:${Number(e.delta) >= 0 ? '#1F3852' : '#B91C1C'}"><strong>${Number(e.delta) >= 0 ? `+${e.delta}` : e.delta} FP</strong> — ${esc(e.title)}</li>`
          )
          .join('')
      : `<li style="margin:4px 0;font-size:13px;color:#64748B">No Focus Point changes logged today.</li>`

  const weeklySectionHtml = sundayRollup
    ? (() => {
        const wNet = (weeklyEvents || []).reduce((a: number, e: any) => a + Number(e.delta || 0), 0)
        const wMissed = (weeklyEvents || []).filter((e: any) => e.reason_code === 'missed_scheduled_lecture').length
        const wRatings = (weeklyLogs || []).map((l: any) => Number(l.tutor_rating || 0)).filter((r: number) => r > 0)
        const wAvg = wRatings.length > 0 ? (wRatings.reduce((a: number, b: number) => a + b, 0) / wRatings.length).toFixed(1) : 'N/A'
        const lastNet = (lastWeekEvents || []).reduce((a: number, e: any) => a + Number(e.delta || 0), 0)
        const diff = wNet - lastNet
        const weak = Array.from(
          new Set((weeklyLogs || []).flatMap((l: any) => (Array.isArray(l.improvements) ? l.improvements : [])).map((s: string) => String(s).trim()).filter(Boolean))
        ).slice(0, 4)
        const rankNow = (cohortAhead || 0) + 1
        return `<div style="margin-top:18px;padding:14px;border-radius:12px;border:1px solid #D8E2DC;background:#F4F8F5">
          <div style="font-size:12px;font-weight:700;color:#1F3852;letter-spacing:0.04em;text-transform:uppercase">Sunday Weekly Rollup (Last 7 Days)</div>
          <p style="margin:6px 0 0;font-size:13px;color:#334155;line-height:1.55">
            Weekly Focus Delta: <strong>${wNet >= 0 ? `+${wNet}` : wNet} FP</strong> (${diff >= 0 ? `+${diff}` : diff} vs last week) · Class rank this week: <strong>#${rankNow}</strong> · Weekly Sessions: <strong>${(weeklyLogs || []).length}</strong> · Avg Tutor Rating: <strong>${wAvg}/10</strong> · Missed Weekday Classes: <strong>${wMissed}</strong><br>Topics to revisit next week: <strong>${weak.length ? weak.map((w) => esc(w)).join('; ') : 'none flagged'}</strong>
          </p>
        </div>`
      })()
    : ''

  const unsubscribeUrl = `${siteUrl()}/api/parent/unsubscribe?u=${encodeURIComponent(
    params.userId
  )}&t=${encodeURIComponent(parentUnsubscribeToken(params.userId))}`

  const badgeBg =
    dailySummaryVerdict.tone === 'sage'
      ? '#ECFDF5;color:#15803D;border:1px solid #BBF7D0'
      : dailySummaryVerdict.tone === 'amber'
        ? '#FFFBEB;color:#B45309;border:1px solid #FDE68A'
        : dailySummaryVerdict.tone === 'crimson'
          ? '#FEF2F2;color:#B91C1C;border:1px solid #FECACA'
          : '#F1F5F9;color:#1F3852;border:1px solid #CBD5E1'

  const html = `<!DOCTYPE html>
<html>
<body style="font-family:system-ui,-apple-system,sans-serif;background:#FAF8F3;margin:0;padding:24px;color:#1F3852">
  <div style="max-width:600px;margin:0 auto;background:#FFFFFF;border:1px solid #E5E0D5;border-radius:16px;padding:26px">
    <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #EFECE6;padding-bottom:14px">
      <div>
        <div style="font-size:11px;font-weight:700;color:#475569;letter-spacing:0.06em;text-transform:uppercase">Anaxly Daily Study Report · 8:00 PM IST</div>
        <h1 style="font-family:Georgia,serif;font-size:21px;margin:4px 0 0;color:#1F3852">${esc(studentFirst)}’s Study Summary — ${esc(readableDate)}</h1>
      </div>
    </div>

    <p style="margin:14px 0 8px;font-size:14px;line-height:1.55">${parentGreeting}</p>
    <div style="display:inline-block;padding:5px 10px;border-radius:999px;font-size:12px;font-weight:600;background:${badgeBg}">${esc(dailySummaryVerdict.badge)}</div>
    <p style="margin:8px 0 16px;font-size:14px;color:#334155;line-height:1.55">${esc(dailySummaryVerdict.headline)}</p>

    <table role="presentation" style="width:100%;border-collapse:collapse;background:#FAF8F3;border:1px solid #E5E0D5;border-radius:12px;margin-bottom:16px">
      <tr>
        <td style="padding:12px;text-align:center;border-right:1px solid #E5E0D5">
          <div style="font-size:11px;color:#64748B">Focus Points</div>
          <div style="font-size:20px;font-weight:700;color:#1F3852">${Number(profile.focus_points ?? 100)}</div>
          <div style="font-size:11px;color:${netFocusDelta >= 0 ? '#15803D' : '#B91C1C'}">${netFocusDelta >= 0 ? `+${netFocusDelta}` : netFocusDelta} today</div>
        </td>
        <td style="padding:12px;text-align:center;border-right:1px solid #E5E0D5">
          <div style="font-size:11px;color:#64748B">Avg Tutor Rating</div>
          <div style="font-size:20px;font-weight:700;color:#1F3852">${profile.avg_tutor_rating != null ? `${Number(profile.avg_tutor_rating).toFixed(1)}/10` : '—'}</div>
          <div style="font-size:11px;color:#64748B">Overall quality</div>
        </td>
        <td style="padding:12px;text-align:center;border-right:1px solid #E5E0D5">
          <div style="font-size:11px;color:#64748B">Study Time</div>
          <div style="font-size:20px;font-weight:700;color:#1F3852">${totalMinutesToday}m</div>
          <div style="font-size:11px;color:#64748B">${Number(profile.current_streak || 0)}d streak</div>
        </td>
        <td style="padding:12px;text-align:center">
          <div style="font-size:11px;color:#64748B">Tokens Used</div>
          <div style="font-size:20px;font-weight:700;color:#1F3852">${tokensUsedToday}</div>
          <div style="font-size:11px;color:#64748B">Tools today</div>
        </td>
      </tr>
    </table>

    <h2 style="font-size:14px;margin:16px 0 6px;color:#1F3852">Today’s Schedule Adherence</h2>
    <table style="width:100%;border-collapse:collapse;border:1px solid #EFECE6;border-radius:8px">${scheduleRowsHtml}</table>

    <h2 style="font-size:14px;margin:16px 0 6px;color:#1F3852">Chapters & Practice Covered</h2>
    <ul style="margin:0;padding-left:18px">${studiedItemsHtml.length > 0 ? studiedItemsHtml.join('') : '<li style="font-size:13px;color:#64748B">No completed chapters or practice quizzes logged today.</li>'}</ul>

    <h2 style="font-size:14px;margin:16px 0 6px;color:#1F3852">Tutor Remarks</h2>
    ${remarksHtml}

    <h2 style="font-size:14px;margin:16px 0 6px;color:#1F3852">Focus Points Breakdown (+${earnedFpToday} / -${lostFpToday})</h2>
    <ul style="margin:0;padding-left:18px">${focusEventsHtml}</ul>

    ${weeklySectionHtml}

    <p style="margin:22px 0 0;padding-top:14px;border-top:1px solid #EFECE6;font-size:12px;color:#64748B;line-height:1.5">
      Sent daily at 8:00 PM IST when daily parent updates are enabled for ${esc(profile.class_level || 'Class 9')} (${esc(profile.target_board || 'CBSE')}).
      <a href="${unsubscribeUrl}" style="color:#475569">Stop these emails</a>.
    </p>
  </div>
</body>
</html>`

  const subjectPrefix = isPreview ? '[Preview] ' : ''
  const subject = `${subjectPrefix}Anaxly Daily Report: ${studentFirst} (${Number(profile.focus_points ?? 100)} Focus Pts · ${readableDate})`

  const sent = await sendEmail({
    to: profile.parent_email,
    toName: profile.parent_name || undefined,
    subject,
    html,
  })

  const summarySnapshot = {
    istDate,
    focusPoints: Number(profile.focus_points ?? 100),
    netFocusDelta,
    totalMinutesToday,
    tokensUsedToday,
    avgTutorRating: profile.avg_tutor_rating,
    badge: dailySummaryVerdict.badge,
  }

  await admin.from('parent_notifications').insert({
    user_id: params.userId,
    kind: isPreview ? 'daily_digest_preview' : 'daily_digest',
    ist_date: isPreview ? null : istDate,
    module_title: `Daily Report · ${istDate}`,
    score: avgRatingToday != null ? Math.round(avgRatingToday * 10) : null,
    sent_to: profile.parent_email,
    status: sent ? 'sent' : 'failed',
    metadata: summarySnapshot,
  })

  return { userId: params.userId, status: sent ? 'sent' : 'failed' }
}

export async function runDailyParentReportBatch(istDate: string = toISTDateString()): Promise<{
  istDate: string
  totalEligible: number
  sent: number
  skipped: number
  failed: number
}> {
  const admin = createAdminClient()
  let sent = 0
  let skipped = 0
  let failed = 0
  let totalEligible = 0
  let offset = 0
  const PAGE_SIZE = 500
  const CONCURRENCY = 10

  while (true) {
    const { data: users } = await admin
      .from('profiles')
      .select('id')
      .not('parent_email', 'is', null)
      .neq('daily_digest_enabled', false)
      .order('id', { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1)

    const list = users || []
    if (list.length === 0) break
    totalEligible += list.length

    for (let i = 0; i < list.length; i += CONCURRENCY) {
      const chunk = list.slice(i, i + CONCURRENCY)
      const results = await Promise.allSettled(
        chunk.map((u) =>
          buildAndSendDailyParentReport({
            userId: u.id,
            istDate,
            isPreview: false,
          })
        )
      )
      for (const item of results) {
        if (item.status === 'fulfilled') {
          if (item.value.status === 'sent') sent++
          else if (item.value.status === 'skipped') skipped++
          else failed++
        } else {
          failed++
        }
      }
    }

    if (list.length < PAGE_SIZE) break
    offset += PAGE_SIZE
  }

  // New ranking week starts after the Sunday report: reset weekly Focus Points for everyone.
  if (isSundayIST(istDate)) {
    await admin.from('profiles').update({ weekly_focus_points: 0 }).gt('weekly_focus_points', 0)
  }

  return {
    istDate,
    totalEligible,
    sent,
    skipped,
    failed,
  }
}

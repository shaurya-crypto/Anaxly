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
import {
  renderAnaxlyCallout,
  renderAnaxlyDetailTable,
  renderAnaxlyEmailShell,
  renderAnaxlyKpiStrip,
  renderAnaxlySectionHeading,
} from '@/lib/email/anaxlyEmailTemplate'

const esc = (s: string) =>
  String(s || '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

function siteUrl(): string {
  return (
    process.env.NEXT_PUBLIC_SITE_URL ||
    (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '') ||
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : '') ||
    (process.env.NODE_ENV === 'production' ? 'https://anaxly.in' : 'http://localhost:3000')
  )
    .trim()
    .replace(/\/+$/, '')
    .replace(/^(https?:\/\/)www\./i, '$1')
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
      'id, full_name, class_level, target_board, stream, parent_name, parent_email, parent_alert_mode, daily_digest_enabled, focus_points, weekly_focus_points, avg_tutor_rating, current_streak'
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
      istDate,
      profile.stream || null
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
    { count: allTimeClassesCount },
    { count: totalCompletedModulesCount },
    { data: weeklyLogs },
    { data: weeklyEvents },
    { data: lastWeekEvents },
    { count: cohortAhead },
  ] = await Promise.all([
    admin
      .from('study_session_logs')
      .select('id, duration_minutes, active_seconds, notes, tutor_rating, tutor_remark, strengths, improvements, conduct_flags, metadata, completed_at')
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
      .select('exam_title, subject, mode, status, score_percent, submitted_at, answers')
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
    admin
      .from('study_session_logs')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', params.userId)
      .neq('status', 'skipped'),
    admin
      .from('user_progress')
      .select('syllabus_module_id', { count: 'exact', head: true })
      .eq('user_id', params.userId)
      .eq('status', 'completed'),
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

  const daySchedule = getCrashCourseDayByDate(istDate, profile.class_level || 'Class 9', profile.stream || null)
  const logs = sessionLogs || []
  const prog = progressToday || []
  const exams = examsToday || []
  const txs = tokenTxsToday || []
  const fpEvents = focusEventsToday || []

  const classesTakenToday = logs.length
  const totalClassesTaken = Math.max(classesTakenToday, Number(allTimeClassesCount || 0))
  const totalModulesCompleted = Number(totalCompletedModulesCount || 0)

  const totalMinutesToday =
    logs.reduce((acc: number, l: any) => {
      const mins = Number(l.duration_minutes || 0)
      if (mins > 0) return acc + mins
      const secs = Number(l.active_seconds || 0)
      return acc + (secs > 0 ? Math.round(secs / 60) : 0)
    }, 0) || prog.length * 20
  const tokensUsedToday = txs.reduce((acc: number, t: any) => acc + Math.abs(Number(t.amount || 0)), 0)

  const scoresToday: number[] = [
    ...prog
      .map((p: any) => (typeof p.score === 'number' ? Math.round(p.score) : null))
      .filter((s: number | null): s is number => s !== null),
    ...exams
      .map((ex: any) => (typeof ex.score_percent === 'number' ? Math.round(ex.score_percent) : null))
      .filter((s: number | null): s is number => s !== null),
  ]
  const practiceQuizzesDoneToday = scoresToday.length + exams.filter((ex: any) => typeof ex.score_percent !== 'number').length
  const avgScoreToday =
    scoresToday.length > 0
      ? Math.round(scoresToday.reduce((a: number, b: number) => a + b, 0) / scoresToday.length)
      : null

  let conceptsMasteredToday = 0
  let conceptsTotalToday = 0
  for (const l of logs) {
    const meta = (l.metadata && typeof l.metadata === 'object' ? l.metadata : {}) as Record<string, any>
    if (typeof meta.conceptsCompleted === 'number' && typeof meta.totalConcepts === 'number') {
      conceptsMasteredToday += Math.max(0, meta.conceptsCompleted)
      conceptsTotalToday += Math.max(0, meta.totalConcepts)
    }
  }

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

  const evaluatedSessions =
    daySchedule && Array.isArray(daySchedule.sessions)
      ? daySchedule.sessions.map((s) => {
          const subjShort = s.subject.toLowerCase().slice(0, 4)
          const done =
            prog.some((p: any) => {
              const mod = Array.isArray(p.syllabus_modules) ? p.syllabus_modules[0] : p.syllabus_modules
              const cur = Array.isArray(mod?.curriculums) ? mod.curriculums[0] : mod?.curriculums
              return `${cur?.category || ''} ${cur?.title || ''} ${mod?.title || ''}`.toLowerCase().includes(subjShort)
            }) ||
            logs.some((l: any) => String(l.notes || '').toLowerCase().includes(subjShort))
          return { session: s, done }
        })
      : []

  const scheduledClassesCount = daySchedule?.type === 'class' ? evaluatedSessions.length : 0
  const scheduledClassesDone = evaluatedSessions.filter((item) => item.done).length
  const scheduledClassesMissed =
    scheduledClassesCount > 0 && !isPreview ? Math.max(0, scheduledClassesCount - scheduledClassesDone) : 0
  const scheduleCompletionPct =
    scheduledClassesCount > 0 ? Math.round((scheduledClassesDone / scheduledClassesCount) * 100) : null

  const isAssessmentDay = daySchedule?.type === 'mock' || daySchedule?.type === 'sunday_practice'
  const assessmentDoneToday = isAssessmentDay && exams.length > 0

  let scheduleTaskLabel = 'Flex day'
  let scheduleTaskDetail = 'No scheduled Crash Course class today'
  let scheduleTaskTone: 'neutral' | 'sage' | 'amber' | 'crimson' = 'neutral'
  if (scheduledClassesCount > 0) {
    if (scheduledClassesDone >= scheduledClassesCount) {
      scheduleTaskLabel = 'All Done'
      scheduleTaskDetail = `${scheduledClassesDone} of ${scheduledClassesCount} scheduled tasks done`
      scheduleTaskTone = 'sage'
    } else if (scheduledClassesDone > 0) {
      scheduleTaskLabel = `${scheduledClassesDone}/${scheduledClassesCount} Done`
      scheduleTaskDetail = `${scheduledClassesDone} done, ${scheduledClassesCount - scheduledClassesDone} ${isPreview ? 'pending' : 'missed'}`
      scheduleTaskTone = 'amber'
    } else {
      scheduleTaskLabel = isPreview ? 'Pending' : 'Not Done'
      scheduleTaskDetail = `0 of ${scheduledClassesCount} scheduled tasks ${isPreview ? 'completed yet' : 'completed (missed)'}`
      scheduleTaskTone = isPreview ? 'neutral' : 'crimson'
    }
  } else if (isAssessmentDay) {
    const label = daySchedule?.type === 'mock' ? 'Mock exam' : 'Weekly practice test'
    if (assessmentDoneToday) {
      scheduleTaskLabel = 'Done'
      scheduleTaskDetail = `${label} submitted today`
      scheduleTaskTone = 'sage'
    } else {
      scheduleTaskLabel = isPreview ? 'Pending' : 'Not Done'
      scheduleTaskDetail = `${label} ${isPreview ? 'scheduled today' : 'not submitted today'}`
      scheduleTaskTone = isPreview ? 'neutral' : 'crimson'
    }
  } else if (daySchedule?.type === 'holiday') {
    scheduleTaskLabel = 'Holiday'
    scheduleTaskDetail = daySchedule.holidayTitle || 'Scheduled holiday'
  }

  const scheduleRowsHtml =
    evaluatedSessions.length > 0
      ? evaluatedSessions
          .map(({ session: s, done }) => {
            const statusLabel = done ? 'Done' : isPreview ? 'Pending' : 'Not Done (Missed)'
            const statusColor = done ? '#15803D' : isPreview ? '#475569' : '#B91C1C'
            return `<tr>
              <td style="padding:8px 10px;border-bottom:1px solid #EFECE6;font-size:13px;color:#1F3852">${esc(s.subject)} — ${esc(s.chapterLabel)}</td>
              <td style="padding:8px 10px;border-bottom:1px solid #EFECE6;font-size:12px;color:#64748B;text-align:center">${esc(s.sessionLabel || '')}</td>
              <td style="padding:8px 10px;border-bottom:1px solid #EFECE6;font-size:12px;font-weight:600;color:${statusColor};text-align:right">${statusLabel}</td>
            </tr>`
          })
          .join('')
      : isAssessmentDay
        ? `<tr>
            <td style="padding:8px 10px;font-size:13px;color:#1F3852">${esc(daySchedule?.type === 'mock' ? (daySchedule.mockScope || '80-Mark Subject Mock Exam') : 'Sunday Weekly Combined Test (Moderate–Hard)')}</td>
            <td style="padding:8px 10px;font-size:12px;color:#64748B;text-align:center">${daySchedule?.type === 'mock' ? '180 min · 80m' : '60 min'}</td>
            <td style="padding:8px 10px;font-size:12px;font-weight:600;color:${assessmentDoneToday ? '#15803D' : isPreview ? '#475569' : '#B91C1C'};text-align:right">${assessmentDoneToday ? 'Done' : isPreview ? 'Pending' : 'Not Done'}</td>
          </tr>`
        : `<tr><td colspan="3" style="padding:10px;font-size:13px;color:#64748B">${esc(scheduleTaskDetail)} on ${esc(readableDate)}.</td></tr>`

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
            return renderAnaxlyCallout({
              tone: Number(l.tutor_rating || 0) >= 8 ? 'sage' : Number(l.tutor_rating || 0) <= 4 ? 'amber' : 'neutral',
              label: `Tutor rating: ${Number(l.tutor_rating || 0)}/10 · ${Number(l.duration_minutes || 0)} min${conceptSummary}`,
              bodyHtml: esc(l.tutor_remark),
              subtextHtml: pendingHtml || undefined,
            })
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
    ...exams.map((ex: any) => {
      const p = ex?.answers?.__proctoring_telemetry
      const flags = p
        ? (Number(p.tabSwitches || 0) +
            Number(p.focusLosses || 0) +
            Number(p.fullscreenExits || 0) +
            Number(p.extensionDetections || 0) +
            Number(p.clipboardAttempts || 0))
        : 0
      const proctorLabel = p
        ? flags === 0
          ? ' · Clean proctored session'
          : ` · Integrity: ${flags} alert${flags === 1 ? '' : 's'} (tabs: ${p.tabSwitches || 0}, focus-out: ${p.focusLosses || 0}, fullscreen exits: ${p.fullscreenExits || 0}, ext: ${p.extensionDetections || 0})`
        : ''
      return `<li style="margin:4px 0;font-size:13px;color:#334155">${esc(ex.exam_title)} (${ex.mode === 'exam' ? 'Mock Exam' : 'Practice Paper'}${typeof ex.score_percent === 'number' ? ` · ${ex.score_percent}%` : ''}${esc(proctorLabel)})</li>`
    }),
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
        return renderAnaxlyCallout({
          tone: 'sage',
          label: 'Weekly summary (last 7 days)',
          bodyHtml: `Weekly Focus Delta: <strong>${wNet >= 0 ? `+${wNet}` : wNet} FP</strong> (${diff >= 0 ? `+${diff}` : diff} vs last week) · Class rank: <strong>#${rankNow}</strong> · Sessions: <strong>${(weeklyLogs || []).length}</strong> · Avg Rating: <strong>${wAvg}/10</strong> · Missed weekday classes: <strong>${wMissed}</strong>`,
          subtextHtml: `Topics to revisit next week: <strong>${weak.length ? weak.map((w) => esc(w)).join('; ') : 'none flagged'}</strong>`,
        })
      })()
    : ''

  const unsubscribeUrl = `${siteUrl()}/api/parent/unsubscribe?u=${encodeURIComponent(
    params.userId
  )}&t=${encodeURIComponent(parentUnsubscribeToken(params.userId))}`

  const verdictTone: 'neutral' | 'sage' | 'amber' | 'crimson' =
    dailySummaryVerdict.tone === 'sage'
      ? 'sage'
      : dailySummaryVerdict.tone === 'amber'
        ? 'amber'
        : dailySummaryVerdict.tone === 'crimson'
          ? 'crimson'
          : 'neutral'

  const digestBodyHtml = [
    renderAnaxlyKpiStrip([
      {
        label: 'Classes Today',
        value: scheduledClassesCount > 0 ? `${classesTakenToday}/${scheduledClassesCount}` : String(classesTakenToday),
        hint: `${totalClassesTaken} total taken`,
        tone: classesTakenToday > 0 ? 'sage' : scheduledClassesCount > 0 && !isPreview ? 'crimson' : 'neutral',
      },
      {
        label: 'Schedule Tasks',
        value: scheduleTaskLabel,
        hint:
          scheduleCompletionPct != null
            ? `${scheduleCompletionPct}% complete`
            : isAssessmentDay
              ? daySchedule?.type === 'mock'
                ? 'Mock exam day'
                : 'Weekly test day'
              : 'Flex day',
        tone: scheduleTaskTone,
      },
      {
        label: 'Study Time',
        value: `${totalMinutesToday}m`,
        hint: `${Number(profile.current_streak || 0)}d streak`,
      },
      {
        label: 'Focus Points',
        value: String(Number(profile.focus_points ?? 100)),
        hint: `${netFocusDelta >= 0 ? `+${netFocusDelta}` : netFocusDelta} today`,
        tone: netFocusDelta >= 0 ? 'sage' : 'crimson',
      },
    ]),
    renderAnaxlySectionHeading('Daily progress snapshot'),
    renderAnaxlyDetailTable([
      {
        label: 'Classes taken today',
        value: `${classesTakenToday} ${classesTakenToday === 1 ? 'class' : 'classes'} (${totalMinutesToday} min)`,
        tone: classesTakenToday > 0 ? 'sage' : 'neutral',
      },
      {
        label: 'Total classes taken overall',
        value: `${totalClassesTaken} ${totalClassesTaken === 1 ? 'class' : 'classes'}`,
      },
      {
        label: "Today's schedule status",
        value: scheduleTaskDetail,
        tone: scheduleTaskTone,
      },
      {
        label: 'Chapters completed overall',
        value:
          conceptsTotalToday > 0
            ? `${totalModulesCompleted} chapters (${conceptsMasteredToday}/${conceptsTotalToday} concepts today)`
            : `${totalModulesCompleted} ${totalModulesCompleted === 1 ? 'chapter' : 'chapters'}`,
      },
      {
        label: 'Practice & quizzes done today',
        value:
          practiceQuizzesDoneToday > 0
            ? `${practiceQuizzesDoneToday} completed${avgScoreToday != null ? ` (avg ${avgScoreToday}%)` : ''}`
            : 'None today',
        tone: avgScoreToday != null && avgScoreToday >= 70 ? 'sage' : avgScoreToday != null && avgScoreToday < 50 ? 'amber' : 'neutral',
      },
      {
        label: 'Tutor rating (rolling avg)',
        value: profile.avg_tutor_rating != null ? `${Number(profile.avg_tutor_rating).toFixed(1)}/10` : 'No rating yet',
      },
      {
        label: 'Study tokens used today',
        value: `${tokensUsedToday} ${tokensUsedToday === 1 ? 'token' : 'tokens'}`,
      },
      {
        label: 'Active study streak',
        value: `${Number(profile.current_streak || 0)} ${Number(profile.current_streak || 0) === 1 ? 'day' : 'days'}`,
      },
    ]),
    renderAnaxlySectionHeading('Schedule adherence'),
    `<table role="presentation" style="width:100%;border-collapse:collapse;border:1px solid #EFECE6;border-radius:10px;background-color:#FAF9F5;">${scheduleRowsHtml}</table>`,
    renderAnaxlySectionHeading('Chapters & practice covered'),
    `<ul style="margin:6px 0 0;padding-left:18px;line-height:1.6;">${studiedItemsHtml.length > 0 ? studiedItemsHtml.join('') : '<li style="font-size:13px;color:#64748B;">No completed chapters or practice quizzes logged today.</li>'}</ul>`,
    renderAnaxlySectionHeading('Tutor remarks'),
    remarksHtml,
    renderAnaxlySectionHeading(`Focus Points log (+${earnedFpToday} / -${lostFpToday})`),
    `<ul style="margin:6px 0 0;padding-left:18px;line-height:1.6;">${focusEventsHtml}</ul>`,
    weeklySectionHtml,
  ].join('')

  const html = renderAnaxlyEmailShell({
    subjectTitle: `${studentFirst}’s Study Summary — ${readableDate}`,
    preheader: `${classesTakenToday} ${classesTakenToday === 1 ? 'class' : 'classes'} today (${totalClassesTaken} total) · Schedule: ${scheduleTaskLabel} · Focus Pts: ${Number(profile.focus_points ?? 100)}.`,
    categoryLabel: isPreview ? 'Daily 8:00 PM IST Digest · Preview' : 'Daily 8:00 PM IST Digest',
    statusBadge: { label: dailySummaryVerdict.badge, tone: verdictTone },
    titleHtml: `${esc(studentFirst)}’s daily study report`,
    subtitleHtml: `${esc(readableDate)} · ${esc(profile.class_level || 'Class 9')} (${esc(profile.target_board || 'CBSE')})`,
    greetingHtml: parentGreeting,
    leadHtml: esc(dailySummaryVerdict.headline),
    bodyHtml: digestBodyHtml,
    footerHtml: `Sent at 8:00 PM IST while daily parent updates are enabled for ${esc(profile.class_level || 'Class 9')} (${esc(profile.target_board || 'CBSE')}). <a href="${unsubscribeUrl}" style="color:#1F3852;text-decoration:underline;margin-left:4px;">Stop these emails</a>`,
    maxWidthPx: 600,
  })

  const subjectPrefix = isPreview ? '[Preview] ' : ''
  const subject = `${subjectPrefix}Anaxly Daily Report: ${studentFirst} (${classesTakenToday} ${classesTakenToday === 1 ? 'class' : 'classes'} · ${scheduleTaskLabel} · ${readableDate})`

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
    classesTakenToday,
    totalClassesTaken,
    scheduledClassesCount,
    scheduledClassesDone,
    scheduledClassesMissed,
    scheduleTaskLabel,
    practiceQuizzesDoneToday,
    avgScoreToday,
    totalModulesCompleted,
    conceptsMasteredToday,
    conceptsTotalToday,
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

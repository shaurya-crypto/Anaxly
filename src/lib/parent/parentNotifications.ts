import 'server-only'

import { createHmac, timingSafeEqual } from 'crypto'
import { createAdminClient } from '@/utils/supabase/admin'
import { sendEmail } from '@/lib/email/sendEmail'
import {
  renderAnaxlyCallout,
  renderAnaxlyDetailTable,
  renderAnaxlyEmailShell,
  renderAnaxlyKpiStrip,
  renderAnaxlySectionHeading,
} from '@/lib/email/anaxlyEmailTemplate'

export interface ExamProctoringTelemetry {
  tabSwitches: number
  focusLosses: number
  fullscreenExits: number
  extensionDetections: number
  clipboardAttempts: number
  integrityScore: number
  events?: Array<{ type: string; at: string; detail?: string }>
}

export type ParentAlertMode = 'off' | 'every' | 'low'

export interface ParentSettings {
  parent_name?: string | null
  parent_email?: string | null
  parent_alert_mode?: ParentAlertMode | null
  parent_low_score_threshold?: number | null
}

const esc = (s: string) => String(s || '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

export const isValidEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) && e.length <= 254

function siteUrl() {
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

function unsubSecret() {
  return process.env.PARENT_UNSUBSCRIBE_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || ''
}

/** Signed token so a parent can stop emails with one click, without an account. */
export function parentUnsubscribeToken(userId: string): string {
  return createHmac('sha256', unsubSecret()).update(`parent-unsub:${userId}`).digest('base64url')
}

export function verifyParentUnsubscribeToken(userId: string, token: string): boolean {
  if (!unsubSecret() || !userId || !token) return false
  const a = Buffer.from(parentUnsubscribeToken(userId))
  const b = Buffer.from(token)
  return a.length === b.length && timingSafeEqual(a, b)
}

/** Should this score trigger an email under the student's chosen mode? */
export function shouldNotifyParent(s: ParentSettings, score: number): boolean {
  if (!s.parent_email || !isValidEmail(s.parent_email)) return false
  if (s.parent_alert_mode === 'every') return true
  if (s.parent_alert_mode === 'low') return score < (s.parent_low_score_threshold ?? 60)
  return false
}

function scoreEmailHtml(p: {
  parentName: string
  studentName: string
  moduleTitle: string
  score: number
  threshold: number
  mode: ParentAlertMode
  unsubUrl: string
  isTest?: boolean
  proctoring?: ExamProctoringTelemetry | null
}) {
  const good = p.score >= 70
  const tone: 'sage' | 'amber' | 'crimson' = good ? 'sage' : p.score >= p.threshold ? 'amber' : 'crimson'
  const dateLabel = new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })
  const verdict = good
    ? `${esc(p.studentName)} showed solid understanding on this assessment.`
    : `${esc(p.studentName)} could benefit from a quick revision on this topic.`

  const proc = p.proctoring
  const totalFlags = proc
    ? proc.tabSwitches + proc.focusLosses + proc.fullscreenExits + proc.extensionDetections + proc.clipboardAttempts
    : 0
  const integrityTone: 'sage' | 'amber' | 'crimson' =
    totalFlags === 0 ? 'sage' : totalFlags <= 2 ? 'amber' : 'crimson'

  const integrityHtml = proc
    ? [
        renderAnaxlySectionHeading('Proctored Exam Integrity Log'),
        renderAnaxlyDetailTable([
          { label: 'Integrity rating', value: `${proc.integrityScore}/100 (${totalFlags} flags)`, tone: integrityTone },
          { label: 'Tab switches / minimized', value: String(proc.tabSwitches), tone: proc.tabSwitches > 0 ? 'crimson' : 'sage' },
          { label: 'Window focus lost (Alt-Tab / app switch)', value: String(proc.focusLosses), tone: proc.focusLosses > 0 ? 'amber' : 'sage' },
          { label: 'Fullscreen exits', value: String(proc.fullscreenExits), tone: proc.fullscreenExits > 0 ? 'amber' : 'sage' },
          { label: 'Browser extension / overlay alerts', value: String(proc.extensionDetections), tone: proc.extensionDetections > 0 ? 'crimson' : 'sage' },
          { label: 'Copy / paste / dev-shortcut blocks', value: String(proc.clipboardAttempts), tone: proc.clipboardAttempts > 0 ? 'amber' : 'sage' },
        ]),
        Array.isArray(proc.events) && proc.events.length > 0
          ? renderAnaxlyCallout({
              tone: integrityTone,
              label: `Recorded exam activity (${proc.events.length} recent events)`,
              bodyHtml: proc.events
                .slice(-6)
                .map((ev) => {
                  const t = new Date(ev.at).toLocaleTimeString('en-IN', {
                    timeZone: 'Asia/Kolkata',
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                  })
                  return `<div style="margin:2px 0;"><strong>${esc(t)} IST</strong> — ${esc(ev.detail || ev.type)}</div>`
                })
                .join(''),
            })
          : renderAnaxlyCallout({
              tone: 'sage',
              label: 'Clean proctored exam session',
              bodyHtml: 'Completed in fullscreen with zero tab switches, focus drops, or extension overlays detected.',
            }),
      ].join('')
    : ''

  const bodyHtml = [
    renderAnaxlyDetailTable([
      { label: 'Assessment / Topic', value: p.moduleTitle },
      { label: 'Score achieved', value: `${p.score}%`, tone },
      { label: 'Completed on', value: dateLabel },
    ]),
    integrityHtml,
  ].join('')

  return renderAnaxlyEmailShell({
    subjectTitle: `${p.studentName} scored ${p.score}% · ${p.moduleTitle}`,
    preheader: proc
      ? `${p.studentName} scored ${p.score}% · Proctoring integrity ${proc.integrityScore}/100 (${totalFlags} flags).`
      : `${p.studentName} scored ${p.score}% on ${p.moduleTitle}.`,
    categoryLabel: p.isTest ? 'Parent Alert Preview' : proc ? 'Proctored Exam Report' : 'Assessment Score Update',
    statusBadge: {
      label: proc
        ? totalFlags === 0
          ? 'Clean exam session'
          : `${totalFlags} integrity alert${totalFlags === 1 ? '' : 's'}`
        : good
          ? 'Strong performance'
          : p.score >= p.threshold
            ? 'On track'
            : 'Needs revision',
      tone: proc ? integrityTone : tone,
    },
    titleHtml: `${esc(p.studentName)} scored ${p.score}%`,
    subtitleHtml: esc(p.moduleTitle),
    greetingHtml: `Hi ${esc(p.parentName)},`,
    leadHtml: verdict,
    bodyHtml,
    footerHtml: `Sent automatically after ${esc(p.studentName)} submitted an assessment on Anaxly. <a href="${p.unsubUrl}" style="color:#1F3852;text-decoration:underline;margin-left:4px;">Stop these emails</a>`,
  })
}

async function logNotification(row: {
  user_id: string
  kind: 'score' | 'test'
  module_id?: string | null
  module_title?: string | null
  score?: number | null
  sent_to: string
  status: 'sent' | 'failed'
}) {
  try {
    await createAdminClient().from('parent_notifications').insert(row)
  } catch (e: any) {
    console.warn('[ParentNotify] Could not log notification:', e?.message || e)
  }
}

/** Emails the parent about one quiz/exam score (+ proctoring integrity telemetry). Never throws. */
export async function notifyParentOfScore(args: {
  userId: string
  studentName: string
  settings: ParentSettings
  moduleId?: string | null
  moduleTitle: string
  score: number
  isTest?: boolean
  isProctoredExam?: boolean
  proctoring?: ExamProctoringTelemetry | null
}): Promise<'sent' | 'failed' | 'skipped'> {
  const { settings: s } = args
  if (!s.parent_email || !isValidEmail(s.parent_email)) return 'skipped'
  if (!args.isTest && !args.isProctoredExam && !shouldNotifyParent(s, args.score)) return 'skipped'
  if (!args.isTest && args.isProctoredExam && s.parent_alert_mode === 'off' && !args.proctoring) {
    return 'skipped'
  }

  // Dedupe repeated score alerts for the same module/paper within 12 hours
  if (!args.isTest) {
    try {
      const twelveHoursAgo = new Date(Date.now() - 12 * 60 * 60 * 1000).toISOString()
      const { data: recent } = await createAdminClient()
        .from('parent_notifications')
        .select('id')
        .eq('user_id', args.userId)
        .eq('kind', 'score')
        .eq('module_title', args.moduleTitle)
        .eq('status', 'sent')
        .gte('created_at', twelveHoursAgo)
        .limit(1)
        .maybeSingle()
      if (recent) return 'skipped'
    } catch {
      // ignore dedupe check error and continue delivery
    }
  }

  const mode = (s.parent_alert_mode || 'every') as ParentAlertMode
  const threshold = s.parent_low_score_threshold ?? 60
  const unsubUrl = `${siteUrl()}/api/parent/unsubscribe?u=${encodeURIComponent(args.userId)}&t=${parentUnsubscribeToken(args.userId)}`
  const ok = await sendEmail({
    to: s.parent_email,
    toName: s.parent_name,
    subject: `${args.isTest ? '[Test] ' : ''}${args.studentName} scored ${args.score}% · ${args.moduleTitle}`,
    html: scoreEmailHtml({
      parentName: s.parent_name?.trim() || 'there',
      studentName: args.studentName,
      moduleTitle: args.moduleTitle,
      score: args.score,
      threshold,
      mode,
      unsubUrl,
      isTest: args.isTest,
      proctoring: args.proctoring || null,
    }),
  })
  const status = ok ? 'sent' : 'failed'
  await logNotification({
    user_id: args.userId,
    kind: args.isTest ? 'test' : 'score',
    module_id: args.moduleId || null,
    module_title: args.moduleTitle,
    score: args.score,
    sent_to: s.parent_email,
    status,
  })
  return status
}

/** Sends a realistic mock daily summary email to the student's verified parent email and logs it. */
export async function sendMockParentReportEmail(args: {
  userId: string
  studentName: string
  parentName?: string | null
  parentEmail: string
  classLevel?: string | null
  board?: string | null
}): Promise<'sent' | 'failed' | 'skipped'> {
  const email = (args.parentEmail || '').trim().toLowerCase()
  if (!email || !isValidEmail(email)) return 'skipped'

  const todayLabel = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date())

  const studentName = args.studentName || 'Your child'
  const parent = esc(args.parentName?.trim() || 'Parent')
  const track = [args.classLevel || 'Class 10', args.board || 'CBSE'].filter(Boolean).join(' · ')
  const unsubUrl = `${siteUrl()}/api/parent/unsubscribe?u=${encodeURIComponent(args.userId)}&t=${parentUnsubscribeToken(args.userId)}`

  const bodyHtml = [
    renderAnaxlyKpiStrip([
      { label: 'Classes Today', value: '2/2', hint: '14 total taken', tone: 'sage' },
      { label: 'Schedule Tasks', value: 'All Done', hint: '100% complete', tone: 'sage' },
      { label: 'Study Time', value: '65m', hint: '6d streak' },
      { label: 'Focus Points', value: '148', hint: '+47 today', tone: 'sage' },
    ]),
    renderAnaxlyDetailTable([
      { label: 'Classes taken today', value: '2 classes (65 min)', tone: 'sage' },
      { label: 'Total classes taken overall', value: '14 classes' },
      { label: "Today's schedule status", value: '2 of 2 scheduled tasks done', tone: 'sage' },
      { label: 'Chapters completed overall', value: '6 chapters (8/9 concepts today)' },
      { label: 'Practice & quizzes done today', value: '1 completed (avg 86%)', tone: 'sage' },
      { label: 'Tutor rating (rolling avg)', value: '8.8/10' },
      { label: 'Study tokens used today', value: '3 tokens' },
      { label: 'Active study streak', value: '6 days' },
    ]),
    renderAnaxlyCallout({
      tone: 'neutral',
      label: 'Sample AI Tutor Remark (9/10)',
      bodyHtml: `${esc(studentName)} worked through core steps independently and asked clear follow-up questions during problem solving.`,
    }),
  ].join('')

  const html = renderAnaxlyEmailShell({
    subjectTitle: `${studentName}’s Sample Study Report · ${todayLabel}`,
    preheader: `Preview: 2 classes today (14 total) · Schedule: All Done · Focus Pts: 148.`,
    categoryLabel: 'Daily Study Digest · Preview',
    statusBadge: { label: 'Daily 8:00 PM IST format', tone: 'neutral' },
    titleHtml: `${esc(studentName)}’s Sample Report`,
    subtitleHtml: `${esc(todayLabel)} · ${esc(track)}`,
    greetingHtml: `Hi ${parent},`,
    leadHtml: `Here is a preview of the daily 8:00 PM IST parent study report for ${esc(studentName)} (${esc(track)}), showing classes taken, schedule task completion, quiz scores, tutor remarks, and Focus Points.`,
    bodyHtml,
    footerHtml: `Sent as a sample preview from Settings → Parent updates. <a href="${unsubUrl}" style="color:#1F3852;text-decoration:underline;margin-left:4px;">Stop these emails</a>`,
  })

  const ok = await sendEmail({
    to: email,
    toName: args.parentName,
    subject: `[Mock Test] ${args.studentName || 'Student'} Daily Report · Anaxly`,
    html,
  })
  const status = ok ? 'sent' : 'failed'
  await logNotification({
    user_id: args.userId,
    kind: 'test',
    module_title: 'Mock parent report (test)',
    score: 86,
    sent_to: email,
    status,
  })
  return status
}

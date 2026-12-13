import 'server-only'

import { createHmac, timingSafeEqual } from 'crypto'
import { createAdminClient } from '@/utils/supabase/admin'
import { sendEmail } from '@/lib/email/sendEmail'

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
  ).replace(/\/$/, '')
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
}) {
  const good = p.score >= 70
  const colour = good ? '#2E6347' : p.score >= p.threshold ? '#A16207' : '#B91C1C'
  const verdict = good
    ? `${esc(p.studentName)} has shown good understanding of this topic.`
    : `${esc(p.studentName)} may need a little more practice on this topic. A short revision session together could help.`
  return `
  <div style="font-family: Georgia, serif; background:#FAF8F3; color:#1F3852; padding:32px 20px;">
    <div style="max-width:560px; margin:0 auto; background:#FFFFFF; border:1px solid #E5E0D5; border-radius:16px; padding:28px;">
      <p style="margin:0 0 8px; font-size:13px; color:#2E6347; font-family:system-ui,sans-serif; font-weight:600;">
        Anaxly · Progress update${p.isTest ? ' (test email)' : ''}
      </p>
      <h1 style="margin:0 0 16px; font-size:22px; line-height:1.3;">${esc(p.studentName)} scored
        <span style="color:${colour};">${p.score}%</span> on a mastery quiz</h1>
      <p style="margin:0 0 18px; font-size:15px; line-height:1.6; font-family:system-ui,sans-serif; color:#334155;">
        Hi ${esc(p.parentName)}, ${verdict}
      </p>
      <table style="width:100%; border-collapse:collapse; font-family:system-ui,sans-serif; font-size:14px; margin-bottom:20px;">
        <tr><td style="padding:8px 0; border-bottom:1px solid #EFECE3; color:#64748B;">Topic</td>
            <td style="padding:8px 0; border-bottom:1px solid #EFECE3; text-align:right; font-weight:600;">${esc(p.moduleTitle)}</td></tr>
        <tr><td style="padding:8px 0; border-bottom:1px solid #EFECE3; color:#64748B;">Score</td>
            <td style="padding:8px 0; border-bottom:1px solid #EFECE3; text-align:right; font-weight:600; color:${colour};">${p.score}%</td></tr>
        <tr><td style="padding:8px 0; color:#64748B;">Date</td>
            <td style="padding:8px 0; text-align:right;">${new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}</td></tr>
      </table>
      <p style="margin:0 0 6px; font-size:12px; font-family:system-ui,sans-serif; color:#64748B;">
        You get these emails because ${esc(p.studentName)} added your address in Anaxly
        (${p.mode === 'low' ? `only scores below ${p.threshold}%` : 'every quiz score'}).
      </p>
      <p style="margin:0; font-size:12px; font-family:system-ui,sans-serif;">
        <a href="${p.unsubUrl}" style="color:#1F3852;">Stop these emails</a>
      </p>
    </div>
  </div>`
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

/** Emails the parent about one quiz score if the student's settings ask for it. Never throws. */
export async function notifyParentOfScore(args: {
  userId: string
  studentName: string
  settings: ParentSettings
  moduleId?: string | null
  moduleTitle: string
  score: number
  isTest?: boolean
}): Promise<'sent' | 'failed' | 'skipped'> {
  const { settings: s } = args
  if (!args.isTest && !shouldNotifyParent(s, args.score)) return 'skipped'
  if (!s.parent_email || !isValidEmail(s.parent_email)) return 'skipped'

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

  const student = esc(args.studentName || 'Your child')
  const parent = esc(args.parentName?.trim() || 'Parent')
  const track = esc([args.classLevel || 'Class 10', args.board || 'CBSE'].filter(Boolean).join(' · '))
  const unsubUrl = `${siteUrl()}/api/parent/unsubscribe?u=${encodeURIComponent(args.userId)}&t=${parentUnsubscribeToken(args.userId)}`

  const html = `<!DOCTYPE html>
<html>
<body style="font-family:system-ui,-apple-system,sans-serif;background:#FAF8F3;margin:0;padding:24px;color:#1F3852">
  <div style="max-width:600px;margin:0 auto;background:#FFFFFF;border:1px solid #E5E0D5;border-radius:16px;padding:26px">
    <div style="border-bottom:1px solid #EFECE6;padding-bottom:14px">
      <div style="font-size:11px;font-weight:700;color:#475569;letter-spacing:0.06em;text-transform:uppercase">Anaxly Daily Study Report · Test Mock Email · 8:00 PM IST</div>
      <h1 style="font-family:Georgia,serif;font-size:21px;margin:4px 0 0;color:#1F3852">${student}’s Sample Report — ${esc(todayLabel)}</h1>
    </div>

    <p style="margin:14px 0 12px;font-size:14px;line-height:1.55">Hi ${parent},</p>
    <p style="margin:0 0 16px;font-size:14px;color:#334155;line-height:1.55">
      This is a mock preview of the daily 8:00 PM IST parent report for ${student} (${track}). Strong concentration, consistent Crash Course execution, and high tutor engagement.
    </p>

    <table role="presentation" style="width:100%;border-collapse:collapse;background:#FAF8F3;border:1px solid #E5E0D5;border-radius:12px;margin-bottom:16px">
      <tr>
        <td style="padding:12px;text-align:center;border-right:1px solid #E5E0D5">
          <div style="font-size:11px;color:#64748B">Focus Points</div>
          <div style="font-size:20px;font-weight:700;color:#1F3852">148</div>
          <div style="font-size:11px;color:#15803D">+47 today</div>
        </td>
        <td style="padding:12px;text-align:center;border-right:1px solid #E5E0D5">
          <div style="font-size:11px;color:#64748B">Avg Tutor Rating</div>
          <div style="font-size:20px;font-weight:700;color:#1F3852">8.8/10</div>
          <div style="font-size:11px;color:#64748B">7-day rolling</div>
        </td>
        <td style="padding:12px;text-align:center;border-right:1px solid #E5E0D5">
          <div style="font-size:11px;color:#64748B">Study Time</div>
          <div style="font-size:20px;font-weight:700;color:#1F3852">65m</div>
          <div style="font-size:11px;color:#64748B">On schedule</div>
        </td>
        <td style="padding:12px;text-align:center">
          <div style="font-size:11px;color:#64748B">Quiz Score</div>
          <div style="font-size:20px;font-weight:700;color:#15803D">86%</div>
          <div style="font-size:11px;color:#64748B">Sample module</div>
        </td>
      </tr>
    </table>

    <div style="padding:12px 14px;border:1px solid #E5E0D5;border-radius:10px;background:#FAF8F3;margin-bottom:16px">
      <div style="font-size:12px;font-weight:600;color:#1F3852">Sample AI Tutor Remark (9/10)</div>
      <p style="margin:4px 0 0;font-size:13px;line-height:1.5;color:#334155">
        ${student} worked through key concepts independently and asked clear follow-up questions during problem solving.
      </p>
    </div>

    <p style="margin:18px 0 0;padding-top:14px;border-top:1px solid #EFECE6;font-size:12px;color:#64748B;line-height:1.5">
      Sent as a mock test preview from Settings → Parent updates.
      <a href="${unsubUrl}" style="color:#1F3852;margin-left:6px">Stop these emails</a>
    </p>
  </div>
</body>
</html>`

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

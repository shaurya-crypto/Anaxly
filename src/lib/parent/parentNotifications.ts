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
  return (process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000').replace(/\/$/, '')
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

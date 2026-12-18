import 'server-only'

import { createHmac, timingSafeEqual } from 'crypto'
import { createAdminClient } from '@/utils/supabase/admin'
import { sendEmail } from '@/lib/email/sendEmail'
import {
  renderAnaxlyCallout,
  renderAnaxlyDetailTable,
  renderAnaxlyEmailShell,
  renderAnaxlyKpiStrip,
} from '@/lib/email/anaxlyEmailTemplate'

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
}) {
  const good = p.score >= 70
  const tone: 'sage' | 'amber' | 'crimson' = good ? 'sage' : p.score >= p.threshold ? 'amber' : 'crimson'
  const dateLabel = new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })
  const verdict = good
    ? `${esc(p.studentName)} showed solid understanding on this quiz.`
    : `${esc(p.studentName)} could benefit from a quick revision on this topic.`

  const bodyHtml = renderAnaxlyDetailTable([
    { label: 'Assessment / Topic', value: p.moduleTitle },
    { label: 'Score achieved', value: `${p.score}%`, tone },
    { label: 'Completed on', value: dateLabel },
  ])

  return renderAnaxlyEmailShell({
    subjectTitle: `${p.studentName} scored ${p.score}% · ${p.moduleTitle}`,
    preheader: `${p.studentName} scored ${p.score}% on ${p.moduleTitle}.`,
    categoryLabel: p.isTest ? 'Parent Alert Preview' : 'Assessment Score Update',
    statusBadge: {
      label: good ? 'Strong performance' : p.score >= p.threshold ? 'On track' : 'Needs revision',
      tone,
    },
    titleHtml: `${esc(p.studentName)} scored ${p.score}%`,
    subtitleHtml: esc(p.moduleTitle),
    greetingHtml: `Hi ${esc(p.parentName)},`,
    leadHtml: verdict,
    bodyHtml,
    footerHtml: `Sent because ${esc(p.studentName)} added your email for ${
      p.mode === 'low' ? `scores below ${p.threshold}%` : 'every assessment score'
    }. <a href="${p.unsubUrl}" style="color:#1F3852;text-decoration:underline;margin-left:4px;">Stop these emails</a>`,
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

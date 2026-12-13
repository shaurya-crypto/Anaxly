import { NextResponse } from 'next/server'
import { createAdminClient } from '@/utils/supabase/admin'
import { verifyParentUnsubscribeToken } from '@/lib/parent/parentNotifications'
import { invalidateUserProfileCache } from '@/lib/cache/dataCache'

export const dynamic = 'force-dynamic'

function page(title: string, body: string, status = 200) {
  return new NextResponse(
    `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title></head>
<body style="font-family:system-ui,sans-serif;background:#FAF8F3;color:#1F3852;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0">
<div style="max-width:440px;background:#fff;border:1px solid #E5E0D5;border-radius:16px;padding:28px;text-align:center">
<h1 style="font-family:Georgia,serif;font-size:22px;margin:0 0 10px">${title}</h1><p style="margin:0;color:#475569;line-height:1.6">${body}</p></div></body></html>`,
    { status, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
  )
}

function readParams(url: URL) {
  const userId = url.searchParams.get('u') || ''
  const token = url.searchParams.get('t') || ''
  const valid = /^[0-9a-f-]{36}$/i.test(userId) && verifyParentUnsubscribeToken(userId, token)
  return { userId, token, valid }
}

/**
 * Stop link from parent emails. GET only shows a confirm button, so mail scanners
 * that prefetch links never turn alerts off; the POST does the change.
 */
export async function GET(req: Request) {
  const url = new URL(req.url)
  const { userId, token, valid } = readParams(url)
  if (!valid) return page('Link not valid', 'This link is broken or has expired.', 400)
  return page(
    'Stop progress emails?',
    `You will stop getting quiz score emails for this student.<br><br>
<form method="post" action="/api/parent/unsubscribe?u=${encodeURIComponent(userId)}&t=${encodeURIComponent(token)}">
<button type="submit" style="cursor:pointer;background:#1F3852;color:#fff;border:0;border-radius:10px;padding:10px 18px;font-size:14px">Stop emails</button></form>`
  )
}

export async function POST(req: Request) {
  const { userId, valid } = readParams(new URL(req.url))
  if (!valid) return page('Link not valid', 'This link is broken or has expired.', 400)
  const { error } = await createAdminClient()
    .from('profiles')
    .update({
      parent_alert_mode: 'off',
      daily_digest_enabled: false,
      updated_at: new Date().toISOString(),
    })
    .eq('id', userId)
  if (error) return page('Something went wrong', 'Please try the link again in a minute.', 500)
  invalidateUserProfileCache(userId)
  return page('Emails stopped', 'You will no longer get progress emails for this student. They can turn them back on in their settings.')
}

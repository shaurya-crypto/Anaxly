import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/utils/supabase/admin'
import { getTestAccessUser } from '@/lib/testAccess'
import { isEmailConfigured, sendEmail } from '@/lib/email/sendEmail'
import { isValidEmail, notifyParentOfScore } from '@/lib/parent/parentNotifications'
import { buildAndSendDailyParentReport } from '@/lib/parent/dailyParentReport'

export const dynamic = 'force-dynamic'

function buildMockDailyReportHtml(parentEmail: string, score: number) {
  const todayLabel = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date())

  const scoreColor = score >= 60 ? '#15803D' : '#B91C1C'

  return {
    subject: `[TEST MOCK] Anaxly Daily Report: Aarav (148 Focus Pts · ${todayLabel})`,
    html: `<!DOCTYPE html>
<html>
<body style="font-family:system-ui,-apple-system,sans-serif;background:#FAF8F3;margin:0;padding:24px;color:#1F3852">
  <div style="max-width:600px;margin:0 auto;background:#FFFFFF;border:1px solid #E5E0D5;border-radius:16px;padding:26px">
    <div style="border-bottom:1px solid #EFECE6;padding-bottom:14px">
      <div style="font-size:11px;font-weight:700;color:#475569;letter-spacing:0.06em;text-transform:uppercase">Anaxly Daily Study Report · Test Mock Sandbox · 8:00 PM IST</div>
      <h1 style="font-family:Georgia,serif;font-size:21px;margin:4px 0 0;color:#1F3852">Aarav Sharma’s Study Summary — ${todayLabel}</h1>
    </div>

    <p style="margin:14px 0 8px;font-size:14px;line-height:1.55">Dear Parent (${parentEmail}),</p>
    <div style="display:inline-block;padding:5px 10px;border-radius:999px;font-size:12px;font-weight:600;background:#ECFDF5;color:#15803D;border:1px solid #BBF7D0">Exemplary Study Day (Mock Data)</div>
    <p style="margin:8px 0 16px;font-size:14px;color:#334155;line-height:1.55">Strong concentration, consistent Crash Course execution, and high tutor engagement today.</p>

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
          <div style="font-size:20px;font-weight:700;color:#1F3852">85m</div>
          <div style="font-size:11px;color:#64748B">12d streak</div>
        </td>
        <td style="padding:12px;text-align:center">
          <div style="font-size:11px;color:#64748B">Tokens Used</div>
          <div style="font-size:20px;font-weight:700;color:#1F3852">4</div>
          <div style="font-size:11px;color:#64748B">Practice & cards</div>
        </td>
      </tr>
    </table>

    <h2 style="font-size:14px;margin:16px 0 6px;color:#1F3852">Today’s Schedule Adherence</h2>
    <table style="width:100%;border-collapse:collapse;border:1px solid #EFECE6;border-radius:8px">
      <tr>
        <td style="padding:8px 10px;border-bottom:1px solid #EFECE6;font-size:13px;color:#1F3852">Mathematics — Ch 3: Pair of Linear Equations</td>
        <td style="padding:8px 10px;border-bottom:1px solid #EFECE6;font-size:12px;color:#64748B;text-align:center">Session 1</td>
        <td style="padding:8px 10px;border-bottom:1px solid #EFECE6;font-size:12px;font-weight:600;color:#15803D;text-align:right">Completed</td>
      </tr>
      <tr>
        <td style="padding:8px 10px;border-bottom:1px solid #EFECE6;font-size:13px;color:#1F3852">Science — Ch 6: Control and Coordination</td>
        <td style="padding:8px 10px;border-bottom:1px solid #EFECE6;font-size:12px;color:#64748B;text-align:center">Session 2</td>
        <td style="padding:8px 10px;border-bottom:1px solid #EFECE6;font-size:12px;font-weight:600;color:#15803D;text-align:right">Completed</td>
      </tr>
    </table>

    <h2 style="font-size:14px;margin:16px 0 6px;color:#1F3852">Chapters & Practice Covered</h2>
    <ul style="margin:0;padding-left:18px">
      <li style="margin:4px 0;font-size:13px;color:#334155">Ch 3: Linear Equations Graphical & Substitution Method (Completed · Quiz: <strong style="color:${scoreColor}">${score}%</strong>)</li>
      <li style="margin:4px 0;font-size:13px;color:#334155">Untimed Practice Paper: Class 10 Quadratic Equations (84%)</li>
    </ul>

    <h2 style="font-size:14px;margin:16px 0 6px;color:#1F3852">Tutor Remarks</h2>
    <div style="padding:10px 12px;border:1px solid #E5E0D5;border-radius:10px;background:#FAF8F3;margin-top:8px">
      <div style="font-size:12px;font-weight:600;color:#1F3852">Tutor Rating: 9/10 · 42 min</div>
      <p style="margin:4px 0 0;font-size:13px;line-height:1.5;color:#334155">Aarav derived the elimination steps independently and asked sharp clarification questions on parallel vs coincident lines. Practice 3 word-problem setups tomorrow.</p>
    </div>

    <h2 style="font-size:14px;margin:16px 0 6px;color:#1F3852">Focus Points Breakdown (+52 / -5)</h2>
    <ul style="margin:0;padding-left:18px">
      <li style="margin:4px 0;font-size:13px;color:#1F3852"><strong>+25 FP</strong> — Completed Ch 3 Module</li>
      <li style="margin:4px 0;font-size:13px;color:#1F3852"><strong>+10 FP</strong> — Same-day scheduled Crash Course match</li>
      <li style="margin:4px 0;font-size:13px;color:#1F3852"><strong>+12 FP</strong> — Tutor rating 9/10</li>
      <li style="margin:4px 0;font-size:13px;color:#1F3852"><strong>+5 FP</strong> — Active interactive class study</li>
      <li style="margin:4px 0;font-size:13px;color:#B91C1C"><strong>-5 FP</strong> — Brief off-task pause early in session (resolved cleanly)</li>
    </ul>

    <div style="margin-top:18px;padding:14px;border-radius:12px;border:1px solid #D8E2DC;background:#F4F8F5">
      <div style="font-size:12px;font-weight:700;color:#1F3852;letter-spacing:0.04em;text-transform:uppercase">Sunday Weekly Rollup Preview (Last 7 Days)</div>
      <p style="margin:6px 0 0;font-size:13px;color:#334155;line-height:1.55">
        Weekly Focus Delta: <strong>+185 FP</strong> (+42 vs last week) · Class rank this week: <strong>#4</strong> · Weekly Sessions: <strong>9</strong> · Avg Tutor Rating: <strong>8.8/10</strong> · Missed Weekday Classes: <strong>0</strong><br>
        Topics to revisit next week: <strong>Trigonometric Identities, Parallel Resistance Numericals</strong>
      </p>
    </div>

    <p style="margin:22px 0 0;padding-top:14px;border-top:1px solid #EFECE6;font-size:12px;color:#64748B;line-height:1.5">
      Sent from Anaxly Test Sandbox using synthetic mock student data (no database rows altered).
    </p>
  </div>
</body>
</html>`,
  }
}

function buildMockScoreEmailHtml(parentEmail: string, score: number) {
  const good = score >= 60
  const colour = good ? '#15803D' : '#B91C1C'
  return {
    subject: `[TEST MOCK] Aarav scored ${score}% · Ch 3: Pair of Linear Equations`,
    html: `<div style="font-family: Georgia, serif; background:#FAF8F3; color:#1F3852; padding:32px 20px;">
  <div style="max-width:560px; margin:0 auto; background:#FFFFFF; border:1px solid #E5E0D5; border-radius:16px; padding:28px;">
    <p style="margin:0 0 8px; font-size:13px; color:#2E6347; font-family:system-ui,sans-serif; font-weight:600;">Anaxly · Progress update (mock sandbox email)</p>
    <h1 style="margin:0 0 16px; font-size:22px; line-height:1.3;">Aarav scored <span style="color:${colour};">${score}%</span> on a mastery quiz</h1>
    <p style="margin:0 0 18px; font-size:15px; line-height:1.6; font-family:system-ui,sans-serif; color:#334155;">
      Hi Parent (${parentEmail}), ${good ? 'Aarav has shown strong understanding of this topic.' : 'Aarav may need a little more practice on this topic. A short revision session together could help.'}
    </p>
    <table style="width:100%; border-collapse:collapse; font-family:system-ui,sans-serif; font-size:14px; margin-bottom:20px;">
      <tr><td style="padding:8px 0; border-bottom:1px solid #EFECE3; color:#64748B;">Topic</td><td style="padding:8px 0; border-bottom:1px solid #EFECE3; text-align:right; font-weight:600;">Ch 3: Pair of Linear Equations (Mock)</td></tr>
      <tr><td style="padding:8px 0; border-bottom:1px solid #EFECE3; color:#64748B;">Score</td><td style="padding:8px 0; border-bottom:1px solid #EFECE3; text-align:right; font-weight:600; color:${colour};">${score}%</td></tr>
      <tr><td style="padding:8px 0; color:#64748B;">Student Track</td><td style="padding:8px 0; text-align:right;">Class 10 · CBSE (Mock Data)</td></tr>
    </table>
    <p style="margin:0; font-size:12px; font-family:system-ui,sans-serif; color:#64748B;">Generated from /test/acceptance sandbox using completely mocked data.</p>
  </div>
</div>`,
  }
}

/** Test-only: sends either complete mock parent emails to an explicit address OR live profile tests. */
export async function POST(req: NextRequest) {
  const user = await getTestAccessUser()
  if (!user) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const body = await req.json().catch(() => ({}))
  const mode = body.mode === 'live' ? 'live' : 'mock'
  const action = body.action === 'score' ? 'score' : 'daily'
  const score = Math.min(100, Math.max(0, Math.round(Number(body.score ?? 82))))

  if (mode === 'mock') {
    const targetEmail = String(body.parentEmail || 'shauryaprabhakar097@gmail.com').trim().toLowerCase()
    if (!isValidEmail(targetEmail)) {
      return NextResponse.json({ ok: false, error: 'Enter a valid email address' }, { status: 400 })
    }
    if (!isEmailConfigured()) {
      return NextResponse.json(
        { ok: false, error: 'No mail provider env key configured on server (BREVO_SMTP_KEY / BREVO_API_KEY / RESEND_API_KEY).' },
        { status: 503 }
      )
    }

    const emailPayload =
      action === 'daily'
        ? buildMockDailyReportHtml(targetEmail, score)
        : buildMockScoreEmailHtml(targetEmail, score)

    const ok = await sendEmail({
      to: targetEmail,
      toName: 'Parent (Test Sandbox)',
      subject: emailPayload.subject,
      html: emailPayload.html,
    })

    return NextResponse.json({
      ok,
      mode: 'mock',
      status: ok ? 'sent' : 'failed',
      sentToMasked: targetEmail,
      alertMode: action === 'daily' ? 'mock_daily_8pm' : 'mock_score_alert',
      providerReady: true,
      subject: emailPayload.subject,
      error: ok ? undefined : 'sendEmail() returned false — check server console / Brevo sender verification or port 587 firewall.',
    })
  }

  const admin = createAdminClient()
  const { data: prof } = await admin
    .from('profiles')
    .select('full_name, parent_name, parent_email, parent_alert_mode, parent_low_score_threshold')
    .eq('id', user.id)
    .maybeSingle()
  if (!prof?.parent_email) {
    return NextResponse.json({ ok: false, error: "Save a parent's email in Settings first" }, { status: 400 })
  }

  let status: string
  if (action === 'daily') {
    const res = await buildAndSendDailyParentReport({ userId: user.id, isPreview: true })
    status = res.status
  } else {
    status = await notifyParentOfScore({
      userId: user.id,
      studentName: prof.full_name?.trim()?.split(' ')[0] || 'Your child',
      settings: prof,
      moduleTitle: `Acceptance test quiz (${score}%)`,
      score,
      isTest: true,
    })
  }

  const { data: log } = await admin
    .from('parent_notifications')
    .select('kind, module_title, score, status, created_at')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false })
    .limit(5)

  return NextResponse.json({
    ok: status === 'sent',
    mode: 'live',
    status,
    sentToMasked: prof.parent_email.replace(/^(.).*(@.*)$/, '$1***$2'),
    alertMode: prof.parent_alert_mode || 'off',
    log: log || [],
  })
}

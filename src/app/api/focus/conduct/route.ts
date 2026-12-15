import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'
import {
  classifyStudentConductMessage,
  recordFocusEvent,
  toISTDateString,
} from '@/lib/focus/focusPointsEngine'
import { enforceApiRateLimit } from '@/lib/rateLimit'
import {
  ABUSE_TOTAL_STRIKE_THRESHOLD,
  checkUserAbuseStatus,
} from '@/lib/abuseAndSessionLimits'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const limited = await enforceApiRateLimit({
    req,
    routeKey: 'focus_conduct',
    userId: user.id,
    ipLimit: 40,
    userLimit: 25,
    windowSeconds: 60,
  })
  if (limited) return limited

  let body: any = {}
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const text = String(body.text || '').trim()
  if (!text) {
    const abuse = await checkUserAbuseStatus(user.id)
    return NextResponse.json({ ok: true, flagged: false, ...abuse })
  }

  const verdict = classifyStudentConductMessage(text)
  if (!verdict.flagged) {
    const abuse = await checkUserAbuseStatus(user.id)
    return NextResponse.json({ ok: true, flagged: false, ...abuse })
  }

  const istDate = toISTDateString()
  const turnKey = String(body.turnKey || `${Date.now()}`).slice(0, 64)
  const isPromptInjection = /\b(system\s+prompt|jailbreak|previous\s+instructions|bypass\s+(?:your\s+)?rules|developer\s+mode|act\s+as\s+dan)\b/i.test(
    text
  )
  const delta = verdict.severity === 'severe' ? -20 : -5
  const moduleId = typeof body.moduleId === 'string' ? body.moduleId : null

  const res = await recordFocusEvent({
    userId: user.id,
    delta,
    category: 'conduct',
    reasonCode: isPromptInjection
      ? 'prompt_injection_abuse'
      : verdict.severity === 'severe'
      ? 'severe_conduct_violation'
      : 'mild_offtask_conduct',
    title: isPromptInjection
      ? 'Prompt manipulation attempt blocked (-20 FP)'
      : verdict.severity === 'severe'
      ? 'Classroom conduct violation (-20 FP)'
      : 'Off-task / disruptive remark during class (-5 FP)',
    moduleId,
    metadata: {
      severity: verdict.severity,
      reason: verdict.reason,
      excerpt: text.slice(0, 120),
    },
    idempotencyKey: `conduct:${user.id}:${istDate}:${turnKey}`,
    istDate,
  })

  const abuse = await checkUserAbuseStatus(user.id)

  return NextResponse.json({
    ok: true,
    flagged: true,
    severity: verdict.severity,
    reason: verdict.reason,
    delta: res.delta,
    focusPoints: res.focusPoints,
    strikes: abuse.strikes,
    strikeThreshold: ABUSE_TOTAL_STRIKE_THRESHOLD,
    blocked: abuse.blocked,
    blockedUntil: abuse.blockedUntil,
    message: abuse.blocked
      ? abuse.message
      : `Conduct warning (${abuse.strikes}/${ABUSE_TOTAL_STRIKE_THRESHOLD}): Keep classroom language respectful and on-topic. Further abuse will pause access.`,
  })
}

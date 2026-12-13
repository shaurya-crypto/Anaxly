import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'
import {
  classifyStudentConductMessage,
  recordFocusEvent,
  toISTDateString,
} from '@/lib/focus/focusPointsEngine'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  let body: any = {}
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const text = String(body.text || '').trim()
  if (!text) {
    return NextResponse.json({ ok: true, flagged: false })
  }

  const verdict = classifyStudentConductMessage(text)
  if (!verdict.flagged) {
    return NextResponse.json({ ok: true, flagged: false })
  }

  const istDate = toISTDateString()
  const turnKey = String(body.turnKey || `${Date.now()}`).slice(0, 64)
  const delta = verdict.severity === 'severe' ? -20 : -5
  const moduleId = typeof body.moduleId === 'string' ? body.moduleId : null

  const res = await recordFocusEvent({
    userId: user.id,
    delta,
    category: 'conduct',
    reasonCode: verdict.severity === 'severe' ? 'severe_conduct_violation' : 'mild_offtask_conduct',
    title:
      verdict.severity === 'severe'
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

  return NextResponse.json({
    ok: true,
    flagged: true,
    severity: verdict.severity,
    reason: verdict.reason,
    delta: res.delta,
    focusPoints: res.focusPoints,
  })
}

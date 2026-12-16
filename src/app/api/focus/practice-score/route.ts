import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'
import { createAdminClient } from '@/utils/supabase/admin'
import { notifyParentOfScore } from '@/lib/parent/parentNotifications'
import { recordFocusEvent, toISTDateString } from '@/lib/focus/focusPointsEngine'
import { enforceApiRateLimit } from '@/lib/rateLimit'
import { invalidateUserToolArtifactsCache } from '@/lib/cache/dataCache'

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
    routeKey: 'focus_practice_score',
    userId: user.id,
    ipLimit: 30,
    userLimit: 20,
    windowSeconds: 60,
  })
  if (limited) return limited

  let body: any = {}
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const cardId = String(body.cardId || '').trim().slice(0, 100)
  const title = String(body.title || 'Quick Practice Cards').trim().slice(0, 140)
  const totalCount = Math.max(1, Math.round(Number(body.totalCount || 1)))
  const gotItCount = Math.max(0, Math.min(totalCount, Math.round(Number(body.gotItCount || 0))))
  const accuracy = Math.round((gotItCount / totalCount) * 100)

  if (!cardId) {
    return NextResponse.json({ error: 'cardId is required' }, { status: 400 })
  }

  const istDate = toISTDateString()
  const delta = accuracy >= 80 ? 15 : 8

  const res = await recordFocusEvent({
    userId: user.id,
    delta,
    category: 'practice',
    reasonCode: 'quick_practice_cards_completed',
    title: `Completed ${title} (${gotItCount}/${totalCount} · ${accuracy}%)`,
    metadata: { cardId, gotItCount, totalCount, accuracy },
    idempotencyKey: `quick_cards:${user.id}:${cardId}:${istDate}`,
    istDate,
  })
  invalidateUserToolArtifactsCache(user.id)

  // Notify parent if immediate/low-score alerts apply
  try {
    const admin = createAdminClient()
    const { data: prof } = await admin
      .from('profiles')
      .select('full_name, parent_name, parent_email, parent_alert_mode, parent_low_score_threshold')
      .eq('id', user.id)
      .maybeSingle()

    if (prof?.parent_email) {
      await notifyParentOfScore({
        userId: user.id,
        studentName: prof.full_name || 'Student',
        settings: {
          parent_name: prof.parent_name,
          parent_email: prof.parent_email,
          parent_alert_mode: prof.parent_alert_mode,
          parent_low_score_threshold: prof.parent_low_score_threshold,
        },
        moduleTitle: title,
        score: accuracy,
      })
    }
  } catch (err) {
    console.warn('[PracticeScore] Parent notification skipped:', err)
  }

  return NextResponse.json({
    ok: true,
    accuracy,
    delta: res.delta,
    focusPoints: res.focusPoints,
    weeklyFocusPoints: res.weeklyFocusPoints,
  })
}

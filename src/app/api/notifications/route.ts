import { NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'
import { buildNotificationsFeed } from '@/lib/notifications/buildNotificationsFeed'
import { enforceApiRateLimit } from '@/lib/rateLimit'
import { notificationsCacheStore } from '@/lib/cache/dataCache'

export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
  try {
    const supabase = await createClient()
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser()

    if (error || !user) {
      return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 })
    }

    const limited = await enforceApiRateLimit({
      req,
      routeKey: 'notifications_get',
      userId: user.id,
      ipLimit: 45,
      userLimit: 30,
      windowSeconds: 60,
    })
    if (limited) return limited

    const payload = await notificationsCacheStore.getOrSet(
      `notifications_${user.id}`,
      () =>
        buildNotificationsFeed({
          id: user.id,
          email: user.email,
        })
    )

    return NextResponse.json(payload, {
      headers: { 'Cache-Control': 'no-store' },
    })
  } catch (err: any) {
    console.warn('[Notifications API] Error:', err?.message || err)
    return NextResponse.json(
      { ok: false, error: 'Unable to load notifications right now.' },
      { status: 500 }
    )
  }
}

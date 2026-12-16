import { NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'
import { createAdminClient } from '@/utils/supabase/admin'
import { recordFocusEvent, toISTDateString } from '@/lib/focus/focusPointsEngine'
import { grantDailyStreakTokens } from '@/lib/tokens/serverTokenWallet'
import {
  dailyCheckinCacheStore,
  invalidateFocusCaches,
  invalidateUserCheckinCache,
  invalidateUserProfileCache,
  invalidateUserWalletCache,
} from '@/lib/cache/dataCache'
import { enforceApiRateLimit } from '@/lib/rateLimit'

export const dynamic = 'force-dynamic'

export interface StreakRewardTier {
  id: string
  label: string
  minStreak: number
  tokens: number
  focusPoints: number
}

/**
 * Tokens are NOT awarded on Day 1 or Day 7.
 * Days 1-10 earn Focus Points only; Study Tokens unlock after 10 consecutive days (Day 11+).
 */
const REWARD_MILESTONES: StreakRewardTier[] = [
  { id: 'd1', label: 'Days 1–3', minStreak: 1, tokens: 0, focusPoints: 5 },
  { id: 'd4', label: 'Days 4–6', minStreak: 4, tokens: 0, focusPoints: 10 },
  { id: 'd7', label: 'Days 7–10', minStreak: 7, tokens: 0, focusPoints: 15 },
  { id: 'd11', label: 'Days 11–14', minStreak: 11, tokens: 1, focusPoints: 20 },
  { id: 'd15', label: 'Days 15–20', minStreak: 15, tokens: 2, focusPoints: 25 },
  { id: 'd21', label: 'Days 21–29', minStreak: 21, tokens: 3, focusPoints: 30 },
  { id: 'd30', label: 'Day 30+', minStreak: 30, tokens: 5, focusPoints: 40 },
]

function rewardForStreak(streakDay: number): { tokens: number; focusPoints: number; label: string } {
  const s = Math.max(1, Math.round(streakDay))
  if (s >= 30) return { tokens: 5, focusPoints: 40, label: `Day ${s}` }
  if (s >= 21) return { tokens: 3, focusPoints: 30, label: `Day ${s}` }
  if (s >= 15) return { tokens: 2, focusPoints: 25, label: `Day ${s}` }
  if (s >= 11) return { tokens: 1, focusPoints: 20, label: `Day ${s}` }
  if (s >= 7) return { tokens: 0, focusPoints: 15, label: `Day ${s}` }
  if (s >= 4) return { tokens: 0, focusPoints: 10, label: `Day ${s}` }
  return { tokens: 0, focusPoints: 5, label: `Day ${s}` }
}

function shiftIST(istDate: string, deltaDays: number): string {
  const dt = new Date(`${istDate}T00:00:00+05:30`)
  dt.setUTCDate(dt.getUTCDate() + deltaDays)
  return toISTDateString(dt)
}

function getMondayOfWeekIST(istDate: string): string {
  const dt = new Date(`${istDate}T12:00:00+05:30`)
  const day = dt.getUTCDay()
  const diffToMon = day === 0 ? -6 : 1 - day
  return shiftIST(istDate, diffToMon)
}

async function buildCheckinState(userId: string) {
  const admin = createAdminClient()
  const todayIst = toISTDateString()
  const yesterdayIst = shiftIST(todayIst, -1)
  const mondayIst = getMondayOfWeekIST(todayIst)

  const [{ data: prof }, { data: todayClaim }, { data: weekEvents }, { data: weekProgress }] = await Promise.all([
    admin
      .from('profiles')
      .select('current_streak, longest_streak, last_active_date, focus_points, token_balance')
      .eq('id', userId)
      .maybeSingle(),
    admin
      .from('focus_point_events')
      .select('id, delta, metadata')
      .eq('idempotency_key', `daily_checkin:${userId}:${todayIst}`)
      .maybeSingle(),
    admin
      .from('focus_point_events')
      .select('ist_date')
      .eq('user_id', userId)
      .gte('ist_date', mondayIst)
      .lte('ist_date', todayIst),
    admin
      .from('user_progress')
      .select('completed_at, started_at')
      .eq('user_id', userId)
      .gte('started_at', new Date(`${mondayIst}T00:00:00+05:30`).toISOString()),
  ])

  const lastActive = prof?.last_active_date ? String(prof.last_active_date).slice(0, 10) : null
  const rawStreak = Math.max(0, Number(prof?.current_streak ?? 0))
  const isStreakIntact = lastActive === todayIst || lastActive === yesterdayIst

  // Break the persisted streak immediately in DB if at least 1 full IST day was missed
  if (!isStreakIntact && rawStreak > 0) {
    await admin
      .from('profiles')
      .update({ current_streak: 0, updated_at: new Date().toISOString() })
      .eq('id', userId)
    invalidateUserProfileCache(userId)
  }

  const activeStreak = isStreakIntact ? Math.max(rawStreak, lastActive === todayIst ? 1 : 0) : 0
  const longestStreak = Math.max(activeStreak, Number(prof?.longest_streak ?? 0))
  const claimedToday = Boolean(todayClaim)

  const effectiveStreakForToday = claimedToday
    ? Math.max(1, activeStreak)
    : lastActive === todayIst
      ? Math.max(1, activeStreak)
      : activeStreak + 1

  const todayReward = rewardForStreak(effectiveStreakForToday)
  const activeSet = new Set<string>((weekEvents || []).map((e: any) => String(e.ist_date)))
  for (const p of weekProgress || []) {
    if (p.completed_at) activeSet.add(toISTDateString(new Date(p.completed_at)))
    else if (p.started_at) activeSet.add(toISTDateString(new Date(p.started_at)))
  }

  const weekDays = ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((label, idx) => {
    const date = shiftIST(mondayIst, idx)
    return {
      label,
      date,
      isToday: date === todayIst,
      isFuture: date > todayIst,
      studied: activeSet.has(date),
    }
  })

  return {
    todayIst,
    claimedToday,
    streakBroken: !isStreakIntact && rawStreak > 0,
    currentStreak: activeStreak,
    longestStreak,
    nextStreakDay: effectiveStreakForToday,
    daysUntilTokens: Math.max(0, 11 - (claimedToday ? activeStreak : effectiveStreakForToday)),
    todayReward,
    milestones: REWARD_MILESTONES,
    weekDays,
    focusPoints: Number(prof?.focus_points ?? 100),
    tokenBalance: Number(prof?.token_balance ?? 0),
  }
}

export async function GET() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const todayIst = toISTDateString()
  const state = await dailyCheckinCacheStore.getOrSet(
    `checkin_${user.id}_${todayIst}`,
    () => buildCheckinState(user.id)
  )
  return NextResponse.json({ ok: true, ...state }, { headers: { 'Cache-Control': 'no-store' } })
}

export async function POST(req: Request) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const limited = await enforceApiRateLimit({
    req,
    routeKey: 'focus_checkin',
    userId: user.id,
    ipLimit: 20,
    userLimit: 10,
    windowSeconds: 60,
  })
  if (limited) return limited

  const admin = createAdminClient()
  const todayIst = toISTDateString()
  const yesterdayIst = shiftIST(todayIst, -1)

  const { data: prof } = await admin
    .from('profiles')
    .select('current_streak, longest_streak, last_active_date, email, token_balance')
    .eq('id', user.id)
    .maybeSingle()

  const lastActive = prof?.last_active_date ? String(prof.last_active_date).slice(0, 10) : null
  const prevStreak = Math.max(0, Number(prof?.current_streak ?? 0))
  // Break to 1 if yesterday wasn't active; increment only if yesterday was active; keep if already active today
  const nextStreak =
    lastActive === todayIst
      ? Math.max(1, prevStreak)
      : lastActive === yesterdayIst
        ? prevStreak + 1
        : 1
  const nextLongest = Math.max(nextStreak, Number(prof?.longest_streak ?? 0))
  const reward = rewardForStreak(nextStreak)

  const titleSuffix =
    reward.tokens > 0
      ? `(+${reward.tokens} ${reward.tokens === 1 ? 'token' : 'tokens'}, +${reward.focusPoints} FP)`
      : `(+${reward.focusPoints} FP)`

  const fpRes = await recordFocusEvent({
    userId: user.id,
    delta: reward.focusPoints,
    category: 'streak',
    reasonCode: 'daily_checkin_reward',
    title: `Daily check-in Day ${nextStreak} ${titleSuffix}`,
    metadata: { streak: nextStreak, tokens: reward.tokens },
    idempotencyKey: `daily_checkin:${user.id}:${todayIst}`,
    istDate: todayIst,
  })

  if (fpRes.applied) {
    await admin
      .from('profiles')
      .update({
        current_streak: nextStreak,
        longest_streak: nextLongest,
        last_active_date: todayIst,
        updated_at: new Date().toISOString(),
      })
      .eq('id', user.id)
    invalidateUserProfileCache(user.id)
  }

  let tokenGranted = false
  if (reward.tokens > 0) {
    const email = (user.email || prof?.email || '').trim().toLowerCase()
    const tokenRes = await grantDailyStreakTokens({
      userId: user.id,
      email,
      tokens: reward.tokens,
      sourceKey: `daily_checkin:${user.id}:${todayIst}`,
      metadata: { streak: nextStreak },
    })
    tokenGranted = tokenRes.granted
  }

  invalidateUserCheckinCache(user.id)
  invalidateFocusCaches(user.id)
  invalidateUserWalletCache(user.id, user.email)

  const state = await buildCheckinState(user.id)
  dailyCheckinCacheStore.set(`checkin_${user.id}_${todayIst}`, state)
  return NextResponse.json({
    ok: true,
    newlyClaimed: fpRes.applied || tokenGranted,
    awarded: reward,
    ...state,
  })
}

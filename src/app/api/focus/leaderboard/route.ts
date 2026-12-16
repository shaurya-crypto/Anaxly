import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'
import { createAdminClient } from '@/utils/supabase/admin'
import {
  formatPrivacySafeDisplayName,
  toISTDateString,
} from '@/lib/focus/focusScoring'
import { enforceApiRateLimit } from '@/lib/rateLimit'
import { focusLeaderboardCacheStore } from '@/lib/cache/dataCache'

export const dynamic = 'force-dynamic'

function shiftISTDate(istDate: string, deltaDays: number): string {
  const dt = new Date(`${istDate}T00:00:00+05:30`)
  dt.setUTCDate(dt.getUTCDate() + deltaDays)
  return toISTDateString(dt)
}

export async function GET(req: NextRequest) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const limited = await enforceApiRateLimit({
    req,
    routeKey: 'focus_leaderboard',
    userId: user.id,
    ipLimit: 45,
    userLimit: 30,
    windowSeconds: 60,
  })
  if (limited) return limited

  const mode = req.nextUrl.searchParams.get('mode') === 'all' ? 'all' : 'weekly'
  const payload = await focusLeaderboardCacheStore.getOrSet(`lb_${user.id}_${mode}`, async () => {
    const admin = createAdminClient()

    const { data: meProfile } = await admin
      .from('profiles')
      .select('id, full_name, class_level, target_board, focus_points, weekly_focus_points, avg_tutor_rating, tutor_ratings_count, current_streak')
      .eq('id', user.id)
      .maybeSingle()

    const classLevel = meProfile?.class_level || null
    const board = meProfile?.target_board || null

    // Fetch cohort profiles (same class & board when set, never exposing emails or peer UUIDs)
    let cohortQuery = admin
      .from('profiles')
      .select('id, full_name, class_level, target_board, focus_points, weekly_focus_points, avg_tutor_rating, current_streak')
      .order(mode === 'weekly' ? 'weekly_focus_points' : 'focus_points', { ascending: false })
      .order('focus_points', { ascending: false })
      .limit(50)

    if (classLevel) cohortQuery = cohortQuery.eq('class_level', classLevel)
    if (board) cohortQuery = cohortQuery.eq('target_board', board)

    const todayIst = toISTDateString()
    const sevenDaysAgoIst = shiftISTDate(todayIst, -6)
    const twoDaysAgoIst = shiftISTDate(todayIst, -2)

    const [{ data: cohortRows }, { data: recentEvents }, { data: recentRemarks }] = await Promise.all([
      cohortQuery,
      admin
        .from('focus_point_events')
        .select('id, ist_date, delta, category, reason_code, title, metadata, created_at')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(40),
      admin
        .from('study_session_logs')
        .select('id, scheduled_date, duration_minutes, notes, tutor_rating, tutor_remark, strengths, improvements, conduct_flags, completed_at')
        .eq('user_id', user.id)
        .not('tutor_remark', 'is', null)
        .order('completed_at', { ascending: false })
        .limit(8),
    ])

    const leaderboard = (cohortRows || []).map((row: any, idx: number) => ({
      rank: idx + 1,
      displayName: formatPrivacySafeDisplayName(row.full_name),
      focusPoints: Number(row.focus_points ?? 100),
      weeklyFocusPoints: Number(row.weekly_focus_points ?? 0),
      avgTutorRating: row.avg_tutor_rating != null ? Number(row.avg_tutor_rating) : null,
      streakDays: Number(row.current_streak ?? 0),
      isMe: row.id === user.id,
    }))

    let myRank = leaderboard.findIndex((r) => r.isMe) + 1
    if (myRank === 0 && meProfile) {
      myRank = leaderboard.length + 1
    }

    // Build 7-day IST Focus Points series
    const dayBuckets = new Map<string, { studyPoints: number; penalties: number; netDelta: number }>()
    for (let i = 0; i < 7; i++) {
      dayBuckets.set(shiftISTDate(sevenDaysAgoIst, i), { studyPoints: 0, penalties: 0, netDelta: 0 })
    }
    for (const ev of recentEvents || []) {
      const bucket = dayBuckets.get(ev.ist_date)
      if (!bucket) continue
      const d = Number(ev.delta || 0)
      bucket.netDelta += d
      if (d >= 0) bucket.studyPoints += d
      else bucket.penalties += Math.abs(d)
    }

    const series7d = Array.from(dayBuckets.entries()).map(([istDate, b]) => {
      const dt = new Date(`${istDate}T12:00:00+05:30`)
      const label = new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata',
        weekday: 'short',
      }).format(dt)
      return { istDate, label, ...b }
    })

    // Detect active Recovery Quest: any missed_scheduled_lecture within 48h not yet followed by recovery_quest_bonus
    const sortedAsc = [...(recentEvents || [])].sort(
      (a: any, b: any) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
    )
    let activeRecoveryQuest: { subject: string; chapterLabel: string; istDate: string; bonusPoints: number } | null = null
    for (const ev of sortedAsc) {
      if (ev.reason_code === 'missed_scheduled_lecture' && ev.ist_date >= twoDaysAgoIst) {
        activeRecoveryQuest = {
          subject: String(ev.metadata?.subject || 'Crash Course'),
          chapterLabel: String(ev.metadata?.chapterLabel || ev.title),
          istDate: ev.ist_date,
          bonusPoints: 10,
        }
      } else if (ev.reason_code === 'recovery_quest_bonus') {
        activeRecoveryQuest = null
      }
    }

    const todayBucket = dayBuckets.get(todayIst)
    const myScore = mode === 'weekly' ? Number(meProfile?.weekly_focus_points ?? 0) : Number(meProfile?.focus_points ?? 100)
    const above = myRank > 1 ? leaderboard[myRank - 2] : null
    const behindPrev = above ? Math.max(0, (mode === 'weekly' ? above.weeklyFocusPoints : above.focusPoints) - myScore) : 0

    return {
      ok: true,
      standing: {
        todayNetDelta: todayBucket?.netDelta ?? 0,
        behindPrev,
        prevRank: above ? above.rank : null,
      },
      mode,
      cohortLabel: [classLevel, board].filter(Boolean).join(' · ') || 'All students',
      me: {
        displayName: formatPrivacySafeDisplayName(meProfile?.full_name),
        rank: myRank || 1,
        totalPeers: Math.max(leaderboard.length, myRank || 1),
        focusPoints: Number(meProfile?.focus_points ?? 100),
        weeklyFocusPoints: Number(meProfile?.weekly_focus_points ?? 0),
        avgTutorRating: meProfile?.avg_tutor_rating != null ? Number(meProfile.avg_tutor_rating) : null,
        tutorRatingsCount: Number(meProfile?.tutor_ratings_count ?? 0),
        streakDays: Number(meProfile?.current_streak ?? 0),
        activeRecoveryQuest,
      },
      leaderboard,
      series7d,
      recentRemarks: recentRemarks || [],
      recentEvents: (recentEvents || []).slice(0, 20),
    }
  })

  return NextResponse.json(payload, { headers: { 'Cache-Control': 'no-store' } })
}

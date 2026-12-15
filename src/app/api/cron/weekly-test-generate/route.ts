import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/utils/supabase/admin'
import { toISTDateString } from '@/lib/focus/focusScoring'
import {
  findDueWeeklyTestCohortsForDate,
  runWeeklyTestCohortBatch,
} from '@/lib/exam/weeklyTestGenerator'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

function isAuthorizedCron(req: NextRequest): boolean {
  const secret = (process.env.CRON_SECRET || '').trim()
  if (!secret) {
    return process.env.NODE_ENV !== 'production'
  }
  const auth = req.headers.get('authorization') || ''
  if (auth === `Bearer ${secret}`) return true
  const headerSecret = req.headers.get('x-cron-secret') || ''
  if (headerSecret === secret) return true
  const qp = req.nextUrl.searchParams.get('secret') || ''
  return qp === secret
}

let activeCronRunKey: string | null = null

export async function GET(req: NextRequest) {
  if (!isAuthorizedCron(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const istDate = req.nextUrl.searchParams.get('date') || toISTDateString()
  const classLevel = req.nextUrl.searchParams.get('classLevel')
  const stream = req.nextUrl.searchParams.get('stream')
  const shouldWait = req.nextUrl.searchParams.get('wait') === '1'

  const allTargets = findDueWeeklyTestCohortsForDate(istDate, { classLevel, stream })
  if (allTargets.length === 0) {
    return NextResponse.json({
      ok: true,
      istDate,
      dueCohorts: 0,
      message: 'No weekly test scheduled for this date.',
    })
  }

  const admin = createAdminClient()
  const { data: existingRows } = await admin
    .from('weekly_crash_tests')
    .select('exam_key, status')
    .in(
      'exam_key',
      allTargets.map((t) => t.examKey)
    )

  const readySet = new Set(
    (existingRows || [])
      .filter((r: any) => r.status === 'ready')
      .map((r: any) => String(r.exam_key))
  )
  const pendingTargets = allTargets.filter((t) => !readySet.has(t.examKey))

  if (pendingTargets.length === 0) {
    return NextResponse.json({
      ok: true,
      istDate,
      dueCohorts: allTargets.length,
      alreadyReady: readySet.size,
      generated: 0,
    })
  }

  if (shouldWait) {
    const summary = await runWeeklyTestCohortBatch(pendingTargets)
    return NextResponse.json({
      ok: true,
      istDate,
      dueCohorts: allTargets.length,
      alreadyReady: readySet.size,
      ...summary,
    })
  }

  // Kick off async cohort batch so cron-job.org (30s HTTP timeout) receives an immediate 202.
  const runKey = `${istDate}:${pendingTargets.length}`
  if (activeCronRunKey !== runKey) {
    activeCronRunKey = runKey
    void runWeeklyTestCohortBatch(pendingTargets).finally(() => {
      if (activeCronRunKey === runKey) activeCronRunKey = null
    })
  }

  return NextResponse.json(
    {
      ok: true,
      started: true,
      istDate,
      dueCohorts: allTargets.length,
      alreadyReady: readySet.size,
      cohortsQueued: pendingTargets.length,
    },
    { status: 202 }
  )
}

export async function POST(req: NextRequest) {
  return GET(req)
}

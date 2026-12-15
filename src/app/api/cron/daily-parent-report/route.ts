import { NextRequest, NextResponse } from 'next/server'
import { runDailyParentReportBatch } from '@/lib/parent/dailyParentReport'
import { toISTDateString } from '@/lib/focus/focusScoring'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

function isAuthorizedCron(req: NextRequest): boolean {
  const secret = (process.env.CRON_SECRET || '').trim()
  if (!secret) {
    // Allow local dev testing when CRON_SECRET isn't set; reject unauthenticated prod calls if missing
    return process.env.NODE_ENV !== 'production'
  }
  const auth = req.headers.get('authorization') || ''
  if (auth === `Bearer ${secret}`) return true
  const headerSecret = req.headers.get('x-cron-secret') || ''
  if (headerSecret === secret) return true
  const qp = req.nextUrl.searchParams.get('secret') || ''
  return qp === secret
}

export async function GET(req: NextRequest) {
  if (!isAuthorizedCron(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const istDate = req.nextUrl.searchParams.get('date') || toISTDateString()
  const summary = await runDailyParentReportBatch(istDate)
  return NextResponse.json({ ok: true, ...summary })
}

export async function POST(req: NextRequest) {
  return GET(req)
}

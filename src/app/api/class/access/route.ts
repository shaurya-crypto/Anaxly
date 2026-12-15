import { NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'
import { checkServerModuleAccess } from '@/lib/serverClassAccess'
import { enforceApiRateLimit } from '@/lib/rateLimit'

export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
  try {
    const url = new URL(req.url)
    const moduleId = url.searchParams.get('moduleId')?.trim()
    const toolSlug = url.searchParams.get('tool')?.trim() || null

    if (!moduleId) {
      return NextResponse.json({ error: 'moduleId is required' }, { status: 400 })
    }

    const supabase = await createClient()
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser()

    if (error || !user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const limited = await enforceApiRateLimit({
      req,
      routeKey: 'class_access',
      userId: user.id,
      ipLimit: 60,
      userLimit: 30,
      windowSeconds: 60,
    })
    if (limited) return limited

    const access = await checkServerModuleAccess(supabase, user, moduleId, { toolSlug })
    return NextResponse.json({
      allowed: access.allowed,
      reason: access.reason,
      courseMode: access.courseMode,
      scheduledDate: access.scheduledDate,
      dayNumber: access.dayNumber,
      isFreeDay1: access.isFreeDay1,
      message: access.message,
      moduleTitle: access.moduleTitle,
      hasCrashCourse: access.entitlement.hasCrashCourse,
      lockedClassLevel: access.entitlement.lockedClassLevel,
      tokenBalance: access.tokenBalance ?? 0,
      sessionLimits: access.sessionLimits || null,
    })
  } catch (err: any) {
    console.warn('[Class Access API] Error:', err?.message || err)
    return NextResponse.json(
      { allowed: false, reason: 'not_scheduled', message: 'Unable to verify class access.' },
      { status: 500 }
    )
  }
}

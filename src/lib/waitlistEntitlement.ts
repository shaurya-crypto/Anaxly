import 'server-only'

import { createAdminClient } from '@/utils/supabase/admin'
import { InMemoryTTLStore } from '@/lib/cache/dataCache'

export type WaitlistCrashPlan = 'crash9' | 'crash10' | 'crash11' | 'crash12'
export type WaitlistMainPlan = 'scholar' | 'topper' | 'mastery'
export type LockedClassLevel = 'Class 9' | 'Class 10' | 'Class 11' | 'Class 12'

export interface WaitlistEntitlement {
  email: string
  hasCrashCourse: boolean
  crashCoursePlan: WaitlistCrashPlan | null
  lockedClassLevel: LockedClassLevel | null
  hasMainPaidPlan: boolean
  mainPlan: WaitlistMainPlan | null
  approvedFreeOrBeta: boolean
  unlockAllCrashDays?: boolean
  unlimitedAccess?: boolean
  unlockedCurriculumIds?: string[]
  source: 'waitlist_orders' | 'waitlist' | 'none'
  testUnlockAll?: boolean
}

const CRASH_PLAN_TO_CLASS: Record<WaitlistCrashPlan, LockedClassLevel> = {
  crash9: 'Class 9',
  crash10: 'Class 10',
  crash11: 'Class 11',
  crash12: 'Class 12',
}

const MAIN_PLANS = new Set<string>(['scholar', 'topper', 'mastery'])

function isCrashPlan(plan: unknown): plan is WaitlistCrashPlan {
  return typeof plan === 'string' && plan in CRASH_PLAN_TO_CLASS
}

function isMainPlan(plan: unknown): plan is WaitlistMainPlan {
  return typeof plan === 'string' && MAIN_PLANS.has(plan)
}

const g = globalThis as typeof globalThis & { __waitlistEntitlementCache?: InMemoryTTLStore }
const entitlementCache =
  g.__waitlistEntitlementCache ||
  (g.__waitlistEntitlementCache = new InMemoryTTLStore(60 * 1000, {
    swrMs: 3 * 60 * 1000,
    persistToSessionStorage: false,
  }))

export function emptyEntitlement(email = ''): WaitlistEntitlement {
  return {
    email,
    hasCrashCourse: false,
    crashCoursePlan: null,
    lockedClassLevel: null,
    hasMainPaidPlan: false,
    mainPlan: null,
    approvedFreeOrBeta: false,
    unlockAllCrashDays: false,
    unlimitedAccess: false,
    unlockedCurriculumIds: [],
    source: 'none',
  }
}

export function invalidateWaitlistEntitlementCache(email?: string | null) {
  if (!email) {
    entitlementCache.clear()
    return
  }
  const normalized = email.trim().toLowerCase()
  if (normalized) entitlementCache.delete(`wl_ent_${normalized}`)
}

/**
 * Resolves a student's Crash Course & Main entitlements directly from the waitlist
 * tables by normalized email, without persisting duplicate plan columns onto `profiles`.
 */
export async function getWaitlistEntitlementForEmail(
  rawEmail?: string | null
): Promise<WaitlistEntitlement> {
  const email = (rawEmail || '').trim().toLowerCase()
  if (!email) return emptyEntitlement('')

  return entitlementCache.getOrSet(`wl_ent_${email}`, async () => {
    try {
      const admin = createAdminClient()

      const [{ data: orders }, { data: waitlistRow }, { data: entitlementRows }] = await Promise.all([
        admin
          .from('waitlist_orders')
          .select('plan, product_type, status, paid_at')
          .eq('email', email)
          .eq('status', 'paid')
          .order('paid_at', { ascending: false }),
        admin
          .from('waitlist')
          .select('plan, payment_status, approved, subscription_ends_at, applied_code')
          .eq('email', email)
          .maybeSingle(),
        admin
          .from('waitlist_entitlements')
          .select('feature_key, expires_at')
          .eq('email', email)
          .like('feature_key', 'curriculum_unlock:%'),
      ])

      const nowMs = Date.now()
      const unlockedCurriculumIds = Array.from(
        new Set(
          (entitlementRows || [])
            .filter((row: any) => !row?.expires_at || new Date(row.expires_at).getTime() > nowMs)
            .map((row: any) => String(row?.feature_key || '').slice('curriculum_unlock:'.length).trim())
            .filter((id: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))
        )
      )

      let crashCoursePlan: WaitlistCrashPlan | null = null
      let mainPlan: WaitlistMainPlan | null = null
      let source: WaitlistEntitlement['source'] = 'none'

      // 1. Paid Razorpay orders take precedence
      for (const order of orders || []) {
        if (isCrashPlan(order?.plan) && !crashCoursePlan) {
          crashCoursePlan = order.plan
          source = 'waitlist_orders'
        } else if (isMainPlan(order?.plan) && !mainPlan) {
          mainPlan = order.plan
          source = 'waitlist_orders'
        }
      }

      // 2. Also honor waitlist row when paid or admin-approved
      const waitlistPaidOrApproved =
        waitlistRow &&
        (waitlistRow.payment_status === 'paid' || waitlistRow.approved === true)

      if (waitlistPaidOrApproved && waitlistRow) {
        if (isCrashPlan(waitlistRow.plan) && !crashCoursePlan) {
          crashCoursePlan = waitlistRow.plan
          if (source === 'none') source = 'waitlist'
        } else if (isMainPlan(waitlistRow.plan) && !mainPlan) {
          mainPlan = waitlistRow.plan
          if (source === 'none') source = 'waitlist'
        }
      }

      const lockedClassLevel = crashCoursePlan ? CRASH_PLAN_TO_CLASS[crashCoursePlan] : null
      const hasUnlimitedGrant =
        Boolean(waitlistPaidOrApproved) &&
        String(waitlistRow?.applied_code || '').trim().toUpperCase() === 'FREE_CRASH_ANYDAY_UNLIMITED'

      return {
        email,
        hasCrashCourse: Boolean(crashCoursePlan),
        crashCoursePlan,
        lockedClassLevel,
        hasMainPaidPlan: Boolean(mainPlan),
        mainPlan,
        approvedFreeOrBeta: Boolean(waitlistRow?.approved),
        unlockAllCrashDays: hasUnlimitedGrant,
        unlimitedAccess: hasUnlimitedGrant,
        unlockedCurriculumIds,
        source,
      }
    } catch (err) {
      console.warn('[WaitlistEntitlement] Failed lookup for email:', err)
      return emptyEntitlement(email)
    }
  })
}

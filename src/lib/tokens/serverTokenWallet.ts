import 'server-only'

import { createAdminClient } from '@/utils/supabase/admin'
import { getWaitlistEntitlementForEmail, type WaitlistEntitlement } from '@/lib/waitlistEntitlement'
import {
  invalidateUserProfileCache,
  invalidateUserWalletCache,
  tokenWalletCacheStore,
} from '@/lib/cache/dataCache'

export interface TokenTransactionRecord {
  id: string
  transaction_type: 'grant' | 'expire' | 'spend' | 'refund'
  token_delta: number
  metadata: Record<string, any>
  created_at: string
}

export interface UserTokenWallet {
  balance: number
  crashBonusGranted: boolean
  hasCrashCourse: boolean
  transactions: TokenTransactionRecord[]
}

export interface ChargeTokensResult {
  ok: boolean
  balance: number
  charged: number
  insufficient: boolean
  alreadyProcessed: boolean
  error?: string
}

/**
 * Ensures any eligible Crash Course student automatically receives their 20 free tokens once
 * (idempotent via unique source_key `crash_course_20:<email>`), recomputes DB token_balance,
 * and returns recent token ledger entries.
 */
export async function ensureAndGetUserWallet(
  user: {
    id: string
    email?: string | null
  },
  preloadedEntitlement?: WaitlistEntitlement | null
): Promise<UserTokenWallet> {
  const email = (user.email || '').trim().toLowerCase()
  if (!email) {
    return {
      balance: 0,
      crashBonusGranted: false,
      hasCrashCourse: false,
      transactions: [],
    }
  }

  return tokenWalletCacheStore.getOrSet(`wallet_${user.id}_${email}`, async () => {
    const entitlement = preloadedEntitlement || (await getWaitlistEntitlementForEmail(email))
    const hasCrashCourse = Boolean(entitlement.hasCrashCourse)
    const admin = createAdminClient()

    const { data: rpcData, error: rpcErr } = await admin.rpc('ensure_crash_course_free_tokens', {
      p_user_id: user.id,
      p_email: email,
      p_grant_crash_bonus: hasCrashCourse,
    })

    if (rpcErr) {
      console.warn('[TokenWallet] ensure_crash_course_free_tokens error:', rpcErr.message)
    }

    const grantedCrashBonus = Boolean(rpcData?.granted_crash_bonus)
    if (grantedCrashBonus) {
      invalidateUserProfileCache(user.id)
    }

    const { data: txRows } = await admin
      .from('waitlist_token_transactions')
      .select('id, transaction_type, token_delta, metadata, created_at')
      .eq('email', email)
      .order('created_at', { ascending: false })
      .limit(15)

    const transactions: TokenTransactionRecord[] = Array.isArray(txRows)
      ? txRows.map((row: any) => ({
          id: String(row.id),
          transaction_type: row.transaction_type,
          token_delta: Number(row.token_delta || 0),
          metadata: (row.metadata && typeof row.metadata === 'object' ? row.metadata : {}) as Record<string, any>,
          created_at: String(row.created_at),
        }))
      : []

    return {
      balance: Number(rpcData?.balance ?? 0),
      crashBonusGranted: grantedCrashBonus,
      hasCrashCourse,
      transactions,
    }
  })
}

/**
 * Atomically deducts `amount` tokens from the authenticated user's database ledger in FIFO order
 * (expiring plan/promo grants first, non-expiring purchased packs last).
 */
export async function chargeUserTokens(opts: {
  user: { id: string; email?: string | null }
  amount: number
  idempotencyKey: string
  metadata?: Record<string, any>
}): Promise<ChargeTokensResult> {
  const email = (opts.user.email || '').trim().toLowerCase()
  const amount = Math.floor(opts.amount)
  if (!email) {
    return {
      ok: false,
      balance: 0,
      charged: 0,
      insufficient: true,
      alreadyProcessed: false,
      error: 'Email is required for token billing.',
    }
  }
  if (!Number.isFinite(amount) || amount <= 0) {
    const wallet = await ensureAndGetUserWallet(opts.user)
    return {
      ok: true,
      balance: wallet.balance,
      charged: 0,
      insufficient: false,
      alreadyProcessed: false,
    }
  }

  // Ensure Crash Course 20 free tokens are initialized before checking/spending
  await ensureAndGetUserWallet(opts.user)

  const admin = createAdminClient()
  const { data: rpcData, error } = await admin.rpc('spend_user_tokens', {
    p_user_id: opts.user.id,
    p_email: email,
    p_amount: amount,
    p_idempotency_key: opts.idempotencyKey,
    p_metadata: opts.metadata || {},
  })

  if (error) {
    console.warn('[TokenWallet] spend_user_tokens error:', error.message)
    return {
      ok: false,
      balance: 0,
      charged: 0,
      insufficient: false,
      alreadyProcessed: false,
      error: error.message,
    }
  }

  if (rpcData?.ok) {
    invalidateUserProfileCache(opts.user.id)
    invalidateUserWalletCache(opts.user.id, email)
    return {
      ok: true,
      balance: Number(rpcData.balance ?? 0),
      charged: Number(rpcData.charged ?? 0),
      insufficient: false,
      alreadyProcessed: Boolean(rpcData.already_processed),
    }
  }

  return {
    ok: false,
    balance: Number(rpcData?.balance ?? 0),
    charged: 0,
    insufficient: rpcData?.error === 'insufficient_tokens',
    alreadyProcessed: false,
    error: String(rpcData?.error || 'Unable to charge tokens'),
  }
}

/**
 * Idempotently grants daily streak reward tokens into `waitlist_token_grants` + `waitlist_token_transactions`
 * and updates `profiles.token_balance`. Safe to call multiple times for the same `sourceKey`.
 */
export async function grantDailyStreakTokens(opts: {
  userId: string
  email: string
  tokens: number
  sourceKey: string
  metadata?: Record<string, any>
}): Promise<{ granted: boolean; balance: number }> {
  const email = (opts.email || '').trim().toLowerCase()
  const tokens = Math.max(1, Math.floor(opts.tokens))
  const admin = createAdminClient()

  if (!email) {
    return { granted: false, balance: 0 }
  }

  // Ensure wallet baseline exists before adding a daily reward grant
  await ensureAndGetUserWallet({ id: opts.userId, email })

  const { data: existing } = await admin
    .from('waitlist_token_grants')
    .select('id')
    .eq('source_key', opts.sourceKey)
    .maybeSingle()

  if (existing) {
    const { data: prof } = await admin
      .from('profiles')
      .select('token_balance')
      .eq('id', opts.userId)
      .maybeSingle()
    return { granted: false, balance: Number(prof?.token_balance ?? 0) }
  }

  const nowIso = new Date().toISOString()
  const { data: grantRow, error: grantErr } = await admin
    .from('waitlist_token_grants')
    .insert({
      user_id: opts.userId,
      email,
      source_type: 'admin_grant',
      source_key: opts.sourceKey,
      tokens_total: tokens,
      tokens_remaining: tokens,
      available_at: nowIso,
      status: 'available',
    })
    .select('id')
    .single()

  if (grantErr || !grantRow) {
    const { data: prof } = await admin
      .from('profiles')
      .select('token_balance')
      .eq('id', opts.userId)
      .maybeSingle()
    return { granted: false, balance: Number(prof?.token_balance ?? 0) }
  }

  await admin.from('waitlist_token_transactions').insert({
    user_id: opts.userId,
    email,
    grant_id: grantRow.id,
    transaction_type: 'grant',
    token_delta: tokens,
    metadata: { reason: 'daily_streak_reward', ...(opts.metadata || {}) },
  })

  // Recompute active balance from available grants so token_balance stays 100% consistent
  const { data: grants } = await admin
    .from('waitlist_token_grants')
    .select('tokens_remaining, expires_at')
    .eq('email', email)
    .eq('status', 'available')
    .gt('tokens_remaining', 0)

  const nowMs = Date.now()
  const nextBalance = (grants || []).reduce((sum: number, g: any) => {
    if (g.expires_at && new Date(g.expires_at).getTime() <= nowMs) return sum
    return sum + Number(g.tokens_remaining || 0)
  }, 0)

  await admin
    .from('profiles')
    .update({ token_balance: nextBalance, updated_at: nowIso })
    .eq('id', opts.userId)

  invalidateUserProfileCache(opts.userId)
  invalidateUserWalletCache(opts.userId, email)
  return { granted: true, balance: nextBalance }
}

export function getRazorpayCredentials(): { keyId: string; keySecret: string; publicKeyId: string } {
  const keyId = (process.env.RAZORPAY_KEY_ID || '').trim()
  const keySecret = (process.env.RAZORPAY_KEY_SECRET || '').trim()
  const publicKeyId = (process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || keyId).trim()
  if (!keyId || !keySecret) {
    throw new Error('Razorpay payment credentials are not configured on the server.')
  }
  return { keyId, keySecret, publicKeyId }
}

export function razorpayBasicAuthHeader(keyId: string, keySecret: string): string {
  return `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`
}

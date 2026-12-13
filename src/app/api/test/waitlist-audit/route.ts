import { NextResponse } from 'next/server'
import { createAdminClient } from '@/utils/supabase/admin'
import { getTestAccessUser } from '@/lib/testAccess'

export const dynamic = 'force-dynamic'

const LEGACY_PACKS = ['quick_doubt', 'chapter_finisher', 'exam_sprint', 'board_topper_vault']
const CURRENT_PACKS = [...LEGACY_PACKS, 'starter_25', 'booster_60', 'sprint_150', 'vault_350']

function shapeOk(r: any, packs: string[]): boolean {
  if (r.product_type === 'subscription')
    return ['scholar', 'topper', 'mastery'].includes(r.plan) && ['monthly', 'annual'].includes(r.billing_cycle) && !r.token_pack_id
  if (r.product_type === 'crash_course')
    return ['crash9', 'crash10', 'crash11', 'crash12'].includes(r.plan) && ['monthly', 'annual'].includes(r.billing_cycle) && !r.token_pack_id
  if (r.product_type === 'token_pack') return !r.plan && !r.billing_cycle && packs.includes(r.token_pack_id)
  return false
}

/** Read-only audit of waitlist_orders. Never writes, never returns emails or payment ids. */
export async function GET() {
  const user = await getTestAccessUser()
  if (!user) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const admin = createAdminClient()
  const { data, error } = await admin
    .from('waitlist_orders')
    .select('order_id, product_type, plan, billing_cycle, token_pack_id, status, base_amount_paise, discount_paise, final_amount_paise, razorpay_payment_id, paid_at, created_at')
    .order('created_at', { ascending: false })
    .limit(500)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const rows = (data || []).map((r: any) => {
    const mathOk = Number(r.base_amount_paise) - Number(r.discount_paise) === Number(r.final_amount_paise)
    const paid = r.status === 'paid'
    const hasPayment = Boolean(r.razorpay_payment_id)
    const notes: string[] = []
    if (!mathOk) notes.push('base - discount != final')
    if (paid && !hasPayment && Number(r.final_amount_paise) > 0) notes.push('paid with amount but no payment id')
    if (paid && !r.paid_at) notes.push('paid without paid_at')
    if (!paid && hasPayment) notes.push('payment id on unpaid order')
    if (paid && !hasPayment && Number(r.final_amount_paise) === 0) notes.push('zero-amount comp order (no payment expected)')
    return {
      order: `…${String(r.order_id).slice(-6)}`,
      product_type: r.product_type,
      plan: r.plan,
      billing_cycle: r.billing_cycle,
      token_pack_id: r.token_pack_id,
      status: r.status,
      final_rupees: Number(r.final_amount_paise) / 100,
      shapeOkCurrent: shapeOk(r, CURRENT_PACKS),
      shapeOkLegacy: shapeOk(r, LEGACY_PACKS),
      notes,
    }
  })

  return NextResponse.json({
    ok: true,
    total: rows.length,
    violatingCurrent: rows.filter((r) => !r.shapeOkCurrent).length,
    violatingLegacyFile: rows.filter((r) => !r.shapeOkLegacy).length,
    flagged: rows.filter((r) => r.notes.length > 0).length,
    rows,
  })
}

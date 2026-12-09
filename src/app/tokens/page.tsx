import React from 'react'
import { createClient } from '@/utils/supabase/server'
import { ensureAndGetUserWallet } from '@/lib/tokens/serverTokenWallet'
import { getCachedUserProfile } from '@/lib/cache/dataCache'
import { TokenStoreView } from '@/components/dashboard/tokens/TokenStoreView'

export const dynamic = 'force-dynamic'

export default async function PublicTokenPricingPage() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return (
      <main className="min-h-screen bg-canvas botanical-pattern px-4 py-8 text-ink-primary sm:px-8">
        <div className="mx-auto max-w-[1440px]">
          <TokenStoreView standalone />
        </div>
      </main>
    )
  }

  const [profile, wallet] = await Promise.all([
    getCachedUserProfile(supabase, user.id),
    ensureAndGetUserWallet(user),
  ])

  return (
    <main className="min-h-screen bg-canvas botanical-pattern px-4 py-8 text-ink-primary sm:px-8">
      <div className="mx-auto max-w-[1440px]">
        <TokenStoreView
          standalone
          userId={user.id}
          userEmail={user.email || null}
          studentName={profile?.full_name || user.email?.split('@')[0] || 'Student'}
          initialBalance={wallet.balance}
          initialTransactions={wallet.transactions}
          hasCrashCourse={wallet.hasCrashCourse}
        />
      </div>
    </main>
  )
}

'use client'

import React, { useEffect, useState } from 'react'
import Link from 'next/link'
import { fetchClientCached, peekClientCache } from '@/lib/cache/clientApiCache'

interface TokenBalancePillProps {
  userId: string
  initialBalance?: number | null
  onSelect?: () => void
  compact?: boolean
}

export function TokenBalancePill({
  userId,
  initialBalance = null,
  onSelect,
  compact = false,
}: TokenBalancePillProps) {
  const [balance, setBalance] = useState<number | null>(
    typeof initialBalance === 'number' && Number.isFinite(initialBalance) ? initialBalance : null
  )

  useEffect(() => {
    if (typeof initialBalance === 'number' && Number.isFinite(initialBalance)) {
      setBalance(initialBalance)
    }
  }, [initialBalance])

  useEffect(() => {
    let active = true
    const applyWallet = (json: any) => {
      if (!active || !json?.ok) return
      if (typeof json.balance === 'number') {
        setBalance(json.balance)
      }
    }

    const cached = peekClientCache<any>(`wallet:${userId}`)
    if (cached) applyWallet(cached)

    void fetchClientCached<any>({
      key: `wallet:${userId}`,
      url: '/api/tokens/wallet',
      ttlMs: 45_000,
      validate: (j) => Boolean(j?.ok),
      onFresh: applyWallet,
    }).then((json) => {
      if (json) applyWallet(json)
    })

    const handleSync = (evt: Event) => {
      const custom = evt as CustomEvent<{ balance?: number }>
      if (typeof custom.detail?.balance === 'number') {
        setBalance(custom.detail.balance)
      }
    }
    window.addEventListener('anaxly:tokens-updated', handleSync)
    return () => {
      active = false
      window.removeEventListener('anaxly:tokens-updated', handleSync)
    }
  }, [userId])

  const displayCount = balance === null ? '—' : balance.toLocaleString('en-IN')
  const isLow = balance !== null && balance <= 3

  const content = (
    <>
      <span
        aria-hidden="true"
        className={`material-symbols-outlined text-lg ${
          isLow ? 'text-accent-warm' : 'text-accent-sage'
        }`}
      >
        toll
      </span>
      <span className="tabular-nums font-semibold text-ink-primary">{displayCount}</span>
      {!compact && <span className="hidden sm:inline text-ink-secondary">tokens</span>}
      <span
        className={`hidden md:inline rounded-md px-1.5 py-0.5 text-[11px] font-medium ${
          isLow
            ? 'bg-accent-warm-soft text-accent-warm-hover'
            : 'bg-canvas-soft text-ink-secondary'
        }`}
      >
        {isLow ? 'Top up' : 'Store'}
      </span>
    </>
  )

  const baseClass =
    'inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-lg border border-border-subtle bg-surface px-3 text-sm transition-colors hover:border-border-strong hover:bg-canvas-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm'

  if (onSelect) {
    return (
      <button
        type="button"
        onClick={onSelect}
        className={baseClass}
        aria-label={`Study token balance: ${displayCount} tokens. Open token store`}
      >
        {content}
      </button>
    )
  }

  return (
    <Link
      href={`/dashboard/${userId}/tokens`}
      className={baseClass}
      aria-label={`Study token balance: ${displayCount} tokens. Open token store`}
    >
      {content}
    </Link>
  )
}

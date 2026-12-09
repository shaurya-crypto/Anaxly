'use client'

import React, { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { DashCard, SectionHeader } from '../primitives'
import { HairlineTokenVaultFigure } from './HairlineTokenVaultFigure'
import { STUDY_TOOLS_CATALOG } from '@/lib/tools/toolsCatalog'
import {
  CRASH_COURSE_FREE_TOKENS,
  DASHBOARD_TOKEN_PACKS,
  DashboardTokenPack,
  DashboardTokenPackId,
  LIVE_TOOL_EXPLANATION_TOKENS_PER_MIN,
  TOOL_TOKEN_COSTS,
  dispatchTokenBalanceSync,
} from '@/lib/tokens/tokenPricing'
import { loadRazorpayScript } from '@/lib/tokens/razorpayClient'

export interface TokenTransactionItem {
  id: string
  transaction_type: 'grant' | 'expire' | 'spend' | 'refund'
  token_delta: number
  metadata: Record<string, any>
  created_at: string
}

interface TokenStoreViewProps {
  userId?: string | null
  userEmail?: string | null
  studentName?: string | null
  initialBalance?: number | null
  initialTransactions?: TokenTransactionItem[]
  hasCrashCourse?: boolean
  standalone?: boolean
}

function formatTransactionLabel(tx: TokenTransactionItem): { title: string; subtitle: string } {
  const meta = tx.metadata || {}
  if (meta.reason === 'crash_course_included_20_tokens') {
    return { title: 'Crash Course welcome grant', subtitle: '20 free starter tokens' }
  }
  if (meta.pack_id) {
    const pack = DASHBOARD_TOKEN_PACKS.find((p) => p.id === meta.pack_id)
    return {
      title: pack ? `${pack.name} purchase` : 'Token pack purchase',
      subtitle: meta.payment_id ? `Razorpay · ${String(meta.payment_id).slice(0, 18)}` : 'Verified Razorpay payment',
    }
  }
  if (meta.reason === 'live_tool_minute') {
    const slug = String(meta.toolSlug || 'tool').replace(/-/g, ' ')
    return {
      title: `Live tutor · ${slug}`,
      subtitle: `Minute ${meta.minuteIndex || 1} explanation`,
    }
  }
  if (meta.reason === 'sketch_vision') {
    return {
      title: 'Sketch Pad AI Vision scan',
      subtitle: 'Handwritten question & diagram OCR',
    }
  }
  if (meta.reason === 'tool_generate') {
    const slug = String(meta.toolSlug || 'study tool').replace(/-/g, ' ')
    return {
      title: `Generated ${slug}`,
      subtitle: meta.chapterTitle ? String(meta.chapterTitle) : 'Study tool synthesis',
    }
  }
  return {
    title: tx.token_delta > 0 ? 'Token credit' : 'Token usage',
    subtitle: tx.transaction_type,
  }
}

export function TokenStoreView({
  userId = null,
  userEmail = null,
  studentName = null,
  initialBalance = null,
  initialTransactions = [],
  hasCrashCourse = false,
  standalone = false,
}: TokenStoreViewProps) {
  const router = useRouter()
  const [balance, setBalance] = useState<number>(
    typeof initialBalance === 'number' && Number.isFinite(initialBalance) ? initialBalance : 0
  )
  const [crashActive, setCrashActive] = useState<boolean>(hasCrashCourse)
  const [transactions, setTransactions] = useState<TokenTransactionItem[]>(initialTransactions)
  const [busyPackId, setBusyPackId] = useState<DashboardTokenPackId | null>(null)
  const [checkoutBanner, setCheckoutBanner] = useState<{
    tone: 'success' | 'error'
    message: string
  } | null>(null)

  // Interactive Study Estimator state (Classes 9-12 CBSE/ICSE/IB workload)
  const [estDecks, setEstDecks] = useState(4)
  const [estPapers, setEstPapers] = useState(2)
  const [estMocks, setEstMocks] = useState(1)
  const [estLiveMins, setEstLiveMins] = useState(20)

  const estimatedNeededTokens = useMemo(() => {
    return (
      estDecks * TOOL_TOKEN_COSTS.flashcards.generateTokens +
      estPapers * TOOL_TOKEN_COSTS['practice-paper'].generateTokens +
      estMocks * TOOL_TOKEN_COSTS['mock-test'].generateTokens +
      estLiveMins * LIVE_TOOL_EXPLANATION_TOKENS_PER_MIN
    )
  }, [estDecks, estPapers, estMocks, estLiveMins])

  const recommendedPack = useMemo(() => {
    return (
      DASHBOARD_TOKEN_PACKS.find((p) => p.tokens >= estimatedNeededTokens) ||
      DASHBOARD_TOKEN_PACKS[DASHBOARD_TOKEN_PACKS.length - 1]
    )
  }, [estimatedNeededTokens])

  useEffect(() => {
    if (!userId) return
    let active = true
    fetch('/api/tokens/wallet')
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (!active || !json?.ok) return
        if (typeof json.balance === 'number') {
          setBalance(json.balance)
          dispatchTokenBalanceSync(json.balance)
        }
        if (typeof json.hasCrashCourse === 'boolean') {
          setCrashActive(json.hasCrashCourse)
        }
        if (Array.isArray(json.transactions)) {
          setTransactions(json.transactions)
        }
      })
      .catch(() => {})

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

  const handleBuyPack = async (pack: DashboardTokenPack) => {
    setCheckoutBanner(null)
    if (!userId) {
      router.push('/login?next=/tokens')
      return
    }

    setBusyPackId(pack.id)
    try {
      const orderRes = await fetch('/api/tokens/create-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ packId: pack.id }),
      })
      const orderJson = await orderRes.json().catch(() => ({}))
      if (orderRes.status === 401) {
        router.push('/login?next=/tokens')
        return
      }
      if (!orderRes.ok || !orderJson?.ok || !orderJson?.orderId) {
        throw new Error(orderJson?.error || 'Could not start Razorpay checkout.')
      }

      const scriptLoaded = await loadRazorpayScript()
      if (!scriptLoaded || !window.Razorpay) {
        throw new Error('Unable to load Razorpay checkout script. Check your network connection.')
      }

      const rzp = new window.Razorpay({
        key: orderJson.keyId,
        amount: orderJson.amountPaise,
        currency: orderJson.currency || 'INR',
        name: 'Anaxly',
        description: `${pack.name} · ${pack.tokens} Study Tokens`,
        order_id: orderJson.orderId,
        prefill: {
          name: studentName || undefined,
          email: userEmail || undefined,
        },
        theme: {
          color: '#1F3852',
        },
        handler: async (resp) => {
          try {
            const verifyRes = await fetch('/api/tokens/verify-payment', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                razorpay_order_id: resp.razorpay_order_id,
                razorpay_payment_id: resp.razorpay_payment_id,
                razorpay_signature: resp.razorpay_signature,
              }),
            })
            const verifyJson = await verifyRes.json().catch(() => ({}))
            if (!verifyRes.ok || !verifyJson?.ok) {
              throw new Error(
                verifyJson?.error || 'Payment succeeded, but verification failed. Please refresh.'
              )
            }
            const updatedBalance = Number(verifyJson.balance ?? balance + pack.tokens)
            setBalance(updatedBalance)
            dispatchTokenBalanceSync(updatedBalance)
            setCheckoutBanner({
              tone: 'success',
              message: `+${verifyJson.tokensGranted ?? pack.tokens} tokens credited to your account (${pack.name}). New balance: ${updatedBalance.toLocaleString('en-IN')} tokens.`,
            })

            const walletRes = await fetch('/api/tokens/wallet')
            if (walletRes.ok) {
              const walletJson = await walletRes.json().catch(() => null)
              if (Array.isArray(walletJson?.transactions)) {
                setTransactions(walletJson.transactions)
              }
            }
          } catch (err: any) {
            setCheckoutBanner({
              tone: 'error',
              message: err?.message || 'Payment verification failed.',
            })
          } finally {
            setBusyPackId(null)
          }
        },
        modal: {
          ondismiss: () => {
            setBusyPackId(null)
          },
        },
      })

      rzp.on('payment.failed', (evt) => {
        setCheckoutBanner({
          tone: 'error',
          message: evt?.error?.description || 'Payment did not complete. No tokens were charged.',
        })
        setBusyPackId(null)
      })

      rzp.open()
    } catch (err: any) {
      setCheckoutBanner({
        tone: 'error',
        message: err?.message || 'Unable to launch checkout right now.',
      })
      setBusyPackId(null)
    }
  }

  return (
    <div className="space-y-10">
      {standalone && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle pb-4">
          <Link
            href={userId ? `/dashboard/${userId}` : '/'}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border-subtle bg-surface px-3.5 text-sm font-medium text-ink-primary transition-colors hover:bg-canvas-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm"
          >
            <span aria-hidden="true" className="material-symbols-outlined text-lg">arrow_back</span>
            <span>{userId ? 'Back to dashboard' : 'Back to home'}</span>
          </Link>
          <span className="text-xs font-medium text-ink-muted">
            Classes 9–12 · CBSE, ICSE &amp; IB
          </span>
        </div>
      )}

      {/* 1. HERO & LIVE WALLET OVERVIEW */}
      <section aria-labelledby="token-store-heading">
        <DashCard tone="primary" size="lg" className="overflow-hidden">
          <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12">
            <div className="space-y-5 lg:col-span-7">
              <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-white/85">
                <span className="rounded-md bg-white/15 px-2.5 py-1">
                  {crashActive
                    ? `${CRASH_COURSE_FREE_TOKENS} free tokens included with Crash Course`
                    : `${CRASH_COURSE_FREE_TOKENS} tokens included on Crash Course enrollment`}
                </span>
                <span className="text-white/70">· Purchased tokens never expire</span>
              </div>

              <div className="space-y-2.5">
                <h2
                  id="token-store-heading"
                  className="font-editorial text-3xl leading-[1.1] text-white md:text-5xl"
                >
                  Pay only for what tools cost to run
                </h2>
                <p className="max-w-prose text-sm leading-relaxed text-white/80 sm:text-base">
                  Light tools like flashcards and rapid revision use 1 token, full papers use 3 to 5 tokens,
                  and asking the 1-on-1 AI tutor to teach any tool output live on the chalkboard costs{' '}
                  <strong className="font-semibold text-white">
                    {LIVE_TOOL_EXPLANATION_TOKENS_PER_MIN} token per minute
                  </strong>
                  . Daily scheduled Crash Course classes stay included with zero token burn.
                </p>
              </div>

              {userId ? (
                <div className="inline-flex flex-wrap items-center gap-4 rounded-xl border border-white/20 bg-white/10 px-4 py-3">
                  <div>
                    <p className="text-xs text-white/75">Available token balance</p>
                    <p className="font-editorial text-3xl font-semibold tabular-nums leading-tight text-white">
                      {balance.toLocaleString('en-IN')} <span className="text-base font-sans font-normal text-white/80">tokens</span>
                    </p>
                  </div>
                  <div className="h-8 w-px bg-white/20" aria-hidden="true" />
                  <p className="text-xs leading-snug text-white/85 tabular-nums">
                    Worth up to {balance.toLocaleString('en-IN')} mins of live tool explanation
                  </p>
                </div>
              ) : (
                <Link
                  href="/login?next=/tokens"
                  className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-white px-5 py-2.5 text-sm font-semibold text-accent-primary transition-colors hover:bg-accent-primary-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  <span>Sign in to view your token balance</span>
                  <span aria-hidden="true" className="material-symbols-outlined text-lg">arrow_forward</span>
                </Link>
              )}
            </div>

            <div className="rounded-2xl border border-white/15 bg-canvas p-4 lg:col-span-5">
              <HairlineTokenVaultFigure activeTokens={userId ? balance : CRASH_COURSE_FREE_TOKENS} />
            </div>
          </div>
        </DashCard>
      </section>

      {checkoutBanner && (
        <DashCard
          size="sm"
          role="status"
          className={
            checkoutBanner.tone === 'success'
              ? 'border-accent-sage/40 bg-accent-sage-soft text-sm font-medium text-ink-primary'
              : 'border-destructive/40 bg-surface text-sm font-medium text-destructive'
          }
        >
          {checkoutBanner.message}
        </DashCard>
      )}

      {/* 2. FOUR RAZORPAY TOKEN PACKS */}
      <section aria-labelledby="token-packs-heading" className="space-y-5">
        <SectionHeader
          as="h3"
          title={<span id="token-packs-heading">Study token packs</span>}
          description="One-time INR top-ups powered by Razorpay (UPI, cards, and netbanking). Credited immediately to your account."
        />

        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4">
          {DASHBOARD_TOKEN_PACKS.map((pack) => {
            const isRecommended = recommendedPack.id === pack.id
            const isBusy = busyPackId === pack.id
            return (
              <article
                key={pack.id}
                className={`relative flex flex-col justify-between rounded-2xl border bg-surface p-6 shadow-[inset_0_1px_0_rgba(255,255,255,0.7),0_1px_2px_rgba(31,56,82,0.04)] transition-[border-color,box-shadow] duration-150 ${
                  pack.popular || isRecommended
                    ? 'border-primary ring-2 ring-primary/15'
                    : 'border-border-subtle hover:border-border-strong'
                }`}
              >
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h4 className="font-editorial text-xl text-ink-primary">{pack.name}</h4>
                      <p className="mt-0.5 text-xs font-medium text-ink-muted tabular-nums">
                        {pack.perTokenInr} / token
                      </p>
                    </div>
                    {(pack.savingsBadge || pack.popular) && (
                      <span className="shrink-0 rounded-md bg-accent-warm-soft px-2 py-0.5 text-xs font-semibold text-accent-warm-hover">
                        {pack.savingsBadge || 'Popular'}
                      </span>
                    )}
                  </div>

                  <div className="flex items-baseline justify-between border-y border-border-subtle py-3">
                    <div>
                      <span className="font-editorial text-3xl font-semibold tabular-nums text-ink-primary">
                        {pack.tokens}
                      </span>
                      <span className="ml-1.5 text-sm text-ink-secondary">tokens</span>
                    </div>
                    <span className="font-sans text-xl font-bold tabular-nums text-primary">
                      ₹{pack.priceInr.toLocaleString('en-IN')}
                    </span>
                  </div>

                  <p className="text-xs leading-relaxed text-ink-secondary">{pack.summary}</p>

                  <ul className="space-y-1.5 text-xs text-ink-secondary">
                    {pack.studyEquivalents.map((item) => (
                      <li key={item} className="flex items-start gap-2">
                        <span
                          aria-hidden="true"
                          className="material-symbols-outlined mt-0.5 text-sm text-accent-sage"
                        >
                          check_circle
                        </span>
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <button
                  type="button"
                  disabled={Boolean(busyPackId)}
                  onClick={() => void handleBuyPack(pack)}
                  className={`mt-6 inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm disabled:opacity-60 ${
                    pack.popular || isRecommended
                      ? 'bg-primary text-white hover:bg-accent-hover'
                      : 'border border-primary bg-surface text-primary hover:bg-accent-primary-soft'
                  }`}
                >
                  <span aria-hidden="true" className="material-symbols-outlined text-lg">
                    {isBusy ? 'progress_activity' : 'payments'}
                  </span>
                  <span>
                    {isBusy
                      ? 'Opening Razorpay…'
                      : userId
                      ? `Buy for ₹${pack.priceInr.toLocaleString('en-IN')}`
                      : 'Sign in to buy'}
                  </span>
                </button>
              </article>
            )
          })}
        </div>
      </section>

      {/* 3. INTERACTIVE WEEKLY STUDY TOKEN ESTIMATOR */}
      <section aria-labelledby="token-estimator-heading">
        <DashCard size="md" className="space-y-5">
          <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border-subtle pb-4">
            <div>
              <h3 id="token-estimator-heading" className="font-editorial text-2xl text-ink-primary">
                Monthly revision &amp; live doubt estimator
              </h3>
              <p className="mt-1 text-sm text-ink-secondary">
                Estimate tokens across your CBSE, ICSE, or IB Maths &amp; Science study routine.
              </p>
            </div>
            <div className="rounded-xl border border-border-subtle bg-canvas px-4 py-2.5 text-right">
              <p className="text-xs text-ink-muted">Estimated total</p>
              <p className="font-editorial text-2xl font-semibold tabular-nums text-primary">
                {estimatedNeededTokens} tokens · fits {recommendedPack.name}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {[
              {
                id: 'est-decks',
                label: 'Flashcards / Revision decks',
                rate: '1 token each',
                value: estDecks,
                min: 0,
                max: 30,
                onChange: setEstDecks,
              },
              {
                id: 'est-papers',
                label: 'Chapter practice papers',
                rate: '3 tokens each',
                value: estPapers,
                min: 0,
                max: 15,
                onChange: setEstPapers,
              },
              {
                id: 'est-mocks',
                label: '3-hour full mock tests',
                rate: '5 tokens each',
                value: estMocks,
                min: 0,
                max: 8,
                onChange: setEstMocks,
              },
              {
                id: 'est-live',
                label: 'Live tool explanation minutes',
                rate: '1 token / min',
                value: estLiveMins,
                min: 0,
                max: 120,
                onChange: setEstLiveMins,
              },
            ].map((ctrl) => (
              <div key={ctrl.id} className="space-y-2 rounded-xl border border-border-subtle bg-canvas p-4">
                <div className="flex items-baseline justify-between gap-2">
                  <label htmlFor={ctrl.id} className="text-xs font-medium text-ink-primary">
                    {ctrl.label}
                  </label>
                  <span className="text-xs text-ink-muted tabular-nums">{ctrl.rate}</span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <input
                    id={ctrl.id}
                    type="range"
                    min={ctrl.min}
                    max={ctrl.max}
                    value={ctrl.value}
                    onChange={(e) => ctrl.onChange(Number(e.target.value))}
                    className="w-full cursor-pointer accent-primary"
                  />
                  <span className="w-9 text-right text-sm font-semibold tabular-nums text-ink-primary">
                    {ctrl.value}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </DashCard>
      </section>

      {/* 4. TOOL RATE CARD + LIVE ACCOUNT LEDGER */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <DashCard size="md" className="space-y-4 lg:col-span-7">
          <SectionHeader
            as="h3"
            title="Transparent token rates by tool level"
            description="What each tool costs to create, plus 1 token per minute when the AI tutor explains it live."
          />

          <div className="divide-y divide-border-subtle">
            <div className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
              <div>
                <p className="font-medium text-ink-primary">Scheduled Crash Course live classes</p>
                <p className="text-xs text-ink-muted">45-day daily 1-on-1 syllabus classes &amp; whiteboard</p>
              </div>
              <span className="rounded-md bg-accent-sage-soft px-2.5 py-1 text-xs font-semibold text-accent-sage">
                Included · 0 tokens
              </span>
            </div>

            {STUDY_TOOLS_CATALOG.map((tool) => {
              const rate = TOOL_TOKEN_COSTS[tool.slug]
              return (
                <div
                  key={tool.slug}
                  className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-ink-primary">{tool.title}</p>
                    <p className="text-xs text-ink-muted">{tool.metaLabel}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2 text-xs tabular-nums">
                    <span className="rounded-md border border-border-subtle bg-canvas px-2 py-1 font-semibold text-ink-primary">
                      {rate.slug === 'sketch-pad'
                        ? 'Free · scan 1 token'
                        : rate.generateTokens === 0
                        ? 'Free'
                        : `${rate.generateTokens} ${rate.generateTokens === 1 ? 'token' : 'tokens'}`}
                    </span>
                    <span className="rounded-md bg-canvas-soft px-2 py-1 text-ink-secondary">
                      Live +{rate.liveTokensPerMin}/min
                    </span>
                  </div>
                </div>
              )
            })}
          </div>
        </DashCard>

        <DashCard size="md" className="space-y-4 lg:col-span-5">
          <SectionHeader
            as="h3"
            title="Token account activity"
            description="Verified credits and live tool deductions in your account database."
          />

          {!userId ? (
            <div className="rounded-xl border border-border-subtle bg-canvas p-5 text-sm text-ink-secondary">
              Sign in to view your token grants, Razorpay receipts, and live tool usage history.
            </div>
          ) : transactions.length === 0 ? (
            <div className="rounded-xl border border-border-subtle bg-canvas p-5 text-sm text-ink-secondary">
              No token transactions recorded yet. Use any study tool or buy a token pack above.
            </div>
          ) : (
            <ul className="divide-y divide-border-subtle">
              {transactions.map((tx) => {
                const label = formatTransactionLabel(tx)
                const positive = tx.token_delta > 0
                return (
                  <li key={tx.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-ink-primary">{label.title}</p>
                      <p className="truncate text-xs text-ink-muted">
                        {label.subtitle} ·{' '}
                        {new Date(tx.created_at).toLocaleDateString('en-IN', {
                          day: 'numeric',
                          month: 'short',
                        })}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 font-mono text-sm font-semibold tabular-nums ${
                        positive ? 'text-accent-sage' : 'text-ink-primary'
                      }`}
                    >
                      {positive ? `+${tx.token_delta}` : tx.token_delta}
                    </span>
                  </li>
                )
              })}
            </ul>
          )}
        </DashCard>
      </section>
    </div>
  )
}

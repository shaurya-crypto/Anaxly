'use client'

import React, { useEffect, useState } from 'react'
import Link from 'next/link'

interface AuditRow {
  order: string
  product_type: string
  plan: string | null
  billing_cycle: string | null
  token_pack_id: string | null
  status: string
  final_rupees: number
  shapeOkCurrent: boolean
  shapeOkLegacy: boolean
  notes: string[]
}

interface AuditResult {
  ok: boolean
  total: number
  violatingCurrent: number
  violatingLegacyFile: number
  flagged: number
  rows: AuditRow[]
}

interface NotifyLogItem {
  kind: string
  module_title: string | null
  score: number | null
  status: string
  created_at: string
}

const ACCEPTANCE_CHECKS = [
  { id: 'mobile', label: 'Mobile layouts (375–390px viewport)', href: '/dashboard' },
  { id: 'demo', label: 'Demo transitions & onboarding flow', href: '/onboarding' },
  { id: 'voice-visuals', label: 'Voice tutor & visual tools (Mafs, Mermaid, Diagrams)', href: '/test' },
  { id: 'video', label: 'Educational video modal visibility on doubt/request', href: '/test' },
  { id: 'otp-seat', label: 'Waitlist OTP & seat lookup (waitlist-otp / get_waitlist_status)', href: null },
  { id: 'stream', label: 'Classroom stream & whiteboard persistence', href: '/test' },
  { id: 'payment', label: 'Payment completion & token wallet grant sync', href: '/dashboard' },
  { id: 'parent', label: 'Parent score alerts & Daily 8 PM IST report delivery', href: null },
]

export function AcceptanceTestClient({ userId }: { userId: string }) {
  const [audit, setAudit] = useState<AuditResult | null>(null)
  const [auditLoading, setAuditLoading] = useState(false)
  const [auditError, setAuditError] = useState<string | null>(null)

  const [mockParentEmail, setMockParentEmail] = useState('shauryaprabhakar097@gmail.com')
  const [testScore, setTestScore] = useState(82)
  const [notifyBusy, setNotifyBusy] = useState<string | null>(null)
  const [notifyResult, setNotifyResult] = useState<{
    ok: boolean
    mode?: string
    status?: string
    sentToMasked?: string
    alertMode?: string
    subject?: string
    error?: string
    log?: NotifyLogItem[]
  } | null>(null)

  const [checkedMap, setCheckedMap] = useState<Record<string, boolean>>({})

  const loadAudit = async () => {
    setAuditLoading(true)
    setAuditError(null)
    try {
      const res = await fetch('/api/test/waitlist-audit', { cache: 'no-store' })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok) {
        setAuditError(json?.error || `HTTP ${res.status}`)
      } else {
        setAudit(json)
      }
    } catch {
      setAuditError('Failed to query /api/test/waitlist-audit')
    } finally {
      setAuditLoading(false)
    }
  }

  useEffect(() => {
    void loadAudit()
  }, [])

  const triggerParentTest = async (mode: 'mock' | 'live', action: 'score' | 'daily') => {
    setNotifyBusy(`${mode}-${action}`)
    try {
      const res = await fetch('/api/test/parent-notify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode,
          action,
          score: testScore,
          parentEmail: mockParentEmail,
        }),
      })
      const json = await res.json().catch(() => null)
      if (json) {
        setNotifyResult(json)
      }
    } finally {
      setNotifyBusy(null)
    }
  }

  const toggleCheck = (id: string) => {
    setCheckedMap((prev) => ({ ...prev, [id]: !prev[id] }))
  }

  const passedCount = Object.values(checkedMap).filter(Boolean).length

  return (
    <div className="space-y-8">
      {/* 1. Waitlist Orders & Constraint Audit */}
      <section aria-labelledby="audit-heading" className="rounded-2xl border border-border-subtle bg-surface p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 id="audit-heading" className="font-editorial text-xl text-ink-primary">
              1. Waitlist Orders & Constraint Audit (Read-Only)
            </h2>
            <p className="text-sm text-ink-secondary">
              Inspects production <code className="rounded bg-canvas-soft px-1.5 py-0.5 font-mono text-xs">waitlist_orders</code> against both the current constraint and the older replayed <code className="rounded bg-canvas-soft px-1.5 py-0.5 font-mono text-xs">20261129010000_pricing_wallets.sql</code> constraint (23514 trigger).
            </p>
          </div>
          <button
            type="button"
            onClick={loadAudit}
            disabled={auditLoading}
            className="inline-flex min-h-9 cursor-pointer items-center rounded-lg border border-border-subtle bg-surface px-3.5 text-xs font-medium text-ink-primary hover:bg-canvas-soft disabled:opacity-50"
          >
            {auditLoading ? 'Refreshing...' : 'Refresh audit'}
          </button>
        </div>

        {auditError && (
          <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{auditError}</p>
        )}

        {audit && (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-xl border border-border-subtle bg-canvas-soft p-3.5">
                <p className="text-xs text-ink-muted">Total orders</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums text-ink-primary">{audit.total}</p>
              </div>
              <div className="rounded-xl border border-border-subtle bg-canvas-soft p-3.5">
                <p className="text-xs text-ink-muted">Violating current DB rule</p>
                <p className={`mt-1 text-2xl font-semibold tabular-nums ${audit.violatingCurrent === 0 ? 'text-accent-sage' : 'text-red-700'}`}>
                  {audit.violatingCurrent}
                </p>
              </div>
              <div className="rounded-xl border border-border-subtle bg-canvas-soft p-3.5">
                <p className="text-xs text-ink-muted">Blocked by old 20261129 file</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums text-amber-700">{audit.violatingLegacyFile}</p>
              </div>
              <div className="rounded-xl border border-border-subtle bg-canvas-soft p-3.5">
                <p className="text-xs text-ink-muted">Math/payment flags</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums text-ink-primary">{audit.flagged}</p>
              </div>
            </div>

            <div className="max-h-72 overflow-auto rounded-xl border border-border-subtle">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="sticky top-0 bg-canvas-soft text-ink-muted">
                  <tr>
                    <th className="border-b border-border-subtle px-3 py-2 font-medium">Order</th>
                    <th className="border-b border-border-subtle px-3 py-2 font-medium">Product type</th>
                    <th className="border-b border-border-subtle px-3 py-2 font-medium">Plan / Pack</th>
                    <th className="border-b border-border-subtle px-3 py-2 font-medium">Cycle</th>
                    <th className="border-b border-border-subtle px-3 py-2 font-medium">Status</th>
                    <th className="border-b border-border-subtle px-3 py-2 font-medium">Amount</th>
                    <th className="border-b border-border-subtle px-3 py-2 font-medium">Checks</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle">
                  {audit.rows.map((r, i) => (
                    <tr key={`${r.order}-${i}`} className="bg-surface">
                      <td className="px-3 py-2 font-mono text-ink-secondary">{r.order}</td>
                      <td className="px-3 py-2">{r.product_type}</td>
                      <td className="px-3 py-2 font-mono">{r.plan || r.token_pack_id || '--'}</td>
                      <td className="px-3 py-2">{r.billing_cycle || '--'}</td>
                      <td className="px-3 py-2">{r.status}</td>
                      <td className="px-3 py-2 tabular-nums">Rs {r.final_rupees}</td>
                      <td className="px-3 py-2">
                        {!r.shapeOkLegacy ? (
                          <span className="text-amber-700 font-medium">Breaks legacy 20261129</span>
                        ) : r.notes.length > 0 ? (
                          <span className="text-ink-muted">{r.notes.join(', ')}</span>
                        ) : (
                          <span className="text-accent-sage font-medium">Valid</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {/* 2. Parent Score Notifications & 8 PM Digest Test */}
      <section aria-labelledby="parent-test-heading" className="rounded-2xl border border-border-subtle bg-surface p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 id="parent-test-heading" className="font-editorial text-xl text-ink-primary">
              2. Parent Score Notifications & Daily 8 PM Report (Test Delivery)
            </h2>
            <p className="text-sm text-ink-secondary">
              Parent notifications live in this main Anaxly app repo (not the separate waitlist repo). Configure your parent email in{' '}
              <Link href={`/dashboard/${userId}/settings?tab=parent`} className="font-medium text-primary hover:underline">
                Settings -&gt; Parent
              </Link>{' '}
              and trigger live test deliveries below.
            </p>
          </div>
        </div>

        <div className="space-y-4 rounded-xl border border-border-subtle bg-canvas-soft p-4">
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-ink-primary">
              Complete Mock Student Data Sandbox (No DB Profile Needed)
            </h3>
            <p className="text-xs text-ink-secondary">
              Mock Student: <strong className="text-ink-primary">Aarav Sharma · Class 10 CBSE · 148 Focus Points (+47 today) · 8.8/10 Avg Tutor Rating · 12d Streak</strong>. Includes mock schedule adherence, tutor remarks, focus ledger, and Sunday weekly rollup.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 rounded-lg border border-border-subtle bg-surface px-3 py-2 text-xs text-ink-primary">
              <span>Parent email:</span>
              <input
                type="email"
                value={mockParentEmail}
                onChange={(e) => setMockParentEmail(e.target.value)}
                className="w-60 rounded border border-border-subtle bg-canvas-soft px-2 py-1 font-mono text-xs"
              />
            </label>
            <label className="flex items-center gap-2 rounded-lg border border-border-subtle bg-surface px-3 py-2 text-xs text-ink-primary">
              <span>Mock quiz score:</span>
              <input
                type="number"
                min={0}
                max={100}
                value={testScore}
                onChange={(e) => setTestScore(Number(e.target.value))}
                className="w-16 rounded border border-border-subtle bg-canvas-soft px-2 py-1 font-mono text-xs tabular-nums"
              />
              <span>%</span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={notifyBusy !== null}
              onClick={() => triggerParentTest('mock', 'daily')}
              className="inline-flex min-h-10 cursor-pointer items-center rounded-lg bg-primary px-4 text-xs font-semibold text-white hover:bg-accent-hover disabled:opacity-50"
            >
              {notifyBusy === 'mock-daily' ? 'Sending mock report...' : 'Send Full Mock 8 PM Report Email'}
            </button>
            <button
              type="button"
              disabled={notifyBusy !== null}
              onClick={() => triggerParentTest('mock', 'score')}
              className="inline-flex min-h-10 cursor-pointer items-center rounded-lg border border-border-subtle bg-surface px-4 text-xs font-medium text-ink-primary hover:bg-canvas disabled:opacity-50"
            >
              {notifyBusy === 'mock-score' ? 'Sending mock score...' : 'Send Mock Quiz Score Email'}
            </button>
            <button
              type="button"
              disabled={notifyBusy !== null}
              onClick={() => triggerParentTest('live', 'daily')}
              className="inline-flex min-h-10 cursor-pointer items-center rounded-lg border border-border-subtle bg-surface px-4 text-xs font-medium text-ink-muted hover:bg-canvas disabled:opacity-50"
            >
              {notifyBusy === 'live-daily' ? 'Sending...' : 'Send from saved DB profile'}
            </button>
          </div>
        </div>

        {notifyResult && (
          <div className="space-y-2 rounded-xl border border-border-subtle bg-canvas-soft p-4 text-xs">
            <p className={notifyResult.ok ? 'font-medium text-accent-sage' : 'font-medium text-red-700'}>
              {notifyResult.ok
                ? `Delivered (${notifyResult.status}) to ${notifyResult.sentToMasked}${notifyResult.subject ? ` · "${notifyResult.subject}"` : ''}`
                : notifyResult.error || `Delivery returned status: ${notifyResult.status}`}
            </p>
            {notifyResult.log && notifyResult.log.length > 0 && (
              <ul className="divide-y divide-border-subtle">
                {notifyResult.log.map((item, idx) => (
                  <li key={idx} className="flex items-center justify-between gap-2 py-1.5">
                    <span className="truncate text-ink-primary">
                      {item.kind} · {item.module_title || 'Quiz'}
                      {typeof item.score === 'number' ? ` (${item.score}%)` : ''}
                    </span>
                    <span className="shrink-0 font-mono text-ink-muted">{item.status}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      {/* 3. Interactive Live Acceptance Checklist */}
      <section aria-labelledby="acceptance-heading" className="rounded-2xl border border-border-subtle bg-surface p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="acceptance-heading" className="font-editorial text-xl text-ink-primary">
              3. Live Acceptance Checklist
            </h2>
            <p className="text-sm text-ink-secondary">
              Track manual verification across mobile layouts, voice/visual classroom tools, OTP, checkout, and parent alerts.
            </p>
          </div>
          <span className="rounded-full border border-border-subtle bg-canvas-soft px-3 py-1 text-xs font-medium tabular-nums text-ink-primary">
            {passedCount} / {ACCEPTANCE_CHECKS.length} verified
          </span>
        </div>

        <ul className="divide-y divide-border-subtle">
          {ACCEPTANCE_CHECKS.map((item) => {
            const checked = Boolean(checkedMap[item.id])
            const resolvedHref = item.href === '/dashboard' ? `/dashboard/${userId}` : item.href
            return (
              <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <label className="flex cursor-pointer items-center gap-3 text-sm text-ink-primary">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleCheck(item.id)}
                    className="h-4 w-4 rounded border-border-subtle accent-primary"
                  />
                  <span className={checked ? 'line-through text-ink-muted' : ''}>{item.label}</span>
                </label>
                {resolvedHref && (
                  <Link
                    href={resolvedHref}
                    className="rounded-lg border border-border-subtle bg-canvas-soft px-3 py-1 text-xs font-medium text-ink-primary hover:bg-surface"
                  >
                    Open route
                  </Link>
                )}
              </li>
            )
          })}
        </ul>
      </section>
    </div>
  )
}

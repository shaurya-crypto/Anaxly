import React from 'react'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getTestAccessUser } from '@/lib/testAccess'
import { AcceptanceTestClient } from './AcceptanceTestClient'

export const dynamic = 'force-dynamic'

export default async function AcceptanceTestPage() {
  const user = await getTestAccessUser()
  if (!user) {
    redirect('/test')
  }

  return (
    <main className="min-h-screen bg-canvas text-ink-primary">
      <div className="mx-auto max-w-5xl space-y-6 px-4 py-10 sm:px-6">
        <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border-subtle pb-5">
          <div className="space-y-1">
            <p className="text-xs font-medium text-ink-muted">Test-only staging harness</p>
            <h1 className="font-editorial text-3xl text-ink-primary">
              Production Acceptance & Waitlist Audit
            </h1>
            <p className="text-sm text-ink-secondary">
              Verify `waitlist_orders` product constraints, parent score & 8 PM email delivery, and interactive QA checks.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/test"
              className="inline-flex min-h-10 items-center rounded-lg border border-border-subtle bg-surface px-4 text-sm font-medium text-ink-primary hover:bg-canvas-soft"
            >
              Back to /test
            </Link>
            <Link
              href={`/dashboard/${user.id}`}
              className="inline-flex min-h-10 items-center rounded-lg bg-primary px-4 text-sm font-medium text-white hover:bg-accent-hover"
            >
              Open dashboard
            </Link>
          </div>
        </header>

        <AcceptanceTestClient userId={user.id} />
      </div>
    </main>
  )
}

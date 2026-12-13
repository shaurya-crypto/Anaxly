'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'

export function TestUnlockClient({
  userId,
  initialUnlocked,
}: {
  userId: string
  initialUnlocked: boolean
}) {
  const router = useRouter()
  const [unlocked, setUnlocked] = useState(initialUnlocked)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (initialUnlocked) return
    let active = true
    setBusy(true)
    fetch('/api/test/unlock', { method: 'POST' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!active) return
        if (d?.unlocked) {
          setUnlocked(true)
          router.refresh()
        }
      })
      .finally(() => {
        if (active) setBusy(false)
      })
    return () => {
      active = false
    }
  }, [initialUnlocked, router])

  const handleToggle = async () => {
    setBusy(true)
    try {
      const res = await fetch('/api/test/unlock', {
        method: unlocked ? 'DELETE' : 'POST',
      })
      if (res.ok) {
        const d = await res.json()
        setUnlocked(Boolean(d.unlocked))
        router.refresh()
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <Link
        href={`/dashboard/${userId}/schedule`}
        className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-accent-hover"
      >
        Open Schedule
      </Link>
      <Link
        href={`/dashboard/${userId}`}
        className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border-subtle bg-surface px-4 py-2 text-sm font-medium text-ink-primary hover:bg-canvas-soft"
      >
        Open Dashboard
      </Link>
      <Link
        href="/test/acceptance"
        className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border-subtle bg-surface px-4 py-2 text-sm font-medium text-ink-primary hover:bg-canvas-soft"
      >
        Acceptance &amp; Parent Tests
      </Link>
      <button
        type="button"
        disabled={busy}
        onClick={handleToggle}
        className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border border-border-subtle bg-surface px-4 py-2 text-sm font-medium text-ink-secondary hover:bg-canvas-soft disabled:opacity-50"
      >
        {busy ? 'Updating...' : unlocked ? 'Lock back to normal' : 'Unlock all crash course classes'}
      </button>
    </div>
  )
}

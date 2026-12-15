'use client'

import Link from 'next/link'
import { useAuthUserId } from '@/hooks/useAuthUserId'
import { toAppUrl } from '@/lib/appUrls'

export function AuthCtaPair({
  size = 'md',
  signedInLabel = 'Go to Dashboard',
}: {
  size?: 'md' | 'lg'
  signedInLabel?: string
}) {
  const authenticatedUserId = useAuthUserId()
  const primaryHref = authenticatedUserId ? toAppUrl(`/dashboard/${authenticatedUserId}`) : toAppUrl('/onboarding')
  const primaryLabel = authenticatedUserId ? signedInLabel : 'Sign up'

  return (
    <div className="wl-cta-pair">
      <Link href={primaryHref} className={`wl-btn wl-btn-primary ${size}`}>
        <span>{primaryLabel}</span>
      </Link>
      <Link href="/pricing" className={`wl-btn wl-btn-ghost ${size}`}>
        <span>Pricing</span>
      </Link>
    </div>
  )
}

export function WidePrimaryAuthCta({ size = 'lg' }: { size?: 'md' | 'lg' }) {
  const authenticatedUserId = useAuthUserId()
  const href = authenticatedUserId ? toAppUrl(`/dashboard/${authenticatedUserId}`) : toAppUrl('/onboarding')
  const label = authenticatedUserId ? 'Go to Dashboard' : 'Sign up'

  return (
    <Link href={href} className={`wl-btn wl-btn-primary wl-btn-wide ${size}`}>
      <span>{label}</span>
    </Link>
  )
}

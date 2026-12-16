'use client'

import type { ReactNode } from 'react'
import Link from 'next/link'
import { useAuthUserId } from '@/hooks/useAuthUserId'
import { toAppUrl } from '@/lib/appUrls'

/** Uses full document navigation when crossing from anaxly.in -> app.anaxly.in so Next.js RSC fetch never hits cross-origin redirect CORS errors. */
function AppDestinationLink({
  href,
  className,
  children,
}: {
  href: string
  className: string
  children: ReactNode
}) {
  if (/^https?:\/\//i.test(href)) {
    return (
      <a href={href} className={className}>
        {children}
      </a>
    )
  }
  return (
    <Link href={href} prefetch={false} className={className}>
      {children}
    </Link>
  )
}

export function AuthCtaPair({
  size = 'md',
  signedInLabel = 'Go to Dashboard',
  showPricing = true,
}: {
  size?: 'md' | 'lg'
  signedInLabel?: string
  showPricing?: boolean
}) {
  const authenticatedUserId = useAuthUserId()
  const primaryHref = authenticatedUserId ? toAppUrl(`/dashboard/${authenticatedUserId}`) : toAppUrl('/login')
  const primaryLabel = authenticatedUserId ? signedInLabel : 'Sign up'

  return (
    <div className="wl-cta-pair">
      <AppDestinationLink href={primaryHref} className={`wl-btn wl-btn-primary ${size}`}>
        <span>{primaryLabel}</span>
      </AppDestinationLink>
      {showPricing && (
        <Link href="/pricing" className={`wl-btn wl-btn-ghost ${size}`}>
          <span>Pricing</span>
        </Link>
      )}
    </div>
  )
}

export function WidePrimaryAuthCta({ size = 'lg' }: { size?: 'md' | 'lg' }) {
  const authenticatedUserId = useAuthUserId()
  const href = authenticatedUserId ? toAppUrl(`/dashboard/${authenticatedUserId}`) : toAppUrl('/login')
  const label = authenticatedUserId ? 'Go to Dashboard' : 'Sign up'

  return (
    <AppDestinationLink href={href} className={`wl-btn wl-btn-primary wl-btn-wide ${size}`}>
      <span>{label}</span>
    </AppDestinationLink>
  )
}

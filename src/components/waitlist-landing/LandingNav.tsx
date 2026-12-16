'use client'

import Link from 'next/link'
import { AuthCtaPair } from './AuthActionButtons'

const NAV_LINKS = [
  { href: '/crash-course', label: 'Crash Course' },
  { href: '/how-it-works', label: 'How it works' },
  { href: '/about', label: 'About' },
  { href: '/pricing', label: 'Pricing' },
] as const

export function LandingNav() {
  return (
    <header className="wl-nav">
      <Link href="/" className="wl-wordmark" aria-label="Anaxly home">
        Anaxly
      </Link>

      <nav aria-label="Primary navigation" className="wl-nav-links">
        {NAV_LINKS.map((item) => (
          <Link key={item.href} href={item.href} className="wl-nav-link">
            {item.label}
          </Link>
        ))}
      </nav>

      <div className="wl-nav-right">
        <AuthCtaPair size="md" signedInLabel="Go to Dashboard" showPricing={false} />
      </div>
    </header>
  )
}

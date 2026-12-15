'use client'

import Link from 'next/link'
import { AuthCtaPair } from './AuthActionButtons'

export function LandingNav() {
  return (
    <header className="wl-nav">
      <Link href="/" className="wl-wordmark" aria-label="Anaxly home">
        Anaxly
      </Link>
      <div className="wl-nav-right">
        <AuthCtaPair size="md" signedInLabel="Dashboard" />
      </div>
    </header>
  )
}

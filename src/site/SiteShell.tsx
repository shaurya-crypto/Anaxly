'use client'

import type { ReactNode } from 'react'
import { LandingNav } from '@/components/waitlist-landing/LandingNav'
import { LandingFooter } from '@/components/waitlist-landing/LandingFooter'
import { LineField } from '@/components/waitlist-landing/LineField'
import '@/components/waitlist-landing/waitlistLanding.css'
import './site.css'

// Shared frame for the marketing pages: same nav, footer and background as the home page.
export function SiteShell({ children }: { children: ReactNode }) {
  return (
    <div className="wl-root site-root">
      <LineField />
      <LandingNav />
      <main className="wl-main">{children}</main>
      <LandingFooter />
    </div>
  )
}

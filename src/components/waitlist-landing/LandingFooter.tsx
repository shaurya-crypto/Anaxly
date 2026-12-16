'use client'

import Link from 'next/link'
import { AuthCtaPair } from './AuthActionButtons'

const CURRENT_YEAR = new Date().getFullYear()

const SOCIAL_PROFILES = [
  { label: 'Instagram', handle: '@anaxly.in', url: 'https://www.instagram.com/anaxly.in' },
  { label: 'X', handle: '@Anaxlyofficial', url: 'https://x.com/Anaxlyofficial' },
  { label: 'Threads', handle: '@anaxly.in', url: 'https://www.threads.com/@anaxly.in' },
  { label: 'Facebook', handle: 'Anaxly', url: 'https://www.facebook.com/profile.php?id=61596762914082' },
] as const

export function LandingFooter() {
  return (
    <footer className="wl-footer-wrap">
      <div className="wl-footer-card">
        <div className="wl-footer-inner">
          <AuthCtaPair size="lg" signedInLabel="Go to Dashboard" />

          <nav aria-label="Footer Navigation" className="wl-footer-nav">
            <Link href="/pricing">Pricing</Link>
            <Link href="/crash-course">Crash Course</Link>
            <Link href="/how-it-works">How it works</Link>
            <Link href="/cbse-board-exam">Board exam prep</Link>
            <Link href="/about">About</Link>
            <Link href="/careers">Careers</Link>
            <a href="mailto:support@anaxly.in?subject=Contact%20Anaxly">Contact</a>
          </nav>

          <nav aria-label="Anaxly on social media" className="wl-footer-social">
            {SOCIAL_PROFILES.map((p) => (
              <a
                key={p.label}
                href={p.url}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Anaxly on ${p.label} (${p.handle})`}
              >
                {p.label}
              </a>
            ))}
          </nav>

          <div className="wl-footer-legal">
            <Link href="/privacy">Privacy Policy</Link>
            <span aria-hidden="true">•</span>
            <Link href="/terms">Terms &amp; Conditions</Link>
            <span aria-hidden="true">•</span>
            <Link href="/refund">Refund Policy</Link>
            <span aria-hidden="true">•</span>
            <Link href="/cookies">Cookie Policy</Link>
            <span aria-hidden="true">•</span>
            <span>© {CURRENT_YEAR} Anaxly Inc.</span>
          </div>
        </div>
        <div className="wl-footer-big" aria-hidden="true">
          ANAXLY
        </div>
      </div>
    </footer>
  )
}

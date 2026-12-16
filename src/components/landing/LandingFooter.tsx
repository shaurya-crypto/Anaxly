'use client'

import React from 'react'
import Link from 'next/link'
import { SOCIAL_PROFILES } from '@/site/seo/content'

export function LandingFooter() {
  return (
    <footer className="w-full px-3 sm:px-6 lg:px-8 py-8 sm:py-14 bg-[var(--canvas-base,#FAF8F4)]">
      <div className="mx-auto w-full max-w-[1440px] rounded-3xl sm:rounded-[40px] border border-[var(--border-subtle,#E2E6EA)] bg-white shadow-[0_8px_30px_rgb(0,0,0,0.04),0_1px_3px_rgb(0,0,0,0.03)] overflow-hidden pt-12 sm:pt-16 pb-0">
        <div className="px-6 sm:px-12 text-center">
          <nav
            aria-label="Footer Navigation"
            className="flex flex-wrap items-center justify-center gap-x-8 sm:gap-x-10 gap-y-3 text-sm font-medium text-[var(--ink-secondary,#334155)]"
          >
            <Link href="/crash-course" className="hover:text-[var(--ink-primary,#0F172A)] transition-colors">
              Crash Course
            </Link>
            <Link href="/how-it-works" className="hover:text-[var(--ink-primary,#0F172A)] transition-colors">
              How it works
            </Link>
            <Link href="/pricing" className="hover:text-[var(--ink-primary,#0F172A)] transition-colors">
              Pricing
            </Link>
            <Link href="/cbse-board-exam" className="hover:text-[var(--ink-primary,#0F172A)] transition-colors">
              CBSE Exam Prep
            </Link>
            <Link href="/about" className="hover:text-[var(--ink-primary,#0F172A)] transition-colors">
              About
            </Link>
            <Link href="/careers" className="hover:text-[var(--ink-primary,#0F172A)] transition-colors">
              Careers
            </Link>
            <a
              href="mailto:support@anaxly.in?subject=Contact%20Anaxly"
              className="hover:text-[var(--ink-primary,#0F172A)] transition-colors"
            >
              Contact
            </a>
          </nav>

          <nav
            aria-label="Social Media"
            className="mt-5 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs sm:text-sm font-semibold text-[var(--ink-secondary,#334155)]"
          >
            {SOCIAL_PROFILES.map((p) => (
              <a
                key={p.label}
                href={p.url}
                target="_blank"
                rel="noopener noreferrer me"
                aria-label={`Anaxly on ${p.label} (${p.handle})`}
                className="hover:text-[var(--ink-primary,#0F172A)] transition-colors"
              >
                {p.label}
              </a>
            ))}
          </nav>

          <div className="mt-5 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs sm:text-sm text-[var(--ink-muted,#64748B)] font-normal">
            <Link href="/privacy" className="hover:text-[var(--ink-primary,#0F172A)] transition-colors">
              Privacy Policy
            </Link>
            <span className="text-[var(--border-strong,#CBD5E1)]" aria-hidden="true">&bull;</span>
            <Link href="/terms" className="hover:text-[var(--ink-primary,#0F172A)] transition-colors">
              Terms &amp; Conditions
            </Link>
            <span className="text-[var(--border-strong,#CBD5E1)]" aria-hidden="true">&bull;</span>
            <Link href="/refund" className="hover:text-[var(--ink-primary,#0F172A)] transition-colors">
              Refund Policy
            </Link>
            <span className="text-[var(--border-strong,#CBD5E1)]" aria-hidden="true">&bull;</span>
            <Link href="/cookies" className="hover:text-[var(--ink-primary,#0F172A)] transition-colors">
              Cookie Notice
            </Link>
            <span className="text-[var(--border-strong,#CBD5E1)]" aria-hidden="true">&bull;</span>
            <span>&copy; {new Date().getFullYear()} Anaxly (Bajrang Saran, India).</span>
          </div>
        </div>

        <div className="relative w-full overflow-hidden select-none pointer-events-none mt-8 sm:mt-12 md:mt-14">
          <span
            className="block w-full text-center font-sans font-black tracking-tight leading-[0.78] text-[clamp(4.25rem,16.5vw,19.5rem)] bg-gradient-to-b from-[var(--ink-primary,#0F172A)] via-[var(--ink-muted,#64748B)]/50 to-transparent bg-clip-text text-transparent transform translate-y-2 sm:translate-y-4 md:translate-y-6 uppercase"
            aria-hidden="true"
          >
            ANAXLY
          </span>
        </div>
      </div>
    </footer>
  )
}

'use client'

import Link from 'next/link'
import { AuthCtaPair } from './AuthActionButtons'
import { SOCIAL_PROFILES } from '@/site/seo/content'

const CURRENT_YEAR = new Date().getFullYear()

const FOOTER_GROUPS = [
  {
    heading: 'Product',
    links: [
      { label: 'How it works', href: '/how-it-works' },
      { label: 'Pricing', href: '/pricing' },
      { label: 'Crash Course', href: '/crash-course' },
      { label: 'CBSE Exam Prep', href: '/cbse-board-exam' },
    ],
  },
  {
    heading: 'Crash Courses',
    links: [
      { label: 'Class 9 Syllabus', href: '/crash-course/class-9' },
      { label: 'Class 10 Board Batch', href: '/crash-course/class-10' },
      { label: 'Class 11 Syllabus', href: '/crash-course/class-11' },
      { label: 'Class 12 Board Batch', href: '/crash-course/class-12' },
    ],
  },
  {
    heading: 'Resources',
    links: [
      { label: '15-Day Revision Plan', href: '/cbse-board-exam/revision-plan' },
      { label: 'CBSE Step Marking', href: '/cbse-board-exam/marking-scheme' },
      { label: 'About Founders', href: '/about' },
      { label: 'Careers', href: '/careers' },
    ],
  },
  {
    heading: 'Support & Legal',
    links: [
      { label: 'Privacy & Cookies', href: '/privacy' },
      { label: 'Terms & Conditions', href: '/terms' },
      { label: 'Refund Policy', href: '/refund' },
      { label: 'Contact Support', href: 'mailto:support@anaxly.in?subject=Anaxly%20Support', external: true },
    ],
  },
] as const

export function LandingFooter() {
  return (
    <footer className="wl-footer-wrap">
      <div className="wl-footer-card">
        <div className="wl-footer-inner">
          <AuthCtaPair size="lg" signedInLabel="Go to Dashboard" />

          <div className="wl-footer-cols" aria-label="Site directory">
            {FOOTER_GROUPS.map((group) => (
              <nav key={group.heading} aria-label={group.heading} className="wl-footer-col">
                <h3 className="wl-footer-heading">{group.heading}</h3>
                <ul>
                  {group.links.map((item) => (
                    <li key={item.href}>
                      {'external' in item && item.external ? (
                        <a href={item.href}>{item.label}</a>
                      ) : (
                        <Link href={item.href}>{item.label}</Link>
                      )}
                    </li>
                  ))}
                </ul>
              </nav>
            ))}
          </div>

          <nav aria-label="Anaxly on social media" className="wl-footer-social">
            {SOCIAL_PROFILES.map((p) => (
              <a
                key={p.label}
                href={p.url}
                target="_blank"
                rel="noopener noreferrer me"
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
            <Link href="/cookies">Cookie Notice</Link>
            <span aria-hidden="true">•</span>
            <a href="mailto:careers@anaxly.in?subject=Careers%20at%20Anaxly">Careers</a>
            <span aria-hidden="true">•</span>
            <span>© {CURRENT_YEAR} Anaxly (Bajrang Saran, India).</span>
          </div>
        </div>
        <div className="wl-footer-big" aria-hidden="true">
          ANAXLY
        </div>
      </div>
      <script
        type="speculationrules"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            prefetch: [
              {
                where: {
                  and: [
                    { href_matches: '/*' },
                    { not: { href_matches: '/api/*' } },
                    { not: { href_matches: '/auth/*' } },
                    { not: { href_matches: '/dashboard/*' } },
                    { not: { href_matches: '/logout' } },
                  ],
                },
                eagerness: 'moderate',
              },
            ],
          }),
        }}
      />
    </footer>
  )
}

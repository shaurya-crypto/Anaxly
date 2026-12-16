'use client'

import Link from 'next/link'
import { ArrowRight, Sparkles } from 'lucide-react'
import { useAuthUserId } from '@/hooks/useAuthUserId'
import { toAppUrl } from '@/lib/appUrls'

// Crash Course launch day (16 December): the first day is free for everyone.
const CLASSES = [
  { cls: 9, price: '₹4,499' },
  { cls: 10, price: '₹4,999' },
  { cls: 11, price: '₹5,999' },
  { cls: 12, price: '₹6,999' },
] as const

function useStartHref() {
  const userId = useAuthUserId()
  return userId ? toAppUrl(`/dashboard/${userId}`) : toAppUrl('/onboarding')
}

/** Slim ribbon pinned above the nav. */
export function LaunchRibbon() {
  return (
    <Link href="/crash-course" className="wl-launch-ribbon">
      <span className="wl-launch-dot" aria-hidden="true" />
      <span>
        <b>Crash Course launches today</b>
        <span className="wl-launch-ribbon-sep" aria-hidden="true"> · </span>
        <span className="wl-launch-ribbon-sub">Day 1 is free for everyone</span>
      </span>
      <ArrowRight size={15} strokeWidth={2.2} aria-hidden="true" />
    </Link>
  )
}

/** Launch card shown at the top of the hero. */
export function LaunchCard() {
  const startHref = useStartHref()
  return (
    <section className="wl-launch-card" aria-labelledby="launch-h">
      <span className="wl-launch-badge">
        <span className="wl-launch-dot" aria-hidden="true" />
        Live today · 16 December
      </span>
      <h2 id="launch-h" className="wl-launch-title">
        The Anaxly Crash Course is here.
        <br />
        <span>Your first day is free.</span>
      </h2>
      <p className="wl-launch-copy">
        Sit a full day of live 1-on-1 classes with your AI tutor, at no cost. Test the chalkboard, ask every doubt, and
        decide after you have tried it. 60 days: the whole CBSE syllabus in 45, then 15 days of revision and mock tests.
      </p>
      <ul className="wl-launch-classes" aria-label="Crash Course fees by class">
        {CLASSES.map((c) => (
          <li key={c.cls}>
            <Link href={`/crash-course/class-${c.cls}`}>
              <b>Class {c.cls}</b>
              <span>{c.price}</span>
            </Link>
          </li>
        ))}
      </ul>
      <div className="wl-launch-ctas">
        <Link href={startHref} className="wl-btn wl-btn-primary lg">
          <Sparkles size={17} strokeWidth={2} aria-hidden="true" />
          <span>Try Day 1 free</span>
        </Link>
        <Link href="/crash-course" className="wl-btn wl-btn-ghost lg">
          <span>See the Crash Course</span>
        </Link>
      </div>
    </section>
  )
}

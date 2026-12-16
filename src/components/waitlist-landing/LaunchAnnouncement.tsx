'use client'

import Link from 'next/link'
import { ArrowRight } from 'lucide-react'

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

/** Small, quiet pill above the hero headline. */
export function LaunchPill() {
  return (
    <Link href="/crash-course" className="wl-launch-pill">
      <span className="wl-launch-dot" aria-hidden="true" />
      Crash Course live today · Day 1 free
      <ArrowRight size={13} strokeWidth={2.2} aria-hidden="true" />
    </Link>
  )
}

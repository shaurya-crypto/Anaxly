'use client'

import React from 'react'

/**
 * Editorial schematic empty-state illustration built to the diagram-design spec
 * (Tuscan Vellum paper, Prussian Indigo ink, orthogonal r=8 elbows, zero shadows).
 */
export function NotificationsEmptyIllustration({
  title = 'You are all caught up',
  subtitle = 'New Focus Point alerts, leaderboard moves, token updates, and tutor remarks appear here.',
}: {
  title?: string
  subtitle?: string
}) {
  return (
    <div className="mx-auto w-full max-w-[460px] select-none">
      <svg
        viewBox="0 0 480 236"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        role="img"
        aria-labelledby="notif-empty-title notif-empty-desc"
        className="h-auto w-full"
      >
        <title id="notif-empty-title">{title}</title>
        <desc id="notif-empty-desc">{subtitle}</desc>

        <defs>
          <marker id="notif-arrow" markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto">
            <polygon points="0 0, 8 3, 0 6" fill="#64748B" />
          </marker>
          <marker id="notif-arrow-focal" markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto">
            <polygon points="0 0, 8 3, 0 6" fill="#255D88" />
          </marker>
        </defs>

        {/* Clean vellum paper ground (no dot pattern inside product card) */}
        <rect x="0" y="0" width="480" height="236" rx="6" fill="#FAF8F4" />

        {/* Orthogonal r=8 connectors drawn BEFORE node boxes (64px fan spacing on hub bottom) */}
        <path
          d="M 176 84 L 176 96 Q 176 104 168 104 L 106 104 Q 98 104 98 112 L 98 147"
          stroke="#64748B"
          strokeWidth="1.25"
          strokeDasharray="5 4"
          markerEnd="url(#notif-arrow)"
        />
        <line
          x1="240"
          y1="84"
          x2="240"
          y2="147"
          stroke="#255D88"
          strokeWidth="1.5"
          markerEnd="url(#notif-arrow-focal)"
        />
        <path
          d="M 304 84 L 304 96 Q 304 104 312 104 L 374 104 Q 382 104 382 112 L 382 147"
          stroke="#64748B"
          strokeWidth="1.25"
          strokeDasharray="5 4"
          markerEnd="url(#notif-arrow)"
        />

        {/* Connector label mask + text beside center vertical line (8px gap, clear of elbow branches) */}
        <rect x="248" y="120" width="52" height="16" rx="2" fill="#FAF8F4" />
        <text
          x="274"
          y="131"
          fill="#255D88"
          fontSize="9"
          fontWeight="600"
          textAnchor="middle"
          letterSpacing="0.06em"
        >
          SYNCED
        </text>

        {/* Top Focal Hub: Signal Hub (Focal Element 1 of 2) */}
        <rect x="152" y="20" width="176" height="64" rx="6" fill="#FAF8F4" />
        <rect x="152" y="20" width="176" height="64" rx="6" fill="#FFFFFF" stroke="#1F3852" strokeWidth="1.5" />
        <rect x="164" y="30" width="38" height="14" rx="2" fill="#EEF5FA" stroke="#255D88" strokeOpacity="0.45" strokeWidth="0.9" />
        <text x="183" y="40" fill="#255D88" fontSize="8" fontWeight="600" textAnchor="middle" letterSpacing="0.06em">
          INBOX
        </text>

        {/* Minimalist geometric bell glyph inside hub */}
        <g transform="translate(296, 30)" stroke="#1F3852" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
          <path d="M 8 3 A 4 4 0 0 1 12 7 L 12 11 L 14 13 L 2 13 L 4 11 L 4 7 A 4 4 0 0 1 8 3 Z" fill="#EEF5FA" />
          <path d="M 6.5 14.5 A 1.5 1.5 0 0 0 9.5 14.5" />
        </g>

        <text x="240" y="60" fill="#0F172A" fontSize="13" fontWeight="600" textAnchor="middle">
          Study Signals
        </text>
        <text x="240" y="75" fill="#64748B" fontSize="10" textAnchor="middle">
          zero unread alerts
        </text>

        {/* Left Card: Focus Ledger */}
        <rect x="36" y="148" width="124" height="56" rx="6" fill="#FAF8F4" />
        <rect x="36" y="148" width="124" height="56" rx="6" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="1.25" />
        <rect x="46" y="156" width="42" height="12" rx="2" fill="#F4F1EA" stroke="#CBD5E1" strokeWidth="0.8" />
        <text x="67" y="165" fill="#64748B" fontSize="7.5" fontWeight="600" textAnchor="middle" letterSpacing="0.05em">
          FOCUS
        </text>
        <text x="98" y="182" fill="#0F172A" fontSize="11.5" fontWeight="600" textAnchor="middle">
          Focus Ledger
        </text>
        <text x="98" y="196" fill="#64748B" fontSize="9.5" textAnchor="middle">
          steady standing
        </text>

        {/* Center Card: Leaderboard (Focal Element 2 of 2) */}
        <rect x="178" y="148" width="124" height="56" rx="6" fill="#FAF8F4" />
        <rect x="178" y="148" width="124" height="56" rx="6" fill="#EDF5F0" stroke="#2E6347" strokeWidth="1.35" />
        <rect x="188" y="156" width="42" height="12" rx="2" fill="#FFFFFF" stroke="#2E6347" strokeOpacity="0.45" strokeWidth="0.8" />
        <text x="209" y="165" fill="#2E6347" fontSize="7.5" fontWeight="600" textAnchor="middle" letterSpacing="0.05em">
          ACTIVE
        </text>
        <text x="240" y="182" fill="#0F172A" fontSize="11.5" fontWeight="600" textAnchor="middle">
          All Caught Up
        </text>
        <text x="240" y="196" fill="#2E6347" fontSize="9.5" fontWeight="500" textAnchor="middle">
          ready to study
        </text>

        {/* Right Card: Tutor & Exams */}
        <rect x="320" y="148" width="124" height="56" rx="6" fill="#FAF8F4" />
        <rect x="320" y="148" width="124" height="56" rx="6" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="1.25" />
        <rect x="330" y="156" width="48" height="12" rx="2" fill="#F4F1EA" stroke="#CBD5E1" strokeWidth="0.8" />
        <text x="354" y="165" fill="#64748B" fontSize="7.5" fontWeight="600" textAnchor="middle" letterSpacing="0.05em">
          UPDATES
        </text>
        <text x="382" y="182" fill="#0F172A" fontSize="11.5" fontWeight="600" textAnchor="middle">
          Remarks &amp; Scores
        </text>
        <text x="382" y="196" fill="#64748B" fontSize="9.5" textAnchor="middle">
          nothing pending
        </text>

        {/* Minimal bottom legend strip */}
        <line x1="156" y1="222" x2="174" y2="222" stroke="#255D88" strokeWidth="1.5" />
        <text x="180" y="225" fill="#64748B" fontSize="9">
          Live signal
        </text>
        <line x1="254" y1="222" x2="272" y2="222" stroke="#64748B" strokeWidth="1.25" strokeDasharray="4 3" />
        <text x="278" y="225" fill="#64748B" fontSize="9">
          Background feed
        </text>
      </svg>
    </div>
  )
}

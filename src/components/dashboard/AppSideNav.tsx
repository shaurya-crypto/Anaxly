'use client'

import React, { useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { DashboardNav, NavItem } from './DashboardNav'
import { isMainCourseLaunched } from '@/lib/programAccess'
import { STUDY_TOOLS_CATALOG, getToolHref } from '@/lib/tools/toolsCatalog'

/**
 * Dashboard side navigation for pages that live outside StitchDashboardView
 * (tool workspaces). Desktop: fixed w-64 sidebar. Mobile: slide-out drawer
 * controlled by the page's own menu button.
 */
export function AppSideNav({
  userId,
  activeId,
  mobileOpen,
  onMobileClose,
}: {
  userId: string
  activeId: string
  mobileOpen: boolean
  onMobileClose: () => void
}) {
  const router = useRouter()
  const pathname = usePathname()
  const prefersReducedMotion = useReducedMotion()
  const [toolsExpanded, setToolsExpanded] = useState(activeId === 'tools')
  const go = (path: string) => () => router.push(`/dashboard/${userId}${path}`)

  const itemsBeforeAndTools: NavItem[] = [
    { id: 'home', label: 'Home', icon: 'home', onSelect: go('') },
    ...(isMainCourseLaunched()
      ? [{ id: 'syllabus', label: 'Syllabus', icon: 'menu_book', onSelect: go('/syllabus') }]
      : []),
    { id: 'schedule', label: 'Schedule', icon: 'calendar_month', onSelect: go('/schedule') },
    { id: 'practice', label: 'Practice', icon: 'edit_note', onSelect: go('/practice') },
    {
      id: 'tools',
      label: 'Tools',
      icon: 'widgets',
      onSelect: () => {
        setToolsExpanded((prev) => !prev)
      },
    },
  ]

  const itemsAfterTools: NavItem[] = [
    { id: 'tokens', label: 'Tokens', icon: 'toll', onSelect: go('/tokens') },
    { id: 'progress', label: 'Progress', icon: 'insights', onSelect: go('/progress') },
    { id: 'leaderboard', label: 'Leaderboard', icon: 'trophy', onSelect: go('/leaderboard') },
  ]

  const toolsSubNav = (
    <AnimatePresence initial={false}>
      {toolsExpanded && (
        <motion.div
          key="tools-subnav"
          initial={prefersReducedMotion ? { opacity: 1 } : { height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={prefersReducedMotion ? { opacity: 0 } : { height: 0, opacity: 0 }}
          transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          className="overflow-hidden"
        >
          <div className="mt-1.5 space-y-0.5 border-l border-border-subtle pl-3">
            {STUDY_TOOLS_CATALOG.map((t) => {
              const href = getToolHref(userId, t.slug)
              const isCurrent = pathname?.includes(`/tool/${t.slug}`)
              return (
                <Link
                  key={t.slug}
                  href={href}
                  onClick={onMobileClose}
                  className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                    isCurrent
                      ? 'bg-primary text-white'
                      : 'text-ink-secondary hover:bg-canvas-soft hover:text-ink-primary'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span aria-hidden="true" className="material-symbols-outlined shrink-0 text-base">
                      {t.icon}
                    </span>
                    <span className="truncate">{t.shortLabel}</span>
                  </span>
                  {t.comingSoon && (
                    <span className="shrink-0 text-[10px] opacity-70">Soon</span>
                  )}
                </Link>
              )
            })}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )

  const settingsLink = (onClick?: () => void) => (
    <div className="border-t border-border-subtle pt-4">
      <Link
        href={`/dashboard/${userId}/settings`}
        onClick={onClick}
        className="flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-ink-secondary transition-colors hover:bg-canvas-soft hover:text-ink-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm"
      >
        <span aria-hidden="true" className="material-symbols-outlined text-xl">settings</span>
        <span>Settings</span>
      </Link>
    </div>
  )

  return (
    <>
      <aside className="fixed left-0 top-0 z-40 hidden h-[100dvh] w-64 flex-col justify-between overflow-hidden border-r border-border-subtle bg-canvas p-5 md:flex">
        <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-hidden">
          <Link
            href={`/dashboard/${userId}`}
            className="group flex shrink-0 items-center gap-3 rounded-lg px-1 pt-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm"
          >
            <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-border-subtle bg-surface shadow-xs transition-transform group-hover:scale-105">
              <span aria-hidden="true" className="material-symbols-outlined text-2xl text-secondary">eco</span>
            </div>
            <p className="font-editorial text-2xl leading-none text-ink-primary">Anaxly</p>
          </Link>
          <div className="min-h-0 flex-1 space-y-1 overflow-y-auto overflow-x-hidden pr-1">
            <DashboardNav items={itemsBeforeAndTools} activeId={activeId} ariaLabel="Main navigation" />
            {toolsSubNav}
            <DashboardNav items={itemsAfterTools} activeId={activeId} ariaLabel="Secondary navigation" />
          </div>
        </div>
        <div className="shrink-0">{settingsLink()}</div>
      </aside>

      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 bg-ink-primary/20 backdrop-blur-xs md:hidden"
          onClick={onMobileClose}
          aria-hidden="true"
        />
      )}
      <aside
        aria-hidden={!mobileOpen}
        inert={!mobileOpen}
        className={`fixed bottom-0 left-0 top-0 z-50 flex h-[100dvh] w-72 max-w-[85vw] transform flex-col justify-between overflow-hidden border-r border-border-subtle bg-canvas p-6 transition-transform duration-300 md:hidden ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-hidden">
          <div className="flex shrink-0 items-center justify-between">
            <div className="flex items-center gap-2">
              <span aria-hidden="true" className="material-symbols-outlined text-2xl text-secondary">eco</span>
              <span className="font-editorial text-2xl leading-none text-ink-primary">Anaxly</span>
            </div>
            <button
              type="button"
              className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-lg text-ink-muted hover:text-ink-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm"
              onClick={onMobileClose}
              aria-label="Close menu"
            >
              <span aria-hidden="true" className="material-symbols-outlined">close</span>
            </button>
          </div>
          <div className="min-h-0 flex-1 space-y-1 overflow-y-auto overflow-x-hidden pr-1">
            <DashboardNav
              ariaLabel="Mobile navigation"
              activeId={activeId}
              items={itemsBeforeAndTools.map((item) => ({
                ...item,
                onSelect: () => {
                  item.onSelect()
                  if (item.id !== 'tools') onMobileClose()
                },
              }))}
            />
            {toolsSubNav}
            <DashboardNav
              ariaLabel="Mobile secondary navigation"
              activeId={activeId}
              items={itemsAfterTools.map((item) => ({
                ...item,
                onSelect: () => {
                  item.onSelect()
                  onMobileClose()
                },
              }))}
            />
          </div>
        </div>
        <div className="shrink-0">{settingsLink(onMobileClose)}</div>
      </aside>
    </>
  )
}

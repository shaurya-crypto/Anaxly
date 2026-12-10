'use client'

import React from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { DashboardNav, NavItem } from './DashboardNav'
import { isMainCourseLaunched } from '@/lib/programAccess'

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
  const go = (path: string) => () => router.push(`/dashboard/${userId}${path}`)

  const items: NavItem[] = [
    { id: 'home', label: 'Home', icon: 'home', onSelect: go('') },
    { id: 'syllabus', label: 'Syllabus', icon: 'menu_book', comingSoon: !isMainCourseLaunched(), onSelect: go('/syllabus') },
    { id: 'schedule', label: 'Schedule', icon: 'calendar_month', onSelect: go('/schedule') },
    { id: 'practice', label: 'Practice', icon: 'edit_note', onSelect: go('/practice') },
    { id: 'tools', label: 'Tools', icon: 'widgets', onSelect: go('/tools') },
    { id: 'tokens', label: 'Tokens', icon: 'toll', onSelect: go('/tokens') },
    { id: 'progress', label: 'Progress', icon: 'insights', onSelect: go('/progress') },
  ]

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
      <aside className="fixed left-0 top-0 z-40 hidden h-screen w-64 flex-col justify-between border-r border-border-subtle bg-canvas p-5 md:flex">
        <div className="space-y-8">
          <Link
            href={`/dashboard/${userId}`}
            className="group flex items-center gap-3 rounded-lg px-1 pt-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm"
          >
            <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-border-subtle bg-surface shadow-xs transition-transform group-hover:scale-105">
              <span aria-hidden="true" className="material-symbols-outlined text-2xl text-secondary">eco</span>
            </div>
            <p className="font-editorial text-2xl leading-none text-ink-primary">Anaxly</p>
          </Link>
          <DashboardNav items={items} activeId={activeId} ariaLabel="Main navigation" />
        </div>
        {settingsLink()}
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
        className={`fixed bottom-0 left-0 top-0 z-50 flex w-72 max-w-[85vw] transform flex-col justify-between border-r border-border-subtle bg-canvas p-6 transition-transform duration-300 md:hidden ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="space-y-6">
          <div className="flex items-center justify-between">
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
          <DashboardNav
            ariaLabel="Mobile navigation"
            activeId={activeId}
            items={items.map((item) => ({
              ...item,
              onSelect: () => {
                item.onSelect()
                onMobileClose()
              },
            }))}
          />
        </div>
        {settingsLink(onMobileClose)}
      </aside>
    </>
  )
}

'use client'

import React, { useEffect, useState } from 'react'
import Link from 'next/link'
import { DashCard, SectionHeader } from './primitives'
import {
  KIND_META,
  ScheduleState,
  daysBetween,
  endTime,
  getMissedTasks,
  loadSchedule,
  sortTasks,
  todayISO,
} from '@/lib/schedule/scheduleStore'

interface Tool {
  id: string
  title: string
  blurb: string
  icon: string
  href?: string
  onClick?: () => void
  soon?: boolean
}

/** Study tools grid (features from the pricing page) + today's schedule snapshot. */
export function HomeExtras({ userId, onOpenQuiz }: { userId: string; onOpenQuiz: () => void }) {
  const [schedule, setSchedule] = useState<ScheduleState | null>(null)
  useEffect(() => setSchedule(loadSchedule(userId)), [userId])

  const today = todayISO()
  const todayTasks = schedule ? sortTasks(schedule.tasks.filter((t) => t.date === today)) : []
  const missed = schedule ? getMissedTasks(schedule, today).length : 0
  const nextExam = schedule?.exams.filter((e) => e.date >= today).sort((a, b) => a.date.localeCompare(b.date))[0]

  const tools: Tool[] = [
    { id: 'quiz', title: 'Chapter quiz', blurb: '10 board-pattern MCQs on your current lesson', icon: 'quiz', onClick: onOpenQuiz },
    { id: 'revision', title: 'Rapid revision', blurb: '60-second last-minute recap with your tutor', icon: 'bolt', href: `/dashboard/${userId}/class?mode=review` },
    { id: 'flashcards', title: 'Flashcards', blurb: 'Spaced-repetition cards for formulas & definitions', icon: 'style', soon: true },
    { id: 'flowchart', title: 'Chapter flowchart', blurb: 'One-page visual map of a full chapter', icon: 'account_tree', soon: true },
    { id: 'pyq', title: 'PYQ solver', blurb: 'Past-year board questions, solved step by step', icon: 'history_edu', soon: true },
    { id: 'mock', title: 'Mock exam', blurb: 'Timed board paper with handwriting grading', icon: 'timer', soon: true },
    { id: 'blitz', title: 'Morning blitz', blurb: '10-minute exam-day sprint', icon: 'wb_twilight', soon: true },
    { id: 'notebook', title: 'Notebook check', blurb: 'Snap your work, get step-by-step error check', icon: 'photo_camera', soon: true },
  ]

  return (
    <>
      {/* Today at a glance from the schedule */}
      <section aria-labelledby="glance-heading" className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <DashCard size="md" className="space-y-4 lg:col-span-8">
          <SectionHeader
            as="h3"
            title={<span id="glance-heading">From your schedule</span>}
            description={todayTasks.length ? `${todayTasks.filter((t) => t.done).length} of ${todayTasks.length} done today` : 'No tasks planned for today.'}
            action={
              <Link
                href={`/dashboard/${userId}/schedule`}
                className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
              >
                Open schedule
                <span aria-hidden="true" className="material-symbols-outlined text-base">arrow_forward</span>
              </Link>
            }
          />
          {todayTasks.length ? (
            <ul className="divide-y divide-border-subtle">
              {todayTasks.slice(0, 4).map((t) => (
                <li key={t.id} className="flex items-center gap-3 py-2.5">
                  <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${t.done ? 'bg-secondary' : KIND_META[t.kind].dot}`} />
                  <span className="w-24 shrink-0 font-mono text-xs text-ink-muted">
                    {t.start}–{endTime(t.start, t.durationMin)}
                  </span>
                  <span className={`min-w-0 flex-1 truncate text-sm ${t.done ? 'text-ink-muted line-through' : 'text-ink-primary'}`}>
                    {t.title}
                  </span>
                  <span className="hidden text-xs text-ink-muted sm:inline">{KIND_META[t.kind].label}</span>
                </li>
              ))}
            </ul>
          ) : (
            <Link
              href={`/dashboard/${userId}/schedule`}
              className="flex items-center gap-3 rounded-lg border border-dashed border-border-strong p-4 text-sm text-ink-secondary hover:bg-canvas-soft"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-primary">auto_awesome</span>
              Build a day-by-day exam plan with AI in under a minute
            </Link>
          )}
          {missed > 0 && (
            <p className="flex items-center gap-2 text-sm text-accent-warm">
              <span aria-hidden="true" className="material-symbols-outlined text-base">event_busy</span>
              {missed} missed task{missed === 1 ? '' : 's'} waiting to be rescheduled
            </p>
          )}
        </DashCard>

        <DashCard tone="soft" size="md" className="flex flex-col justify-between gap-3 lg:col-span-4">
          <p className="text-sm text-ink-muted">Exam countdown</p>
          {nextExam ? (
            <>
              <p className="flex items-baseline gap-2">
                <span className="text-5xl font-semibold tabular-nums text-ink-primary">{daysBetween(today, nextExam.date)}</span>
                <span className="text-sm text-ink-muted">days</span>
              </p>
              <p className="text-sm text-ink-secondary">until {nextExam.name}</p>
            </>
          ) : (
            <p className="text-sm text-ink-secondary">Add your exam dates in Schedule to see a countdown here.</p>
          )}
        </DashCard>
      </section>

      {/* Study tools */}
      <section aria-labelledby="tools-heading" className="space-y-4">
        <SectionHeader
          title={<span id="tools-heading">Study tools</span>}
          description="Quick ways to learn, revise and test yourself."
        />
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {tools.map((tool) => {
            const inner = (
              <>
                <div className="flex items-center justify-between">
                  <span className="flex h-10 w-10 items-center justify-center rounded-lg border border-border-subtle bg-canvas-soft text-primary">
                    <span aria-hidden="true" className="material-symbols-outlined text-xl">{tool.icon}</span>
                  </span>
                  {tool.soon && (
                    <span className="rounded-full bg-canvas-soft px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-ink-muted">
                      Soon
                    </span>
                  )}
                </div>
                <div>
                  <p className="font-semibold text-ink-primary">{tool.title}</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-ink-secondary">{tool.blurb}</p>
                </div>
              </>
            )
            const cls = `flex h-full flex-col gap-3 rounded-xl border border-border-subtle bg-surface p-4 text-left shadow-soft transition-colors ${tool.soon ? 'cursor-default opacity-75' : 'cursor-pointer hover:border-ink-muted'}`
            if (tool.href) return <Link key={tool.id} href={tool.href} className={cls}>{inner}</Link>
            return (
              <button key={tool.id} type="button" className={cls} disabled={tool.soon} onClick={tool.onClick}>
                {inner}
              </button>
            )
          })}
        </div>
      </section>
    </>
  )
}

import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/utils/supabase/server'
import {
  getCachedUserProfile,
  getCachedCurriculums,
  getCachedCurriculumModules,
} from '@/lib/cache/dataCache'
import { getCurriculumCourseMode } from '@/lib/programAccess'
import { hasValidTestUnlockCookie } from '@/lib/testUnlock'
import { TestUnlockClient } from './TestUnlockClient'

export const dynamic = 'force-dynamic'

export default async function TestUnlockPage() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    redirect('/login?next=/test')
  }

  const [profile, initialUnlocked] = await Promise.all([
    getCachedUserProfile(supabase, user.id),
    hasValidTestUnlockCookie(user.id),
  ])

  const classLevel = profile?.class_level || 'Class 9'
  const curriculums = await getCachedCurriculums(supabase, {
    classLevel,
    isPublished: true,
  })
  const crashCurrs = curriculums.filter((c: any) => getCurriculumCourseMode(c) === 'crash_course')
  const crashIds = crashCurrs.map((c: any) => c.id).filter(Boolean)
  const modules = crashIds.length > 0 ? await getCachedCurriculumModules(supabase, crashIds) : []

  const currTitleById = new Map(crashCurrs.map((c: any) => [c.id, c.title]))

  return (
    <main className="mx-auto max-w-4xl space-y-6 px-4 py-10 sm:px-6">
      <div className="space-y-2 rounded-2xl border border-border-subtle bg-surface p-6">
        <p className="text-xs font-medium uppercase tracking-wide text-ink-muted">Test Access</p>
        <h1 className="font-editorial text-2xl text-ink-primary">
          Crash Course Test Unlock ({classLevel})
        </h1>
        <p className="text-sm text-ink-secondary">
          All 45-day Crash Course classes are unlocked for your signed-in session so you can open and test any lesson directly.
        </p>
        <div className="pt-2">
          <TestUnlockClient userId={user.id} initialUnlocked={initialUnlocked} />
        </div>
      </div>

      <div className="rounded-2xl border border-border-subtle bg-surface p-6">
        <h2 className="mb-4 text-base font-semibold text-ink-primary">
          Crash Course Classes ({modules.length})
        </h2>
        {modules.length === 0 ? (
          <p className="text-sm text-ink-muted">No published Crash Course modules found for {classLevel}.</p>
        ) : (
          <ul className="divide-y divide-border-subtle">
            {modules.map((m: any) => (
              <li key={m.id} className="flex items-center justify-between gap-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-ink-primary">{m.title}</p>
                  <p className="truncate text-xs text-ink-muted">
                    {currTitleById.get(m.curriculum_id) || 'Crash Course'}
                  </p>
                </div>
                <Link
                  href={`/dashboard/${user.id}/class/${m.id}`}
                  className="shrink-0 rounded-lg border border-border-subtle bg-canvas-soft px-3 py-1.5 text-xs font-medium text-ink-primary hover:bg-surface"
                >
                  Open class
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </main>
  )
}

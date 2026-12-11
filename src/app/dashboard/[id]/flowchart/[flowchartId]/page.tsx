import { redirect } from 'next/navigation'
import { createClient } from '@/utils/supabase/server'
import { FlowchartFullScreenClient } from './FlowchartFullScreenClient'

export const dynamic = 'force-dynamic'

export default async function FlowchartArtifactPage({
  params,
}: {
  params: Promise<{ id: string; flowchartId: string }>
}) {
  const [{ id, flowchartId: rawId }, supabase] = await Promise.all([params, createClient()])
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user || user.id !== id) {
    redirect('/login')
  }

  const flowchartId = decodeURIComponent(rawId)
  const { data: row } = await supabase
    .from('user_tool_artifacts')
    .select('*')
    .eq('id', flowchartId)
    .eq('user_id', user.id)
    .maybeSingle()

  // Resolve a valid syllabus_modules.id so "Open in classroom" launches the live tutor cleanly
  let teachModuleId: string | null = null
  try {
    const chapterHint = String(row?.chapter_title || '').toLowerCase()
    const subjectHint = String(row?.subject || '').toLowerCase()
    const { data: currs } = await supabase
      .from('curriculums')
      .select('id, title, category, course_mode')
      .or(`user_id.eq.${user.id},is_published.eq.true`)
      .order('order_index', { ascending: true })
      .limit(60)

    const cleanHint = chapterHint.replace(/^ch(?:apter)?\.?\s*\d+[:.\-\s]*/i, '').slice(0, 20)
    const matchedCurr =
      (currs || []).find(
        (c: any) =>
          cleanHint &&
          String(c.title || '').toLowerCase().includes(cleanHint)
      ) ||
      (currs || []).find((c: any) => subjectHint && String(c.category || '').toLowerCase().includes(subjectHint.slice(0, 4))) ||
      (currs || [])[0]

    if (matchedCurr?.id) {
      const { data: mod } = await supabase
        .from('syllabus_modules')
        .select('id')
        .eq('curriculum_id', matchedCurr.id)
        .order('order_index', { ascending: true })
        .limit(1)
        .maybeSingle()
      if (mod?.id) teachModuleId = mod.id
    }
  } catch {}

  const initialArtifact = row
    ? {
        id: String(row.id),
        toolSlug: 'chapter-flowcharts' as const,
        title: String(row.title || 'Chapter flowchart'),
        chapterTitle: row.chapter_title ?? undefined,
        subject: row.subject ?? undefined,
        createdAt: row.created_at || new Date().toISOString(),
        payload: row.payload ?? {},
      }
    : null

  return (
    <FlowchartFullScreenClient
      userId={user.id}
      flowchartId={flowchartId}
      initialArtifact={initialArtifact}
      teachModuleId={teachModuleId}
    />
  )
}

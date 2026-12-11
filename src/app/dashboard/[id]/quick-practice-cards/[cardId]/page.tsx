import { redirect } from 'next/navigation'
import { createClient } from '@/utils/supabase/server'
import { QuickQuestionCardsClient } from './QuickQuestionCardsClient'

export const dynamic = 'force-dynamic'

export default async function QuickQuestionCardsPage({
  params,
}: {
  params: Promise<{ id: string; cardId: string }>
}) {
  const [{ id, cardId: rawId }, supabase] = await Promise.all([params, createClient()])
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user || user.id !== id) {
    redirect('/login')
  }

  const cardId = decodeURIComponent(rawId)
  const { data: row } = await supabase
    .from('user_tool_artifacts')
    .select('*')
    .eq('id', cardId)
    .eq('user_id', user.id)
    .maybeSingle()

  const initialArtifact = row
    ? {
        id: String(row.id),
        toolSlug: 'quick-practice-cards' as const,
        title: String(row.title || 'Quick practice cards'),
        chapterTitle: row.chapter_title ?? undefined,
        subject: row.subject ?? undefined,
        createdAt: row.created_at || new Date().toISOString(),
        payload: row.payload ?? {},
      }
    : null

  return (
    <QuickQuestionCardsClient
      userId={user.id}
      cardId={cardId}
      initialArtifact={initialArtifact}
    />
  )
}

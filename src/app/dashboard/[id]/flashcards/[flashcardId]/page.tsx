import { redirect } from 'next/navigation'
import { createClient } from '@/utils/supabase/server'
import { FlashcardDeckClient } from './FlashcardDeckClient'

export const dynamic = 'force-dynamic'

export default async function FlashcardDeckPage({
  params,
}: {
  params: Promise<{ id: string; flashcardId: string }>
}) {
  const [{ id, flashcardId: rawId }, supabase] = await Promise.all([params, createClient()])
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user || user.id !== id) {
    redirect('/login')
  }

  const flashcardId = decodeURIComponent(rawId)
  const { data: row } = await supabase
    .from('user_tool_artifacts')
    .select('*')
    .eq('id', flashcardId)
    .eq('user_id', user.id)
    .maybeSingle()

  const initialArtifact = row
    ? {
        id: String(row.id),
        toolSlug: 'flashcards' as const,
        title: String(row.title || 'Flash cards'),
        chapterTitle: row.chapter_title ?? undefined,
        subject: row.subject ?? undefined,
        createdAt: row.created_at || new Date().toISOString(),
        payload: row.payload ?? {},
      }
    : null

  return (
    <FlashcardDeckClient
      userId={user.id}
      flashcardId={flashcardId}
      initialArtifact={initialArtifact}
    />
  )
}

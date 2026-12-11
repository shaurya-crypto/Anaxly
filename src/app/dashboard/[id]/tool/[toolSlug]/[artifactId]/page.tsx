import { redirect } from 'next/navigation'
import { DashboardToolRoute } from '@/components/dashboard/tools/DashboardToolRoute'
import { getArtifactOpenHref, resolveCanonicalToolSlug } from '@/lib/tools/toolsCatalog'

export const dynamic = 'force-dynamic'

export default async function ToolArtifactPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; toolSlug: string; artifactId: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { id, toolSlug, artifactId } = await params
  const canonical = resolveCanonicalToolSlug(toolSlug)
  if (
    canonical &&
    (canonical === 'chapter-flowcharts' ||
      canonical === 'practice-paper' ||
      canonical === 'flashcards' ||
      canonical === 'quick-practice-cards')
  ) {
    redirect(getArtifactOpenHref(id, canonical, artifactId))
  }
  return <DashboardToolRoute params={params} searchParams={searchParams} />
}

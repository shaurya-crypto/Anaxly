import { DashboardToolRoute } from '@/components/dashboard/tools/DashboardToolRoute'

export const dynamic = 'force-dynamic'

export default function ToolsArtifactAliasPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; toolSlug: string; artifactId: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  return <DashboardToolRoute params={params} searchParams={searchParams} />
}

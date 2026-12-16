import { metaFor } from '@/site/meta'
import { JsonLd } from '@/site/JsonLd'
import { CrashCourseWithAuth } from '@/site/components/CrashCourseWithAuth'

export const dynamic = 'force-dynamic'

export const metadata = metaFor('/crash-course')

export default function Page() {
  return (
    <>
      <JsonLd path="/crash-course" />
      <CrashCourseWithAuth />
    </>
  )
}

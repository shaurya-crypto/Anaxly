import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'
import { resolveCanonicalToolSlug, type PersistedToolArtifact } from '@/lib/tools/toolsCatalog'
import { enforceApiRateLimit } from '@/lib/rateLimit'
import {
  invalidateUserToolArtifactsCache,
  toolArtifactsCacheStore,
} from '@/lib/cache/dataCache'

export const dynamic = 'force-dynamic'

function mapRowToArtifact(row: any): PersistedToolArtifact {
  return {
    id: String(row.id),
    toolSlug: resolveCanonicalToolSlug(row.tool_slug) || row.tool_slug,
    title: String(row.title || 'Saved item'),
    chapterTitle: row.chapter_title ?? undefined,
    subject: row.subject ?? undefined,
    createdAt: row.created_at || new Date().toISOString(),
    payload: row.payload ?? {},
  }
}

export async function GET(req: NextRequest) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const limitedGet = await enforceApiRateLimit({
    req,
    routeKey: 'tools_artifacts_get',
    userId: user.id,
    ipLimit: 90,
    userLimit: 60,
    windowSeconds: 60,
  })
  if (limitedGet) return limitedGet

  const id = req.nextUrl.searchParams.get('id')?.trim()
  const rawSlug = req.nextUrl.searchParams.get('toolSlug')?.trim()
  const rawSlugs = req.nextUrl.searchParams.get('toolSlugs')?.trim()
  const includeSolved = req.nextUrl.searchParams.get('includeSolved') === '1'
  const limitParam = Number(req.nextUrl.searchParams.get('limit') || '30')
  const limit = Number.isFinite(limitParam) ? Math.min(100, Math.max(1, Math.round(limitParam))) : 30

  if (id) {
    try {
      const payload = await toolArtifactsCacheStore.getOrSet(
        `artifacts_${user.id}_id_${id}`,
        async () => {
          const { data, error } = await supabase
            .from('user_tool_artifacts')
            .select('*')
            .eq('id', id)
            .eq('user_id', user.id)
            .maybeSingle()

          if (error) {
            throw new Error(error.message)
          }
          if (!data) {
            return null
          }
          return { artifact: mapRowToArtifact(data), meta: data }
        }
      )

      if (!payload) {
        return NextResponse.json({ error: 'Not found' }, { status: 404 })
      }
      return NextResponse.json(payload, { headers: { 'Cache-Control': 'no-store' } })
    } catch (err: any) {
      return NextResponse.json({ error: err?.message || 'Unable to load artifact' }, { status: 500 })
    }
  }

  try {
    const cacheKey = `artifacts_${user.id}_list_${rawSlug || ''}_${rawSlugs || ''}_${includeSolved ? '1' : '0'}_${limit}`
    const artifacts = await toolArtifactsCacheStore.getOrSet(cacheKey, async () => {
      let query = supabase
        .from('user_tool_artifacts')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(limit)

      if (rawSlugs) {
        const slugs = rawSlugs
          .split(',')
          .map((s) => resolveCanonicalToolSlug(s) || s.trim())
          .filter(Boolean)
        if (slugs.length > 0) {
          query = query.in('tool_slug', slugs)
        }
      } else if (rawSlug) {
        const canonical = resolveCanonicalToolSlug(rawSlug) || rawSlug
        query = query.eq('tool_slug', canonical)
      }

      const { data, error } = await query
      if (error) {
        throw new Error(error.message)
      }

      let mapped = (data || []).map(mapRowToArtifact)

      if (includeSolved && mapped.length > 0) {
        const [examRes, cardFocusRes] = await Promise.all([
          supabase
            .from('mock_exam_attempts')
            .select('exam_key, score_percent, earned_marks, submitted_at, status')
            .eq('user_id', user.id)
            .eq('status', 'submitted'),
          supabase
            .from('focus_point_events')
            .select('metadata, created_at')
            .eq('user_id', user.id)
            .eq('reason_code', 'quick_practice_cards_completed'),
        ])

        const solvedByKey = new Map<
          string,
          { scorePercent: number | null; earnedMarks: number | null; solvedAt: string | null }
        >()

        for (const row of examRes.data || []) {
          const k = String(row.exam_key || '').trim()
          if (!k) continue
          solvedByKey.set(k, {
            scorePercent: typeof row.score_percent === 'number' ? row.score_percent : null,
            earnedMarks: typeof row.earned_marks === 'number' ? Number(row.earned_marks) : null,
            solvedAt: row.submitted_at || null,
          })
        }

        for (const ev of cardFocusRes.data || []) {
          const meta = (ev.metadata && typeof ev.metadata === 'object' ? ev.metadata : {}) as Record<string, any>
          const cardId = String(meta.cardId || '').trim()
          if (!cardId) continue
          const existing = solvedByKey.get(cardId)
          const acc = typeof meta.accuracy === 'number' ? meta.accuracy : null
          if (!existing || (acc !== null && (existing.scorePercent === null || acc > existing.scorePercent))) {
            solvedByKey.set(cardId, {
              scorePercent: acc,
              earnedMarks: typeof meta.gotItCount === 'number' ? meta.gotItCount : null,
              solvedAt: ev.created_at || null,
            })
          }
        }

        mapped = mapped.map((art) => {
          const hit = solvedByKey.get(art.id)
          return hit
            ? {
                ...art,
                solved: true,
                scorePercent: hit.scorePercent,
                earnedMarks: hit.earnedMarks,
                solvedAt: hit.solvedAt,
              }
            : {
                ...art,
                solved: false,
                scorePercent: null,
                earnedMarks: null,
                solvedAt: null,
              }
        })
      }

      return mapped
    })

    return NextResponse.json({ artifacts }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Unable to load artifacts' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const limitedPost = await enforceApiRateLimit({
    req,
    routeKey: 'tools_artifacts_post',
    userId: user.id,
    ipLimit: 40,
    userLimit: 25,
    windowSeconds: 60,
  })
  if (limitedPost) return limitedPost

  const body = await req.json().catch(() => null)
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const canonicalSlug = resolveCanonicalToolSlug(body.toolSlug)
  if (!canonicalSlug) {
    return NextResponse.json({ error: 'Invalid toolSlug' }, { status: 400 })
  }

  const id = String(body.id || '').trim()
  const title = String(body.title || '').trim()
  if (!id || !title) {
    return NextResponse.json({ error: 'id and title are required' }, { status: 400 })
  }

  const record = {
    id,
    user_id: user.id,
    tool_slug: canonicalSlug,
    title,
    subject: body.subject ? String(body.subject) : null,
    chapter_title: body.chapterTitle ? String(body.chapterTitle) : null,
    class_level: body.classLevel ? String(body.classLevel) : null,
    complexity: body.complexity ? String(body.complexity) : null,
    detailing: body.detailing ? String(body.detailing) : null,
    difficulty: body.difficulty ? String(body.difficulty) : null,
    card_count: typeof body.cardCount === 'number' ? body.cardCount : null,
    payload: body.payload ?? {},
    updated_at: new Date().toISOString(),
  }

  const { data, error } = await supabase
    .from('user_tool_artifacts')
    .upsert(record, { onConflict: 'id' })
    .select('*')
    .single()

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  invalidateUserToolArtifactsCache(user.id)
  return NextResponse.json({ artifact: mapRowToArtifact(data) })
}

export async function DELETE(req: NextRequest) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const limitedDelete = await enforceApiRateLimit({
    req,
    routeKey: 'tools_artifacts_delete',
    userId: user.id,
    ipLimit: 40,
    userLimit: 25,
    windowSeconds: 60,
  })
  if (limitedDelete) return limitedDelete

  const id = req.nextUrl.searchParams.get('id')?.trim()
  if (!id) {
    return NextResponse.json({ error: 'id is required' }, { status: 400 })
  }

  const { error } = await supabase
    .from('user_tool_artifacts')
    .delete()
    .eq('id', id)
    .eq('user_id', user.id)

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  invalidateUserToolArtifactsCache(user.id)
  return NextResponse.json({ deleted: true, id })
}

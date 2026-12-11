import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'
import { resolveCanonicalToolSlug, type PersistedToolArtifact } from '@/lib/tools/toolsCatalog'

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

  const id = req.nextUrl.searchParams.get('id')?.trim()
  const rawSlug = req.nextUrl.searchParams.get('toolSlug')?.trim()
  const limitParam = Number(req.nextUrl.searchParams.get('limit') || '30')
  const limit = Number.isFinite(limitParam) ? Math.min(100, Math.max(1, Math.round(limitParam))) : 30

  if (id) {
    const { data, error } = await supabase
      .from('user_tool_artifacts')
      .select('*')
      .eq('id', id)
      .eq('user_id', user.id)
      .maybeSingle()

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }
    if (!data) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 })
    }
    return NextResponse.json(
      { artifact: mapRowToArtifact(data), meta: data },
      { headers: { 'Cache-Control': 'no-store' } }
    )
  }

  let query = supabase
    .from('user_tool_artifacts')
    .select('*')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false })
    .limit(limit)

  if (rawSlug) {
    const canonical = resolveCanonicalToolSlug(rawSlug) || rawSlug
    query = query.eq('tool_slug', canonical)
  }

  const { data, error } = await query
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  const artifacts = (data || []).map(mapRowToArtifact)
  return NextResponse.json({ artifacts }, { headers: { 'Cache-Control': 'no-store' } })
}

export async function POST(req: NextRequest) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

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

  return NextResponse.json({ deleted: true, id })
}

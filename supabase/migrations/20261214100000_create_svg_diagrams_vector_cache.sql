-- Realistic SVG Diagram Vector Cache (pgvector 768-dim gemini-embedding-001)
-- Preserves vector extension in `extensions` schema and uses explicit search_path on RPCs.

CREATE TABLE IF NOT EXISTS public.svg_diagrams (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  module_id uuid REFERENCES public.syllabus_modules(id) ON DELETE SET NULL,
  module_name text NOT NULL DEFAULT '',
  class_level text NOT NULL DEFAULT '',
  subject text NOT NULL DEFAULT '',
  topic text NOT NULL DEFAULT '',
  concept_name text NOT NULL DEFAULT '',
  concept_index integer,
  diagram_title text NOT NULL,
  what_is_shown text NOT NULL,
  trigger_question text NOT NULL DEFAULT '',
  what_to_explain text NOT NULL DEFAULT '',
  numeric_tokens jsonb NOT NULL DEFAULT '[]'::jsonb,
  canonical_hash text NOT NULL UNIQUE,
  embedding extensions.vector(768) NOT NULL,
  svg_markup text NOT NULL,
  model_used text NOT NULL DEFAULT '',
  class_elapsed_seconds integer NOT NULL DEFAULT 0,
  hit_count integer NOT NULL DEFAULT 0,
  last_hit_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Indexes for HNSW cosine similarity and fast exact/metadata filtering
CREATE INDEX IF NOT EXISTS idx_svg_diagrams_embedding_hnsw
  ON public.svg_diagrams
  USING hnsw (embedding extensions.vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);

CREATE INDEX IF NOT EXISTS idx_svg_diagrams_class_subject
  ON public.svg_diagrams (class_level, subject);

CREATE INDEX IF NOT EXISTS idx_svg_diagrams_module_id
  ON public.svg_diagrams (module_id)
  WHERE module_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_svg_diagrams_concept_name
  ON public.svg_diagrams (concept_name);

-- RLS: authenticated users can read cached diagrams; service_role manages writes
ALTER TABLE public.svg_diagrams ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated users can view cached SVG diagrams" ON public.svg_diagrams;
CREATE POLICY "Authenticated users can view cached SVG diagrams"
  ON public.svg_diagrams
  FOR SELECT
  TO authenticated
  USING ((select auth.role()) = 'authenticated');

DROP POLICY IF EXISTS "Service role manages svg_diagrams" ON public.svg_diagrams;
CREATE POLICY "Service role manages svg_diagrams"
  ON public.svg_diagrams
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

REVOKE ALL ON TABLE public.svg_diagrams FROM anon;
GRANT SELECT ON TABLE public.svg_diagrams TO authenticated;
GRANT ALL ON TABLE public.svg_diagrams TO service_role;

-- Cosine similarity lookup RPC (SECURITY INVOKER, explicit search_path)
CREATE OR REPLACE FUNCTION public.match_svg_diagrams(
  query_embedding extensions.vector(768),
  filter_class_level text DEFAULT NULL,
  filter_subject text DEFAULT NULL,
  match_threshold double precision DEFAULT 0.88,
  match_count integer DEFAULT 5
)
RETURNS TABLE (
  id uuid,
  module_id uuid,
  module_name text,
  class_level text,
  subject text,
  topic text,
  concept_name text,
  concept_index integer,
  diagram_title text,
  what_is_shown text,
  trigger_question text,
  what_to_explain text,
  numeric_tokens jsonb,
  canonical_hash text,
  svg_markup text,
  model_used text,
  hit_count integer,
  similarity double precision
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, extensions
AS $$
  SELECT
    d.id,
    d.module_id,
    d.module_name,
    d.class_level,
    d.subject,
    d.topic,
    d.concept_name,
    d.concept_index,
    d.diagram_title,
    d.what_is_shown,
    d.trigger_question,
    d.what_to_explain,
    d.numeric_tokens,
    d.canonical_hash,
    d.svg_markup,
    d.model_used,
    d.hit_count,
    1.0 - (d.embedding <=> query_embedding) AS similarity
  FROM public.svg_diagrams d
  WHERE
    (NULLIF(trim(filter_class_level), '') IS NULL OR lower(d.class_level) = lower(trim(filter_class_level)))
    AND (NULLIF(trim(filter_subject), '') IS NULL OR lower(d.subject) = lower(trim(filter_subject)))
    AND (1.0 - (d.embedding <=> query_embedding)) >= match_threshold
  ORDER BY d.embedding <=> query_embedding ASC
  LIMIT GREATEST(1, LEAST(match_count, 20));
$$;

REVOKE ALL ON FUNCTION public.match_svg_diagrams(extensions.vector(768), text, text, double precision, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.match_svg_diagrams(extensions.vector(768), text, text, double precision, integer) TO authenticated, service_role;

-- Atomic hit count increment helper
CREATE OR REPLACE FUNCTION public.increment_svg_diagram_hit(diagram_id uuid)
RETURNS void
LANGUAGE sql
VOLATILE
SECURITY INVOKER
SET search_path = public
AS $$
  UPDATE public.svg_diagrams
  SET hit_count = hit_count + 1,
      last_hit_at = now()
  WHERE id = diagram_id;
$$;

REVOKE ALL ON FUNCTION public.increment_svg_diagram_hit(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.increment_svg_diagram_hit(uuid) TO service_role;

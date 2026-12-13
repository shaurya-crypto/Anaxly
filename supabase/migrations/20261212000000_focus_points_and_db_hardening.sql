-- Focus Points Ledger, Session Tutor Remarks, Daily Parent Digest Support,
-- and Supabase Advisor Security & Performance Hardening.
-- Reuses existing study_session_logs, user_progress, mock_exam_attempts,
-- parent_notifications, and waitlist_token_transactions (zero duplication).

-- 1. Extend existing tables cleanly
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS focus_points integer NOT NULL DEFAULT 100,
  ADD COLUMN IF NOT EXISTS weekly_focus_points integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS avg_tutor_rating numeric(3,1),
  ADD COLUMN IF NOT EXISTS tutor_ratings_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS daily_digest_enabled boolean NOT NULL DEFAULT true;

ALTER TABLE public.study_session_logs
  ADD COLUMN IF NOT EXISTS tutor_rating smallint,
  ADD COLUMN IF NOT EXISTS tutor_remark text,
  ADD COLUMN IF NOT EXISTS strengths text[] DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS improvements text[] DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS conduct_flags smallint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS active_seconds integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS tokens_used integer NOT NULL DEFAULT 0;

DO $$ BEGIN
  ALTER TABLE public.study_session_logs
    ADD CONSTRAINT study_session_logs_tutor_rating_check CHECK (tutor_rating IS NULL OR tutor_rating BETWEEN 1 AND 10);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE public.user_progress
  ADD COLUMN IF NOT EXISTS tutor_rating smallint;

DO $$ BEGIN
  ALTER TABLE public.user_progress
    ADD CONSTRAINT user_progress_tutor_rating_check CHECK (tutor_rating IS NULL OR tutor_rating BETWEEN 1 AND 10);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE public.mock_exam_attempts
  ADD COLUMN IF NOT EXISTS score_percent smallint,
  ADD COLUMN IF NOT EXISTS earned_marks numeric(5,2);

ALTER TABLE public.parent_notifications
  ADD COLUMN IF NOT EXISTS ist_date date,
  ADD COLUMN IF NOT EXISTS metadata jsonb DEFAULT '{}'::jsonb;

CREATE UNIQUE INDEX IF NOT EXISTS uq_parent_daily_digest_user_date
  ON public.parent_notifications (user_id, kind, ist_date)
  WHERE kind = 'daily_digest' AND status = 'sent' AND ist_date IS NOT NULL;

-- 2. Single immutable Focus Point ledger
CREATE TABLE IF NOT EXISTS public.focus_point_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  ist_date date NOT NULL,
  delta integer NOT NULL,
  category text NOT NULL CHECK (category IN ('study', 'tutor_remark', 'schedule', 'conduct', 'token_hygiene', 'practice', 'recovery', 'streak')),
  reason_code text NOT NULL,
  title text NOT NULL,
  module_id uuid,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  idempotency_key text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_focus_point_events_user_date
  ON public.focus_point_events (user_id, ist_date DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_profiles_leaderboard_cohort
  ON public.profiles (class_level, target_board, focus_points DESC, weekly_focus_points DESC);

ALTER TABLE public.focus_point_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users read own focus events" ON public.focus_point_events;
CREATE POLICY "Users read own focus events"
  ON public.focus_point_events FOR SELECT
  USING ((select auth.uid()) = user_id);

-- 3. Fix Auth RLS Initialization Plan warnings (`(select auth.uid())` evaluates once per query)
DROP POLICY IF EXISTS "Users read own tool artifacts" ON public.user_tool_artifacts;
CREATE POLICY "Users read own tool artifacts"
  ON public.user_tool_artifacts FOR SELECT
  USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users insert own tool artifacts" ON public.user_tool_artifacts;
CREATE POLICY "Users insert own tool artifacts"
  ON public.user_tool_artifacts FOR INSERT
  WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users update own tool artifacts" ON public.user_tool_artifacts;
CREATE POLICY "Users update own tool artifacts"
  ON public.user_tool_artifacts FOR UPDATE
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users delete own tool artifacts" ON public.user_tool_artifacts;
CREATE POLICY "Users delete own tool artifacts"
  ON public.user_tool_artifacts FOR DELETE
  USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users manage own seen questions" ON public.user_seen_bank_questions;
CREATE POLICY "Users manage own seen questions"
  ON public.user_seen_bank_questions FOR ALL
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "Students read own parent notifications" ON public.parent_notifications;
CREATE POLICY "Students read own parent notifications"
  ON public.parent_notifications FOR SELECT
  USING ((select auth.uid()) = user_id);

-- 4. Drop verified duplicate index on public.subscriptions (keep unique constraint index subscriptions_user_id_key)
DROP INDEX IF EXISTS public.idx_subscriptions_user_id;

-- 5. Add missing covering indexes on unindexed foreign keys
CREATE INDEX IF NOT EXISTS idx_user_seen_bank_questions_question_id
  ON public.user_seen_bank_questions (question_id);

CREATE INDEX IF NOT EXISTS idx_waitlist_code_redemptions_order_id
  ON public.waitlist_code_redemptions (order_id);

CREATE INDEX IF NOT EXISTS idx_waitlist_entitlements_source_order_id
  ON public.waitlist_entitlements (source_order_id);

CREATE INDEX IF NOT EXISTS idx_waitlist_token_grants_source_order_id
  ON public.waitlist_token_grants (source_order_id);

CREATE INDEX IF NOT EXISTS idx_waitlist_token_transactions_grant_id
  ON public.waitlist_token_transactions (grant_id);

-- 6. Lock mutable search_path on Postgres functions
ALTER FUNCTION public.apply_subscription_tier_entitlements(text, text) SET search_path = public;
ALTER FUNCTION public.handle_subscription_updated() SET search_path = public;
ALTER FUNCTION public.set_user_subscription(uuid, text, text, text, text, text) SET search_path = public;

-- 7. Revoke direct browser execution from internal/admin SECURITY DEFINER functions (service_role only)
REVOKE ALL ON FUNCTION public.set_user_subscription(uuid, text, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_user_subscription(uuid, text, text, text, text, text) TO service_role;

REVOKE ALL ON FUNCTION public.admin_update_student_quota(uuid, boolean, text, integer, integer, integer, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_student_quota(uuid, boolean, text, integer, integer, integer, integer, text) TO service_role;

REVOKE ALL ON FUNCTION public.admin_get_students(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_students(text) TO service_role;

REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.handle_subscription_updated() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.waitlist_on_insert() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.waitlist_on_update() FROM PUBLIC, anon, authenticated;

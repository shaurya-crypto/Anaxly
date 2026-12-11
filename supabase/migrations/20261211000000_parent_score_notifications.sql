-- Parent / guardian score notifications.
-- The student adds a parent's email in Settings → Parent updates. When a mastery
-- quiz score is recorded, the server emails the parent (every score, or only low
-- scores). Each send is logged so the student can see what was sent.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS parent_name text,
  ADD COLUMN IF NOT EXISTS parent_email text,
  ADD COLUMN IF NOT EXISTS parent_alert_mode text NOT NULL DEFAULT 'off',
  ADD COLUMN IF NOT EXISTS parent_low_score_threshold integer NOT NULL DEFAULT 60;

DO $$ BEGIN
  ALTER TABLE public.profiles
    ADD CONSTRAINT profiles_parent_alert_mode_check CHECK (parent_alert_mode IN ('off', 'every', 'low'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE public.profiles
    ADD CONSTRAINT profiles_parent_threshold_check CHECK (parent_low_score_threshold BETWEEN 1 AND 100);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.parent_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind text NOT NULL,               -- 'score' | 'test'
  module_id uuid,
  module_title text,
  score integer,
  sent_to text NOT NULL,
  status text NOT NULL,             -- 'sent' | 'failed' | 'skipped'
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_parent_notifications_user_created
  ON public.parent_notifications (user_id, created_at DESC);

ALTER TABLE public.parent_notifications ENABLE ROW LEVEL SECURITY;

-- Students can read their own log; only the server (service role) writes it.
DROP POLICY IF EXISTS "Students read own parent notifications" ON public.parent_notifications;
CREATE POLICY "Students read own parent notifications"
  ON public.parent_notifications FOR SELECT
  USING (auth.uid() = user_id);

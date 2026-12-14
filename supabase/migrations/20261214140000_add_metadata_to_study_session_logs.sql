-- Store per-session concept completion & study breakdown on study_session_logs (zero table duplication)
ALTER TABLE public.study_session_logs
  ADD COLUMN IF NOT EXISTS metadata jsonb NOT NULL DEFAULT '{}'::jsonb;

-- Exam Proctoring & Anti-Cheating Telemetry Columns for Parent Integrity Reporting
ALTER TABLE public.mock_exam_attempts
  ADD COLUMN IF NOT EXISTS proctoring_summary jsonb DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS tab_switches integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS focus_losses integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS fullscreen_exits integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS extension_detections integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS clipboard_attempts integer NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_mock_exam_attempts_user_submitted
  ON public.mock_exam_attempts (user_id, submitted_at DESC)
  WHERE status = 'submitted';

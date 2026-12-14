-- Add senior secondary stream selection (pcm, pcb, commerce_maths, commerce_no_maths) to profiles
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS stream text;

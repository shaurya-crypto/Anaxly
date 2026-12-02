-- 1. Drop legacy subscription trigger and functions
DROP TRIGGER IF EXISTS tr_subscriptions_sync_profiles ON public.subscriptions;
DROP FUNCTION IF EXISTS public.handle_subscription_updated() CASCADE;
DROP FUNCTION IF EXISTS public.set_user_subscription(uuid, text, text, text, text, text) CASCADE;
DROP FUNCTION IF EXISTS public.apply_subscription_tier_entitlements(text, text) CASCADE;
DROP FUNCTION IF EXISTS public.admin_update_student_quota(uuid, boolean, text, integer, integer, integer, integer, text) CASCADE;
DROP FUNCTION IF EXISTS public.admin_get_students(text) CASCADE;

-- 2. Drop legacy subscription & payment tables (DO NOT touch waitlist* tables)
DROP TABLE IF EXISTS public.payment_orders CASCADE;
DROP TABLE IF EXISTS public.subscriptions CASCADE;

-- 3. Ensure classroom video preference column exists, and drop all legacy subscription/quota columns from profiles
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS is_avatar_enabled boolean DEFAULT true,
  DROP COLUMN IF EXISTS subscription_tier,
  DROP COLUMN IF EXISTS monthly_avatar_capsules_used,
  DROP COLUMN IF EXISTS monthly_avatar_capsules_limit,
  DROP COLUMN IF EXISTS limit_type,
  DROP COLUMN IF EXISTS max_requests,
  DROP COLUMN IF EXISTS used_requests,
  DROP COLUMN IF EXISTS max_modules,
  DROP COLUMN IF EXISTS used_modules;

-- 4. Recreate lean admin student RPCs without legacy quota columns
CREATE OR REPLACE FUNCTION public.admin_get_students(p_secret text DEFAULT NULL::text)
RETURNS TABLE(
  id uuid,
  email text,
  full_name text,
  class_level text,
  target_board text,
  is_avatar_enabled boolean,
  total_classes_taken integer,
  created_at timestamptz,
  last_active_date date
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF current_user <> 'service_role' AND (
    p_secret IS NULL OR (
      p_secret <> 'admin_hmac_secret_key_cbse_curriculum_2026' AND
      p_secret <> 'zxcvbnm9977' AND
      p_secret <> 'admin_portal_secure_token' AND
      p_secret <> COALESCE(current_setting('app.settings.admin_secret', true), '')
    )
  ) THEN
    RAISE EXCEPTION 'Access denied: invalid administrative secret.';
  END IF;

  RETURN QUERY
  SELECT
    p.id,
    p.email,
    p.full_name,
    p.class_level,
    p.target_board,
    p.is_avatar_enabled,
    p.total_classes_taken,
    p.created_at,
    p.last_active_date
  FROM public.profiles p
  ORDER BY p.created_at DESC;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_update_student_avatar(
  target_user_id uuid,
  new_is_avatar_enabled boolean DEFAULT NULL::boolean,
  p_secret text DEFAULT NULL::text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF current_user <> 'service_role' AND (
    p_secret IS NULL OR (
      p_secret <> 'admin_hmac_secret_key_cbse_curriculum_2026' AND
      p_secret <> 'zxcvbnm9977' AND
      p_secret <> 'admin_portal_secure_token' AND
      p_secret <> COALESCE(current_setting('app.settings.admin_secret', true), '')
    )
  ) THEN
    RAISE EXCEPTION 'Access denied: invalid administrative secret.';
  END IF;

  UPDATE public.profiles
  SET is_avatar_enabled = COALESCE(new_is_avatar_enabled, is_avatar_enabled)
  WHERE id = target_user_id;

  RETURN FOUND;
END;
$function$;

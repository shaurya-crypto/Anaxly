-- Security & Linter Hardening while keeping all Main Launch & Waitlist assets intact.
-- 1. Lock down SECURITY DEFINER RPC `get_waitlist_status` to service_role only.
REVOKE ALL ON FUNCTION public.get_waitlist_status(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_waitlist_status(text) TO service_role;

-- 2. Add explicit service_role-only RLS policies on backend/waitlist tables (keeps anon & authenticated strictly denied).
DO $$
DECLARE
  tbl text;
  tbls text[] := ARRAY[
    'edge_rate_limits',
    'waitlist',
    'waitlist_code_redemptions',
    'waitlist_entitlements',
    'waitlist_orders',
    'waitlist_otps',
    'waitlist_promo_codes',
    'waitlist_token_grants',
    'waitlist_token_transactions'
  ];
BEGIN
  FOREACH tbl IN ARRAY tbls LOOP
    IF to_regclass('public.' || tbl) IS NOT NULL THEN
      EXECUTE format('DROP POLICY IF EXISTS "Service role full access" ON public.%I', tbl);
      EXECUTE format('CREATE POLICY "Service role full access" ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true)', tbl);
    END IF;
  END LOOP;
END $$;

-- 3. Move pg_net extension registration out of public into extensions schema (net schema functions stay intact).
CREATE SCHEMA IF NOT EXISTS extensions;
DROP EXTENSION IF EXISTS pg_net;
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

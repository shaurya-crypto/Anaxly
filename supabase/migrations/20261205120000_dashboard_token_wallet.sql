-- Dashboard Atomic Token Wallet, Crash Course 20 Free Tokens & Razorpay Token Pack Fulfillment

alter table public.profiles
  add column if not exists token_balance integer not null default 0;

alter table public.waitlist_orders
  add column if not exists user_id uuid references auth.users(id) on delete set null;

alter table public.waitlist_token_grants
  add column if not exists user_id uuid references auth.users(id) on delete set null;

alter table public.waitlist_token_transactions
  add column if not exists user_id uuid references auth.users(id) on delete set null;

create index if not exists waitlist_orders_user_id_idx
  on public.waitlist_orders(user_id) where user_id is not null;
create index if not exists waitlist_token_grants_user_id_idx
  on public.waitlist_token_grants(user_id) where user_id is not null;
create index if not exists waitlist_token_transactions_user_id_idx
  on public.waitlist_token_transactions(user_id) where user_id is not null;

do $$
begin
  alter table public.waitlist_orders drop constraint if exists waitlist_orders_product_shape_check;
  alter table public.waitlist_orders
    add constraint waitlist_orders_product_shape_check check (
      (product_type = 'subscription' and plan in ('scholar', 'topper', 'mastery') and billing_cycle in ('monthly', 'annual') and token_pack_id is null)
      or
      (product_type = 'crash_course' and plan in ('crash9', 'crash10', 'crash11', 'crash12') and billing_cycle in ('monthly', 'annual') and token_pack_id is null)
      or
      (product_type = 'token_pack' and plan is null and billing_cycle is null and token_pack_id in (
        'quick_doubt', 'chapter_finisher', 'exam_sprint', 'board_topper_vault',
        'starter_25', 'booster_60', 'sprint_150', 'vault_350'
      ))
    );

  alter table public.waitlist_token_grants drop constraint if exists waitlist_token_grants_source_type_check;
  alter table public.waitlist_token_grants
    add constraint waitlist_token_grants_source_type_check check (
      source_type in ('free_trial', 'subscription', 'token_pack', 'crash_course', 'admin_grant')
    );
end $$;

create or replace function public.recompute_profile_token_balance(
  p_email text,
  p_user_id uuid default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_balance integer := 0;
begin
  select coalesce(sum(tokens_remaining), 0)::integer
  into v_balance
  from public.waitlist_token_grants
  where (
      (v_email <> '' and email = v_email)
      or (p_user_id is not null and user_id = p_user_id)
    )
    and status = 'available'
    and available_at <= now()
    and (expires_at is null or expires_at > now());

  if p_user_id is not null then
    update public.profiles
    set token_balance = v_balance,
        updated_at = timezone('utc'::text, now())
    where id = p_user_id;
  elsif v_email <> '' then
    update public.profiles
    set token_balance = v_balance,
        updated_at = timezone('utc'::text, now())
    where lower(email) = v_email;
  end if;

  return v_balance;
end;
$$;

create or replace function public.ensure_crash_course_free_tokens(
  p_user_id uuid,
  p_email text,
  p_grant_crash_bonus boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_source_key text;
  v_grant_id uuid;
  v_granted boolean := false;
  v_balance integer := 0;
begin
  if v_email = '' then
    return jsonb_build_object('ok', false, 'error', 'email_required', 'balance', 0, 'granted_crash_bonus', false);
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_email, 17));

  if p_user_id is not null then
    update public.waitlist_token_grants
    set user_id = p_user_id
    where email = v_email and user_id is null;

    update public.waitlist_token_transactions
    set user_id = p_user_id
    where email = v_email and user_id is null;

    update public.waitlist_orders
    set user_id = p_user_id
    where email = v_email and user_id is null;
  end if;

  if p_grant_crash_bonus then
    v_source_key := 'crash_course_20:' || v_email;
    insert into public.waitlist_token_grants(
      email, user_id, source_type, source_key, tokens_total, tokens_remaining, status
    )
    values (
      v_email, p_user_id, 'crash_course', v_source_key, 20, 20, 'available'
    )
    on conflict (source_key) do nothing
    returning id into v_grant_id;

    if v_grant_id is not null then
      v_granted := true;
      insert into public.waitlist_token_transactions(
        email, user_id, grant_id, transaction_type, token_delta, idempotency_key, metadata
      )
      values (
        v_email,
        p_user_id,
        v_grant_id,
        'grant',
        20,
        v_source_key || ':grant',
        '{"reason":"crash_course_included_20_tokens"}'::jsonb
      )
      on conflict (idempotency_key) do nothing;
    end if;
  end if;

  v_balance := public.recompute_profile_token_balance(v_email, p_user_id);

  return jsonb_build_object(
    'ok', true,
    'balance', v_balance,
    'granted_crash_bonus', v_granted
  );
end;
$$;

create or replace function public.spend_user_tokens(
  p_user_id uuid,
  p_email text,
  p_amount integer,
  p_idempotency_key text,
  p_metadata jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_idem text := trim(coalesce(p_idempotency_key, ''));
  v_total_available integer := 0;
  v_remaining_to_spend integer;
  v_deduct integer;
  v_idx integer := 0;
  v_grant record;
  v_balance integer := 0;
begin
  if v_email = '' or p_amount is null or p_amount <= 0 or v_idem = '' then
    return jsonb_build_object('ok', false, 'error', 'invalid_spend_parameters');
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_email, 17));

  if exists(
    select 1 from public.waitlist_token_transactions
    where idempotency_key = v_idem or idempotency_key like v_idem || ':%'
  ) then
    v_balance := public.recompute_profile_token_balance(v_email, p_user_id);
    return jsonb_build_object(
      'ok', true,
      'already_processed', true,
      'charged', 0,
      'balance', v_balance
    );
  end if;

  select coalesce(sum(tokens_remaining), 0)::integer
  into v_total_available
  from public.waitlist_token_grants
  where (
      email = v_email
      or (p_user_id is not null and user_id = p_user_id)
    )
    and status = 'available'
    and available_at <= now()
    and (expires_at is null or expires_at > now())
    and tokens_remaining > 0;

  if v_total_available < p_amount then
    v_balance := public.recompute_profile_token_balance(v_email, p_user_id);
    return jsonb_build_object(
      'ok', false,
      'error', 'insufficient_tokens',
      'balance', v_balance,
      'required', p_amount
    );
  end if;

  v_remaining_to_spend := p_amount;

  for v_grant in
    select id, email, user_id, tokens_remaining
    from public.waitlist_token_grants
    where (
        email = v_email
        or (p_user_id is not null and user_id = p_user_id)
      )
      and status = 'available'
      and available_at <= now()
      and (expires_at is null or expires_at > now())
      and tokens_remaining > 0
    order by expires_at asc nulls last, available_at asc, created_at asc
    for update
  loop
    exit when v_remaining_to_spend <= 0;

    v_idx := v_idx + 1;
    v_deduct := least(v_grant.tokens_remaining, v_remaining_to_spend);

    update public.waitlist_token_grants
    set tokens_remaining = tokens_remaining - v_deduct,
        user_id = coalesce(user_id, p_user_id)
    where id = v_grant.id;

    insert into public.waitlist_token_transactions(
      email, user_id, grant_id, transaction_type, token_delta, idempotency_key, metadata
    )
    values (
      v_email,
      coalesce(p_user_id, v_grant.user_id),
      v_grant.id,
      'spend',
      -v_deduct,
      case when v_idx = 1 and v_deduct = v_remaining_to_spend then v_idem else v_idem || ':' || v_idx end,
      coalesce(p_metadata, '{}'::jsonb)
    );

    v_remaining_to_spend := v_remaining_to_spend - v_deduct;
  end loop;

  v_balance := public.recompute_profile_token_balance(v_email, p_user_id);

  return jsonb_build_object(
    'ok', true,
    'already_processed', false,
    'charged', p_amount,
    'balance', v_balance
  );
end;
$$;

create or replace function public.complete_dashboard_token_order(
  p_order_id text,
  p_payment_id text,
  p_signature text,
  p_user_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.waitlist_orders%rowtype;
  v_tokens integer;
  v_grant_id uuid;
  v_balance integer;
  v_effective_user uuid;
begin
  select * into v_order
  from public.waitlist_orders
  where order_id = p_order_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'order_not_found');
  end if;

  if v_order.product_type <> 'token_pack' then
    return jsonb_build_object('ok', false, 'error', 'invalid_product_type');
  end if;

  v_tokens := case v_order.token_pack_id
    when 'starter_25' then 25
    when 'booster_60' then 60
    when 'sprint_150' then 150
    when 'vault_350' then 350
    when 'quick_doubt' then 100
    when 'chapter_finisher' then 250
    when 'exam_sprint' then 600
    when 'board_topper_vault' then 1500
    else null
  end;

  if v_tokens is null then
    return jsonb_build_object('ok', false, 'error', 'unknown_token_pack');
  end if;

  v_effective_user := coalesce(p_user_id, v_order.user_id);

  if v_order.status = 'paid' then
    v_balance := public.recompute_profile_token_balance(v_order.email, v_effective_user);
    return jsonb_build_object(
      'ok', true,
      'already_paid', true,
      'tokens_granted', v_tokens,
      'balance', v_balance,
      'pack_id', v_order.token_pack_id,
      'order_id', v_order.order_id,
      'payment_id', coalesce(v_order.razorpay_payment_id, p_payment_id)
    );
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_order.email, 17));

  insert into public.waitlist_token_grants(
    email, user_id, source_type, source_key, source_order_id, token_pack_id,
    tokens_total, tokens_remaining, status
  )
  values (
    v_order.email,
    v_effective_user,
    'token_pack',
    'order:' || v_order.order_id,
    v_order.order_id,
    v_order.token_pack_id,
    v_tokens,
    v_tokens,
    'available'
  )
  on conflict (source_key) do nothing
  returning id into v_grant_id;

  if v_grant_id is not null then
    insert into public.waitlist_token_transactions(
      email, user_id, grant_id, transaction_type, token_delta, idempotency_key, metadata
    )
    values (
      v_order.email,
      v_effective_user,
      v_grant_id,
      'grant',
      v_tokens,
      'order:' || v_order.order_id || ':grant',
      jsonb_build_object('pack_id', v_order.token_pack_id, 'order_id', v_order.order_id, 'payment_id', p_payment_id)
    )
    on conflict (idempotency_key) do nothing;
  end if;

  update public.waitlist_orders
  set status = 'paid',
      user_id = coalesce(user_id, v_effective_user),
      razorpay_payment_id = p_payment_id,
      razorpay_signature = coalesce(p_signature, razorpay_signature),
      paid_at = now(),
      updated_at = now()
  where id = v_order.id;

  v_balance := public.recompute_profile_token_balance(v_order.email, v_effective_user);

  return jsonb_build_object(
    'ok', true,
    'already_paid', false,
    'tokens_granted', v_tokens,
    'balance', v_balance,
    'pack_id', v_order.token_pack_id,
    'order_id', v_order.order_id,
    'payment_id', p_payment_id
  );
end;
$$;

create or replace function public.complete_waitlist_payment(
  p_order_id text,
  p_payment_id text,
  p_signature text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.waitlist_orders%rowtype;
  v_waitlist public.waitlist%rowtype;
  v_ref_exists boolean := false;
  v_promo_updated text;
  v_sub_start timestamptz;
  v_sub_end timestamptz;
  v_count integer;
  v_idx integer;
  v_grant_start timestamptz;
  v_grant_end timestamptz;
  v_grant_id uuid;
  v_tokens integer;
  v_pack_name text;
begin
  select * into v_order from public.waitlist_orders where order_id = p_order_id for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'order_not_found'); end if;

  if v_order.status = 'paid' then
    select * into v_waitlist from public.waitlist where email = v_order.email;
    if v_order.product_type = 'token_pack' then
      v_tokens := case v_order.token_pack_id
        when 'starter_25' then 25 when 'booster_60' then 60 when 'sprint_150' then 150 when 'vault_350' then 350
        when 'quick_doubt' then 100 when 'chapter_finisher' then 250 when 'exam_sprint' then 600 else 1500 end;
      return jsonb_build_object('ok', true, 'already_paid', true, 'product_type', 'token_pack', 'email', v_order.email,
        'token_pack_id', v_order.token_pack_id, 'tokens_granted', v_tokens,
        'payment_id', coalesce(v_order.razorpay_payment_id, p_payment_id), 'order_id', v_order.order_id);
    end if;
    return jsonb_build_object('ok', true, 'already_paid', true, 'product_type', v_order.product_type, 'email', v_order.email,
      'plan', v_order.plan, 'billing_cycle', v_order.billing_cycle, 'amount_paid_paise', v_order.final_amount_paise,
      'discount_paise', v_order.discount_paise, 'applied_code', v_order.applied_code,
      'applied_code_type', v_order.applied_code_type,
      'payment_id', coalesce(v_order.razorpay_payment_id, p_payment_id), 'order_id', v_order.order_id,
      'referral_code', v_waitlist.referral_code, 'subscription_starts_at', v_waitlist.subscription_starts_at,
      'subscription_ends_at', v_waitlist.subscription_ends_at,
      'subscription_email_sent_at', v_waitlist.subscription_email_sent_at);
  end if;

  if v_order.product_type = 'token_pack' then
    v_tokens := case v_order.token_pack_id
      when 'starter_25' then 25 when 'booster_60' then 60 when 'sprint_150' then 150 when 'vault_350' then 350
      when 'quick_doubt' then 100 when 'chapter_finisher' then 250 when 'exam_sprint' then 600 else 1500 end;
    v_pack_name := case v_order.token_pack_id
      when 'starter_25' then 'Starter Refill' when 'booster_60' then 'Chapter Booster'
      when 'sprint_150' then 'Exam Sprint Pack' when 'vault_350' then 'Board Topper Vault'
      when 'quick_doubt' then 'Quick Doubt Pack' when 'chapter_finisher' then 'Chapter Finisher Pack'
      when 'exam_sprint' then 'Exam Sprint Pack' else 'Board Topper Vault' end;
    insert into public.waitlist_token_grants(email, user_id, source_type, source_key, source_order_id, token_pack_id,
      tokens_total, tokens_remaining, status)
    values (v_order.email, v_order.user_id, 'token_pack', 'order:' || v_order.order_id, v_order.order_id, v_order.token_pack_id,
      v_tokens, v_tokens, 'available')
    on conflict (source_key) do nothing
    returning id into v_grant_id;
    if v_grant_id is not null then
      insert into public.waitlist_token_transactions(email, user_id, grant_id, transaction_type, token_delta, idempotency_key, metadata)
      values (v_order.email, v_order.user_id, v_grant_id, 'grant', v_tokens, 'order:' || v_order.order_id || ':grant', jsonb_build_object('pack_id', v_order.token_pack_id))
      on conflict (idempotency_key) do nothing;
    end if;
    update public.waitlist_orders set status = 'paid', razorpay_payment_id = p_payment_id,
      razorpay_signature = coalesce(p_signature, razorpay_signature), paid_at = now(), updated_at = now()
      where id = v_order.id;
    perform public.recompute_profile_token_balance(v_order.email, v_order.user_id);
    return jsonb_build_object('ok', true, 'already_paid', false, 'product_type', 'token_pack', 'email', v_order.email,
      'token_pack_id', v_order.token_pack_id, 'pack_name', v_pack_name, 'tokens_granted', v_tokens,
      'payment_id', p_payment_id, 'order_id', v_order.order_id, 'amount_paid_paise', v_order.final_amount_paise);
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_order.email, 0));
  select * into v_waitlist from public.waitlist where email = v_order.email for update;
  if v_order.product_type = 'subscription' and found and v_waitlist.subscription_ends_at > now()
    and (v_waitlist.plan <> v_order.plan or v_waitlist.billing_cycle <> v_order.billing_cycle) then
    return jsonb_build_object('ok', false, 'error', 'active_plan_change_unavailable');
  end if;

  if v_order.applied_code is not null then
    insert into public.waitlist_code_redemptions(email, code, code_type, order_id, discount_paise)
    values (v_order.email, v_order.applied_code, v_order.applied_code_type, v_order.order_id, v_order.discount_paise)
    on conflict (email) do nothing;
    if v_order.applied_code_type = 'promo' then
      update public.waitlist_promo_codes set uses_count = uses_count + 1
      where code = v_order.applied_code and active = true and (expires_at is null or expires_at > now())
        and (max_uses is null or uses_count < max_uses) and (not is_single_use or uses_count = 0)
      returning code into v_promo_updated;
      if v_promo_updated is null and v_order.final_amount_paise = 0 then
        raise exception 'promo_exhausted' using errcode = 'P0001';
      elsif v_promo_updated is null then
        update public.waitlist_orders set metadata = metadata || '{"promo_race_exhausted":true}'::jsonb where id = v_order.id;
      end if;
    elsif v_order.applied_code_type = 'referral' then
      select exists(select 1 from public.waitlist where referral_code = v_order.applied_code) into v_ref_exists;
    end if;
  end if;

  v_sub_start := greatest(now(), coalesce(v_waitlist.subscription_ends_at, now()));
  v_sub_end := case
    when v_order.product_type = 'crash_course' then v_sub_start + interval '60 days'
    when v_order.billing_cycle = 'annual' then v_sub_start + interval '1 year'
    else v_sub_start + interval '1 month'
  end;
  update public.waitlist_orders set status = 'paid', razorpay_payment_id = p_payment_id,
    razorpay_signature = coalesce(p_signature, razorpay_signature), paid_at = now(), updated_at = now()
    where id = v_order.id;

  insert into public.waitlist(email, plan, billing_cycle, email_verified, email_verified_at, approved, payment_status,
    paid_at, amount_paid_paise, currency, applied_code, applied_code_type, discount_paise, referred_by,
    razorpay_order_id, razorpay_payment_id, subscription_starts_at, subscription_ends_at)
  values (v_order.email, v_order.plan, v_order.billing_cycle, true, now(), true, 'paid', now(),
    v_order.final_amount_paise, v_order.currency, v_order.applied_code, v_order.applied_code_type,
    v_order.discount_paise,
    case when v_order.applied_code_type = 'referral' and v_ref_exists then v_order.applied_code else null end,
    v_order.order_id, p_payment_id, v_sub_start, v_sub_end)
  on conflict (email) do update set plan = excluded.plan, billing_cycle = excluded.billing_cycle,
    email_verified = true, email_verified_at = coalesce(public.waitlist.email_verified_at, now()), approved = true,
    payment_status = 'paid', paid_at = now(), amount_paid_paise = excluded.amount_paid_paise,
    currency = excluded.currency, applied_code = coalesce(public.waitlist.applied_code, excluded.applied_code),
    applied_code_type = coalesce(public.waitlist.applied_code_type, excluded.applied_code_type),
    discount_paise = excluded.discount_paise,
    subscription_email_sent_at = null,
    referred_by = case when v_order.applied_code_type = 'referral' and v_ref_exists then v_order.applied_code
      when v_order.applied_code_type = 'promo' then null else public.waitlist.referred_by end,
    razorpay_order_id = excluded.razorpay_order_id, razorpay_payment_id = excluded.razorpay_payment_id,
    subscription_starts_at = excluded.subscription_starts_at, subscription_ends_at = excluded.subscription_ends_at,
    updated_at = now()
  returning * into v_waitlist;

  if v_order.product_type = 'crash_course' then
    perform public.ensure_crash_course_free_tokens(v_order.user_id, v_order.email, true);
  elsif v_order.product_type = 'subscription' then
    v_count := case when v_order.billing_cycle = 'annual' then 12 else 1 end;
    for v_idx in 0..(v_count - 1) loop
      v_grant_start := v_sub_start + make_interval(months => v_idx);
      v_grant_end := v_sub_start + make_interval(months => v_idx + 1);
      insert into public.waitlist_token_grants(email, source_type, source_key, source_order_id, plan,
        tokens_total, tokens_remaining, available_at, expires_at, status, period_index)
      values (v_order.email, 'subscription', 'order:' || v_order.order_id || ':month:' || v_idx,
        v_order.order_id, v_order.plan, case v_order.plan when 'scholar' then 300 when 'topper' then 500 else 790 end,
        case v_order.plan when 'scholar' then 300 when 'topper' then 500 else 790 end,
        v_grant_start, v_grant_end, case when v_grant_start <= now() then 'available' else 'scheduled' end, v_idx)
      on conflict (source_key) do nothing returning id into v_grant_id;
      if v_grant_id is not null and v_grant_start <= now() then
        insert into public.waitlist_token_transactions(email, grant_id, transaction_type, token_delta, idempotency_key, metadata)
        values (v_order.email, v_grant_id, 'grant', case v_order.plan when 'scholar' then 300 when 'topper' then 500 else 790 end,
          'order:' || v_order.order_id || ':month:' || v_idx || ':grant', jsonb_build_object('plan', v_order.plan))
        on conflict (idempotency_key) do nothing;
        perform public.add_waitlist_plan_entitlements(v_order.email, v_order.plan,
          'order:' || v_order.order_id || ':month:' || v_idx, v_order.order_id, v_grant_start, v_grant_end);
      end if;
      v_grant_id := null;
    end loop;
  end if;

  perform public.recompute_profile_token_balance(v_order.email, v_order.user_id);

  return jsonb_build_object('ok', true, 'already_paid', false, 'product_type', v_order.product_type,
    'email', v_waitlist.email, 'plan', v_waitlist.plan, 'billing_cycle', v_waitlist.billing_cycle,
    'amount_paid_paise', v_order.final_amount_paise, 'discount_paise', v_order.discount_paise,
    'applied_code', v_order.applied_code, 'applied_code_type', v_order.applied_code_type,
    'payment_id', p_payment_id, 'order_id', v_order.order_id, 'referral_code', v_waitlist.referral_code,
    'subscription_starts_at', v_waitlist.subscription_starts_at, 'subscription_ends_at', v_waitlist.subscription_ends_at,
    'subscription_email_sent_at', v_waitlist.subscription_email_sent_at,
    'tokens_granted', case
      when v_order.product_type = 'crash_course' then 20
      when v_order.product_type = 'subscription' and v_sub_start <= now()
        then case v_order.plan when 'scholar' then 300 when 'topper' then 500 else 790 end
      else 0 end);
end;
$$;

revoke all on function public.recompute_profile_token_balance(text, uuid) from public, anon, authenticated;
grant execute on function public.recompute_profile_token_balance(text, uuid) to service_role;

revoke all on function public.ensure_crash_course_free_tokens(uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.ensure_crash_course_free_tokens(uuid, text, boolean) to service_role;

revoke all on function public.spend_user_tokens(uuid, text, integer, text, jsonb) from public, anon, authenticated;
grant execute on function public.spend_user_tokens(uuid, text, integer, text, jsonb) to service_role;

revoke all on function public.complete_dashboard_token_order(text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.complete_dashboard_token_order(text, text, text, uuid) to service_role;

revoke all on function public.complete_waitlist_payment(text, text, text) from public, anon, authenticated;
grant execute on function public.complete_waitlist_payment(text, text, text) to service_role;

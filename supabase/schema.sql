-- =====================================================================
-- Chai pe Charcha: database setup
-- Run this whole file once in Supabase -> SQL Editor -> New query -> Run.
-- Safe to run again: it only creates what is missing and replaces functions.
-- Every table is prefixed cpc_ so it never touches your other app's tables.
-- =====================================================================

-- ---------- Tables ----------
create table if not exists cpc_settings (
  id             int primary key default 1 check (id = 1),
  meal_cap       int  not null default 100,     -- plan covers up to this much per meal
  plan_price     int  not null default 3300,    -- monthly plan amount
  plan_days      int  not null default 30,      -- plan length in days
  lunch_from     time not null default '12:00',   -- when the lunch menu usually comes out (shown to PG mates)
  lunch_close    time not null default '13:30',   -- lunch orders close automatically at this time
  dinner_from    time not null default '19:00',
  dinner_close   time not null default '21:30',
  lunch_until    timestamptz,                     -- lunch orders are open until this moment (set by Sardaarji's Open button)
  dinner_until   timestamptz,
  eta_base       int  not null default 10,      -- minutes for an order with nobody ahead
  eta_per_order  int  not null default 3,       -- extra minutes per order ahead in the queue
  carry_forward  boolean not null default true  -- skipped meals add meal_cap to later meals in the same plan month
);
insert into cpc_settings (id) values (1) on conflict do nothing;
-- (for anyone who ran an earlier version of this file)
alter table cpc_settings add column if not exists lunch_from   time not null default '12:00';
alter table cpc_settings add column if not exists lunch_close  time not null default '13:30';
alter table cpc_settings add column if not exists dinner_from  time not null default '19:00';
alter table cpc_settings add column if not exists dinner_close time not null default '21:30';
alter table cpc_settings add column if not exists lunch_until  timestamptz;
alter table cpc_settings add column if not exists dinner_until timestamptz;
alter table cpc_settings add column if not exists carry_forward boolean not null default true;

create table if not exists cpc_menu (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(name) between 1 and 60),
  descr      text not null default '',
  price      int  not null check (price > 0 and price < 5000),
  meal       text not null default 'both' check (meal in ('lunch','dinner','both')),
  is_on      boolean not null default true,
  sort       int  not null default 100,
  created_at timestamptz not null default now()
);

create table if not exists cpc_customers (
  id          uuid primary key default gen_random_uuid(),
  phone       text not null unique check (phone ~ '^[6-9][0-9]{9}$'),
  name        text not null default '',
  wing        text not null default '',
  flat        text not null default '',
  plan_active boolean not null default false,
  plan_start  date,
  plan_paid   int not null default 0,
  stop_requested_at timestamptz,               -- PG mate asked to leave the plan
  created_at  timestamptz not null default now()
);
alter table cpc_customers add column if not exists stop_requested_at timestamptz;
alter table cpc_customers add column if not exists plan_started_at timestamptz;   -- exact moment the plan started (meals before it never count as skipped)
alter table cpc_customers add column if not exists pin_hash text;             -- bcrypt hash of the 4-digit PIN, never the PIN itself
alter table cpc_customers add column if not exists pin_fails int not null default 0;
alter table cpc_customers add column if not exists pin_locked_until timestamptz;

-- PINs are hashed with pgcrypto (already installed in Supabase's "extensions" schema)
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

create table if not exists cpc_orders (
  id          bigint generated always as identity primary key,
  customer_id uuid not null references cpc_customers(id) on delete cascade,
  day         date not null default ((now() at time zone 'Asia/Kolkata')::date),
  meal        text not null check (meal in ('lunch','dinner')),
  mode        text not null check (mode in ('parcel','dine')),
  items       jsonb not null,                   -- [{id,name,price,qty}] copied at order time
  total       int not null,
  covered     int not null default 0,           -- taken from the monthly plan
  extra       int not null default 0,           -- to be paid at the counter
  extra_paid  boolean not null default false,
  status      smallint not null default 0 check (status in (0,1,2,3,9)), -- 0 received,1 cooking,2 ready,3 served,9 cancelled
  created_at  timestamptz not null default now()
);
create index if not exists cpc_orders_day_meal on cpc_orders (day, meal);
create index if not exists cpc_orders_customer on cpc_orders (customer_id, day);

create table if not exists cpc_payments (
  id          bigint generated always as identity primary key,
  customer_id uuid not null references cpc_customers(id) on delete cascade,
  kind        text not null,                    -- plan, extra, refund (refund amounts are negative)
  amount      int  not null,
  created_at  timestamptz not null default now()
);

alter table cpc_payments drop constraint if exists cpc_payments_kind_check;
alter table cpc_payments add constraint cpc_payments_kind_check check (kind in ('plan','extra','refund'));

create table if not exists cpc_admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);

-- ---------- Helpers ----------
create or replace function cpc_is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from cpc_admins where user_id = auth.uid());
$$;

create or replace function cpc__today() returns date
language sql stable as $$ select (now() at time zone 'Asia/Kolkata')::date $$;

create or replace function cpc__clean_phone(p text) returns text
language sql immutable as $$ select right(regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g'), 10) $$;

-- ---------- Row level security ----------
alter table cpc_settings  enable row level security;
alter table cpc_menu      enable row level security;
alter table cpc_customers enable row level security;
alter table cpc_orders    enable row level security;
alter table cpc_payments  enable row level security;
alter table cpc_admins    enable row level security;

-- Anyone can read the menu and settings; only the counter can change them.
drop policy if exists cpc_menu_read  on cpc_menu;
drop policy if exists cpc_menu_admin on cpc_menu;
create policy cpc_menu_read  on cpc_menu for select using (true);
create policy cpc_menu_admin on cpc_menu for all to authenticated using (cpc_is_admin()) with check (cpc_is_admin());

drop policy if exists cpc_settings_read  on cpc_settings;
drop policy if exists cpc_settings_admin on cpc_settings;
create policy cpc_settings_read  on cpc_settings for select using (true);
create policy cpc_settings_admin on cpc_settings for update to authenticated using (cpc_is_admin()) with check (cpc_is_admin());

-- Customers, orders and payments: counter only. PG mates go through the functions below.
drop policy if exists cpc_customers_admin on cpc_customers;
drop policy if exists cpc_orders_admin    on cpc_orders;
drop policy if exists cpc_payments_admin  on cpc_payments;
create policy cpc_customers_admin on cpc_customers for all to authenticated using (cpc_is_admin()) with check (cpc_is_admin());
create policy cpc_orders_admin    on cpc_orders    for all to authenticated using (cpc_is_admin()) with check (cpc_is_admin());
create policy cpc_payments_admin  on cpc_payments  for all to authenticated using (cpc_is_admin()) with check (cpc_is_admin());

drop policy if exists cpc_admins_self on cpc_admins;
create policy cpc_admins_self on cpc_admins for select to authenticated using (user_id = auth.uid());

-- ---------- Internal functions (not callable from the app) ----------
create or replace function cpc__upsert_customer(p_phone text, p_name text, p_wing text, p_flat text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_phone text := cpc__clean_phone(p_phone); v_id uuid;
begin
  if v_phone !~ '^[6-9][0-9]{9}$' then
    raise exception 'Please enter a valid 10-digit mobile number';
  end if;
  insert into cpc_customers (phone, name, wing, flat)
  values (v_phone, left(trim(coalesce(p_name, '')), 40),
          left(upper(trim(coalesce(p_wing, ''))), 10),
          left(upper(trim(coalesce(p_flat, ''))), 10))
  on conflict (phone) do update set
    name = case when excluded.name <> '' then excluded.name else cpc_customers.name end,
    wing = case when excluded.wing <> '' then excluded.wing else cpc_customers.wing end,
    flat = case when excluded.flat <> '' then excluded.flat else cpc_customers.flat end
  returning id into v_id;
  return v_id;
end $$;

-- How much the plan can still cover for this meal today.
-- carry_forward on : every lunch and dinner since the plan started adds meal_cap; skipped meals carry over.
-- carry_forward off: meal_cap per meal, no carry-over.
-- Never more than what is left of the plan money.
create or replace function cpc__allowance(p_cust uuid, p_meal text)
returns int language plpgsql stable security definer set search_path = public as $$
declare s cpc_settings; c cpc_customers; v_used int; v_meal int; v_allow int; v_slots int;
begin
  select * into s from cpc_settings where id = 1;
  select * into c from cpc_customers where id = p_cust;
  if not found or not c.plan_active or c.plan_start is null or cpc__today() >= c.plan_start + s.plan_days then
    return 0;
  end if;
  select coalesce(sum(covered), 0) into v_used
    from cpc_orders where customer_id = c.id and status <> 9 and day >= c.plan_start;
  if s.carry_forward then
    -- Meals that count: this meal, plus every earlier lunch / dinner whose order window has
    -- already closed (so it really was skipped or eaten) and that closed after the plan started.
    -- Future meals never count, so nothing is borrowed from meals that haven't happened yet.
    select count(*) into v_slots
      from generate_series(c.plan_start, cpc__today(), interval '1 day') g(d),
           (values (1, s.lunch_close), (2, s.dinner_close)) m(ord, cl)
     where (g.d::date = cpc__today() and m.ord = case when p_meal = 'lunch' then 1 else 2 end)
        or (((g.d::date + m.cl) at time zone 'Asia/Kolkata') <= now()
            and ((g.d::date + m.cl) at time zone 'Asia/Kolkata') > coalesce(c.plan_started_at, '-infinity'::timestamptz));
    v_allow := s.meal_cap * v_slots - v_used;
  else
    select coalesce(sum(covered), 0) into v_meal
      from cpc_orders where customer_id = c.id and status <> 9 and day = cpc__today() and meal = p_meal;
    v_allow := s.meal_cap - v_meal;
  end if;
  return greatest(least(v_allow, c.plan_paid - v_used), 0);
end $$;

-- Prices are always taken from the menu here, never trusted from the phone.
create or replace function cpc__create_order(p_cust uuid, p_meal text, p_mode text, p_items jsonb, p_status int)
returns cpc_orders language plpgsql security definer set search_path = public as $$
declare
  s cpc_settings; c cpc_customers; o cpc_orders; r record;
  v_items jsonb := '[]'::jsonb; v_total int := 0; v_cov int := 0;
begin
  select * into s from cpc_settings where id = 1;
  select * into c from cpc_customers where id = p_cust;
  if p_meal not in ('lunch','dinner') or p_mode not in ('parcel','dine') then
    raise exception 'Something was wrong with that order. Please try again';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 or jsonb_array_length(p_items) > 20 then
    raise exception 'Add at least one item';
  end if;

  for r in
    select m.id, m.name, m.price, least(greatest((e->>'qty')::int, 1), 20) as qty
    from jsonb_array_elements(p_items) e
    join cpc_menu m on m.id = (e->>'id')::uuid
    where m.is_on and m.meal in (p_meal, 'both')
  loop
    v_items := v_items || jsonb_build_array(jsonb_build_object('id', r.id, 'name', r.name, 'price', r.price, 'qty', r.qty));
    v_total := v_total + r.price * r.qty;
  end loop;
  if v_total = 0 then
    raise exception 'Those items are not on the menu right now';
  end if;

  v_cov := least(v_total, cpc__allowance(c.id, p_meal));

  insert into cpc_orders (customer_id, meal, mode, items, total, covered, extra, status)
  values (c.id, p_meal, p_mode, v_items, v_total, v_cov, v_total - v_cov, p_status)
  returning * into o;
  return o;
end $$;

-- ---------- Functions the PG mate app calls ----------
-- Every one of them needs the phone number AND its 4-digit PIN.
-- Remove the older versions that only needed the phone number.
drop function if exists cpc_place_order(text, text, text, text, text, text, jsonb);
drop function if exists cpc_my(text);
drop function if exists cpc_my_month(text, text);
drop function if exists cpc_request_stop(text, boolean);

-- 'ok', or an error object for the app. 5 wrong PINs lock the number for 15 minutes.
-- (Returns instead of raising, so the wrong-PIN count is saved.)
create or replace function cpc__check_pin(p_phone text, p_pin text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c cpc_customers;
begin
  select * into c from cpc_customers where phone = cpc__clean_phone(p_phone) for update;
  if not found or c.pin_hash is null then
    return jsonb_build_object('error', 'Please add your details and pick a PIN first', 'code', 'login');
  end if;
  if c.pin_locked_until is not null and c.pin_locked_until > now() then
    return jsonb_build_object('error', format('Too many wrong PINs. Try again in %s min', ceil(extract(epoch from c.pin_locked_until - now()) / 60)), 'code', 'locked');
  end if;
  if extensions.crypt(coalesce(p_pin, ''), c.pin_hash) = c.pin_hash then
    if c.pin_fails > 0 or c.pin_locked_until is not null then
      update cpc_customers set pin_fails = 0, pin_locked_until = null where id = c.id;
    end if;
    return jsonb_build_object('ok', true, 'id', c.id);
  end if;
  if c.pin_fails + 1 >= 5 then
    update cpc_customers set pin_fails = 0, pin_locked_until = now() + interval '15 minutes' where id = c.id;
    return jsonb_build_object('error', 'Too many wrong PINs. Try again in 15 min', 'code', 'locked');
  end if;
  update cpc_customers set pin_fails = pin_fails + 1 where id = c.id;
  return jsonb_build_object('error', 'Wrong PIN', 'code', 'pin');
end $$;

-- Sign in on a phone. New number (or PIN reset by Sardaarji): this PIN becomes theirs.
-- Known number: the PIN must match, then their wing / flat / name are updated.
create or replace function cpc_login(p_phone text, p_pin text, p_name text, p_wing text, p_flat text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c cpc_customers; v jsonb;
begin
  if coalesce(p_pin, '') !~ '^[0-9]{4}$' then
    return jsonb_build_object('error', 'PIN must be 4 digits', 'code', 'form');
  end if;
  if coalesce(trim(p_wing), '') = '' or coalesce(trim(p_flat), '') = '' then
    return jsonb_build_object('error', 'Please add your wing and flat number', 'code', 'form');
  end if;
  select * into c from cpc_customers where phone = cpc__clean_phone(p_phone);
  if found and c.pin_hash is not null then
    v := cpc__check_pin(p_phone, p_pin);
    if v ? 'error' then return v; end if;
  end if;
  perform cpc__upsert_customer(p_phone, p_name, p_wing, p_flat);
  update cpc_customers set pin_hash = extensions.crypt(p_pin, extensions.gen_salt('bf', 6)), pin_fails = 0, pin_locked_until = null
   where phone = cpc__clean_phone(p_phone) and pin_hash is null;
  return jsonb_build_object('ok', true, 'new_pin', found);
end $$;

create or replace function cpc_place_order(p_phone text, p_pin text, p_meal text, p_mode text, p_items jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v jsonb; v_id uuid; v_open int; o cpc_orders; s cpc_settings; v_until timestamptz;
begin
  v := cpc__check_pin(p_phone, p_pin);
  if v ? 'error' then return v; end if;
  v_id := (v->>'id')::uuid;
  select * into s from cpc_settings where id = 1;
  v_until := case when p_meal = 'lunch' then s.lunch_until else s.dinner_until end;
  if v_until is null or now() >= v_until then
    raise exception '% orders are closed right now', initcap(coalesce(p_meal, 'These'));
  end if;
  select count(*) into v_open from cpc_orders
   where customer_id = v_id and day = cpc__today() and status in (0, 1);
  if v_open >= 3 then
    raise exception 'You already have 3 orders being prepared. Please wait for those first';
  end if;
  o := cpc__create_order(v_id, p_meal, p_mode, p_items, 0);
  return to_jsonb(o);
end $$;

create or replace function cpc_my(p_phone text, p_pin text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v jsonb; c cpc_customers; s cpc_settings; v_used int := 0; v_due int := 0; v_from date;
begin
  v := cpc__check_pin(p_phone, p_pin);
  if v ? 'error' then return v; end if;
  select * into c from cpc_customers where id = (v->>'id')::uuid;
  select * into s from cpc_settings where id = 1;
  v_from := coalesce(c.plan_start, cpc__today() - 30);   -- current plan month (or last 30 days)
  if c.plan_start is not null then
    select coalesce(sum(covered), 0) into v_used
      from cpc_orders where customer_id = c.id and status <> 9 and day >= c.plan_start;
  end if;
  select coalesce(sum(extra), 0) into v_due
    from cpc_orders where customer_id = c.id and status <> 9 and extra > 0 and not extra_paid;

  return jsonb_build_object(
    'customer', jsonb_build_object(
      'name', c.name, 'wing', c.wing, 'flat', c.flat, 'phone', c.phone,
      'plan_active', c.plan_active, 'plan_start', c.plan_start, 'plan_paid', c.plan_paid,
      'stop_requested_at', c.stop_requested_at, 'plan_started_at', c.plan_started_at,
      'renew_on', c.plan_start + s.plan_days,
      'days_left', case when c.plan_start is null then null else (c.plan_start + s.plan_days) - cpc__today() end),
    'used', v_used,
    'balance', c.plan_paid - v_used,
    'due', v_due,
    'carry_forward', s.carry_forward,
    'allow', jsonb_build_object('lunch', cpc__allowance(c.id, 'lunch'), 'dinner', cpc__allowance(c.id, 'dinner')),
    'today', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', o.id, 'meal', o.meal, 'mode', o.mode, 'items', o.items, 'total', o.total,
        'covered', o.covered, 'extra', o.extra, 'extra_paid', o.extra_paid,
        'status', o.status, 'created_at', o.created_at,
        'ahead', (select count(*) from cpc_orders x
                   where x.day = o.day and x.meal = o.meal and x.status in (0, 1) and x.created_at < o.created_at))
        order by o.created_at desc)
      from cpc_orders o where o.customer_id = c.id and o.day = cpc__today()), '[]'::jsonb),
    'log', coalesce((
      select jsonb_agg(jsonb_build_object(
        'day', o.day, 'meal', o.meal, 'items', o.items, 'total', o.total, 'covered', o.covered,
        'extra', o.extra, 'extra_paid', o.extra_paid, 'status', o.status)
        order by o.created_at desc)
      from cpc_orders o
      where o.customer_id = c.id and o.status <> 9 and o.day >= v_from), '[]'::jsonb),
    -- one summary line per earlier month; the orders load only when tapped (cpc_my_month)
    'months', coalesce((
      select jsonb_agg(jsonb_build_object('month', z.m, 'meals', z.n, 'total', z.t, 'covered', z.cv, 'extra', z.ex, 'due', z.du) order by z.m desc)
      from (select to_char(day, 'YYYY-MM') m, count(*) n, sum(total) t, sum(covered) cv, sum(extra) ex,
                   sum(case when extra > 0 and not extra_paid then extra else 0 end) du
              from cpc_orders where customer_id = c.id and status <> 9 and day < v_from
             group by 1) z), '[]'::jsonb)
  );
end $$;

create or replace function cpc_my_month(p_phone text, p_pin text, p_month text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v jsonb; c cpc_customers;
begin
  v := cpc__check_pin(p_phone, p_pin);
  if v ? 'error' then return v; end if;
  select * into c from cpc_customers where id = (v->>'id')::uuid;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'day', o.day, 'meal', o.meal, 'items', o.items, 'total', o.total, 'covered', o.covered,
      'extra', o.extra, 'extra_paid', o.extra_paid, 'status', o.status) order by o.created_at desc)
    from (select * from cpc_orders
           where customer_id = c.id and status <> 9 and to_char(day, 'YYYY-MM') = p_month
             and day < coalesce(c.plan_start, cpc__today() - 30)
           order by created_at desc limit 300) o), '[]'::jsonb);
end $$;

-- PG mate cancels their own order, only while it is still 'Received' (not yet cooking). Nothing is charged.
create or replace function cpc_cancel_order(p_phone text, p_pin text, p_order bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  v := cpc__check_pin(p_phone, p_pin);
  if v ? 'error' then return v; end if;
  update cpc_orders set status = 9
   where id = p_order and customer_id = (v->>'id')::uuid and status = 0;
  if not found then
    return jsonb_build_object('error', 'Sardaarji has already started cooking this one. Please call him to cancel.', 'code', 'late');
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- PG mate asks to leave the monthly plan (or takes the request back). Sardaarji settles it at the counter.
create or replace function cpc_request_stop(p_phone text, p_pin text, p_stop boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  v := cpc__check_pin(p_phone, p_pin);
  if v ? 'error' then return v; end if;
  update cpc_customers
     set stop_requested_at = case when p_stop then now() else null end
   where id = (v->>'id')::uuid and (plan_active or not p_stop);
  return jsonb_build_object('ok', found);
end $$;

-- Server clock, so phones with a wrong clock still show open / closed correctly
create or replace function cpc_now() returns timestamptz language sql stable as $$ select now() $$;

-- ---------- Functions the Sardaarji counter calls ----------
-- Open / stop / extend ordering for a meal. Opening sets it to close automatically at the cutoff.
create or replace function cpc_admin_window(p_meal text, p_action text)
returns cpc_settings language plpgsql security definer set search_path = public as $$
declare s cpc_settings; v_close timestamptz; v_cur timestamptz; v_until timestamptz;
begin
  if not cpc_is_admin() then raise exception 'Not allowed'; end if;
  if p_meal not in ('lunch','dinner') or p_action not in ('open','stop','extend') then raise exception 'Bad request'; end if;
  select * into s from cpc_settings where id = 1;
  v_close := (cpc__today() + case when p_meal = 'lunch' then s.lunch_close else s.dinner_close end) at time zone 'Asia/Kolkata';
  v_cur := case when p_meal = 'lunch' then s.lunch_until else s.dinner_until end;
  v_until := case p_action
    when 'open'   then case when v_close > now() then v_close else now() + interval '30 minutes' end
    when 'extend' then greatest(coalesce(v_cur, now()), now()) + interval '30 minutes'
    else now() end;
  if p_meal = 'lunch' then update cpc_settings set lunch_until = v_until where id = 1 returning * into s;
  else update cpc_settings set dinner_until = v_until where id = 1 returning * into s; end if;
  return s;
end $$;

create or replace function cpc_admin_walkin(p_phone text, p_name text, p_wing text, p_flat text,
                                            p_meal text, p_items jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_id uuid; o cpc_orders;
begin
  if not cpc_is_admin() then raise exception 'Not allowed'; end if;
  v_id := cpc__upsert_customer(p_phone, p_name, p_wing, p_flat);
  o := cpc__create_order(v_id, p_meal, 'dine', p_items, 3);
  return to_jsonb(o);
end $$;

create or replace function cpc_admin_customers()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare s cpc_settings; v jsonb;
begin
  if not cpc_is_admin() then raise exception 'Not allowed'; end if;
  select * into s from cpc_settings where id = 1;
  select coalesce(jsonb_agg(to_jsonb(t) order by t.wing, t.flat, t.name), '[]'::jsonb) into v
  from (
    select c.id, c.name, c.phone, c.wing, c.flat, c.plan_active, c.plan_start, c.plan_started_at, c.plan_paid, c.stop_requested_at,
      (c.pin_hash is not null) as has_pin, (c.pin_locked_until > now()) as pin_locked,
      cpc__allowance(c.id, 'lunch') as allow_lunch, cpc__allowance(c.id, 'dinner') as allow_dinner,
      coalesce((select sum(o.covered) from cpc_orders o
                 where o.customer_id = c.id and o.status <> 9 and c.plan_start is not null and o.day >= c.plan_start), 0)::int as used,
      coalesce((select sum(o.extra) from cpc_orders o
                 where o.customer_id = c.id and o.status <> 9 and o.extra > 0 and not o.extra_paid), 0)::int as due,
      c.plan_start + s.plan_days as renew_on,
      case when c.plan_start is null then null else (c.plan_start + s.plan_days) - cpc__today() end as days_left
    from cpc_customers c
  ) t;
  return v;
end $$;

-- ---------- Who may call what ----------
revoke all on function cpc__upsert_customer(text, text, text, text) from public, anon, authenticated;
revoke all on function cpc__create_order(uuid, text, text, jsonb, int) from public, anon, authenticated;
revoke all on function cpc__allowance(uuid, text) from public, anon, authenticated;
revoke all on function cpc__check_pin(text, text) from public, anon, authenticated;
grant execute on function cpc_login(text, text, text, text, text) to anon, authenticated;
grant execute on function cpc_request_stop(text, text, boolean) to anon, authenticated;
grant execute on function cpc_place_order(text, text, text, text, jsonb) to anon, authenticated;
grant execute on function cpc_my(text, text) to anon, authenticated;
grant execute on function cpc_cancel_order(text, text, bigint) to anon, authenticated;
grant execute on function cpc_my_month(text, text, text) to anon, authenticated;
revoke all on function cpc_admin_window(text, text) from public, anon;
grant execute on function cpc_admin_window(text, text) to authenticated;
grant execute on function cpc_is_admin() to anon, authenticated;
grant execute on function cpc_now() to anon, authenticated;
revoke all on function cpc_admin_walkin(text, text, text, text, text, jsonb) from public, anon;
revoke all on function cpc_admin_customers() from public, anon;
grant execute on function cpc_admin_walkin(text, text, text, text, text, jsonb) to authenticated;
grant execute on function cpc_admin_customers() to authenticated;

-- ---------- Table permissions ----------
-- Newer Supabase projects don't grant these automatically. The RLS policies above still decide which rows each role can touch.
grant usage on schema public to anon, authenticated;
grant select on cpc_menu, cpc_settings to anon, authenticated;
grant select, insert, update, delete on cpc_menu, cpc_customers, cpc_orders, cpc_payments to authenticated;
grant update on cpc_settings to authenticated;
grant select on cpc_admins to authenticated;

-- ---------- Live updates for the counter ----------
do $$ begin
  alter publication supabase_realtime add table cpc_orders;
exception when others then null;   -- already added
end $$;

-- ---------- Starter menu (only if the menu is empty) ----------
insert into cpc_menu (name, descr, price, meal, is_on, sort)
select * from (values
  ('Veg Thali', '2 roti, dal, sabzi, rice, salad', 100, 'both', true, 1),
  ('Rajma Chawal', '', 80, 'lunch', true, 2),
  ('Chole Bhature', '2 bhature with onion', 90, 'lunch', true, 3),
  ('Paneer Butter Masala', '', 120, 'dinner', true, 4),
  ('Dal Makhani', '', 90, 'dinner', true, 5),
  ('Egg Bhurji', '', 70, 'dinner', true, 6),
  ('Chicken Sukka', '', 140, 'dinner', true, 7),
  ('Egg Masala Rice', 'Full plate', 90, 'both', true, 8),
  ('Aloo Paratha', '2 pcs with curd', 60, 'both', true, 9),
  ('Roti', '', 12, 'both', true, 10),
  ('Rice', '', 30, 'both', true, 11),
  ('Sweet Lassi', '', 40, 'both', true, 12),
  ('Cutting Chai', '', 15, 'both', true, 13)
) v(name, descr, price, meal, is_on, sort)
where not exists (select 1 from cpc_menu);

-- =====================================================================
-- LAST STEP, after you create Sardaarji's login in Authentication -> Users
-- (use the same email you put in assets/config.js), run this one line:
--
--   insert into cpc_admins select id from auth.users where email = 'sardaarji@chaipecharcha.in';
-- =====================================================================

-- Free launch capacity from 2026-12-04: 10 free slots per weekday, of which at
-- most 5 can go to makers WITHOUT a verified do-follow badge ("no-backlink"
-- slots). Once a day's 5 no-backlink slots are taken, its remaining free slots
-- need the badge. Launch days before 2026-12-04 keep the old 6-per-day cap with
-- no split.
--
-- "No-backlink" = startups.backlink_verified_at IS NULL. For inserts through the
-- public API, enforce_free_unlock() now sets that column from the server's own
-- badge check (sh_free_submission_status), so it can't be self-asserted.
--
-- Idempotent: safe to re-run.

create or replace function public.sh_free_slot_caps(p_date date)
returns table (total_cap integer, skip_cap integer)
language sql
immutable
set search_path = ''
as $$
  select case when p_date >= date '2026-12-04' then 10 else 6 end,
         case when p_date >= date '2026-12-04' then 5 else 6 end;
$$;

create or replace function public.sh_free_slot_usage(p_date date, p_exclude uuid default null)
returns table (total integer, skippers integer)
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::int,
         (count(*) filter (where s.backlink_verified_at is null))::int
    from public.startups s
   where s.launch_date = p_date
     and s.plan = 'free'
     and (p_exclude is null or s.id <> p_exclude);
$$;

-- Public slot status for one launch day (counts only).
create or replace function public.get_free_slot_status(target_date date)
returns table (
  total_cap integer,
  skip_cap integer,
  free_count integer,
  skip_count integer,
  free_slots_remaining integer,
  skip_slots_remaining integer
)
language sql
stable
security definer
set search_path = ''
as $$
  select c.total_cap,
         c.skip_cap,
         u.total,
         u.skippers,
         greatest(c.total_cap - u.total, 0),
         greatest(least(c.skip_cap - u.skippers, c.total_cap - u.total), 0)
    from public.sh_free_slot_caps(target_date) c,
         public.sh_free_slot_usage(target_date) u;
$$;

-- The next p_count launch weekdays from p_from (inclusive), for the pricing calendar.
create or replace function public.get_free_slot_calendar(p_from date, p_count integer default 10)
returns table (
  launch_date date,
  total_cap integer,
  skip_cap integer,
  free_count integer,
  skip_count integer,
  free_slots_remaining integer,
  skip_slots_remaining integer
)
language sql
stable
security definer
set search_path = ''
as $$
  with days as (
    select d::date as launch_date
      from generate_series(p_from, p_from + 60, interval '1 day') d
     where extract(isodow from d) between 1 and 5
     order by d
     limit least(greatest(coalesce(p_count, 10), 1), 30)
  )
  select days.launch_date, st.*
    from days,
         lateral public.get_free_slot_status(days.launch_date) st
   order by days.launch_date;
$$;

grant execute on function public.get_free_slot_status(date) to anon, authenticated;
grant execute on function public.get_free_slot_calendar(date, integer) to anon, authenticated;

-- Existing public RPC (submit forms): same signature, new total cap.
create or replace function public.get_available_slots(target_date date)
returns table (free_slots_remaining integer, free_count integer, total_count integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cap integer;
  v_free integer;
  v_total integer;
begin
  select c.total_cap into v_cap from public.sh_free_slot_caps(target_date) c;
  select count(*) filter (where s.plan = 'free'), count(*)
    into v_free, v_total
    from public.startups s
   where s.launch_date = target_date;
  return query select greatest(v_cap - v_free, 0), v_free::int, v_total::int;
end;
$$;

-- Free path (no badge) needs a no-backlink slot; paid plans unchanged.
create or replace function public.get_next_launch_date(plan_type text default 'free')
returns date
language plpgsql
security definer
set search_path = ''
as $$
declare
  next_date date;
  day_of_week integer;
  current_hour_est integer;
  v_caps record;
  v_use record;
begin
  next_date := (now() at time zone 'America/New_York')::date;
  current_hour_est := extract(hour from (now() at time zone 'America/New_York'));

  if plan_type = 'free' then
    -- Free launches without a verified badge start at least 1 week out.
    next_date := next_date + 7;
  else
    -- Paid plans can launch today if it's a weekday before 8 AM EST.
    day_of_week := extract(dow from next_date);
    if day_of_week between 1 and 5 and current_hour_est < 8 then
      return next_date;
    end if;
    next_date := next_date + 1;
  end if;

  loop
    day_of_week := extract(dow from next_date);
    if day_of_week between 1 and 5 then
      if plan_type = 'free' then
        select * into v_caps from public.sh_free_slot_caps(next_date);
        select * into v_use from public.sh_free_slot_usage(next_date);
        if v_use.total < v_caps.total_cap and v_use.skippers < v_caps.skip_cap then
          return next_date;
        end if;
      else
        return next_date; -- Premium/Featured can always be scheduled
      end if;
    end if;
    next_date := next_date + 1;
    if next_date > current_date + 60 then
      raise exception 'No available launch dates found within 60 days';
    end if;
  end loop;
end;
$$;

-- BEFORE INSERT: total free cap for the day.
create or replace function public.check_daily_slot_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cap integer;
  v_total integer;
begin
  if new.plan = 'free' then
    select c.total_cap into v_cap from public.sh_free_slot_caps(new.launch_date) c;
    select u.total into v_total from public.sh_free_slot_usage(new.launch_date) u;
    if v_total >= v_cap then
      raise exception 'Daily free slot limit reached for %. Maximum % free startups per day allowed. Please choose a different date or upgrade to Featured.',
        new.launch_date, v_cap;
    end if;
  end if;
  return new;
end;
$$;

-- BEFORE INSERT OR UPDATE OF plan, launch_date: total cap + no-backlink cap.
create or replace function public.check_free_slot_capacity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caps record;
  v_use record;
begin
  if new.plan = 'free' then
    select * into v_caps from public.sh_free_slot_caps(new.launch_date);
    select * into v_use from public.sh_free_slot_usage(new.launch_date, new.id);
    if v_use.total >= v_caps.total_cap then
      raise exception 'Free slot capacity exceeded for date %. Maximum allowed: %, Current: %',
        new.launch_date, v_caps.total_cap, v_use.total;
    end if;
    if new.backlink_verified_at is null and v_use.skippers >= v_caps.skip_cap then
      raise exception 'FREE_BACKLINK_SLOTS_ONLY: The no-backlink slots for % are taken. Verify your SubmitHunt badge to launch that day, or pick another date.',
        new.launch_date
        using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;

-- Public-API free inserts: unchanged unlock + 1-week rules, plus the verified
-- flag now comes from the server's badge check and the no-backlink cap is
-- re-checked with it (enforce_free_slot_capacity fires earlier, alphabetically,
-- with the client-supplied value).
create or replace function public.enforce_free_unlock()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_claims json;
  v_role text;
  v_email text;
  v_status json;
  v_verified boolean;
  v_caps record;
  v_use record;
begin
  if new.plan is distinct from 'free' then
    return new;
  end if;

  -- Only gate requests arriving through the public API (anon/authenticated).
  -- The service role (Stripe webhook, crons) and direct SQL stay exempt.
  v_claims := nullif(current_setting('request.jwt.claims', true), '')::json;
  if v_claims is null then
    return new;
  end if;
  v_role := coalesce(v_claims ->> 'role', '');
  if v_role not in ('anon', 'authenticated') then
    return new;
  end if;

  v_email := nullif(v_claims ->> 'email', '');

  -- Pin the stored author email to the authenticated identity (see 20260611000000
  -- for why — the freshness anchor would otherwise be detachable).
  if v_email is not null then
    new.author := coalesce(new.author, '{}'::jsonb) || jsonb_build_object('email', v_email);
  end if;

  v_status := public.sh_free_submission_status(v_email, new.url);
  if not coalesce((v_status ->> 'eligible')::boolean, false) then
    raise exception 'FREE_UNLOCK_REQUIRED: Upvote 3 products to unlock your free launch.'
      using errcode = 'P0001';
  end if;

  v_verified := coalesce((v_status ->> 'backlink_verified')::boolean, false);

  if not v_verified then
    -- The gold check and the backlink-slot bucket follow the server's badge check.
    new.backlink_verified_at := null;

    -- No verified do-follow badge => the launch waits at least 1 week (EST
    -- calendar days, matching the queue's 8 AM EST go-live).
    if new.launch_date is not null
       and new.launch_date < ((now() at time zone 'America/New_York')::date + 7) then
      raise exception 'FREE_DELAY_REQUIRED: Free launches without a verified backlink are scheduled at least 1 week out. Pick a later date or verify your badge first.'
        using errcode = 'P0001';
    end if;

    -- ...and only takes one of the day's no-backlink slots.
    if new.launch_date is not null then
      select * into v_caps from public.sh_free_slot_caps(new.launch_date);
      select * into v_use from public.sh_free_slot_usage(new.launch_date, new.id);
      if v_use.skippers >= v_caps.skip_cap then
        raise exception 'FREE_BACKLINK_SLOTS_ONLY: The no-backlink slots for % are taken. Verify your SubmitHunt badge to launch that day, or pick another date.',
          new.launch_date
          using errcode = 'P0001';
      end if;
    end if;
  end if;

  return new;
end;
$$;

-- BinBuddy schema patch 9: live fullness sensors (ESP32 + ultrasonic). Run once in Supabase > SQL Editor, after patches 1-8. Safe to re-run.
-- UNTESTED against your project: report any error text.
-- How it works: each sensor belongs to one bin and has a secret device key (only its hash is stored). The ESP32 sends the distance
-- it measures (cm) with that key. The app turns distance into a percentage using the sensor's calibration (empty distance, full distance),
-- so changing the calibration instantly re-scales ALL readings, old and new. "Levels" decide what counts as Empty / Normal / Getting full / Full.

create table if not exists public.sensors(
  id serial primary key,
  bin_id int not null unique references public.bins(id) on delete cascade,
  key_hash text not null,
  empty_cm numeric not null default 100 check (empty_cm between 5 and 600),   -- distance to the trash when the can is empty
  full_cm  numeric not null default 10  check (full_cm between 1 and 595),    -- distance to the trash when the can is full
  empty_pct int not null default 15 check (empty_pct between 0 and 98),       -- at or below this = Empty
  warn_pct  int not null default 60 check (warn_pct between 1 and 99),        -- at or above this = Getting full
  full_pct  int not null default 85 check (full_pct between 2 and 100),       -- at or above this = Full (needs emptying)
  last_cm numeric, last_seen timestamptz,
  last_hist timestamptz, last_hist_cm numeric,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  check (empty_cm > full_cm + 2),
  check (empty_pct < warn_pct and warn_pct < full_pct));
create unique index if not exists sensors_key_hash on public.sensors(key_hash);

create table if not exists public.sensor_readings(
  id bigserial primary key,
  sensor_id int not null references public.sensors(id) on delete cascade,
  cm numeric not null,
  at timestamptz not null default now());
create index if not exists sensor_readings_by_sensor on public.sensor_readings(sensor_id, at desc);

alter table public.sensors enable row level security;
alter table public.sensor_readings enable row level security;
revoke all on public.sensors, public.sensor_readings from anon, authenticated;
revoke all on sequence public.sensors_id_seq, public.sensor_readings_id_seq from anon, authenticated;

-- ---------- the ESP32 calls this (no login: the device key is the credential) ----------
create or replace function public.sensor_report(p_key text, p_cm numeric) returns jsonb
language plpgsql security definer set search_path='' as $$
declare s public.sensors%rowtype; h text; pct numeric;
begin
  if p_key is null or length(p_key) < 32 or length(p_key) > 200 then raise exception 'bad_key' using errcode='28000'; end if;
  h := encode(sha256(convert_to(p_key,'utf8')),'hex');
  select * into s from public.sensors where key_hash = h;
  if not found then raise exception 'bad_key' using errcode='28000'; end if;
  if p_cm is null or p_cm < 2 or p_cm > 600 then raise exception 'bad_reading' using errcode='22023'; end if;
  if s.last_seen is not null and now() - s.last_seen < interval '4 seconds' then return jsonb_build_object('ok',true,'skipped',true); end if;
  update public.sensors set last_cm = round(p_cm,1), last_seen = now() where id = s.id;
  -- keep history light: one point a minute, or sooner when the level moves 3 cm or more
  if s.last_hist is null or now() - s.last_hist >= interval '60 seconds' or abs(p_cm - coalesce(s.last_hist_cm,p_cm)) >= 3 then
    insert into public.sensor_readings(sensor_id,cm) values (s.id, round(p_cm,1));
    update public.sensors set last_hist = now(), last_hist_cm = round(p_cm,1) where id = s.id;
    delete from public.sensor_readings where sensor_id = s.id and at < now() - interval '14 days';
  end if;
  pct := greatest(0, least(100, round(((s.empty_cm - p_cm) / (s.empty_cm - s.full_cm) * 100)::numeric, 1)));
  return jsonb_build_object('ok',true,'pct',pct);
end $$;

-- ---------- the app reads these (any signed-in person can see fullness) ----------
create or replace function public.bin_fullness() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode='28000'; end if;
  return jsonb_build_object('now', now(), 'sensors', coalesce((
    select jsonb_agg(jsonb_build_object(
      'id',s.id,'bin_id',s.bin_id,'cm',s.last_cm,'seen',s.last_seen,
      'pct', case when s.last_cm is null then null
                  else greatest(0, least(100, round(((s.empty_cm - s.last_cm) / (s.empty_cm - s.full_cm) * 100)::numeric, 1))) end,
      'empty_cm',s.empty_cm,'full_cm',s.full_cm,'e',s.empty_pct,'w',s.warn_pct,'f',s.full_pct) order by s.id)
    from public.sensors s), '[]'::jsonb));
end $$;

create or replace function public.sensor_history(p_sensor int, p_hours int default 24) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare s public.sensors%rowtype; hrs int := greatest(1, least(coalesce(p_hours,24), 336)); total int; k int;
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode='28000'; end if;
  select * into s from public.sensors where id = p_sensor;
  if not found then return '[]'::jsonb; end if;
  select count(*) into total from public.sensor_readings where sensor_id = s.id and at > now() - make_interval(hours => hrs);
  k := greatest(1, ceil(total / 240.0)::int);
  return coalesce((select jsonb_agg(jsonb_build_object('t', r.at,
            'pct', greatest(0, least(100, round(((s.empty_cm - r.cm) / (s.empty_cm - s.full_cm) * 100)::numeric, 1)))) order by r.at)
          from (select at, cm, row_number() over (order by at) as rn from public.sensor_readings
                where sensor_id = s.id and at > now() - make_interval(hours => hrs)) r
          where r.rn % k = 0), '[]'::jsonb);
end $$;

-- ---------- admin only ----------
create or replace function public.admin_create_sensor(p_bin_id int) returns jsonb
language plpgsql security definer set search_path='' as $$
declare k text; new_id int;
begin
  if not public.is_admin() then raise exception 'not_allowed' using errcode='42501'; end if;
  if not exists (select 1 from public.bins where id = p_bin_id) then raise exception 'no_such_bin' using errcode='22023'; end if;
  if exists (select 1 from public.sensors where bin_id = p_bin_id) then raise exception 'sensor_exists' using errcode='23505'; end if;
  k := replace(gen_random_uuid()::text,'-','') || replace(gen_random_uuid()::text,'-','');   -- 64 hex characters, shown once
  insert into public.sensors(bin_id,key_hash,created_by) values (p_bin_id, encode(sha256(convert_to(k,'utf8')),'hex'), auth.uid()) returning id into new_id;
  return jsonb_build_object('id',new_id,'key',k);
end $$;

create or replace function public.admin_rotate_sensor_key(p_id int) returns jsonb
language plpgsql security definer set search_path='' as $$
declare k text;
begin
  if not public.is_admin() then raise exception 'not_allowed' using errcode='42501'; end if;
  k := replace(gen_random_uuid()::text,'-','') || replace(gen_random_uuid()::text,'-','');
  update public.sensors set key_hash = encode(sha256(convert_to(k,'utf8')),'hex') where id = p_id;
  if not found then raise exception 'no_such_sensor' using errcode='22023'; end if;
  return jsonb_build_object('id',p_id,'key',k);
end $$;

create or replace function public.admin_delete_sensor(p_id int) returns void
language plpgsql security definer set search_path='' as $$
begin
  if not public.is_admin() then raise exception 'not_allowed' using errcode='42501'; end if;
  delete from public.sensors where id = p_id;
end $$;

-- "Set as empty" / "Set as full": the sensor's latest reading becomes 0% / 100%
create or replace function public.admin_calibrate_sensor(p_id int, p_point text) returns void
language plpgsql security definer set search_path='' as $$
declare s public.sensors%rowtype;
begin
  if not public.is_admin() then raise exception 'not_allowed' using errcode='42501'; end if;
  select * into s from public.sensors where id = p_id;
  if not found then raise exception 'no_such_sensor' using errcode='22023'; end if;
  if s.last_cm is null or s.last_seen is null or now() - s.last_seen > interval '5 minutes' then raise exception 'no_recent_reading' using errcode='22023'; end if;
  if p_point = 'empty' then
    if s.last_cm <= s.full_cm + 2 then raise exception 'invalid_calibration' using errcode='22023'; end if;
    update public.sensors set empty_cm = s.last_cm where id = p_id;
  elsif p_point = 'full' then
    if s.last_cm >= s.empty_cm - 2 then raise exception 'invalid_calibration' using errcode='22023'; end if;
    update public.sensors set full_cm = s.last_cm where id = p_id;
  else raise exception 'bad_point' using errcode='22023'; end if;
end $$;

create or replace function public.admin_set_sensor_calibration(p_id int, p_empty numeric, p_full numeric) returns void
language plpgsql security definer set search_path='' as $$
begin
  if not public.is_admin() then raise exception 'not_allowed' using errcode='42501'; end if;
  if p_empty is null or p_full is null or p_empty <= p_full + 2 or p_empty > 600 or p_full < 1 then raise exception 'invalid_calibration' using errcode='22023'; end if;
  update public.sensors set empty_cm = p_empty, full_cm = p_full where id = p_id;
  if not found then raise exception 'no_such_sensor' using errcode='22023'; end if;
end $$;

-- Levels: at or below p_empty = Empty; at or above p_warn = Getting full; at or above p_full = Full. p_all applies them to every sensor.
create or replace function public.admin_set_sensor_levels(p_id int, p_empty int, p_warn int, p_full int, p_all boolean default false) returns void
language plpgsql security definer set search_path='' as $$
begin
  if not public.is_admin() then raise exception 'not_allowed' using errcode='42501'; end if;
  if p_empty is null or p_warn is null or p_full is null or p_empty < 0 or p_empty + 3 > p_warn or p_warn + 3 > p_full or p_full > 100 then raise exception 'bad_levels' using errcode='22023'; end if;
  update public.sensors set empty_pct = p_empty, warn_pct = p_warn, full_pct = p_full where p_all or id = p_id;
  if not found then raise exception 'no_such_sensor' using errcode='22023'; end if;
end $$;

revoke all on function public.sensor_report(text,numeric), public.bin_fullness(), public.sensor_history(int,int), public.admin_create_sensor(int),
  public.admin_rotate_sensor_key(int), public.admin_delete_sensor(int), public.admin_calibrate_sensor(int,text),
  public.admin_set_sensor_calibration(int,numeric,numeric), public.admin_set_sensor_levels(int,int,int,int,boolean) from public, anon, authenticated;
grant execute on function public.sensor_report(text,numeric) to anon, authenticated;
grant execute on function public.bin_fullness(), public.sensor_history(int,int), public.admin_create_sensor(int), public.admin_rotate_sensor_key(int),
  public.admin_delete_sensor(int), public.admin_calibrate_sensor(int,text), public.admin_set_sensor_calibration(int,numeric,numeric),
  public.admin_set_sensor_levels(int,int,int,int,boolean) to authenticated;

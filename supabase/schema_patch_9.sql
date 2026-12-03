-- BinBuddy v21: live bin fullness from an ESP32 + HC-SR04.
-- Run once in: Supabase Dashboard > SQL Editor > New query > paste all > Run.
-- Safe to re-run.
--
-- How it works:
--   1. One row in public.bin_sensors per physical sensor (name + device_key).
--   2. The ESP32 calls bin_sensor_report() every few seconds with its distance
--      reading, using only the public (publishable) key. The function finds the
--      sensor by device_key and stores the newest distance/fill.
--   3. The app reads public.bin_sensors (signed-in users only) and shows "% full".
--   4. Pressing "Calibrate" in the app flips `calibrating`; the *next* report from
--      that sensor stores its distance as `empty_cm` (sensor to bottom of the empty
--      can). fill_pct = (empty_cm - distance_cm) / empty_cm * 100.
--
-- Add your sensor (copy the printed device_key into the firmware):
--   insert into public.bin_sensors(name, device_key)
--   values ('Library trash can', replace(gen_random_uuid()::text,'-',''))
--   returning id, name, device_key;
--
-- Note: a distance reading is a rough proxy for volume. A can with wide items or a
-- liner sticking up reads fuller than it "looks"; treat the percentage as an estimate.

create table if not exists public.bin_sensors(
  id serial primary key,
  name text not null check (char_length(name) between 1 and 40),
  device_key text not null unique check (device_key ~ '^[a-f0-9]{16,64}$'),
  bin_id int references public.bins(id) on delete set null,
  empty_cm numeric(6,2) check (empty_cm > 5),
  distance_cm numeric(6,2),
  fill_pct int check (fill_pct between 0 and 100),
  full_pct int not null default 85 check (full_pct between 50 and 100),
  calibrating boolean not null default false,
  calibrated_at timestamptz,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now());

create index if not exists bin_sensors_key on public.bin_sensors (device_key);

-- ---------- row level security ----------
-- Signed-in people may look; nobody writes the table through the API. The device
-- and the app both go through the functions below.
alter table public.bin_sensors enable row level security;
drop policy if exists "sensors readable" on public.bin_sensors;
create policy "sensors readable" on public.bin_sensors for select to authenticated using (true);

revoke all on public.bin_sensors from anon, authenticated;
grant select on public.bin_sensors to authenticated;

-- ---------- device -> server ----------
-- Called by the ESP32. Executable by `anon` because the device only holds the
-- public key; the device_key in the row is the actual secret.
create or replace function public.bin_sensor_report(p_key text, p_cm numeric)
returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  s public.bin_sensors%rowtype;
  cm numeric;
  pct int;
begin
  if p_key is null or p_cm is null or p_cm <= 0 or p_cm > 500 then
    raise exception 'bad_reading' using errcode='22023';
  end if;
  cm := round(p_cm, 2);

  select * into s from public.bin_sensors where device_key = p_key for update;
  if not found then raise exception 'unknown_sensor' using errcode='22023'; end if;

  -- calibration pass: this reading is the empty-can height
  if s.calibrating then
    update public.bin_sensors
       set empty_cm = cm, distance_cm = cm, fill_pct = 0,
           calibrating = false, calibrated_at = now(), updated_at = now()
     where id = s.id;
    return jsonb_build_object('calibrated', true, 'empty_cm', cm, 'fill_pct', 0, 'full_pct', s.full_pct);
  end if;

  -- not calibrated yet: keep the raw distance so the app can show it
  if s.empty_cm is null then
    update public.bin_sensors set distance_cm = cm, updated_at = now() where id = s.id;
    return jsonb_build_object('calibrated', false, 'needs_calibration', true, 'fill_pct', null, 'full_pct', s.full_pct);
  end if;

  pct := greatest(0, least(100, round(((s.empty_cm - cm) / s.empty_cm) * 100)::int));
  update public.bin_sensors
     set distance_cm = cm, fill_pct = pct, updated_at = now()
   where id = s.id;

  -- keep the matching map bin in sync (map pins don't show it yet, the columns exist for it)
  if s.bin_id is not null then
    update public.bins
       set fill_pct = pct,
           status = case when pct >= s.full_pct then 'full' else 'open' end,
           updated_at = now()
     where id = s.bin_id;
  end if;

  return jsonb_build_object('calibrated', false, 'fill_pct', pct, 'full_pct', s.full_pct, 'empty_cm', s.empty_cm);
end $$;
revoke all on function public.bin_sensor_report(text, numeric) from public, anon, authenticated;
grant execute on function public.bin_sensor_report(text, numeric) to anon, authenticated;

-- ---------- app -> server ----------
-- Start (p_on = true) or cancel a calibration. The sensor picks it up on its next
-- report, so the can has to be empty and the sensor in place when you press it.
create or replace function public.bin_sensor_calibrate(p_id int, p_on boolean default true)
returns jsonb
language plpgsql security definer set search_path='' as $$
declare s public.bin_sensors%rowtype;
begin
  if not public.is_admin() then raise exception 'not_allowed' using errcode='42501'; end if;
  update public.bin_sensors
     set calibrating = coalesce(p_on, false), updated_at = now()
   where id = p_id
   returning * into s;
  if not found then raise exception 'no_such_sensor' using errcode='22023'; end if;
  return jsonb_build_object('id', s.id, 'name', s.name, 'calibrating', s.calibrating);
end $$;
revoke all on function public.bin_sensor_calibrate(int, boolean) from public, anon, authenticated;
grant execute on function public.bin_sensor_calibrate(int, boolean) to authenticated;

-- "Full" warning threshold (default 85%). Also for the admin account only.
create or replace function public.bin_sensor_set_full(p_id int, p_full_pct int)
returns jsonb
language plpgsql security definer set search_path='' as $$
declare s public.bin_sensors%rowtype;
begin
  if not public.is_admin() then raise exception 'not_allowed' using errcode='42501'; end if;
  if p_full_pct is null or p_full_pct not between 50 and 100 then
    raise exception 'bad_percent' using errcode='22023';
  end if;
  update public.bin_sensors set full_pct = p_full_pct, updated_at = now() where id = p_id returning * into s;
  if not found then raise exception 'no_such_sensor' using errcode='22023'; end if;
  return jsonb_build_object('id', s.id, 'full_pct', s.full_pct);
end $$;
revoke all on function public.bin_sensor_set_full(int, int) from public, anon, authenticated;
grant execute on function public.bin_sensor_set_full(int, int) to authenticated;

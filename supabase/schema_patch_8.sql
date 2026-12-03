-- BinBuddy v19: QR + nearby-location verification.
-- Run once in Supabase SQL Editor AFTER schema_patch_5.sql (and patches 6-7 if applicable).
-- Existing QR tokens remain valid. NFC writing/tapping is no longer used by the site.
-- GPS is a practical proximity check, not tamper-proof proof of presence; browser location can be spoofed.
create or replace function public.nfc_checkin(
  p_code text, p_lat double precision, p_lng double precision, p_accuracy double precision
) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  uid uuid := auth.uid();
  c text;
  t public.nfc_tags%rowtype;
  b public.bins%rowtype;
  d double precision;
begin
  if uid is null then raise exception 'not_authenticated' using errcode='28000'; end if;
  if p_lat is null or p_lng is null or p_accuracy is null
     or p_lat not between -90 and 90 or p_lng not between -180 and 180
     or p_accuracy < 0 or p_accuracy > 75 then
    raise exception 'poor_accuracy' using errcode='22023';
  end if;
  c := lower(regexp_replace(coalesce(p_code,''),'[^A-Za-z0-9]','','g'));
  if (select count(*) from public.nfc_checkins where user_id=uid and created_at > now()-interval '1 hour') >= 60 then
    raise exception 'rate_limited' using errcode='54000';
  end if;
  select * into t from public.nfc_tags where code=c and active;
  if not found then raise exception 'unknown_tag' using errcode='22023'; end if;
  select * into b from public.bins where id=t.bin_id;
  if not found or b.lat is null or b.lng is null then raise exception 'unknown_tag' using errcode='22023'; end if;
  -- Haversine distance in meters; 120 m campus radius.
  d := 2 * 6371000 * asin(sqrt(
    power(sin(radians(p_lat-b.lat)/2),2) +
    cos(radians(b.lat))*cos(radians(p_lat))*power(sin(radians(p_lng-b.lng)/2),2)
  ));
  if d > 120 then raise exception 'too_far' using errcode='22023'; end if;
  insert into public.nfc_checkins(user_id,tag_id) values (uid,t.id);
  return jsonb_build_object('bin_name',b.name,'category',b.category,'distance_m',round(d::numeric,1));
end $$;
revoke all on function public.nfc_checkin(text,double precision,double precision,double precision) from public, anon, authenticated;
grant execute on function public.nfc_checkin(text,double precision,double precision,double precision) to authenticated;

-- Keep the old one-argument endpoint inaccessible to clients so a QR cannot be checked in without GPS.
revoke all on function public.nfc_checkin(text) from public, anon, authenticated;


-- Campus-wide totals for the public-facing impact panel. These are scanned-item counts,
-- not independently verified disposal weights or volumes.
create or replace function public.campus_stats() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
  tz text := public.setting('timezone');
  d0 timestamptz := ((now() at time zone tz)::date)::timestamp at time zone tz;
  w0 timestamptz := date_trunc('week', now() at time zone tz) at time zone tz;
  m0 timestamptz := date_trunc('month', now() at time zone tz) at time zone tz;
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode='28000'; end if;
  return jsonb_build_object(
    'items_today',(select count(*) from public.scans where created_at>=d0),
    'items_week',(select count(*) from public.scans where created_at>=w0),
    'items_month',(select count(*) from public.scans where created_at>=m0),
    'items_all_time',(select count(*) from public.scans),
    'students_active_week',(select count(distinct user_id) from public.scans where created_at>=w0),
    'by_bin_type_all_time',coalesce((select jsonb_object_agg(bin_type,n) from
      (select i.bin_type,count(*) n from public.scans s join public.items i on i.key=s.item_key group by i.bin_type) q),'{}'::jsonb),
    'by_material_month',coalesce((select jsonb_object_agg(material,n) from
      (select i.material,count(*) n from public.scans s join public.items i on i.key=s.item_key where s.created_at>=m0 group by i.material) q),'{}'::jsonb));
end $$;

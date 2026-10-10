-- MuaBook — à coller en une fois dans Supabase → SQL Editor → Run (10 octobre 2026)
-- Contient : notifications sur le téléphone + prix en francs suisses. Rejouable sans risque.

create table if not exists public.push_subscriptions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  endpoint   text not null unique check (endpoint like 'https://%' and length(endpoint) < 1000),
  p256dh     text not null check (length(p256dh) < 200),
  auth       text not null check (length(auth) < 100),
  user_agent text check (length(user_agent) < 300),
  created_at timestamptz not null default now()
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;

drop policy if exists push_select_own on public.push_subscriptions;
drop policy if exists push_insert_own on public.push_subscriptions;
drop policy if exists push_delete_own on public.push_subscriptions;
create policy push_select_own on public.push_subscriptions for select to authenticated using ((select auth.uid()) = user_id);
create policy push_insert_own on public.push_subscriptions for insert to authenticated with check ((select auth.uid()) = user_id);
create policy push_delete_own on public.push_subscriptions for delete to authenticated using ((select auth.uid()) = user_id);
grant select, insert, delete on public.push_subscriptions to authenticated;

-- Un appareil qui change de compte : l'ancien abonnement est remplacé (l'adresse d'envoi est unique)
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_ua text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Connexion requise' using errcode = '42501'; end if;
  insert into push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth, left(p_ua, 290))
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth,
    user_agent = excluded.user_agent, created_at = now();
end $$;
revoke all on function public.save_push_subscription(text, text, text, text) from public, anon;
grant execute on function public.save_push_subscription(text, text, text, text) to authenticated;

alter table public.artists add column if not exists currency text not null default 'EUR';
alter table public.artists drop constraint if exists artists_currency_check;
alter table public.artists add constraint artists_currency_check check (currency in ('EUR', 'CHF'));
alter table public.quotes add column if not exists currency text not null default 'EUR';
alter table public.quotes drop constraint if exists quotes_currency_check;
alter table public.quotes add constraint quotes_currency_check check (currency in ('EUR', 'CHF'));

-- Vue publique : la devise s'ajoute en fin de liste (les colonnes existantes ne bougent pas)
create or replace view public.artists_public as
 SELECT a.id, a.slug,
    COALESCE(NULLIF(a.display_name, ''::text), p.full_name) AS display_name,
    p.avatar_url, p.city, p.region, a.bio, a.is_verified, a.rating_avg, a.review_count, a.price_from,
    a.specialties, a.instagram, a.tiktok, a.youtube, a.website, a.created_at, a.profile_settings,
    ( SELECT COALESCE(json_agg(json_build_object('url', ph.url, 'caption', ph.caption) ORDER BY ph.created_at), '[]'::json)
       FROM artist_photos ph WHERE ph.artist_id = a.id) AS photos,
    p.lat, p.lng,
    a.currency
   FROM artists a LEFT JOIN profiles p ON p.user_id = a.user_id
  WHERE a.is_active = true;

-- Devis : la devise est fixée à la création, d'après la fiche de la maquilleuse
create or replace function public.quotes_set_currency() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.artist_id is not null then
    select coalesce(a.currency, 'EUR') into new.currency from artists a where a.id = new.artist_id;
  end if;
  new.currency := coalesce(new.currency, 'EUR');
  return new;
end $$;
drop trigger if exists trg_quotes_currency on public.quotes;
create trigger trg_quotes_currency before insert on public.quotes
  for each row execute function public.quotes_set_currency();

create or replace function public.get_quote_by_token(p_token text)
 returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare q jsonb;
begin
  select to_jsonb(x) into q from (
    select id, quote_number, status,
           mua_name, mua_siret, mua_address, mua_email, mua_phone, mua_logo_url,
           client_name, client_email, client_phone, event_address, event_date,
           items, travel_distance_km, travel_rate_cents, deposit_cents,
           payment_terms, vat_exempt, vat_rate,
           subtotal_cents, vat_cents, total_cents,
           signature_data, signed_at, signed_name,
           notes, valid_until, created_at, currency
    from quotes where share_token = p_token limit 1
  ) x;
  return q;
end; $function$;

create or replace function public.my_quotes()
 returns jsonb language sql stable security definer set search_path to 'public' as $function$
  select coalesce(jsonb_agg(x order by x.created_at desc), '[]'::jsonb) from (
    select q.id, q.quote_number, q.status, q.total_cents, q.created_at,
           q.event_date, q.signed_at, q.mua_name, q.share_token, q.artist_id, q.currency,
           a.slug as artist_slug,
           exists (select 1 from reviews r where r.quote_id = q.id) as reviewed,
           (q.status = 'signed'
             and coalesce(q.event_date, q.signed_at + interval '1 day') <= now()
             and not exists (select 1 from reviews r where r.quote_id = q.id)) as can_review
    from quotes q
    left join artists a on a.id = q.artist_id
    where lower(trim(q.client_email)) = (select lower(email) from auth.users
                                         where id = (select auth.uid()) and email_confirmed_at is not null)
      and q.status in ('sent', 'signed')
  ) x;
$function$;

create or replace function public.get_by_token(p_token text)
 returns jsonb language plpgsql stable security definer set search_path to 'public' as $function$
declare r booking_requests%rowtype; b bookings%rowtype; v_artist jsonb; q quotes%rowtype;
begin
  if p_token is null or length(p_token) < 32 then return null; end if;
  select * into r from booking_requests where access_token = p_token;
  if found then
    select jsonb_build_object('id', a.id, 'name', coalesce(nullif(a.display_name, ''), p.full_name), 'slug', a.slug, 'city', p.city, 'currency', a.currency,
             'photo', (select ph.url from artist_photos ph where ph.artist_id = a.id order by ph.created_at limit 1))
      into v_artist from artists a left join profiles p on p.user_id = a.user_id where a.id = r.artist_id;
    if r.quote_id is not null then select * into q from quotes where id = r.quote_id; end if;
    return jsonb_build_object('kind', 'request', 'status', r.status, 'created_at', r.created_at, 'event_date', r.event_date,
      'address', r.event_address, 'note', r.note, 'services', r.services_snapshot,
      'first_name', split_part(coalesce(r.client_name, ''), ' ', 1), 'email', r.client_email, 'artist', v_artist,
      'quote', case when q.id is null or q.status not in ('sent', 'signed') then null
                    else jsonb_build_object('status', q.status, 'token', q.share_token, 'total_cents', q.total_cents, 'number', q.quote_number, 'currency', q.currency) end);
  end if;
  select * into b from bookings where access_token = p_token;
  if found then
    select jsonb_build_object('id', a.id, 'name', coalesce(nullif(a.display_name, ''), p.full_name), 'slug', a.slug, 'city', p.city, 'currency', a.currency,
             'photo', (select ph.url from artist_photos ph where ph.artist_id = a.id order by ph.created_at limit 1))
      into v_artist from artists a left join profiles p on p.user_id = a.user_id where a.id = b.artist_id;
    return jsonb_build_object('kind', 'booking', 'status', b.status, 'created_at', b.created_at, 'date', b.date, 'time', b.time_slot,
      'address', b.address, 'note', b.note, 'first_name', split_part(coalesce(b.client_name, ''), ' ', 1), 'email', b.client_email,
      'artist', v_artist,
      'service', (select jsonb_build_object('id', s.id, 'name', s.name, 'price_cents', s.price_cents, 'duration_min', s.duration_min) from services s where s.id = b.service_id));
  end if;
  return null;
end $function$;

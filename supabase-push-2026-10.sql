-- ══════════════════════════════════════════════════════════════════════
-- MuaBook — Notifications sur le téléphone (Web Push), 10 octobre 2026
-- Une ligne par appareil abonné. Seule la personne connectée voit et gère ses abonnements ;
-- l'envoi se fait côté serveur (clé de service), jamais depuis le navigateur.
-- Rejouable sans risque.
-- ══════════════════════════════════════════════════════════════════════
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

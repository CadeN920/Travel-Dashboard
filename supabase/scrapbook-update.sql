-- Scrapbook update for an existing Open Atlas (Wanderlog) project. Run once in
-- Supabase: SQL Editor -> New query -> paste -> Run. Safe to run more than once.
-- Needs encryption-update.sql to have been run first (it adds share_data).
--
-- What it adds:
--   * scrap_items: the scrapbook, so family can see it through the family link
--     and it is backed up off the phone. Every photo and note is encrypted in
--     the browser before upload, with a key that is only in the trip and in
--     the family link itself (after the '#'). The database stores only
--     scrambled data it can't open.
--   * Two functions the family link uses to read the scrapbook.
--   * A tighter family link for unencrypted trips: it now also leaves out
--     booking addresses, your hidden Discover picks and the link keys.
--
-- Space: a photo takes about 250 KB here. The free Supabase plan has 500 MB,
-- room for roughly 1,500 photos alongside the trip.

create table if not exists public.scrap_items (
  id text primary key check (length(id) between 4 and 40),
  trip_id uuid not null references public.trips (id) on delete cascade,
  meta jsonb not null,   -- sealed: kind, city, date, caption or text, favorite
  thumb text,            -- sealed small photo for the wall
  photo text,            -- sealed photo for full-screen viewing
  updated_at timestamptz not null default now(),
  check (octet_length(coalesce(photo, '')) < 2000000),
  check (octet_length(coalesce(thumb, '')) < 300000)
);
create index if not exists scrap_items_trip on public.scrap_items (trip_id);

alter table public.scrap_items enable row level security;
revoke all on public.scrap_items from anon, authenticated;
grant select, insert, update, delete on public.scrap_items to authenticated;

drop policy if exists "Trip owners and editors use the scrapbook" on public.scrap_items;
create policy "Trip owners and editors use the scrapbook" on public.scrap_items
  for all to authenticated
  using (public.owns_trip(trip_id) or public.is_trip_editor(trip_id))
  with check (public.owns_trip(trip_id) or public.is_trip_editor(trip_id));

-- Family link: the list of items (sealed) for the trip with this share token.
create or replace function public.get_shared_scrapbook(token text)
returns table (id text, meta jsonb, updated_at timestamptz)
language sql stable security definer set search_path = public as $$
  select s.id, s.meta, s.updated_at
  from scrap_items s join trips t on t.id = s.trip_id
  where token is not null and t.share_token = token
  order by s.updated_at desc
  limit 5000;
$$;

-- Family link: sealed photos for some items ('thumb' or 'photo'), at most 40 at a time.
create or replace function public.get_shared_scrap_blobs(token text, ids text[], col text)
returns table (id text, blob text)
language sql stable security definer set search_path = public as $$
  select s.id, case when col = 'photo' then s.photo else s.thumb end
  from scrap_items s join trips t on t.id = s.trip_id
  where token is not null and t.share_token = token
    and s.id = any (ids[1:40]);
$$;

-- Family link for unencrypted trips (encrypted trips already get a filtered,
-- sealed snapshot made in the browser).
create or replace function public.get_shared_trip(token text) returns jsonb
language sql stable security definer set search_path = public as $$
  select case
    when share_data is not null then share_data
    when data ? 'enc' then null
    else (data - 'todos' - 'todoState' - 'profile' - 'wishlist' - 'notForMe' - 'money'
               - 'asiaPlan' - 'planSync' - 'shareKey' - 'scrapKey')
      || jsonb_build_object('bookings', coalesce((
           select jsonb_agg(b - 'confirmation' - 'link' - 'notes' - 'address')
           from jsonb_array_elements(coalesce(data -> 'bookings', '[]'::jsonb)) as b
         ), '[]'::jsonb))
  end
  from trips
  where token is not null and share_token = token;
$$;

-- Lets the app check this update has been applied.
create or replace function public.wanderlog_schema_version() returns int
language sql immutable as $$ select 4 $$;

grant execute on function public.get_shared_trip(text), public.wanderlog_schema_version(),
  public.get_shared_scrapbook(text), public.get_shared_scrap_blobs(text, text[], text) to anon, authenticated;

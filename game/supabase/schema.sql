-- 4chits database setup (Stage B). Paste this whole file into Supabase > SQL Editor > New query > Run.
-- Safe to run once on a fresh project. It creates: profiles, saved matches, a leaderboard, and account deletion.

-- ============ Profiles (one per signed-in user) ============
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 20),
  avatar_url text,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

-- Anyone can read names/photos (they appear on the leaderboard). Emails are NOT stored here.
create policy "profiles are readable by everyone" on public.profiles
  for select using (true);

-- People can only change their own profile (name). There is no insert/delete policy on purpose:
-- profiles are created by the trigger below and removed by delete_my_account().
create policy "users update their own profile" on public.profiles
  for update using (auth.uid() = id) with check (auth.uid() = id);

-- Create the profile automatically the first time someone signs in (name + photo from Google/Facebook).
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name, avatar_url)
  values (
    new.id,
    left(coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
                  nullif(trim(new.raw_user_meta_data ->> 'name'), ''),
                  'Player'), 20),
    coalesce(new.raw_user_meta_data ->> 'avatar_url', new.raw_user_meta_data ->> 'picture')
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ============ Saved matches ============
create table public.matches (
  id uuid primary key default gen_random_uuid(),
  room_code text not null,
  rounds int not null,
  sudden_death boolean not null default false,
  finished_at timestamptz not null default now()
);

create table public.match_players (
  match_id uuid not null references public.matches (id) on delete cascade,
  seat int not null check (seat between 0 and 3),
  user_id uuid references public.profiles (id) on delete set null, -- null = guest
  display_name text not null,
  score int not null,
  won boolean not null default false,
  primary key (match_id, seat)
);

create index match_players_user_idx on public.match_players (user_id);

alter table public.matches enable row level security;
alter table public.match_players enable row level security;

-- "Did the signed-in user play in this match?" (security definer avoids a policy loop)
create function public.i_played(m uuid) returns boolean
language sql security definer stable set search_path = public as $$
  select exists (select 1 from public.match_players where match_id = m and user_id = auth.uid());
$$;

-- People can read only the matches they played in (and everyone's score in those matches).
-- Nobody can write from the website: only the game server (service role key) saves matches.
create policy "read my matches" on public.matches
  for select using (public.i_played(id));
create policy "read players of my matches" on public.match_players
  for select using (public.i_played(match_id));

-- ============ Leaderboard (public: names + points only) ============
create view public.leaderboard as
select
  p.id as user_id,
  p.display_name,
  p.avatar_url,
  sum(mp.score)::int as total_points,
  count(*)::int as matches,
  (count(*) filter (where mp.won))::int as wins,
  (rank() over (order by sum(mp.score) desc))::int as rank
from public.match_players mp
join public.profiles p on p.id = mp.user_id
group by p.id, p.display_name, p.avatar_url;

grant select on public.leaderboard to anon, authenticated;

-- ============ Delete my account ============
-- Removes the profile and sign-in; past matches stay for the other players but show "Deleted player".
create function public.delete_my_account() returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'Not signed in';
  end if;
  update public.match_players set display_name = 'Deleted player' where user_id = auth.uid();
  delete from auth.users where id = auth.uid();
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

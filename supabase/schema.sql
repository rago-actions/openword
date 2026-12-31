-- 1. PROFILES (extends Supabase auth.users)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null,
  reminder_time time default '07:00:00',
  timezone text default 'Asia/Kolkata',
  reminders_enabled boolean default true,
  current_streak int default 0,
  created_at timestamptz default now()
);

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    -- Google sends full_name/name; Apple sends no name in the token (app saves it after sign-in).
    -- Never fall back to the email prefix: Apple relay addresses are random strings,
    -- and Carecell mates should not see anyone's email.
    coalesce(
      nullif(trim(new.raw_user_meta_data->>'full_name'), ''),
      nullif(trim(new.raw_user_meta_data->>'name'), ''),
      'Member'
    )
  );
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- Self-service account deletion RPC (required for Apple App Store & Google Play compliance)
create or replace function public.delete_own_account()
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;
  delete from auth.users where id = auth.uid();
end;
$$;

revoke all on function public.delete_own_account() from public;
grant execute on function public.delete_own_account() to authenticated;

-- 2. PUSH TOKENS
create table if not exists public.push_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  expo_push_token text not null unique,
  platform text check (platform in ('ios', 'android')),
  updated_at timestamptz default now()
);

-- 3. CARECELLS
create table if not exists public.carecells (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  join_code text not null unique,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz default now()
);

-- 4. CARECELL MEMBERS
create table if not exists public.carecell_members (
  carecell_id uuid not null references public.carecells(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text default 'member' check (role in ('leader', 'member')),
  joined_at timestamptz default now(),
  primary key (carecell_id, user_id)
);

-- 5. READING PROGRESS (client explicitly passes local year/month/day)
create table if not exists public.reading_progress (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  year int not null check (year between 2024 and 2100),
  month int not null check (month between 1 and 12),
  day int not null check (day between 1 and 31),
  note text,
  completed_at timestamptz default now(),
  unique (user_id, year, month, day)
);

-- 6. ENCOURAGEMENTS (1 encouragement per sender -> receiver per day per Carecell)
create table if not exists public.encouragements (
  id uuid primary key default gen_random_uuid(),
  carecell_id uuid not null references public.carecells(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  receiver_id uuid not null references public.profiles(id) on delete cascade,
  year int not null check (year between 2024 and 2100),
  month int not null check (month between 1 and 12),
  day int not null check (day between 1 and 31),
  created_at timestamptz default now(),
  unique (carecell_id, sender_id, receiver_id, year, month, day)
);

alter table public.profiles enable row level security;
alter table public.push_tokens enable row level security;
alter table public.carecells enable row level security;
alter table public.carecell_members enable row level security;
alter table public.reading_progress enable row level security;
alter table public.encouragements enable row level security;

create or replace function public.shares_carecell_with(target_user_id uuid)
returns boolean language sql security definer stable as $$
  select exists (
    select 1
    from public.carecell_members m1
    join public.carecell_members m2 on m1.carecell_id = m2.carecell_id
    where m1.user_id = auth.uid()
      and m2.user_id = target_user_id
  );
$$;

create policy "Read own or carecell mate profile"
  on public.profiles for select
  using (auth.uid() = id or public.shares_carecell_with(id));

create policy "Update own profile"
  on public.profiles for update
  using (auth.uid() = id);

create policy "Manage own push tokens"
  on public.push_tokens for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Helper: is the current user a member of a given Carecell (definer => no RLS recursion)
create or replace function public.is_carecell_member(target_carecell_id uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select exists (
    select 1
    from public.carecell_members
    where carecell_id = target_carecell_id
      and user_id = auth.uid()
  );
$$;

-- Members only: join codes are never readable by non-members
create policy "Members read their carecells"
  on public.carecells for select
  using (public.is_carecell_member(id));

-- No INSERT policies on carecells / carecell_members:
-- creating and joining go through create_carecell() / join_carecell() below,
-- so clients cannot pick their own role or skip the join code.

create policy "View own carecell roster"
  on public.carecell_members for select
  using (public.is_carecell_member(carecell_id));

create policy "Leave a carecell"
  on public.carecell_members for delete
  using (auth.uid() = user_id);

create policy "Read own or carecell progress"
  on public.reading_progress for select
  using (auth.uid() = user_id or public.shares_carecell_with(user_id));

create policy "Log own reading"
  on public.reading_progress for insert
  with check (auth.uid() = user_id);

create policy "Update own reading"
  on public.reading_progress for update
  using (auth.uid() = user_id);

create policy "Uncheck own reading"
  on public.reading_progress for delete
  using (auth.uid() = user_id);

create policy "Send encouragement to carecell mate"
  on public.encouragements for insert
  with check (
    auth.uid() = sender_id
    and auth.uid() <> receiver_id
    and public.shares_carecell_with(receiver_id)
  );

create policy "View own encouragements"
  on public.encouragements for select
  using (auth.uid() = sender_id or auth.uid() = receiver_id);

-- Helper: check if current user is a leader of a given Carecell
create or replace function public.is_carecell_leader(target_carecell_id uuid)
returns boolean language sql security definer stable as $$
  select exists (
    select 1
    from public.carecell_members
    where carecell_id = target_carecell_id
      and user_id = auth.uid()
      and role = 'leader'
  );
$$;

-- Leaders can rename their Carecell
create policy "Leaders can update carecell"
  on public.carecells for update
  using (public.is_carecell_leader(id))
  with check (public.is_carecell_leader(id));

-- Leaders can remove accidental joiners from their Carecell
create policy "Leaders can remove carecell members"
  on public.carecell_members for delete
  using (public.is_carecell_leader(carecell_id));

-- Safe leave RPC: promotes oldest remaining member if the last leader leaves, or deletes empty Carecell
create or replace function public.leave_carecell_safely(target_carecell_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  next_leader_id uuid;
  remaining_leaders int;
  remaining_members int;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;

  delete from public.carecell_members
  where carecell_id = target_carecell_id
    and user_id = auth.uid();

  select count(*) into remaining_members
  from public.carecell_members
  where carecell_id = target_carecell_id;

  if remaining_members = 0 then
    delete from public.carecells where id = target_carecell_id;
    return;
  end if;

  select count(*) into remaining_leaders
  from public.carecell_members
  where carecell_id = target_carecell_id
    and role = 'leader';

  if remaining_leaders = 0 then
    select user_id into next_leader_id
    from public.carecell_members
    where carecell_id = target_carecell_id
    order by joined_at asc
    limit 1;

    if next_leader_id is not null then
      update public.carecell_members
      set role = 'leader'
      where carecell_id = target_carecell_id
        and user_id = next_leader_id;
    end if;
  end if;
end;
$$;

revoke all on function public.leave_carecell_safely(uuid) from public;
grant execute on function public.leave_carecell_safely(uuid) to authenticated;

-- Create a Carecell: server generates the join code and makes the caller its leader
create or replace function public.create_carecell(p_name text)
returns public.carecells language plpgsql security definer set search_path = public as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; -- 32 chars, no 0/O/1/I
  code text;
  b bytea;
  cell public.carecells;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;
  if coalesce(trim(p_name), '') = '' then
    raise exception 'Carecell name is required';
  end if;

  for attempt in 1..5 loop
    b := uuid_send(gen_random_uuid()); -- CSPRNG-backed bytes
    code := '';
    for i in 0..5 loop
      code := code || substr(alphabet, (get_byte(b, i) % 32) + 1, 1);
    end loop;
    begin
      insert into public.carecells (name, join_code, created_by)
      values (trim(p_name), code, auth.uid())
      returning * into cell;
      exit;
    exception when unique_violation then
      cell := null;
    end;
  end loop;

  if cell.id is null then
    raise exception 'Could not generate a unique join code, try again';
  end if;

  insert into public.carecell_members (carecell_id, user_id, role)
  values (cell.id, auth.uid(), 'leader');

  return cell;
end;
$$;

revoke all on function public.create_carecell(text) from public;
grant execute on function public.create_carecell(text) to authenticated;

-- Join a Carecell by code: always joins as 'member'
create or replace function public.join_carecell(p_code text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  target_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;

  select id into target_id
  from public.carecells
  where join_code = upper(trim(p_code));

  if target_id is null then
    return null;
  end if;

  insert into public.carecell_members (carecell_id, user_id, role)
  values (target_id, auth.uid(), 'member')
  on conflict (carecell_id, user_id) do nothing;

  return target_id;
end;
$$;

revoke all on function public.join_carecell(text) from public;
grant execute on function public.join_carecell(text) to authenticated;

-- Run this in the Supabase SQL Editor
-- Creates games + messages tables and enables Realtime for live moves & chat

create table if not exists public.games (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz default now(),
  player_x text,
  player_o text,
  current_turn text default 'X' check (current_turn in ('X', 'O')),
  winner text check (winner in ('X', 'O', 'draw')),
  status text default 'active' check (status in ('active', 'finished')),
  squares jsonb default '[]'::jsonb
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  game_id uuid references public.games(id) on delete cascade,
  author text not null,
  content text not null,
  created_at timestamptz default now()
);

-- No auth / no referral code: public read & write for demo
alter table public.games enable row level security;
alter table public.messages enable row level security;

create policy "games are publicly readable"
  on public.games for select
  to public
  using (true);

create policy "games are publicly writable"
  on public.games for all
  to public
  with check (true);

create policy "messages are publicly readable"
  on public.messages for select
  to public
  using (true);

create policy "messages are publicly writable"
  on public.messages for all
  to public
  with check (true);

-- Enable Realtime so moves and chat broadcast live
alter publication supabase_realtime add table public.games;
alter publication supabase_realtime add table public.messages;

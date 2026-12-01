-- Run this in the Supabase SQL Editor
-- Creates the games table and enables Realtime for live moves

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

-- Let anyone read/write games (no auth/referral needed for this demo)
alter table public.games enable row level security;

create policy "games are publicly readable"
  on public.games for select
  to public
  using (true);

create policy "games are publicly writable"
  on public.games for all
  to public
  with check (true);

-- Enable Realtime so moves broadcast live to the opponent
alter publication supabase_realtime add table public.games;

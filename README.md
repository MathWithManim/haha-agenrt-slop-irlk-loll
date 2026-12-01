# Tic Tac Toe Online

Vite + React + TypeScript frontend with Supabase backend (PostgreSQL + Realtime).

## Backend (database)

Supabase is the recommended backend for this: generous free tier, unlimited reads/writes within quotas, built-in Realtime for live moves, and row-level security so no referral code or auth is needed to play.

1. Create a free project at [supabase.com](https://supabase.com).
2. Copy `.env.example` to `.env` and fill in your project URL and anon key.
3. Run the SQL in `schema.sql` in the Supabase SQL editor to create the `games` table and enable Realtime.

## Develop

```bash
npm install
npm run dev
```

Open the printed local URL and share it — anyone can join a game by ID with no signup.

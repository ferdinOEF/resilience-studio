-- Saved comparisons of the shared workspace (Scenarios screen). Additive: nothing existing changes.

create table if not exists saved_comparisons (
  id text primary key,
  created_at timestamptz not null,
  name text not null,
  -- the comparison's two sides and what was on screen
  record jsonb not null
);

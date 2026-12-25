create table if not exists public.recipes (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  source_url text,
  source_type text not null default 'website',
  category text not null default 'Uncategorized',
  description text,
  prep_minutes integer,
  cook_minutes integer,
  servings numeric,
  ingredients jsonb not null default '[]'::jsonb,
  instructions jsonb not null default '[]'::jsonb,
  notes text,
  created_at timestamptz not null default now(),
  needs_review boolean not null default false,
  import_id text unique,
  image_url text,
  image_kind text check (image_kind in ('link','ai','upload'))
);
alter table public.recipes enable row level security;
-- Intentionally public read/write: user explicitly requested no login or access protection.
create policy "Public can read recipes" on public.recipes for select using (true);
create policy "Public can add recipes" on public.recipes for insert with check (true);
create policy "Public can update recipes" on public.recipes for update using (true) with check (true);
create policy "Public can delete recipes" on public.recipes for delete using (true);

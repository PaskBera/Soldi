-- =============================================================
--  Soldi · schema del database (Supabase / PostgreSQL)
--  Incolla tutto questo file in Supabase → SQL Editor → Run.
--  Si può rieseguire senza problemi.
-- =============================================================

create extension if not exists pgcrypto;

-- ---------- Impostazioni utente ----------
create table if not exists public.settings (
  user_id        uuid primary key references auth.users(id) on delete cascade default auth.uid(),
  savings_pct    numeric not null default 20,          -- % fissa delle entrate da risparmiare
  savings_start  numeric not null default 0,           -- saldo risparmi iniziale
  start_month    text,                                 -- 'YYYY-MM' da cui iniziare a contare i risparmi
  ingest_token   uuid not null default gen_random_uuid(), -- chiave segreta per Comandi Rapidi
  created_at     timestamptz not null default now()
);

-- carta di credito: nome in Wallet, plafond e giorno in cui il conto paga le spese del mese prima
alter table public.settings add column if not exists cc_name text;
alter table public.settings add column if not exists cc_limit numeric not null default 0;
alter table public.settings add column if not exists cc_debit_day int not null default 15;

-- ---------- Categorie ----------
create table if not exists public.categories (
  id        uuid primary key default gen_random_uuid(),
  user_id   uuid not null references auth.users(id) on delete cascade default auth.uid(),
  name      text not null,
  kind      text not null check (kind in ('expense','income')),
  icon      text not null default 'tag',
  color     text not null default '#7F77DD',
  sort      int  not null default 0,
  unique (user_id, name, kind)
);

-- ---------- Spese ricorrenti (affitto, abbonamenti, bollette...) ----------
create table if not exists public.recurring (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users(id) on delete cascade default auth.uid(),
  name          text not null,
  amount        numeric not null check (amount >= 0),
  kind          text not null default 'expense' check (kind in ('expense','income')),
  category_id   uuid references public.categories(id) on delete set null,
  day_of_month  int  not null default 1 check (day_of_month between 1 and 31),
  active        boolean not null default true,
  created_at    timestamptz not null default now()
);

-- ---------- Movimenti ----------
create table if not exists public.transactions (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references auth.users(id) on delete cascade default auth.uid(),
  date             timestamptz not null default now(),
  amount           numeric not null check (amount >= 0),
  kind             text not null check (kind in ('expense','income')),
  category_id      uuid references public.categories(id) on delete set null,
  description      text,
  card             text,
  source           text not null default 'manual',
  recurring_id     uuid references public.recurring(id) on delete set null,
  recurring_month  text,
  needs_review     boolean not null default false,
  created_at       timestamptz not null default now(),
  unique (recurring_id, recurring_month)
);
-- origine del movimento (aggiunto 'import' per gli estratti conto della banca)
alter table public.transactions drop constraint if exists transactions_source_check;
alter table public.transactions add constraint transactions_source_check
  check (source in ('manual','wallet','recurring','import'));
create index if not exists transactions_user_date on public.transactions (user_id, date desc);

-- ---------- Regole: esercente → categoria (per Apple Pay) ----------
create table if not exists public.category_rules (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users(id) on delete cascade default auth.uid(),
  pattern      text not null,
  category_id  uuid not null references public.categories(id) on delete cascade,
  unique (user_id, pattern)
);

-- ---------- Investimenti ----------
create table if not exists public.holdings (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references auth.users(id) on delete cascade default auth.uid(),
  name              text not null,
  symbol            text,                       -- ticker Yahoo Finance: AAPL, VWCE.DE, ENI.MI, BTC-EUR
  kind              text not null default 'stock' check (kind in ('stock','etf','crypto')),
  quantity          numeric not null default 0,
  avg_cost          numeric not null default 0, -- prezzo medio di carico in EUR per unità
  last_price        numeric,                    -- ultimo prezzo in EUR
  price_updated_at  timestamptz,
  created_at        timestamptz not null default now()
);

-- ---------- Obiettivi di risparmio ----------
create table if not exists public.goals (
  id        uuid primary key default gen_random_uuid(),
  user_id   uuid not null references auth.users(id) on delete cascade default auth.uid(),
  name      text not null,
  target    numeric not null check (target > 0),
  sort      int not null default 0
);

-- ---------- Conti risparmio (Trade Republic, salvadanaio...) ----------
-- Versamenti e prelievi sono spostamenti tra i propri conti; gli interessi sono anche un'entrata.
create table if not exists public.savings_accounts (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade default auth.uid(),
  name        text not null,
  rate        numeric not null default 0,
  icon        text not null default 'building-bank',
  sort        int not null default 0,
  created_at  timestamptz not null default now()
);
create table if not exists public.savings_moves (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users(id) on delete cascade default auth.uid(),
  account_id      uuid not null references public.savings_accounts(id) on delete cascade,
  date            timestamptz not null default now(),
  amount          numeric not null,
  kind            text not null check (kind in ('deposit','withdraw','interest','adjust')),
  note            text,
  transaction_id  uuid references public.transactions(id) on delete set null,
  created_at      timestamptz not null default now()
);
create index if not exists savings_moves_account on public.savings_moves (account_id, date desc);

-- ---------- Sicurezza: ognuno vede solo i propri dati ----------
do $$
declare t text;
begin
  foreach t in array array['settings','categories','recurring','transactions','category_rules','holdings','goals','savings_accounts','savings_moves'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "own rows" on public.%I', t);
    execute format('create policy "own rows" on public.%I for all to authenticated
                    using (user_id = auth.uid()) with check (user_id = auth.uid())', t);
  end loop;
end $$;

-- ---------- Permessi sulle tabelle (i progetti Supabase recenti non li danno più in automatico) ----------
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on
  public.settings, public.categories, public.recurring, public.transactions,
  public.category_rules, public.holdings, public.goals, public.savings_accounts, public.savings_moves
to authenticated;

-- ---------- Primo avvio: impostazioni + categorie di base ----------
create or replace function public.init_user()
returns void
language plpgsql
security invoker
set search_path = public
as $$
begin
  insert into settings (user_id, start_month)
  values (auth.uid(), to_char(now() at time zone 'Europe/Rome', 'YYYY-MM'))
  on conflict (user_id) do nothing;

  if not exists (select 1 from categories where user_id = auth.uid()) then
    insert into categories (user_id, name, kind, icon, color, sort) values
      (auth.uid(), 'Affitto',      'expense', 'home',            '#534AB7', 1),
      (auth.uid(), 'Spesa',        'expense', 'shopping-cart',   '#1D9E75', 2),
      (auth.uid(), 'Bollette',     'expense', 'bolt',            '#BA7517', 3),
      (auth.uid(), 'Abbonamenti',  'expense', 'repeat',          '#D4537E', 4),
      (auth.uid(), 'Trasporti',    'expense', 'car',             '#378ADD', 5),
      (auth.uid(), 'Ristoranti',   'expense', 'tools-kitchen-2', '#D85A30', 6),
      (auth.uid(), 'Personali',    'expense', 'user',            '#7F77DD', 7),
      (auth.uid(), 'Salute',       'expense', 'heart',           '#E24B4A', 8),
      (auth.uid(), 'Altro',        'expense', 'dots',            '#888780', 9),
      (auth.uid(), 'Stipendio',    'income',  'briefcase',       '#3B6D11', 1),
      (auth.uid(), 'Arbitraggio',  'income',  'arrows-exchange', '#0F6E56', 2),
      (auth.uid(), 'Altre entrate','income',  'plus',            '#639922', 3);
  end if;
end $$;
grant execute on function public.init_user() to authenticated;

-- ---------- Converte "€ 1.234,56", "42,30 €", "12.5" in numero ----------
create or replace function public.parse_amount(p text)
returns numeric
language plpgsql
immutable
as $$
declare s text;
begin
  s := regexp_replace(coalesce(p, ''), '[^0-9,.\-]', '', 'g');
  if s = '' then return null; end if;
  if position(',' in s) > 0 and position('.' in s) > 0 then
    -- il separatore che compare per ultimo è quello dei decimali
    if strpos(reverse(s), ',') < strpos(reverse(s), '.') then
      s := replace(replace(s, '.', ''), ',', '.');   -- 1.234,56
    else
      s := replace(s, ',', '');                      -- 1,234.56
    end if;
  elsif position(',' in s) > 0 then
    s := replace(s, ',', '.');
  end if;
  return abs(s::numeric);
exception when others then
  return null;
end $$;

-- ---------- Endpoint per Comandi Rapidi (Apple Pay) ----------
-- POST https://<progetto>.supabase.co/rest/v1/rpc/add_wallet_tx
-- La chiave è accettata anche con spazi, a capo o testo intorno (capita incollando su iPhone).
drop function if exists public.add_wallet_tx(uuid, text, text, text);
create or replace function public.add_wallet_tx(
  p_token    text,
  p_amount   text default null,
  p_merchant text default null,
  p_card     text default null
)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tok uuid;
  v_user uuid;
  v_amount numeric;
  v_cat uuid;
  v_cat_name text;
  v_id uuid;
  v_match text;
begin
  v_match := substring(lower(coalesce(p_token, '')) from '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}');
  if v_match is not null then
    v_tok := v_match::uuid;
    select user_id into v_user from settings where ingest_token = v_tok;
  end if;
  if v_user is null then
    raise exception 'Token non valido: ricopia la chiave personale da Soldi, sezione Altro' using errcode = '28000';
  end if;

  v_amount := parse_amount(p_amount);
  if v_amount is null or v_amount = 0 then
    raise exception 'Importo non valido (%): collega p_amount a Input comando rapido, Tipo Transazione, Importo',
      coalesce(nullif(trim(p_amount), ''), 'vuoto') using errcode = '22023';
  end if;

  select r.category_id, c.name into v_cat, v_cat_name
  from category_rules r join categories c on c.id = r.category_id
  where r.user_id = v_user
    and coalesce(p_merchant, '') ilike '%' || r.pattern || '%'
  order by length(r.pattern) desc
  limit 1;

  insert into transactions (user_id, amount, kind, category_id, description, card, source, needs_review)
  values (v_user, v_amount, 'expense', v_cat, nullif(trim(p_merchant), ''), nullif(trim(p_card), ''), 'wallet', v_cat is null)
  returning id into v_id;

  return json_build_object('ok', true, 'id', v_id, 'importo', v_amount, 'categoria', coalesce(v_cat_name, 'da classificare'));
end $$;
revoke all on function public.add_wallet_tx(text, text, text, text) from public;
grant execute on function public.add_wallet_tx(text, text, text, text) to anon, authenticated;

-- ---------- Rigenera la chiave per Comandi Rapidi ----------
create or replace function public.rotate_ingest_token()
returns uuid
language sql
security invoker
set search_path = public
as $$
  update settings set ingest_token = gen_random_uuid()
  where user_id = auth.uid()
  returning ingest_token;
$$;
grant execute on function public.rotate_ingest_token() to authenticated;

-- ---------- Widget iPhone (Scriptable): riepilogo in sola lettura ----------
-- Il widget chiama widget_summary con un codice suo (widget_token): può solo
-- leggere i totali, non i singoli movimenti, e non può modificare nulla.
alter table public.settings add column if not exists widget_token uuid not null default gen_random_uuid();

create or replace function public.widget_summary(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  tz constant text := 'Europe/Rome';
  s public.settings%rowtype;
  v_tok uuid;
  v_today date := (now() at time zone tz)::date;
  v_next_month date := (date_trunc('month', (now() at time zone tz)) + interval '1 month')::date;
  v_cur text := to_char((now() at time zone tz), 'YYYY-MM');
  v_prev text := to_char((now() at time zone tz) - interval '1 month', 'YYYY-MM');
  v_inc numeric; v_exp numeric; v_net numeric; v_adj numeric; v_sav numeric; v_moved numeric; v_fund numeric;
  v_cc boolean; v_cc_name text; v_lim numeric; v_day int;
  v_prev_tot numeric := 0; v_cur_tot numeric := 0; v_prev_debit date; v_cur_debit date;
  v_used numeric := 0; v_next_debit date; v_next_tot numeric := 0;
  v_n int; v_val numeric; v_cost numeric; v_upd timestamptz; v_stock numeric; v_etf numeric; v_crypto numeric;
begin
  v_tok := substring(lower(coalesce(p_token, '')) from '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}')::uuid;
  if v_tok is null then raise exception 'Codice widget mancante' using errcode = '28000'; end if;
  select * into s from public.settings where widget_token = v_tok;
  if not found then raise exception 'Codice widget non valido' using errcode = '28000'; end if;

  -- Entrate e uscite del mese in corso
  select coalesce(sum(amount) filter (where kind = 'income'), 0), coalesce(sum(amount) filter (where kind = 'expense'), 0)
    into v_inc, v_exp
  from public.transactions
  where user_id = s.user_id and to_char(date at time zone tz, 'YYYY-MM') = v_cur;

  -- Fondo risparmi = saldo iniziale + (entrate - uscite) dal mese di partenza + saldi aggiunti dei conti
  select coalesce(sum(case when kind = 'income' then amount else -amount end), 0) into v_net
  from public.transactions
  where user_id = s.user_id
    and to_char(date at time zone tz, 'YYYY-MM') between coalesce(s.start_month, v_cur) and v_cur;
  select coalesce(sum(amount), 0),
         coalesce(sum(amount) filter (where kind = 'adjust'), 0),
         coalesce(sum(amount) filter (where kind in ('deposit', 'withdraw') and to_char(date at time zone tz, 'YYYY-MM') = v_cur), 0)
    into v_sav, v_adj, v_moved
  from public.savings_moves where user_id = s.user_id;
  v_fund := coalesce(s.savings_start, 0) + v_net + v_adj;

  -- Carta di credito: spese non ancora addebitate (mese scorso e mese in corso)
  v_cc_name := lower(btrim(coalesce(s.cc_name, '')));
  v_lim := coalesce(s.cc_limit, 0);
  v_cc := v_cc_name <> '' and v_lim > 0;
  if v_cc then
    v_day := coalesce(s.cc_debit_day, 15);
    v_prev_debit := make_date(extract(year from v_today)::int, extract(month from v_today)::int,
      least(v_day, extract(day from (date_trunc('month', v_today) + interval '1 month - 1 day'))::int));
    v_cur_debit := make_date(extract(year from v_next_month)::int, extract(month from v_next_month)::int,
      least(v_day, extract(day from (v_next_month + interval '1 month - 1 day'))::int));
    select coalesce(sum(amount) filter (where to_char(date at time zone tz, 'YYYY-MM') = v_prev), 0),
           coalesce(sum(amount) filter (where to_char(date at time zone tz, 'YYYY-MM') = v_cur), 0)
      into v_prev_tot, v_cur_tot
    from public.transactions
    where user_id = s.user_id and kind = 'expense' and card is not null and position(v_cc_name in lower(card)) > 0;
    if v_today < v_prev_debit then v_used := v_used + v_prev_tot; end if;
    v_used := v_used + v_cur_tot;
    if v_today < v_prev_debit and v_prev_tot > 0 then
      v_next_debit := v_prev_debit; v_next_tot := v_prev_tot;
    else
      v_next_debit := v_cur_debit; v_next_tot := v_cur_tot;
    end if;
  end if;

  -- Investimenti (prezzi dell'ultimo aggiornamento fatto dall'app)
  select count(*), coalesce(sum(quantity * coalesce(last_price, avg_cost)), 0), coalesce(sum(quantity * avg_cost), 0), max(price_updated_at),
         coalesce(sum(quantity * coalesce(last_price, avg_cost)) filter (where kind = 'stock'), 0),
         coalesce(sum(quantity * coalesce(last_price, avg_cost)) filter (where kind = 'etf'), 0),
         coalesce(sum(quantity * coalesce(last_price, avg_cost)) filter (where kind = 'crypto'), 0)
    into v_n, v_val, v_cost, v_upd, v_stock, v_etf, v_crypto
  from public.holdings where user_id = s.user_id;

  return jsonb_build_object(
    'aggiornato', now(),
    'mese', v_cur,
    'entrate', round(v_inc, 2),
    'uscite', round(v_exp, 2),
    'quota_pct', coalesce(s.savings_pct, 0),
    'quota', round(v_inc * coalesce(s.savings_pct, 0) / 100, 2),
    'spostati', round(v_moved, 2),
    'fondo', round(v_fund, 2),
    'conti_risparmio', round(v_sav, 2),
    'conto', round(v_fund - v_sav + v_used, 2),
    'conto_netto', round(v_fund - v_sav, 2),
    'carta', case when v_cc then jsonb_build_object(
      'nome', btrim(s.cc_name), 'plafond', v_lim, 'usato', round(v_used, 2), 'disponibile', round(v_lim - v_used, 2),
      'addebito', v_next_debit, 'addebito_importo', round(v_next_tot, 2), 'giorni', v_next_debit - v_today) end,
    'investimenti', jsonb_build_object(
      'valore', round(v_val, 2), 'investito', round(v_cost, 2), 'guadagno', round(v_val - v_cost, 2),
      'guadagno_pct', case when v_cost > 0 then round((v_val - v_cost) / v_cost * 100, 1) else 0 end,
      'posizioni', v_n, 'prezzi_del', v_upd,
      'azioni', round(v_stock, 2), 'etf', round(v_etf, 2), 'crypto', round(v_crypto, 2)),
    'patrimonio', round(v_fund + v_val, 2)
  );
end $$;

revoke all on function public.widget_summary(text) from public;
grant execute on function public.widget_summary(text) to anon, authenticated;

-- ---------- Sottocategorie (es. Affitto e Bollette dentro Casa) ----------
alter table public.categories add column if not exists parent_id uuid references public.categories(id) on delete set null;

-- Migration 024: aba "Gestão" (saúde financeira da empresa).
-- Execute este SQL no Supabase SQL Editor ANTES de usar a aba Gestão.
-- Só cria tabelas novas: nada das abas Dados e Criativos é alterado.
-- A Gestão LÊ rm_financial_data / rm_financial_offers / rm_financial_expenses
-- (sincronizadas da planilha) e grava aqui só os dados novos.

-- Configurações (uma linha por usuário). Vazio = valores padrão do app.
create table if not exists public.gestao_config (
  user_id              uuid        primary key references auth.users(id) on delete cascade,
  pro_labore           numeric     not null default 2000,
  meta_margem          numeric     not null default 0.30,   -- 30%
  meta_reserva_meses   numeric     not null default 3,
  orcamento_testes     numeric     not null default 500,
  criterios            jsonb,       -- limites das fases (vendas mínimas, meses, receita mínima)
  taxas_oferta         jsonb,       -- { "casal arte": 0.0764, ... } taxa sobre anúncios por oferta
  updated_at           timestamptz not null default now()
);

-- Retiradas do sócio.
create table if not exists public.gestao_retiradas (
  id              uuid        primary key default gen_random_uuid(),
  user_id         uuid        not null references auth.users(id) on delete cascade,
  data            date        not null,
  tipo            text        not null check (tipo in ('pro_labore', 'antecipacao', 'distribuicao')),
  valor           numeric     not null check (valor >= 0),
  observacao      text        not null default '',
  compensada_mes  integer     check (compensada_mes between 1 and 12), -- antecipação: mês cujo lucro a compensou (vazio = em aberto)
  created_at      timestamptz not null default now()
);

-- Movimentações dos cofres (reserva da empresa e caixa para investimento).
create table if not exists public.gestao_cofres (
  id          uuid        primary key default gen_random_uuid(),
  user_id     uuid        not null references auth.users(id) on delete cascade,
  data        date        not null,
  cofre       text        not null check (cofre in ('reserva', 'investimento')),
  tipo        text        not null check (tipo in ('deposito', 'saque')),
  valor       numeric     not null check (valor >= 0),
  motivo      text        not null default '',
  created_at  timestamptz not null default now()
);

-- Fase atual de cada oferta (só as que você mudou; as outras usam o padrão).
create table if not exists public.gestao_fases (
  user_id     uuid        not null references auth.users(id) on delete cascade,
  offer_key   text        not null,  -- nome da oferta sem o número, minúsculo ("casal arte")
  fase        text        not null check (fase in ('teste', 'pre_escala', 'validada', 'pausada')),
  updated_at  timestamptz not null default now(),
  primary key (user_id, offer_key)
);

-- Histórico de mudanças de fase.
create table if not exists public.gestao_fases_hist (
  id              uuid        primary key default gen_random_uuid(),
  user_id         uuid        not null references auth.users(id) on delete cascade,
  offer_key       text        not null,
  fase_anterior   text        not null,
  fase_nova       text        not null,
  created_at      timestamptz not null default now()
);

alter table public.gestao_config     enable row level security;
alter table public.gestao_retiradas  enable row level security;
alter table public.gestao_cofres     enable row level security;
alter table public.gestao_fases      enable row level security;
alter table public.gestao_fases_hist enable row level security;

drop policy if exists "Users manage own gestao config" on public.gestao_config;
create policy "Users manage own gestao config" on public.gestao_config for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "Users manage own gestao retiradas" on public.gestao_retiradas;
create policy "Users manage own gestao retiradas" on public.gestao_retiradas for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "Users manage own gestao cofres" on public.gestao_cofres;
create policy "Users manage own gestao cofres" on public.gestao_cofres for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "Users manage own gestao fases" on public.gestao_fases;
create policy "Users manage own gestao fases" on public.gestao_fases for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "Users manage own gestao fases hist" on public.gestao_fases_hist;
create policy "Users manage own gestao fases hist" on public.gestao_fases_hist for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

create index if not exists gestao_retiradas_user_idx  on public.gestao_retiradas(user_id, data);
create index if not exists gestao_cofres_user_idx     on public.gestao_cofres(user_id, data);
create index if not exists gestao_fases_hist_user_idx on public.gestao_fases_hist(user_id, created_at);

notify pgrst, 'reload schema';

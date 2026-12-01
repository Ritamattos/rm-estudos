-- Migration 025: aba "Esteira" (biblioteca de ofertas de concorrentes).
-- Execute este SQL no Supabase SQL Editor ANTES de usar a aba Esteira.
-- Só cria tabelas novas; nada existente é alterado ou apagado.
-- Os arquivos (prints, PDF, .html) ficam no bucket rm-files que já existe,
-- na pasta <seu id>/esteira/.

-- Nichos (menu lateral). Os padrões são criados pelo app no primeiro acesso.
create table if not exists public.rm_esteira_nichos (
  id          uuid        primary key default gen_random_uuid(),
  user_id     uuid        not null references auth.users(id) on delete cascade,
  nome        text        not null,
  ordem       integer     not null default 0,
  created_at  timestamptz not null default now()
);

-- Ofertas. A esteira (front, upsell, downsell, order bump) fica em `funil`.
create table if not exists public.rm_esteira_ofertas (
  id                   uuid        primary key default gen_random_uuid(),
  user_id              uuid        not null references auth.users(id) on delete cascade,
  nicho_id             uuid        references public.rm_esteira_nichos(id) on delete set null,
  nome                 text        not null,
  link_vendas          text        not null,
  link_norm            text        not null,            -- link sem https/www/barra/utm, para achar duplicadas
  status               text        not null default 'para_analisar'
                       check (status in ('para_analisar', 'monitorando', 'escalando', 'em_queda', 'morta', 'descartada', 'modelando')),
  pais                 text        not null default '',
  idioma               text        not null default '',
  tipo_pagina          text        not null default ''
                       check (tipo_pagina in ('', 'vendas', 'vsl', 'quiz', 'advertorial', 'whatsapp', 'outro')),
  ticket               numeric,
  moeda                text        not null default 'BRL',
  checkout_plataforma  text        not null default '',
  origem               text        not null default '',  -- de onde achei
  nota                 integer     check (nota between 1 and 5),
  tags                 text[]      not null default '{}',
  link_checkout        text        not null default '',
  link_facebook        text        not null default '',
  fb_page_id           text        not null default '',
  link_instagram       text        not null default '',
  link_video           text        not null default '',
  link_ads_library     text        not null default '',
  link_arquivo         text        not null default '',  -- cópia no web.archive.org
  ativa_desde          text        not null default '',  -- "AAAA-MM" ou "AAAA-MM-DD" (data local)
  parou_em             text        not null default '',
  funil                jsonb       not null default '[]',
  anotacoes            text        not null default '',  -- HTML do editor
  capa_url             text        not null default '',
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
create unique index if not exists rm_esteira_ofertas_link_idx on public.rm_esteira_ofertas(user_id, link_norm);
create index if not exists rm_esteira_ofertas_nicho_idx on public.rm_esteira_ofertas(user_id, nicho_id);

-- Arquivos da oferta (aba Arquivos) e criativos do concorrente (aba Criativos).
create table if not exists public.rm_esteira_arquivos (
  id          uuid        primary key default gen_random_uuid(),
  user_id     uuid        not null references auth.users(id) on delete cascade,
  oferta_id   uuid        not null references public.rm_esteira_ofertas(id) on delete cascade,
  categoria   text        not null default 'arquivo' check (categoria in ('arquivo', 'criativo')),
  nome        text        not null default '',
  url         text        not null default '',   -- arquivo no bucket ou link de vídeo
  path        text        not null default '',   -- caminho no bucket (vazio = só link)
  mime        text        not null default '',
  tamanho     bigint      not null default 0,
  nota        text        not null default '',
  created_at  timestamptz not null default now()
);
create index if not exists rm_esteira_arquivos_oferta_idx on public.rm_esteira_arquivos(oferta_id);

-- Verificações (anúncios ativos ao longo do tempo).
create table if not exists public.rm_esteira_verificacoes (
  id               uuid        primary key default gen_random_uuid(),
  user_id          uuid        not null references auth.users(id) on delete cascade,
  oferta_id        uuid        not null references public.rm_esteira_ofertas(id) on delete cascade,
  data             date        not null,
  anuncios_ativos  integer     not null default 0 check (anuncios_ativos >= 0),
  status           text        not null default '',
  nota             text        not null default '',
  created_at       timestamptz not null default now()
);
create index if not exists rm_esteira_verif_oferta_idx on public.rm_esteira_verificacoes(oferta_id, data);

alter table public.rm_esteira_nichos       enable row level security;
alter table public.rm_esteira_ofertas      enable row level security;
alter table public.rm_esteira_arquivos     enable row level security;
alter table public.rm_esteira_verificacoes enable row level security;

drop policy if exists "Users manage own esteira nichos" on public.rm_esteira_nichos;
create policy "Users manage own esteira nichos" on public.rm_esteira_nichos for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "Users manage own esteira ofertas" on public.rm_esteira_ofertas;
create policy "Users manage own esteira ofertas" on public.rm_esteira_ofertas for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "Users manage own esteira arquivos" on public.rm_esteira_arquivos;
create policy "Users manage own esteira arquivos" on public.rm_esteira_arquivos for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "Users manage own esteira verificacoes" on public.rm_esteira_verificacoes;
create policy "Users manage own esteira verificacoes" on public.rm_esteira_verificacoes for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

notify pgrst, 'reload schema';

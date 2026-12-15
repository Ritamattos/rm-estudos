-- Migration 034: Minerador de Ofertas (ligado à Esteira).
-- Execute este SQL no Supabase SQL Editor ANTES de rodar o minerador.
-- Só cria tabelas novas; nada existente é alterado ou apagado.
-- Quem grava aqui é o raspador local (pasta minerador/), logado com a sua
-- conta, então as mesmas regras de segurança (RLS) da Esteira valem.
-- Prints e HTML das páginas ficam no bucket rm-files que já existe, na pasta
-- <seu id>/minerador/<id da oferta>/.

-- Ofertas: anúncios agrupados pelo link de destino (domínio).
create table if not exists public.ofertas_mineradas (
  id                    uuid        primary key default gen_random_uuid(),
  user_id               uuid        not null references auth.users(id) on delete cascade,
  chave                 text        not null,              -- domínio (ou domínio + caminho em hotmart, kiwify…)
  dominio               text        not null default '',
  link_destino          text        not null default '',   -- o link mais usado pelos anúncios
  titulo_pagina         text        not null default '',
  nicho                 text        not null default '',   -- nome do nicho (o mesmo da Esteira)
  palavras              text[]      not null default '{}',
  paises                text[]      not null default '{}',
  total_anuncios        integer     not null default 0,
  anuncios_ativos       integer     not null default 0,
  paginas               integer     not null default 0,
  pagina_id             text        not null default '',   -- página com mais anúncios
  pagina_nome           text        not null default '',
  data_inicio           date,                              -- anúncio mais antigo
  max_dias_ativo        integer     not null default 0,
  max_criativos_iguais  integer     not null default 0,    -- maior "X anúncios usam este criativo"
  thumb_url             text        not null default '',
  -- análise da página de vendas
  tipo_pagina           text        not null default ''
                        check (tipo_pagina in ('', 'vsl', 'texto', 'outra')),
  player                text        not null default '',
  sinais_vsl            text[]      not null default '{}',
  checkout              text        not null default '',
  link_checkout         text        not null default '',
  precos                jsonb       not null default '[]', -- [{ texto, valor, moeda, brl, fonte }]
  preco_brl             numeric,
  low_ticket            boolean     not null default false,
  forca                 integer     not null default 0 check (forca between 0 and 100),
  validada              boolean     not null default false,
  html_path             text        not null default '',
  print_path            text        not null default '',
  print_url             text        not null default '',
  analisada_em          timestamptz,
  erro_analise          text        not null default '',
  -- você decide
  status                text        not null default 'nova'
                        check (status in ('nova', 'descartada', 'enviada')),
  esteira_oferta_id     uuid        references public.rm_esteira_ofertas(id) on delete set null,
  baixar_criativo       boolean     not null default false, -- o raspador baixa o vídeo na próxima rodada
  -- histórico
  primeira_coleta       timestamptz not null default now(),
  ultima_coleta         timestamptz not null default now(),
  sumiu_em              timestamptz,                       -- todos os anúncios saíram do ar
  created_at            timestamptz not null default now()
);
create unique index if not exists ofertas_mineradas_chave_idx on public.ofertas_mineradas(user_id, chave);
create index if not exists ofertas_mineradas_forca_idx on public.ofertas_mineradas(user_id, forca desc);

-- Anúncios da Biblioteca de Anúncios da Meta (um por ID, sem duplicar).
create table if not exists public.anuncios_minerados (
  id                  uuid        primary key default gen_random_uuid(),
  user_id             uuid        not null references auth.users(id) on delete cascade,
  ad_id               text        not null,                -- ID da biblioteca (ad_archive_id)
  oferta_id           uuid        references public.ofertas_mineradas(id) on delete set null,
  page_id             text        not null default '',
  page_nome           text        not null default '',
  page_link           text        not null default '',
  texto               text        not null default '',
  titulo              text        not null default '',
  cta                 text        not null default '',
  link_destino        text        not null default '',
  dominio             text        not null default '',
  formato             text        not null default '',     -- video, imagem, carrossel, dinamico
  thumb_url           text        not null default '',
  video_url           text        not null default '',
  midias              jsonb       not null default '[]',
  plataformas         text[]      not null default '{}',
  criativos_iguais    integer     not null default 1,      -- "X anúncios usam este criativo"
  collation_id        text        not null default '',
  data_inicio         date,
  visto_ativo_ate     date,                                -- último dia em que a Meta mostrou ativo
  dias_ativo          integer     not null default 0,
  ativo               boolean     not null default true,
  palavras            text[]      not null default '{}',
  paises              text[]      not null default '{}',
  primeira_coleta     timestamptz not null default now(),
  ultima_coleta       timestamptz not null default now(),
  sumiu_em            timestamptz,
  created_at          timestamptz not null default now()
);
create unique index if not exists anuncios_minerados_ad_idx on public.anuncios_minerados(user_id, ad_id);
create index if not exists anuncios_minerados_oferta_idx on public.anuncios_minerados(oferta_id);
create index if not exists anuncios_minerados_dominio_idx on public.anuncios_minerados(user_id, dominio);

-- Domínios de vídeo achados em páginas com player que a lista não conhece.
create table if not exists public.players_desconhecidos (
  id            uuid        primary key default gen_random_uuid(),
  user_id       uuid        not null references auth.users(id) on delete cascade,
  dominio       text        not null,
  vezes         integer     not null default 1,
  exemplo_url   text        not null default '',
  oferta_id     uuid        references public.ofertas_mineradas(id) on delete set null,
  status        text        not null default 'novo' check (status in ('novo', 'adicionado', 'ignorado')),
  primeira_vez  timestamptz not null default now(),
  ultima_vez    timestamptz not null default now()
);
create unique index if not exists players_desconhecidos_dominio_idx on public.players_desconhecidos(user_id, dominio);

-- Cada busca (palavra × país) que o raspador fez.
create table if not exists public.minerador_coletas (
  id               uuid        primary key default gen_random_uuid(),
  user_id          uuid        not null references auth.users(id) on delete cascade,
  palavra          text        not null,
  pais             text        not null,
  status           text        not null default 'rodando'
                   check (status in ('rodando', 'ok', 'limite', 'erro')),
  anuncios         integer     not null default 0,
  novos            integer     not null default 0,
  total_resultados text        not null default '',   -- o "~170 resultados" da Meta
  erro             text        not null default '',
  iniciada_em      timestamptz not null default now(),
  terminada_em     timestamptz
);
create index if not exists minerador_coletas_idx on public.minerador_coletas(user_id, iniciada_em desc);

alter table public.ofertas_mineradas     enable row level security;
alter table public.anuncios_minerados    enable row level security;
alter table public.players_desconhecidos enable row level security;
alter table public.minerador_coletas     enable row level security;

drop policy if exists "Users manage own ofertas mineradas" on public.ofertas_mineradas;
create policy "Users manage own ofertas mineradas" on public.ofertas_mineradas for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "Users manage own anuncios minerados" on public.anuncios_minerados;
create policy "Users manage own anuncios minerados" on public.anuncios_minerados for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "Users manage own players desconhecidos" on public.players_desconhecidos;
create policy "Users manage own players desconhecidos" on public.players_desconhecidos for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "Users manage own minerador coletas" on public.minerador_coletas;
create policy "Users manage own minerador coletas" on public.minerador_coletas for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

notify pgrst, 'reload schema';

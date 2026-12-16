-- Migration 035: aba "Fábrica" (ofertas em produção na Fábrica de Ofertas).
-- Execute este SQL no Supabase SQL Editor ANTES de usar a aba Fábrica.
-- Só cria uma tabela nova; nada existente é alterado ou apagado.
-- Quem grava aqui é o script local da Fábrica (ferramentas/sincronizar-painel.mjs),
-- logado com a sua conta (mesmo login do minerador), então a RLS vale igual ao app.
-- O app só lê, e grava apenas o campo nome_planilha (ligação com a aba Dados).

create table if not exists public.fabrica_ofertas (
  id                     uuid        primary key default gen_random_uuid(),
  user_id                uuid        not null references auth.users(id) on delete cascade,
  slug                   text        not null,                 -- nome da pasta: AAAA-MM-DD-slug
  nome                   text        not null default '',
  tipo                   text        not null default 'modelada' check (tipo in ('modelada', 'do-zero')),
  formato                text        not null default 'pagina' check (formato in ('pagina', 'vsl')),
  nicho                  text        not null default '',
  etapa                  text        not null default 'minerando'
                         check (etapa in ('minerando', 'analisada', 'descartada', 'oferta-pronta', 'copy-pronta',
                                          'pagina-pronta', 'criativos-prontos', 'em-teste', 'validada', 'morta')),
  nota                   integer     check (nota between 0 and 100),
  ticket_front           numeric,
  ticket_medio           numeric,
  cpa_maximo             numeric,
  link_referencia        text        not null default '',
  link_biblioteca        text        not null default '',
  link_pagina_publicada  text        not null default '',
  nome_planilha          text        not null default '',      -- nome da oferta na planilha (aba Dados)
  teste                  jsonb       not null default '{}',
  resultado              text,
  aprendizado            text        not null default '',
  status_json            jsonb       not null default '{}',    -- status.json inteiro, como está na pasta
  criado_em              timestamptz,
  atualizado_em          timestamptz not null default now(),
  created_at             timestamptz not null default now()
);
create unique index if not exists fabrica_ofertas_slug_idx on public.fabrica_ofertas(user_id, slug);

alter table public.fabrica_ofertas enable row level security;
drop policy if exists "Users manage own fabrica ofertas" on public.fabrica_ofertas;
create policy "Users manage own fabrica ofertas" on public.fabrica_ofertas for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

notify pgrst, 'reload schema';

-- Migration 028: Esteira — uma oferta pode ter mais de um nicho.
-- Execute este SQL no Supabase SQL Editor. Só adiciona uma coluna; nada é apagado.
--   nicho_id     (migration 025) continua sendo o nicho principal (cor da capa).
--   nichos_extra = os outros nichos da oferta (ex.: Culinária + Renda extra).

alter table public.rm_esteira_ofertas
  add column if not exists nichos_extra uuid[] not null default '{}';

create index if not exists rm_esteira_ofertas_nichos_extra_idx
  on public.rm_esteira_ofertas using gin (nichos_extra);

notify pgrst, 'reload schema';

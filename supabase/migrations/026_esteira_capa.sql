-- Migration 026: Esteira — capa das ofertas (automática ou manual).
-- Execute este SQL no Supabase SQL Editor. Só adiciona colunas; nada é apagado.
--   cover_path:   caminho da miniatura da capa no bucket rm-files
--   cover_source: de onde veio a capa
--                 auto_html = do .html da página (SingleFile)
--                 auto_link = do link da página de vendas (og:image)
--                 manual    = escolhida por você (nunca é trocada sozinha)
--                 vazio     = sem capa (o app mostra a capa padrão do nicho)
-- A coluna capa_url (migration 025) continua guardando o endereço público.

alter table public.rm_esteira_ofertas
  add column if not exists cover_path   text not null default '',
  add column if not exists cover_source text not null default '';

alter table public.rm_esteira_ofertas
  drop constraint if exists rm_esteira_ofertas_cover_source_check;
alter table public.rm_esteira_ofertas
  add constraint rm_esteira_ofertas_cover_source_check
  check (cover_source in ('', 'auto_html', 'auto_link', 'manual'));

-- Capas que já existiam (print colado ou "usar como capa") contam como manuais.
update public.rm_esteira_ofertas
   set cover_source = 'manual'
 where capa_url <> '' and cover_source = '';

notify pgrst, 'reload schema';

-- Migration 029: Criativos — vários lançamentos de "vendas fora da campanha"
-- no mesmo dia. A 019 criou unique (oferta_id, data), então um segundo
-- lançamento na mesma data sobrescrevia o primeiro. Agora cada lançamento é
-- uma linha própria (ex: duas indicações diferentes no mesmo dia).
-- Execute este SQL no Supabase SQL Editor. Nenhum dado é apagado.

alter table criativos_vendas_fora
  drop constraint if exists criativos_vendas_fora_oferta_id_data_key;

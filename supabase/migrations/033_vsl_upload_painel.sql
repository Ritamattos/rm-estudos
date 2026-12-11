-- Migration 033: VSL — subir vídeo pelo painel (botão "Nova VSL").
-- Execute este SQL no Supabase SQL Editor. Não apaga dados.
--
-- Fluxo: o RM cria a linha em vsl_videos (status 'enviando'), manda o MP4 ao
-- R2 pelo Worker, marca 'convertendo'; o robô do GitHub converte e chama
-- vsl_registrar_video (→ 'pronta') ou vsl_marcar_erro (→ 'erro').

alter table public.vsl_videos add column if not exists status text not null default 'pronta';
alter table public.vsl_videos add column if not exists erro text not null default '';
alter table public.vsl_videos add column if not exists original text not null default '';  -- originais/... no R2
alter table public.vsl_videos alter column duracao_seg drop not null;                    -- só se sabe depois de converter
alter table public.vsl_videos alter column url set default '';

alter table public.vsl_videos drop constraint if exists vsl_videos_status_check;
alter table public.vsl_videos add constraint vsl_videos_status_check
  check (status in ('enviando', 'convertendo', 'pronta', 'erro'));

-- Registrar (script subir-vsl e robô): agora marca 'pronta', pode manter o
-- nome (p_nome vazio) e a capa escolhida no painel (p_manter_capa).
drop function if exists public.vsl_registrar_video(text, text, text, integer, text, text);

create or replace function public.vsl_registrar_video(
  p_segredo      text,
  p_id           text,
  p_nome         text,
  p_duracao_seg  integer,
  p_url          text,
  p_capa_url     text    default '',
  p_manter_capa  boolean default false
) returns void
language plpgsql security definer set search_path = public as $$
declare v_hash text;
begin
  select valor into v_hash from vsl_config where chave = 'segredo_upload_sha256';
  if v_hash is null or encode(extensions.digest(coalesce(p_segredo, ''), 'sha256'), 'hex') <> v_hash then
    raise exception 'senha de upload inválida';
  end if;
  insert into vsl_videos (id, nome, duracao_seg, url, capa_url, status, erro)
  values (p_id, left(coalesce(nullif(p_nome, ''), p_id), 200), p_duracao_seg, p_url, coalesce(p_capa_url, ''), 'pronta', '')
  on conflict (id) do update set
    nome        = case when coalesce(p_nome, '') <> '' then left(p_nome, 200) else vsl_videos.nome end,
    duracao_seg = excluded.duracao_seg,
    url         = excluded.url,
    capa_url    = case when p_manter_capa and vsl_videos.capa_url <> '' then vsl_videos.capa_url else excluded.capa_url end,
    status      = 'pronta',
    erro        = '',
    original    = '';
end $$;
revoke all on function public.vsl_registrar_video(text, text, text, integer, text, text, boolean) from public;
grant execute on function public.vsl_registrar_video(text, text, text, integer, text, text, boolean) to anon, authenticated;

create or replace function public.vsl_marcar_erro(p_segredo text, p_id text, p_erro text)
returns void
language plpgsql security definer set search_path = public as $$
declare v_hash text;
begin
  select valor into v_hash from vsl_config where chave = 'segredo_upload_sha256';
  if v_hash is null or encode(extensions.digest(coalesce(p_segredo, ''), 'sha256'), 'hex') <> v_hash then
    raise exception 'senha de upload inválida';
  end if;
  update vsl_videos set status = 'erro', erro = left(coalesce(p_erro, ''), 300) where id = p_id;
end $$;
revoke all on function public.vsl_marcar_erro(text, text, text) from public;
grant execute on function public.vsl_marcar_erro(text, text, text) to anon, authenticated;

-- Conferência: deve mostrar "ok".
select 'ok' as resultado;

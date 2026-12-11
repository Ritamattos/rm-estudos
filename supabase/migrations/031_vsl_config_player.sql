-- Migration 031: VSL — aparência e opções de cada vídeo, editadas no painel.
-- Execute este SQL no Supabase SQL Editor. Só acrescenta uma coluna e uma
-- função; nada existente é apagado.
--
-- vsl_videos.config (jsonb) guarda o que você escolhe no painel:
--   formato ('horizontal'|'vertical'), cor, cor_barra, altura_barra, autoplay,
--   texto_aviso, texto_aviso2, continuar, cta_tempo, cta_texto, cta_link,
--   cta_cor, cta_cor_texto, cta_nova_aba, passar_utms
-- Só coisas públicas (aparecem na página de qualquer forma).
--
-- vsl_iniciar: chamada pelo player ao abrir a página. Numa ida só, cria a
-- sessão (= 1 visualização) e devolve a configuração do vídeo.
-- p_criar = false → só devolve a configuração (prévia do painel, sem contar visita).

alter table public.vsl_videos add column if not exists config jsonb not null default '{}'::jsonb;

create or replace function public.vsl_iniciar(
  p_video_id     text,
  p_dispositivo  text    default 'desktop',
  p_utm_source   text    default '',
  p_utm_medium   text    default '',
  p_utm_campaign text    default '',
  p_utm_content  text    default '',
  p_utm_term     text    default '',
  p_pagina_url   text    default '',
  p_cta_seg      integer default null,
  p_criar        boolean default true
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v    vsl_videos;
  v_id uuid;
  v_cta integer;
begin
  select * into v from vsl_videos where id = p_video_id;
  if not found then
    return null;
  end if;

  v_cta := coalesce(
    case when p_cta_seg between 0 and 86400 then p_cta_seg end,
    case when coalesce(v.config->>'cta_tempo', '') ~ '^[0-9]{1,5}$' then (v.config->>'cta_tempo')::integer end
  );

  if coalesce(p_criar, true) then
    insert into vsl_sessoes (video_id, dispositivo, utm_source, utm_medium, utm_campaign,
                             utm_content, utm_term, pagina_url, cta_seg)
    values (
      p_video_id,
      case when p_dispositivo = 'mobile' then 'mobile' else 'desktop' end,
      left(coalesce(p_utm_source, ''), 200),
      left(coalesce(p_utm_medium, ''), 200),
      left(coalesce(p_utm_campaign, ''), 200),
      left(coalesce(p_utm_content, ''), 200),
      left(coalesce(p_utm_term, ''), 200),
      left(coalesce(p_pagina_url, ''), 500),
      v_cta
    )
    returning id into v_id;
  end if;

  return jsonb_build_object(
    'sessao',  v_id,
    'duracao', v.duracao_seg,
    'capa',    v.capa_url,
    'config',  v.config
  );
end $$;

revoke all on function public.vsl_iniciar(text, text, text, text, text, text, text, text, integer, boolean) from public;
grant execute on function public.vsl_iniciar(text, text, text, text, text, text, text, text, integer, boolean) to anon, authenticated;

-- Conferência: deve mostrar "ok".
select 'ok' as resultado;

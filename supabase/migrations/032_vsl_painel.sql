-- Migration 032: VSL — painel da aba VSL.
-- Execute este SQL no Supabase SQL Editor. Não apaga dados: só recria a função
-- de métricas (agora com "assistiram até o final") e cria a do medidor.

-- ── Métricas: + chegaram_fim (com som e assistiram até os últimos 5 s) ─────
drop function if exists public.vsl_metricas(timestamptz, timestamptz, text, text, text, text, text);

create or replace function public.vsl_metricas(
  p_inicio   timestamptz default null,
  p_fim      timestamptz default null,
  p_video    text default null,
  p_source   text default null,
  p_campaign text default null,
  p_content  text default null,
  p_agrupar  text default 'nenhum'
) returns table (
  grupo           text,
  sessoes         bigint,
  plays           bigint,
  com_som         bigint,
  retencao_media  numeric,
  chegaram_pitch  bigint,
  base_pitch      bigint,
  chegaram_fim    bigint,
  cliques         bigint,
  reserva         bigint
)
language sql stable set search_path = public as $$
  select
    case p_agrupar
      when 'video'        then s.video_id
      when 'utm_source'   then s.utm_source
      when 'utm_campaign' then s.utm_campaign
      when 'utm_content'  then s.utm_content
      when 'dispositivo'  then s.dispositivo
      when 'dia'          then to_char(s.criado_em at time zone 'America/Sao_Paulo', 'YYYY-MM-DD')
      else 'total'
    end,
    count(*),
    count(*) filter (where s.deu_play),
    count(*) filter (where s.ativou_som),
    avg(least(s.max_segundo, v.duracao_seg)::numeric / v.duracao_seg) filter (where s.ativou_som),
    count(*) filter (where s.ativou_som and s.cta_seg is not null and s.max_segundo >= s.cta_seg),
    count(*) filter (where s.ativou_som and s.cta_seg is not null),
    count(*) filter (where s.ativou_som and s.max_segundo >= greatest(v.duracao_seg - 5, 1)),
    count(*) filter (where s.clicou_cta),
    count(*) filter (where s.usou_reserva)
  from vsl_sessoes s
  join vsl_videos v on v.id = s.video_id
  where (p_inicio   is null or s.criado_em >= p_inicio)
    and (p_fim      is null or s.criado_em <  p_fim)
    and (p_video    is null or s.video_id     = p_video)
    and (p_source   is null or s.utm_source   = p_source)
    and (p_campaign is null or s.utm_campaign = p_campaign)
    and (p_content  is null or s.utm_content  = p_content)
  group by 1
  order by 2 desc
$$;

revoke all on function public.vsl_metricas(timestamptz, timestamptz, text, text, text, text, text) from public, anon;
grant execute on function public.vsl_metricas(timestamptz, timestamptz, text, text, text, text, text) to authenticated;

-- ── Medidor: tamanho do banco (só para a dona) ──────────────────────────────
create or replace function public.vsl_uso_banco()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.vsl_eh_dono() then
    raise exception 'sem acesso';
  end if;
  return jsonb_build_object(
    'banco_bytes',   pg_database_size(current_database()),
    'sessoes_bytes', pg_total_relation_size('public.vsl_sessoes'),
    'sessoes_total', (select count(*) from public.vsl_sessoes)
  );
end $$;

revoke all on function public.vsl_uso_banco() from public, anon;
grant execute on function public.vsl_uso_banco() to authenticated;

-- Conferência: deve mostrar "ok".
select 'ok' as resultado;

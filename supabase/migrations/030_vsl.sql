-- Migration 030: VSL (player de vídeo próprio + métricas, aba "VSL").
-- Execute este SQL no Supabase SQL Editor. Só cria tabelas e funções novas
-- (todas com prefixo vsl_); nada existente é alterado ou apagado.
--
-- Antes de executar, troque no FIM do arquivo:
--   COLE_AQUI_O_HASH  → sha256 (hex) da senha VSL_SEGREDO_UPLOAD do vsl-player/.env
--   COLE_AQUI_SEU_EMAIL → o e-mail do seu login no RM Estudos
--
-- Segurança:
--  * O público (chave anon, usada pelo player nas páginas de vendas) NÃO lê
--    nenhuma tabela. Ele só chama duas funções: vsl_criar_sessao e
--    vsl_atualizar_sessao. Elas só deixam ligar marcadores (nunca desligar) e
--    max_segundo só aumenta, até a duração do vídeo.
--  * Ler as métricas: só quem estiver em vsl_donos (você), logada no RM.
--  * Registrar vídeo pelo script subir-vsl: função vsl_registrar_video, que
--    exige a senha local (o banco guarda só o hash dela, em vsl_config, que
--    ninguém lê pelo navegador).

create extension if not exists pgcrypto with schema extensions;

-- ── Donas do painel ─────────────────────────────────────────────────────────
create table if not exists public.vsl_donos (
  user_id    uuid        primary key references auth.users(id) on delete cascade,
  criado_em  timestamptz not null default now()
);
alter table public.vsl_donos enable row level security;
drop policy if exists vsl_donos_ler_proprio on public.vsl_donos;
create policy vsl_donos_ler_proprio on public.vsl_donos
  for select to authenticated using (user_id = auth.uid());

create or replace function public.vsl_eh_dono()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.vsl_donos where user_id = auth.uid())
$$;
revoke all on function public.vsl_eh_dono() from public, anon;
grant execute on function public.vsl_eh_dono() to authenticated;

-- ── Configuração privada (sem políticas: navegador não lê nem escreve) ──────
create table if not exists public.vsl_config (
  chave  text primary key,
  valor  text not null
);
alter table public.vsl_config enable row level security;

-- ── Vídeos ──────────────────────────────────────────────────────────────────
create table if not exists public.vsl_videos (
  id           text        primary key check (id ~ '^[a-z0-9][a-z0-9-]{1,60}$'),
  nome         text        not null default '',
  duracao_seg  integer     not null check (duracao_seg > 0),
  url          text        not null,                 -- .../<id>/master.m3u8
  capa_url     text        not null default '',
  criado_em    timestamptz not null default now()
);
alter table public.vsl_videos enable row level security;
drop policy if exists vsl_videos_dono on public.vsl_videos;
create policy vsl_videos_dono on public.vsl_videos
  for all to authenticated using (public.vsl_eh_dono()) with check (public.vsl_eh_dono());

-- ── Sessões (1 sessão = 1 visualização da página com o player) ─────────────
create table if not exists public.vsl_sessoes (
  id             uuid        primary key default gen_random_uuid(),
  video_id       text        not null references public.vsl_videos(id) on delete cascade,
  criado_em      timestamptz not null default now(),
  dispositivo    text        not null default 'desktop' check (dispositivo in ('mobile', 'desktop')),
  utm_source     text        not null default '',
  utm_medium     text        not null default '',
  utm_campaign   text        not null default '',
  utm_content    text        not null default '',
  utm_term       text        not null default '',
  pagina_url     text        not null default '',
  cta_seg        integer,                             -- data-cta-tempo da página
  deu_play       boolean     not null default false,  -- autoplay começou
  ativou_som     boolean     not null default false,  -- clicou para ouvir (play real)
  max_segundo    integer     not null default 0,      -- só aumenta
  clicou_cta     boolean     not null default false,
  usou_reserva   boolean     not null default false,  -- precisou do r2.dev
  atualizado_em  timestamptz not null default now()
);
create index if not exists vsl_sessoes_video_data_idx on public.vsl_sessoes(video_id, criado_em desc);
create index if not exists vsl_sessoes_data_idx on public.vsl_sessoes(criado_em desc);
alter table public.vsl_sessoes enable row level security;
drop policy if exists vsl_sessoes_ler on public.vsl_sessoes;
create policy vsl_sessoes_ler on public.vsl_sessoes
  for select to authenticated using (public.vsl_eh_dono());
drop policy if exists vsl_sessoes_apagar on public.vsl_sessoes;
create policy vsl_sessoes_apagar on public.vsl_sessoes
  for delete to authenticated using (public.vsl_eh_dono());

-- Ninguém sem login mexe direto nas tabelas (além da RLS, por garantia).
revoke all on public.vsl_donos, public.vsl_config, public.vsl_videos, public.vsl_sessoes from anon;
revoke all on public.vsl_config from authenticated;

-- ── Escrita pública: criar sessão ───────────────────────────────────────────
create or replace function public.vsl_criar_sessao(
  p_video_id     text,
  p_dispositivo  text    default 'desktop',
  p_utm_source   text    default '',
  p_utm_medium   text    default '',
  p_utm_campaign text    default '',
  p_utm_content  text    default '',
  p_utm_term     text    default '',
  p_pagina_url   text    default '',
  p_cta_seg      integer default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not exists (select 1 from vsl_videos where id = p_video_id) then
    return null;
  end if;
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
    case when p_cta_seg between 0 and 86400 then p_cta_seg end
  )
  returning id into v_id;
  return v_id;
end $$;

-- ── Escrita pública: atualizar sessão (só liga marcadores; segundo só sobe) ─
create or replace function public.vsl_atualizar_sessao(
  p_id           uuid,
  p_deu_play     boolean default false,
  p_ativou_som   boolean default false,
  p_max_segundo  integer default 0,
  p_clicou_cta   boolean default false,
  p_usou_reserva boolean default false
) returns void
language plpgsql security definer set search_path = public as $$
begin
  update vsl_sessoes s set
    deu_play      = s.deu_play     or coalesce(p_deu_play, false),
    ativou_som    = s.ativou_som   or coalesce(p_ativou_som, false),
    clicou_cta    = s.clicou_cta   or coalesce(p_clicou_cta, false),
    usou_reserva  = s.usou_reserva or coalesce(p_usou_reserva, false),
    max_segundo   = greatest(s.max_segundo, least(greatest(coalesce(p_max_segundo, 0), 0), v.duracao_seg)),
    atualizado_em = now()
  from vsl_videos v
  where s.id = p_id
    and v.id = s.video_id
    and s.criado_em > now() - interval '1 day';   -- sessão velha não muda mais
end $$;

revoke all on function public.vsl_criar_sessao(text, text, text, text, text, text, text, text, integer) from public;
revoke all on function public.vsl_atualizar_sessao(uuid, boolean, boolean, integer, boolean, boolean) from public;
grant execute on function public.vsl_criar_sessao(text, text, text, text, text, text, text, text, integer) to anon, authenticated;
grant execute on function public.vsl_atualizar_sessao(uuid, boolean, boolean, integer, boolean, boolean) to anon, authenticated;

-- ── Registrar vídeo (script subir-vsl, com a senha local) ──────────────────
create or replace function public.vsl_registrar_video(
  p_segredo     text,
  p_id          text,
  p_nome        text,
  p_duracao_seg integer,
  p_url         text,
  p_capa_url    text default ''
) returns void
language plpgsql security definer set search_path = public as $$
declare v_hash text;
begin
  select valor into v_hash from vsl_config where chave = 'segredo_upload_sha256';
  if v_hash is null or encode(extensions.digest(coalesce(p_segredo, ''), 'sha256'), 'hex') <> v_hash then
    raise exception 'senha de upload inválida';
  end if;
  insert into vsl_videos (id, nome, duracao_seg, url, capa_url)
  values (p_id, left(coalesce(p_nome, ''), 200), p_duracao_seg, p_url, coalesce(p_capa_url, ''))
  on conflict (id) do update set
    nome = excluded.nome, duracao_seg = excluded.duracao_seg,
    url = excluded.url, capa_url = excluded.capa_url;
end $$;
revoke all on function public.vsl_registrar_video(text, text, text, integer, text, text) from public;
grant execute on function public.vsl_registrar_video(text, text, text, integer, text, text) to anon, authenticated;

-- ── Leitura do painel (roda com o seu login; a RLS filtra) ─────────────────
-- p_agrupar: 'nenhum' | 'video' | 'utm_source' | 'utm_campaign' | 'utm_content' | 'dia'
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
      when 'dia'          then to_char(s.criado_em at time zone 'America/Sao_Paulo', 'YYYY-MM-DD')
      else 'total'
    end,
    count(*),
    count(*) filter (where s.deu_play),
    count(*) filter (where s.ativou_som),
    avg(least(s.max_segundo, v.duracao_seg)::numeric / v.duracao_seg) filter (where s.ativou_som),
    count(*) filter (where s.ativou_som and s.cta_seg is not null and s.max_segundo >= s.cta_seg),
    count(*) filter (where s.ativou_som and s.cta_seg is not null),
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

-- Curva de retenção: para cada ponto (a cada p_passo segundos), quantas
-- sessões COM SOM chegaram pelo menos até ali.
create or replace function public.vsl_curva(
  p_video    text,
  p_inicio   timestamptz default null,
  p_fim      timestamptz default null,
  p_source   text default null,
  p_campaign text default null,
  p_content  text default null,
  p_passo    integer default 5
) returns table (segundo integer, pessoas bigint, total bigint)
language sql stable set search_path = public as $$
  with base as (
    select s.max_segundo
    from vsl_sessoes s
    where s.video_id = p_video and s.ativou_som
      and (p_inicio   is null or s.criado_em >= p_inicio)
      and (p_fim      is null or s.criado_em <  p_fim)
      and (p_source   is null or s.utm_source   = p_source)
      and (p_campaign is null or s.utm_campaign = p_campaign)
      and (p_content  is null or s.utm_content  = p_content)
  ),
  pontos as (
    select generate_series(0, (select duracao_seg from vsl_videos where id = p_video), greatest(p_passo, 1)) as seg
  )
  select p.seg,
         count(b.max_segundo) filter (where b.max_segundo >= p.seg),
         (select count(*) from base)
  from pontos p
  left join base b on true
  group by p.seg
  order by p.seg
$$;

revoke all on function public.vsl_metricas(timestamptz, timestamptz, text, text, text, text, text) from public, anon;
revoke all on function public.vsl_curva(text, timestamptz, timestamptz, text, text, text, integer) from public, anon;
grant execute on function public.vsl_metricas(timestamptz, timestamptz, text, text, text, text, text) to authenticated;
grant execute on function public.vsl_curva(text, timestamptz, timestamptz, text, text, text, integer) to authenticated;

-- ── Valores seus (troque antes de executar) ─────────────────────────────────
insert into public.vsl_config (chave, valor)
values ('segredo_upload_sha256', 'COLE_AQUI_O_HASH')
on conflict (chave) do update set valor = excluded.valor;

insert into public.vsl_donos (user_id)
select id from auth.users where lower(email) = lower('COLE_AQUI_SEU_EMAIL')
on conflict do nothing;

-- Conferência: deve mostrar 1. Se mostrar 0, o e-mail acima não é o do seu login.
select count(*) as donas_cadastradas from public.vsl_donos;

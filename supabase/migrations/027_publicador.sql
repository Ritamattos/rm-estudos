-- Migration 027: ferramenta "Publicador" (aba Ferramentas).
-- Execute este SQL no Supabase SQL Editor ANTES de usar o Publicador.
-- Só cria tabelas, funções e um bucket novos; nada existente é alterado ou apagado.
--
-- Segurança:
--  * Os tokens da Meta ficam em rm_pub_tokens, com RLS ligada e NENHUMA
--    política: o navegador não lê nem escreve nada ali. Só as Edge Functions
--    (service role) acessam.
--  * O mesmo vale para os "state" do login (rm_pub_oauth_estados) e para as
--    páginas do Facebook esperando você escolher (rm_pub_fb_pendentes).
--  * Limite de posts por dia e intervalo mínimo entre posts da mesma conta
--    são conferidos AQUI no banco (gatilho), não só na tela.

-- ── Contas conectadas (Instagram e páginas do Facebook) ─────────────────────
create table if not exists public.rm_pub_contas (
  id               uuid        primary key default gen_random_uuid(),
  user_id          uuid        not null references auth.users(id) on delete cascade,
  plataforma       text        not null check (plataforma in ('instagram', 'facebook')),
  ext_id           text        not null,                 -- id da conta IG / da página
  username         text        not null default '',
  nome             text        not null default '',
  foto_url         text        not null default '',
  tipo_conta       text        not null default '',      -- BUSINESS / MEDIA_CREATOR / PAGE
  apelido          text        not null default '',
  cor              text        not null default '#7c3aed',
  status           text        not null default 'ativa'
                   check (status in ('ativa', 'vencendo', 'erro', 'pausada', 'desconectada')),
  pausa_motivo     text        not null default '',
  ultimo_erro      text        not null default '',
  ultimo_erro_em   timestamptz,
  limite_dia       integer     not null default 3 check (limite_dia between 1 and 5),
  intervalo_min    integer     not null default 120 check (intervalo_min between 30 and 1440),
  conta_nova       boolean     not null default false,
  nova_desde       date,                                  -- 1ª semana: 1/dia; 2ª: 2/dia
  token_expira_em  timestamptz,                           -- só a data; o token não fica aqui
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create unique index if not exists rm_pub_contas_ext_idx on public.rm_pub_contas(user_id, plataforma, ext_id);

-- ── Tokens: SÓ as Edge Functions (service role) acessam ─────────────────────
create table if not exists public.rm_pub_tokens (
  conta_id      uuid        primary key references public.rm_pub_contas(id) on delete cascade,
  user_id       uuid        not null references auth.users(id) on delete cascade,
  access_token  text        not null,
  expira_em     timestamptz,                              -- null = não vence (página do Facebook)
  renovado_em   timestamptz not null default now()
);

create table if not exists public.rm_pub_oauth_estados (
  state       text        primary key,
  user_id     uuid        not null references auth.users(id) on delete cascade,
  plataforma  text        not null check (plataforma in ('instagram', 'facebook')),
  criado_em   timestamptz not null default now()
);

create table if not exists public.rm_pub_fb_pendentes (
  id         uuid        primary key default gen_random_uuid(),
  user_id    uuid        not null references auth.users(id) on delete cascade,
  paginas    jsonb       not null default '[]',           -- com tokens: nunca vai ao navegador
  criado_em  timestamptz not null default now()
);

-- ── Posts (um por conta; posts criados juntos dividem o grupo_id) ───────────
create table if not exists public.rm_pub_posts (
  id                   uuid        primary key default gen_random_uuid(),
  user_id              uuid        not null references auth.users(id) on delete cascade,
  conta_id             uuid        not null references public.rm_pub_contas(id) on delete cascade,
  grupo_id             uuid,
  tipo                 text        not null check (tipo in ('foto', 'carrossel', 'reels', 'story_foto', 'story_video', 'fb_foto', 'fb_video', 'fb_texto')),
  legenda              text        not null default '',
  link                 text        not null default '',  -- Facebook: texto com link
  agendado_local       text        not null,             -- 'AAAA-MM-DD HH:mm' em America/Sao_Paulo
  jitter_min           integer     not null default 0 check (jitter_min between -15 and 15),
  publicar_em          timestamptz,                      -- calculado pelo gatilho (horário + jitter)
  status               text        not null default 'agendado'
                       check (status in ('agendado', 'publicando', 'publicado', 'erro', 'pausado', 'cancelado')),
  tentativas           integer     not null default 0,
  proxima_tentativa    timestamptz,
  container_id         text        not null default '',  -- vídeo ainda processando na Meta
  container_criado_em  timestamptz,
  ext_post_id          text        not null default '',
  permalink            text        not null default '',
  publicado_em         timestamptz,
  ultimo_erro          text        not null default '',
  manter_midia         boolean     not null default false,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
create index if not exists rm_pub_posts_fila_idx on public.rm_pub_posts(status, publicar_em);
create index if not exists rm_pub_posts_conta_idx on public.rm_pub_posts(conta_id, agendado_local);

create table if not exists public.rm_pub_midias (
  id         uuid        primary key default gen_random_uuid(),
  user_id    uuid        not null references auth.users(id) on delete cascade,
  post_id    uuid        not null references public.rm_pub_posts(id) on delete cascade,
  ordem      integer     not null default 0,
  nome       text        not null default '',
  path       text        not null default '',             -- no bucket rm-publicador ('' = link externo)
  url        text        not null default '',             -- link público que a Meta baixa
  mime       text        not null default '',
  tamanho    bigint      not null default 0,
  largura    integer,
  altura     integer,
  duracao    numeric,
  hash       text        not null default '',             -- SHA-256, para avisar mídia repetida
  apagada    boolean     not null default false,
  created_at timestamptz not null default now()
);
create index if not exists rm_pub_midias_post_idx on public.rm_pub_midias(post_id, ordem);
create index if not exists rm_pub_midias_path_idx on public.rm_pub_midias(path);

-- ── Execuções do robô e logs ────────────────────────────────────────────────
create table if not exists public.rm_pub_execucoes (
  id            uuid        primary key default gen_random_uuid(),
  user_id       uuid        not null references auth.users(id) on delete cascade,
  origem        text        not null default 'cron',     -- cron / manual
  iniciado_em   timestamptz not null default now(),
  terminado_em  timestamptz,
  processados   integer     not null default 0,
  publicados    integer     not null default 0,
  erros         integer     not null default 0,
  detalhe       jsonb       not null default '[]'
);
create index if not exists rm_pub_execucoes_user_idx on public.rm_pub_execucoes(user_id, iniciado_em desc);

create table if not exists public.rm_pub_logs (
  id         uuid        primary key default gen_random_uuid(),
  user_id    uuid        not null references auth.users(id) on delete cascade,
  conta_id   uuid        references public.rm_pub_contas(id) on delete cascade,
  post_id    uuid        references public.rm_pub_posts(id) on delete set null,
  nivel      text        not null default 'info' check (nivel in ('info', 'aviso', 'erro')),
  mensagem   text        not null default '',
  detalhe    jsonb       not null default '{}',
  criado_em  timestamptz not null default now()
);
create index if not exists rm_pub_logs_user_idx on public.rm_pub_logs(user_id, criado_em desc);

-- ── Proteções no banco ──────────────────────────────────────────────────────
-- Limite efetivo do dia: conta nova = 1/dia na 1ª semana, 2/dia na 2ª.
create or replace function public.rm_pub_limite_dia(c public.rm_pub_contas, dia date)
returns integer language sql stable as $$
  select case
    when c.conta_nova and c.nova_desde is not null and dia < c.nova_desde + 7  then least(1, c.limite_dia)
    when c.conta_nova and c.nova_desde is not null and dia < c.nova_desde + 14 then least(2, c.limite_dia)
    else least(5, greatest(1, c.limite_dia))
  end
$$;

create or replace function public.rm_pub_posts_antes()
returns trigger language plpgsql as $$
declare
  c        public.rm_pub_contas;
  dia      date;
  lim      integer;
  n        integer;
  vizinho  text;
begin
  new.updated_at := now();
  if new.agendado_local !~ '^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$' then
    raise exception 'Data e hora inválidas: use AAAA-MM-DD HH:mm.';
  end if;
  new.publicar_em := ((new.agendado_local || ':00')::timestamp + make_interval(mins => new.jitter_min))
                     at time zone 'America/Sao_Paulo';

  select * into c from public.rm_pub_contas where id = new.conta_id;
  if not found or c.user_id <> new.user_id then
    raise exception 'Conta não encontrada.';
  end if;

  -- Só um post "agendado" ocupa vaga. Mudanças que não mexem em conta,
  -- horário nem status (legenda, mídia…) não precisam de nova conferência.
  if new.status <> 'agendado' then return new; end if;
  if tg_op = 'UPDATE' and old.status = 'agendado' and old.conta_id = new.conta_id
     and old.agendado_local = new.agendado_local and old.jitter_min = new.jitter_min then
    return new;
  end if;
  -- Nova tentativa automática do robô (publicando → agendado): mesma vaga.
  if tg_op = 'UPDATE' and old.status = 'publicando' and old.agendado_local = new.agendado_local then
    return new;
  end if;

  dia := left(new.agendado_local, 10)::date;
  lim := public.rm_pub_limite_dia(c, dia);
  select count(*) into n from public.rm_pub_posts p
   where p.conta_id = new.conta_id and p.id <> new.id
     and p.status in ('agendado', 'publicando', 'publicado')
     and left(p.agendado_local, 10) = left(new.agendado_local, 10);
  if n >= lim then
    raise exception 'Limite de % post(s) por dia na conta "%" em %. Escolha outro dia.',
      lim, coalesce(nullif(c.apelido, ''), c.username), to_char(dia, 'DD/MM');
  end if;

  select right(p.agendado_local, 5) into vizinho from public.rm_pub_posts p
   where p.conta_id = new.conta_id and p.id <> new.id
     and p.status in ('agendado', 'publicando', 'publicado')
     and abs(extract(epoch from (p.publicar_em - new.publicar_em))) < c.intervalo_min * 60
   limit 1;
  if vizinho is not null then
    raise exception 'A conta "%" precisa de % entre posts e já tem um às % perto desse horário.',
      coalesce(nullif(c.apelido, ''), c.username),
      case when c.intervalo_min % 60 = 0 then (c.intervalo_min / 60) || ' h' else c.intervalo_min || ' min' end,
      vizinho;
  end if;
  return new;
end
$$;

drop trigger if exists rm_pub_posts_antes on public.rm_pub_posts;
create trigger rm_pub_posts_antes before insert or update on public.rm_pub_posts
  for each row execute function public.rm_pub_posts_antes();

create or replace function public.rm_pub_contas_antes()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  if new.conta_nova and new.nova_desde is null then
    new.nova_desde := (now() at time zone 'America/Sao_Paulo')::date;
  end if;
  return new;
end
$$;
drop trigger if exists rm_pub_contas_antes on public.rm_pub_contas;
create trigger rm_pub_contas_antes before insert or update on public.rm_pub_contas
  for each row execute function public.rm_pub_contas_antes();

-- ── RLS ─────────────────────────────────────────────────────────────────────
alter table public.rm_pub_contas         enable row level security;
alter table public.rm_pub_tokens         enable row level security;
alter table public.rm_pub_oauth_estados  enable row level security;
alter table public.rm_pub_fb_pendentes   enable row level security;
alter table public.rm_pub_posts          enable row level security;
alter table public.rm_pub_midias         enable row level security;
alter table public.rm_pub_execucoes      enable row level security;
alter table public.rm_pub_logs           enable row level security;

-- Contas: o app lê e ajusta (apelido, cor, limites, pausar). Quem cria é a
-- Edge Function do login; por isso não há política de insert.
drop policy if exists "Users read own pub contas" on public.rm_pub_contas;
create policy "Users read own pub contas" on public.rm_pub_contas for select using (auth.uid() = user_id);
drop policy if exists "Users update own pub contas" on public.rm_pub_contas;
create policy "Users update own pub contas" on public.rm_pub_contas for update
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "Users manage own pub posts" on public.rm_pub_posts;
create policy "Users manage own pub posts" on public.rm_pub_posts for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "Users manage own pub midias" on public.rm_pub_midias;
create policy "Users manage own pub midias" on public.rm_pub_midias for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "Users read own pub execucoes" on public.rm_pub_execucoes;
create policy "Users read own pub execucoes" on public.rm_pub_execucoes for select using (auth.uid() = user_id);
drop policy if exists "Users read own pub logs" on public.rm_pub_logs;
create policy "Users read own pub logs" on public.rm_pub_logs for select using (auth.uid() = user_id);

-- Tokens, states e páginas pendentes: sem política nenhuma (= navegador
-- bloqueado) e sem permissão para os papéis do navegador.
revoke all on public.rm_pub_tokens        from anon, authenticated;
revoke all on public.rm_pub_oauth_estados from anon, authenticated;
revoke all on public.rm_pub_fb_pendentes  from anon, authenticated;

-- ── Bucket público para a mídia (a Meta baixa por link público) ─────────────
-- 50 MB por arquivo = limite do plano gratuito do Supabase.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('rm-publicador', 'rm-publicador', true, 52428800,
        array['image/jpeg', 'image/png', 'video/mp4', 'video/quicktime'])
on conflict (id) do nothing;

drop policy if exists "Publicador upload own folder" on storage.objects;
create policy "Publicador upload own folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'rm-publicador' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "Publicador read own folder" on storage.objects;
create policy "Publicador read own folder" on storage.objects for select to authenticated
  using (bucket_id = 'rm-publicador' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "Publicador delete own folder" on storage.objects;
create policy "Publicador delete own folder" on storage.objects for delete to authenticated
  using (bucket_id = 'rm-publicador' and (storage.foldername(name))[1] = auth.uid()::text);

notify pgrst, 'reload schema';

-- ── Robô a cada 5 minutos (rode DEPOIS do deploy das funções) ───────────────
-- Fica num SQL separado no guia do Publicador, porque leva o seu segredo
-- PUBLICADOR_CRON_SECRET. Veja "Ligar o robô" no guia.

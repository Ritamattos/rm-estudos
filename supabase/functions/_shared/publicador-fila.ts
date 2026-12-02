// Publicador — fila de publicação (usada pelo robô publisher-run e pelo
// "Publicar agora" do publicador-api). Sempre com o cliente service role:
// é o único que lê rm_pub_tokens.
import { createClient } from 'npm:@supabase/supabase-js@2'
import {
  publicar, ErroMeta, VERSAO_PADRAO, renovarTokenInstagram, checarPagina, checarInstagram, tokenInstagramLogin,
} from './publicador-meta.js'

export const BUCKET = 'rm-publicador'
export const APP_URL = () => (Deno.env.get('APP_URL') || 'https://rm-estudos.vercel.app').replace(/\/$/, '')
export const versaoGraph = () => Deno.env.get('META_GRAPH_VERSION') || VERSAO_PADRAO

// One Meta app ("RM Publicador"): a single ID and secret for Instagram and
// Facebook. Instagram (Unified Login) also needs its configuration ID.
// META_FB_APP_ID / META_FB_APP_SECRET still win for Facebook when set, so an
// older setup keeps working.
export function credenciaisMeta(plataforma: 'instagram' | 'facebook') {
  const env = (k: string) => Deno.env.get(k) || ''
  if (plataforma === 'facebook') {
    return {
      appId: env('META_FB_APP_ID') || env('META_APP_ID'),
      appSecret: env('META_FB_APP_SECRET') || env('META_APP_SECRET'),
      configId: env('META_FB_CONFIG_ID'),
    }
  }
  return { appId: env('META_APP_ID'), appSecret: env('META_APP_SECRET'), configId: env('META_IG_CONFIG_ID') }
}

const MAX_TENTATIVAS = 2 // novas tentativas depois da 1ª
const TEMPO_MAX_MS = 95_000 // a função tem ~150 s no plano gratuito

// deno-lint-ignore no-explicit-any
type Db = any

export function clienteAdmin(): Db {
  return createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

// Robot calls (pg_cron) carry the secret header; nothing else is accepted.
export function cronAutorizado(req: Request): boolean {
  const segredo = Deno.env.get('PUBLICADOR_CRON_SECRET') || ''
  if (segredo.length < 16) return false
  const h = req.headers.get('x-cron-secret') || ''
  if (h.length !== segredo.length) return false
  let dif = 0
  for (let i = 0; i < h.length; i++) dif |= h.charCodeAt(i) ^ segredo.charCodeAt(i)
  return dif === 0
}

const agoraIso = () => new Date().toISOString()
function hojeSP(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
}
const diasEntre = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000)

// Same rule as rm_pub_limite_dia in the database.
// deno-lint-ignore no-explicit-any
export function limiteEfetivo(conta: any, dia: string): number {
  const base = Math.min(5, Math.max(1, conta.limite_dia || 3))
  if (conta.conta_nova && conta.nova_desde) {
    const d = diasEntre(conta.nova_desde, dia)
    if (d < 7) return Math.min(1, base)
    if (d < 14) return Math.min(2, base)
  }
  return base
}

export async function registrar(db: Db, user_id: string, conta_id: string | null, post_id: string | null, nivel: string, mensagem: string, detalhe: unknown = {}) {
  await db.from('rm_pub_logs').insert({ user_id, conta_id, post_id, nivel, mensagem, detalhe })
}

// Pauses an account (Meta restriction, or token problem) and holds its
// scheduled posts as "pausado": nothing is retried until I resume it.
// deno-lint-ignore no-explicit-any
export async function pausarConta(db: Db, conta: any, motivo: string, status: 'pausada' | 'erro' = 'pausada') {
  await db.from('rm_pub_contas').update({ status, pausa_motivo: motivo, ultimo_erro: motivo, ultimo_erro_em: agoraIso() }).eq('id', conta.id)
  await db.from('rm_pub_posts').update({ status: 'pausado', ultimo_erro: `Conta ${status === 'pausada' ? 'pausada' : 'com erro'}: ${motivo}` })
    .eq('conta_id', conta.id).eq('status', 'agendado')
}

// Deletes the post's files once nothing else still waiting uses them.
// deno-lint-ignore no-explicit-any
async function limparMidias(db: Db, post: any, midias: any[]) {
  if (post.manter_midia) return
  const paths = [...new Set(midias.filter(m => m.path && !m.apagada).map(m => m.path))]
  if (!paths.length) return
  const { data: outras } = await db.from('rm_pub_midias').select('path, rm_pub_posts!inner(status)')
    .in('path', paths).neq('post_id', post.id).in('rm_pub_posts.status', ['agendado', 'publicando', 'pausado', 'erro'])
  // deno-lint-ignore no-explicit-any
  const emUso = new Set((outras || []).map((o: any) => o.path))
  const apagar = paths.filter(p => !emUso.has(p))
  if (!apagar.length) return
  const { error } = await db.storage.from(BUCKET).remove(apagar)
  if (!error) await db.from('rm_pub_midias').update({ apagada: true }).in('path', apagar)
}

// One post (already claimed as "publicando").
// deno-lint-ignore no-explicit-any
export async function processarPost(db: Db, post: any, esperaMs = 25_000) {
  const { data: conta } = await db.from('rm_pub_contas').select('*').eq('id', post.conta_id).single()
  if (!conta) return { resultado: 'erro', motivo: 'conta não encontrada' }
  if (!['ativa', 'vencendo'].includes(conta.status)) {
    await db.from('rm_pub_posts').update({ status: 'pausado', ultimo_erro: 'A conta está pausada ou com erro. Retome a conta e reagende.' }).eq('id', post.id)
    return { resultado: 'pausado' }
  }
  // Safety net (the database already blocks it when scheduling).
  const dia = post.agendado_local.slice(0, 10)
  const { count } = await db.from('rm_pub_posts').select('id', { count: 'exact', head: true })
    .eq('conta_id', conta.id).eq('status', 'publicado').like('agendado_local', `${dia}%`)
  if ((count || 0) >= limiteEfetivo(conta, dia)) {
    const msg = `Limite de ${limiteEfetivo(conta, dia)} post(s) por dia desta conta já atingido.`
    await db.from('rm_pub_posts').update({ status: 'erro', ultimo_erro: msg }).eq('id', post.id)
    return { resultado: 'erro', motivo: msg }
  }
  const { data: tk } = await db.from('rm_pub_tokens').select('access_token').eq('conta_id', conta.id).maybeSingle()
  if (!tk?.access_token) {
    await pausarConta(db, conta, 'Conta sem acesso salvo. Reconecte a conta.', 'erro')
    await db.from('rm_pub_posts').update({ status: 'erro', ultimo_erro: 'Conta sem acesso salvo. Reconecte a conta.' }).eq('id', post.id)
    return { resultado: 'erro', motivo: 'sem token' }
  }
  const { data: midias } = await db.from('rm_pub_midias').select('*').eq('post_id', post.id).order('ordem')

  try {
    // deno-lint-ignore no-explicit-any
    const r: any = await publicar({ conta, token: tk.access_token, post, midias: midias || [], versao: versaoGraph(), esperaMs })
    if (r.estado === 'processando') {
      await db.from('rm_pub_posts').update({
        container_id: r.container_id, container_criado_em: post.container_criado_em || agoraIso(),
      }).eq('id', post.id)
      // Video stuck in Meta's queue for too long: give up on it.
      const desde = Date.parse(post.container_criado_em || agoraIso())
      if (Date.now() - desde > 45 * 60_000) throw new ErroMeta('O vídeo demorou demais para processar na Meta.', { tipo: 'midia' })
      return { resultado: 'processando' }
    }
    await db.from('rm_pub_posts').update({
      status: 'publicado', ext_post_id: r.ext_post_id, permalink: r.permalink || '', publicado_em: agoraIso(),
      ultimo_erro: '', proxima_tentativa: null,
    }).eq('id', post.id)
    if (conta.status === 'vencendo' && conta.token_expira_em && Date.parse(conta.token_expira_em) > Date.now() + 7 * 86400000) {
      await db.from('rm_pub_contas').update({ status: 'ativa' }).eq('id', conta.id)
    }
    await registrar(db, post.user_id, conta.id, post.id, 'info', 'Post publicado.', { permalink: r.permalink, id: r.ext_post_id })
    await limparMidias(db, post, midias || [])
    return { resultado: 'publicado', permalink: r.permalink }
  } catch (e) {
    // deno-lint-ignore no-explicit-any
    const err: any = e instanceof ErroMeta ? e : new ErroMeta('Falha inesperada ao publicar.', { tipo: 'temporario', original: String((e as Error)?.message || e) })
    const detalhe = { tipo: err.tipo, code: err.code, subcode: err.subcode, original: err.original }
    if (err.tipo === 'restricao') {
      await db.from('rm_pub_posts').update({ status: 'erro', ultimo_erro: err.message, container_id: '' }).eq('id', post.id)
      await pausarConta(db, conta, err.message, 'pausada')
      await registrar(db, post.user_id, conta.id, post.id, 'aviso', `Conta pausada automaticamente: ${err.message}`, detalhe)
      return { resultado: 'conta_pausada', motivo: err.message }
    }
    if (err.tipo === 'token') {
      await db.from('rm_pub_posts').update({ status: 'erro', ultimo_erro: err.message, container_id: '' }).eq('id', post.id)
      await pausarConta(db, conta, err.message, 'erro')
      await registrar(db, post.user_id, conta.id, post.id, 'erro', err.message, detalhe)
      return { resultado: 'erro', motivo: err.message }
    }
    const tentativas = (post.tentativas || 0) + 1
    if (err.tipo === 'temporario' && tentativas <= MAX_TENTATIVAS) {
      const proxima = new Date(Date.now() + tentativas * 15 * 60_000).toISOString() // 15 min, depois 30 min
      await db.from('rm_pub_posts').update({ status: 'agendado', tentativas, proxima_tentativa: proxima, container_id: '', container_criado_em: null, ultimo_erro: `${err.message} Nova tentativa ${tentativas} de ${MAX_TENTATIVAS} em ${tentativas * 15} min.` }).eq('id', post.id)
      await registrar(db, post.user_id, conta.id, post.id, 'aviso', `Falhou, vai tentar de novo: ${err.message}`, detalhe)
      return { resultado: 'nova_tentativa', motivo: err.message }
    }
    await db.from('rm_pub_posts').update({ status: 'erro', tentativas, ultimo_erro: err.message, container_id: '' }).eq('id', post.id)
    await db.from('rm_pub_contas').update({ ultimo_erro: err.message, ultimo_erro_em: agoraIso() }).eq('id', conta.id)
    await registrar(db, post.user_id, conta.id, post.id, 'erro', err.message, detalhe)
    return { resultado: 'erro', motivo: err.message }
  }
}

// Claims a scheduled post (so two runs never publish it twice).
async function reservar(db: Db, id: string): Promise<boolean> {
  const { data } = await db.from('rm_pub_posts').update({ status: 'publicando' }).eq('id', id).eq('status', 'agendado').select('id')
  return !!data?.length
}

// Runs the queue. postId: only that post ("Publicar agora", from its owner).
export async function rodarFila(db: Db, { postId = null, userId = null, origem = 'cron' }: { postId?: string | null; userId?: string | null; origem?: string } = {}) {
  const inicio = Date.now()
  const agora = agoraIso()
  // deno-lint-ignore no-explicit-any
  const porUsuario = new Map<string, any>()
  // deno-lint-ignore no-explicit-any
  const anotar = (post: any, r: any) => {
    const u = porUsuario.get(post.user_id) || { processados: 0, publicados: 0, erros: 0, detalhe: [] }
    u.processados++
    if (r.resultado === 'publicado') u.publicados++
    if (['erro', 'conta_pausada'].includes(r.resultado)) u.erros++
    u.detalhe.push({ post: post.id, ...r })
    porUsuario.set(post.user_id, u)
  }

  // deno-lint-ignore no-explicit-any
  let fila: any[] = []
  if (postId) {
    const { data } = await db.from('rm_pub_posts').select('*').eq('id', postId).eq('user_id', userId).maybeSingle()
    if (!data) return { erro: 'Post não encontrado.' }
    if (data.status !== 'agendado') return { erro: 'Só dá para publicar agora um post agendado.' }
    fila = [data]
  } else {
    // Posts left "publicando" by a run that crashed (no container): retry.
    const limite = new Date(Date.now() - 15 * 60_000).toISOString()
    const { data: presos } = await db.from('rm_pub_posts').select('*').eq('status', 'publicando').eq('container_id', '').lt('updated_at', limite)
    for (const p of presos || []) {
      const t = (p.tentativas || 0) + 1
      await db.from('rm_pub_posts').update(t <= MAX_TENTATIVAS
        ? { status: 'agendado', tentativas: t, proxima_tentativa: agora, ultimo_erro: 'A tentativa anterior não terminou; tentando de novo.' }
        : { status: 'erro', tentativas: t, ultimo_erro: 'A publicação não terminou depois de 3 tentativas.' }).eq('id', p.id)
    }
    // Videos still processing at Meta: continue them.
    const { data: proc } = await db.from('rm_pub_posts').select('*').eq('status', 'publicando').neq('container_id', '').limit(5)
    for (const p of proc || []) {
      if (Date.now() - inicio > TEMPO_MAX_MS) break
      anotar(p, await processarPost(db, p, 15_000))
    }
    const { data: vencidos } = await db.from('rm_pub_posts').select('*').eq('status', 'agendado').lte('publicar_em', agora)
      .order('publicar_em').limit(15)
    // deno-lint-ignore no-explicit-any
    fila = (vencidos || []).filter((p: any) => !p.proxima_tentativa || p.proxima_tentativa <= agora)
  }

  for (const p of fila) {
    if (Date.now() - inicio > TEMPO_MAX_MS) break
    if (!(await reservar(db, p.id))) continue
    anotar(p, await processarPost(db, { ...p, status: 'publicando' }, postId ? 20_000 : 25_000))
  }

  for (const [user_id, u] of porUsuario) {
    await db.from('rm_pub_execucoes').insert({ user_id, origem, terminado_em: agoraIso(), ...u })
  }
  const resumo = [...porUsuario.values()].reduce((a, u) => ({ processados: a.processados + u.processados, publicados: a.publicados + u.publicados, erros: a.erros + u.erros }), { processados: 0, publicados: 0, erros: 0 })
  return { ok: true, ...resumo, detalhe: postId ? porUsuario.get(userId!)?.detalhe?.[0] || null : undefined }
}

// Token renewal (daily robot and the "Renovar" button).
// deno-lint-ignore no-explicit-any
export async function renovarConta(db: Db, conta: any, forcar = false) {
  const { data: tk } = await db.from('rm_pub_tokens').select('*').eq('conta_id', conta.id).maybeSingle()
  if (!tk) return { ok: false, motivo: 'Conta sem acesso salvo. Reconecte.' }
  try {
    if (conta.plataforma === 'facebook') {
      await checarPagina({ conta, token: tk.access_token, versao: versaoGraph() })
      if (conta.status === 'erro' || conta.status === 'vencendo') await db.from('rm_pub_contas').update({ status: 'ativa', ultimo_erro: '' }).eq('id', conta.id)
      return { ok: true }
    }
    // Unified Login: the system-user token has no refresh. It usually never
    // expires; just check it still works. If it does expire soon, the only
    // way out is connecting again.
    if (!tokenInstagramLogin(tk.access_token)) {
      await checarInstagram({ conta, token: tk.access_token, versao: versaoGraph() })
      const resta = tk.expira_em ? Date.parse(tk.expira_em) - Date.now() : Infinity
      if (resta < 15 * 86400000) {
        const dias = Math.max(0, Math.floor(resta / 86400000))
        const msg = `O acesso vence em ${dias} dia(s) e não renova sozinho. Reconecte a conta.`
        await db.from('rm_pub_contas').update({ status: resta <= 0 ? 'erro' : 'vencendo', ultimo_erro: msg, ultimo_erro_em: agoraIso() }).eq('id', conta.id)
        return { ok: false, motivo: msg }
      }
      if (conta.status === 'erro' || conta.status === 'vencendo') await db.from('rm_pub_contas').update({ status: 'ativa', ultimo_erro: '' }).eq('id', conta.id)
      return { ok: true }
    }
    const restaMs = tk.expira_em ? Date.parse(tk.expira_em) - Date.now() : 0
    const idadeMs = Date.now() - Date.parse(tk.renovado_em)
    if (!forcar && restaMs > 15 * 86400000) return { ok: true, pulou: true }
    if (idadeMs < 24 * 3600000) return { ok: true, pulou: true, motivo: 'O token tem menos de 24 h; a Meta só renova depois disso.' }
    const novo = await renovarTokenInstagram({ token: tk.access_token })
    await db.from('rm_pub_tokens').update({ access_token: novo.token, expira_em: novo.expiraEm, renovado_em: agoraIso() }).eq('conta_id', conta.id)
    await db.from('rm_pub_contas').update({
      token_expira_em: novo.expiraEm,
      ...(conta.status === 'vencendo' || conta.status === 'erro' ? { status: 'ativa', ultimo_erro: '' } : {}),
    }).eq('id', conta.id)
    await registrar(db, conta.user_id, conta.id, null, 'info', 'Acesso renovado por mais ~60 dias.')
    return { ok: true }
  } catch (e) {
    const msg = `Não consegui renovar o acesso: ${(e as Error)?.message || e}. Reconecte a conta.`
    const vencido = tk.expira_em && Date.parse(tk.expira_em) < Date.now()
    await db.from('rm_pub_contas').update({ status: vencido ? 'erro' : 'vencendo', ultimo_erro: msg, ultimo_erro_em: agoraIso() }).eq('id', conta.id)
    await registrar(db, conta.user_id, conta.id, null, 'erro', msg)
    return { ok: false, motivo: msg }
  }
}

export { hojeSP }

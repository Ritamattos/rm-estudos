// Publicador — conversa com as APIs OFICIAIS da Meta (nada além disso):
//   Instagram API with Unified Login   → graph.facebook.com
//   Páginas do Facebook (Graph API)    → graph.facebook.com
//   (contas antigas, conectadas pelo "Instagram Login", têm token que começa
//    com "IG" e continuam em graph.instagram.com)
// Fluxo do Instagram: cria o container (/media) → confere status_code →
// publica (/media_publish). Vídeo (Reels/Story) pode levar minutos para
// processar: devolve { estado: 'processando' } e o robô continua na rodada
// seguinte, sem criar outro container.
// JS puro (sem Deno/npm) para rodar nas Edge Functions e nos testes em Node.

export const VERSAO_PADRAO = 'v27.0'
const IG = v => `https://graph.instagram.com/${v}`
const FB = v => `https://graph.facebook.com/${v}`
// Instagram Login tokens start with "IG"; Unified Login (Facebook) tokens don't.
export const tokenInstagramLogin = token => /^IG/.test(String(token || ''))
const igBase = (v, token) => (tokenInstagramLogin(token) ? IG(v) : FB(v))

export const TIPOS_IG = ['foto', 'carrossel', 'reels', 'story_foto', 'story_video']
export const TIPOS_FB = ['fb_foto', 'fb_video', 'fb_texto']

// ── Erros ───────────────────────────────────────────────────────────────────
// tipo:
//   restricao  → bloqueio, spam, restrição ou limite de publicação: PAUSA a conta, sem nova tentativa
//   token      → login vencido/revogado ou sem permissão: conta com erro, reconectar
//   midia      → problema no arquivo/legenda: não adianta tentar de novo
//   temporario → falha passageira da Meta/rede: até 2 novas tentativas
export class ErroMeta extends Error {
  constructor(amigavel, { tipo = 'temporario', code = null, subcode = null, original = '' } = {}) {
    super(amigavel)
    this.name = 'ErroMeta'
    this.tipo = tipo
    this.code = code
    this.subcode = subcode
    this.original = original
  }
}

const SUB = {
  2207001: ['temporario', 'O Instagram teve uma falha interna.'],
  2207003: ['temporario', 'O Instagram demorou demais para baixar a mídia.'],
  2207004: ['midia', 'A imagem é grande demais (máximo 8 MB).'],
  2207005: ['midia', 'Formato de mídia não aceito pelo Instagram.'],
  2207006: ['midia', 'A mídia não foi encontrada no link enviado.'],
  2207008: ['temporario', 'O Instagram não conseguiu preparar a mídia.'],
  2207009: ['midia', 'Proporção da imagem fora do aceito (entre 4:5 e 1,91:1).'],
  2207010: ['midia', 'Legenda longa demais (máximo 2.200 caracteres).'],
  2207020: ['temporario', 'A preparação da mídia expirou; será refeita.'],
  2207023: ['midia', 'Tipo de mídia desconhecido para o Instagram.'],
  2207026: ['midia', 'Formato de vídeo não aceito (use MP4 ou MOV, H.264 + AAC).'],
  2207027: ['temporario', 'A mídia ainda não estava pronta para publicar.'],
  2207028: ['midia', 'O carrossel não passou na validação do Instagram.'],
  2207032: ['temporario', 'O Instagram não conseguiu criar o post.'],
  2207042: ['restricao', 'A conta atingiu o limite de publicações da Meta nas últimas 24 h.'],
  2207050: ['restricao', 'A conta está restrita ou inativa no Instagram.'],
  2207051: ['restricao', 'O Instagram bloqueou a ação (possível spam ou restrição).'],
  2207052: ['temporario', 'O Instagram não conseguiu baixar a mídia do link.'],
  2207053: ['temporario', 'Erro desconhecido no envio da mídia.'],
}

export function classificarErro(err = {}) {
  const code = Number(err.code) || null
  const subcode = Number(err.error_subcode) || null
  const original = [err.error_user_title, err.error_user_msg, err.message].filter(Boolean).join(' — ')
  const txt = `${err.message || ''} ${err.error_user_msg || ''}`
  const mk = (tipo, msg) => new ErroMeta(msg, { tipo, code, subcode, original })
  if (subcode && SUB[subcode]) return mk(...SUB[subcode])
  if (code === 368) return mk('restricao', 'A Meta bloqueou temporariamente a conta por violar regras (código 368).')
  if ([4, 17, 32, 613, 80001, 80002, 80006].includes(code)) return mk('restricao', 'A conta atingiu um limite de uso da Meta.')
  if (code === 1 || code === 2 || err.is_transient) return mk('temporario', 'A Meta teve uma falha passageira.')
  if (/spam|restricted|restriction|blocked|temporarily blocked|bloquead|limit.*(post|publish)|publishing limit/i.test(txt)) return mk('restricao', 'A Meta recusou por restrição, bloqueio ou limite de publicação.')
  if (code === 190 || code === 102 || code === 463 || code === 467) return mk('token', 'O acesso à conta venceu ou foi removido. Reconecte a conta.')
  if (code === 10 || (code >= 200 && code < 300)) return mk('token', 'Falta permissão para publicar nesta conta. Reconecte e aceite todas as permissões.')
  if (code === 100 && /url|download|fetch|media/i.test(txt)) return mk('midia', 'A Meta não aceitou a mídia ou o link dela.')
  if (code === 100) return mk('midia', 'A Meta recusou um dos dados do post.')
  return mk('temporario', 'A Meta recusou o post.')
}

// ── Chamadas ────────────────────────────────────────────────────────────────
async function chamar(fetchFn, base, caminho, { method = 'GET', params = {}, token }) {
  const p = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v))
  p.set('access_token', token)
  const url = `${base}/${caminho}`
  let res
  try {
    res = method === 'GET'
      ? await fetchFn(`${url}?${p}`)
      : await fetchFn(url, { method, headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: p.toString() })
  } catch (e) {
    throw new ErroMeta('Sem conexão com a Meta agora.', { tipo: 'temporario', original: String(e?.message || e) })
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok || data?.error) throw classificarErro(data?.error || { message: `HTTP ${res.status}` })
  return data
}

const esperar = ms => new Promise(r => setTimeout(r, ms))

// ── Instagram ───────────────────────────────────────────────────────────────
// Limite oficial: quantos posts a conta já publicou pela API nas últimas 24 h.
export async function limiteInstagram({ conta, token, fetchFn = fetch, versao = VERSAO_PADRAO }) {
  const d = await chamar(fetchFn, igBase(versao, token), `${conta.ext_id}/content_publishing_limit`, { params: { fields: 'quota_usage,config' }, token })
  const item = Array.isArray(d?.data) ? d.data[0] : d
  const uso = Number(item?.quota_usage ?? 0)
  const total = Number(item?.config?.quota_total ?? 100)
  return { uso, total }
}

async function statusContainer(fetchFn, versao, id, token) {
  const d = await chamar(fetchFn, igBase(versao, token), id, { params: { fields: 'status_code,status' }, token })
  return { code: d.status_code, detalhe: d.status || '' }
}

// Waits for a container until FINISHED (or the time runs out).
async function aguardar(fetchFn, versao, id, token, esperaMs, passoMs, dormir) {
  const maxConsultas = Math.max(1, Math.floor(esperaMs / passoMs))
  for (let i = 1; ; i++) {
    const st = await statusContainer(fetchFn, versao, id, token)
    if (st.code === 'FINISHED' || st.code === 'PUBLISHED') return 'pronto'
    if (st.code === 'ERROR' || st.code === 'EXPIRED') {
      throw new ErroMeta(st.code === 'EXPIRED' ? 'A preparação da mídia expirou.' : `A Meta não conseguiu processar a mídia${st.detalhe ? ` (${st.detalhe})` : ''}.`,
        { tipo: st.code === 'EXPIRED' ? 'temporario' : 'midia', original: st.detalhe })
    }
    if (i >= maxConsultas) return 'processando'
    await dormir(passoMs)
  }
}

const ehVideo = m => /^video\//.test(m.mime || '') || /\.(mp4|mov)(\?|$)/i.test(m.url || '')

async function criarContainerIg(fetchFn, versao, conta, token, post, midias) {
  const base = igBase(versao, token)
  const criar = params => chamar(fetchFn, base, `${conta.ext_id}/media`, { method: 'POST', params, token })
  const m0 = midias[0]
  switch (post.tipo) {
    case 'foto':
      return (await criar({ image_url: m0.url, caption: post.legenda })).id
    case 'reels':
      return (await criar({ media_type: 'REELS', video_url: m0.url, caption: post.legenda, share_to_feed: 'true' })).id
    case 'story_foto':
      return (await criar({ media_type: 'STORIES', image_url: m0.url })).id
    case 'story_video':
      return (await criar({ media_type: 'STORIES', video_url: m0.url })).id
    case 'carrossel': {
      const filhos = []
      for (const m of midias) {
        const p = ehVideo(m) ? { media_type: 'VIDEO', video_url: m.url, is_carousel_item: 'true' } : { image_url: m.url, is_carousel_item: 'true' }
        filhos.push((await criar(p)).id)
      }
      return { filhos, criarPai: () => criar({ media_type: 'CAROUSEL', children: filhos.join(','), caption: post.legenda }) }
    }
    default:
      throw new ErroMeta('Tipo de post desconhecido.', { tipo: 'midia' })
  }
}

// ── Publicar um post ────────────────────────────────────────────────────────
// → { estado: 'publicado', ext_post_id, permalink }
//   { estado: 'processando', container_id }    (vídeo ainda na fila da Meta)
// ErroMeta em caso de recusa.
export async function publicar({
  conta, token, post, midias = [], fetchFn = fetch, versao = VERSAO_PADRAO,
  esperaMs = 30000, passoMs = 3000, dormir = esperar, checarLimite = true,
}) {
  if (conta.plataforma === 'facebook') return publicarFacebook({ conta, token, post, midias, fetchFn, versao })
  if (!TIPOS_IG.includes(post.tipo)) throw new ErroMeta('Este tipo de post é só para página do Facebook.', { tipo: 'midia' })
  const precisaMidia = post.tipo === 'carrossel' ? 2 : 1
  if (midias.length < precisaMidia) throw new ErroMeta(post.tipo === 'carrossel' ? 'O carrossel precisa de 2 a 10 imagens.' : 'O post está sem mídia.', { tipo: 'midia' })

  let container = post.container_id || ''
  if (!container) {
    if (checarLimite) {
      const { uso, total } = await limiteInstagram({ conta, token, fetchFn, versao })
      if (uso >= total) throw new ErroMeta(`A conta já publicou ${uso} de ${total} posts permitidos pela Meta nas últimas 24 h.`, { tipo: 'restricao' })
    }
    const c = await criarContainerIg(fetchFn, versao, conta, token, post, midias)
    if (typeof c === 'object') {
      // Carousel: every child must be ready before the parent is created.
      for (const f of c.filhos) {
        const st = await aguardar(fetchFn, versao, f, token, esperaMs, passoMs, dormir)
        if (st !== 'pronto') throw new ErroMeta('Um item do carrossel demorou demais para processar.', { tipo: 'temporario' })
      }
      container = (await c.criarPai()).id
    } else container = c
  }
  const st = await aguardar(fetchFn, versao, container, token, esperaMs, passoMs, dormir)
  if (st === 'processando') return { estado: 'processando', container_id: container }

  const pub = await chamar(fetchFn, igBase(versao, token), `${conta.ext_id}/media_publish`, { method: 'POST', params: { creation_id: container }, token })
  let permalink = ''
  try { permalink = (await chamar(fetchFn, igBase(versao, token), pub.id, { params: { fields: 'permalink' }, token })).permalink || '' } catch { /* published anyway */ }
  return { estado: 'publicado', ext_post_id: pub.id, permalink, container_id: container }
}

async function publicarFacebook({ conta, token, post, midias, fetchFn, versao }) {
  const base = FB(versao)
  const page = conta.ext_id
  let r
  if (post.tipo === 'fb_foto') {
    if (!midias[0]) throw new ErroMeta('O post está sem a foto.', { tipo: 'midia' })
    r = await chamar(fetchFn, base, `${page}/photos`, { method: 'POST', params: { url: midias[0].url, caption: post.legenda, published: 'true' }, token })
  } else if (post.tipo === 'fb_video') {
    if (!midias[0]) throw new ErroMeta('O post está sem o vídeo.', { tipo: 'midia' })
    r = await chamar(fetchFn, base, `${page}/videos`, { method: 'POST', params: { file_url: midias[0].url, description: post.legenda }, token })
    return { estado: 'publicado', ext_post_id: r.id, permalink: `https://www.facebook.com/${page}/videos/${r.id}` }
  } else if (post.tipo === 'fb_texto') {
    if (!post.legenda && !post.link) throw new ErroMeta('Escreva um texto ou coloque um link.', { tipo: 'midia' })
    r = await chamar(fetchFn, base, `${page}/feed`, { method: 'POST', params: { message: post.legenda, link: post.link }, token })
  } else {
    throw new ErroMeta('Este tipo de post é só para Instagram.', { tipo: 'midia' })
  }
  const id = r.post_id || r.id
  let permalink = ''
  try { permalink = (await chamar(fetchFn, base, id, { params: { fields: 'permalink_url' }, token })).permalink_url || '' } catch { /* published anyway */ }
  return { estado: 'publicado', ext_post_id: id, permalink }
}

// ── Login / tokens ──────────────────────────────────────────────────────────
// Instagram (Unified Login): the permissions are NOT sent in the URL; they
// come from the configuration (config_id) made in the App Dashboard, and use
// the instagram_* names (instagram_business_* are only for the old
// "Instagram Login"). Listed here for the guide.
export const ESCOPOS_IG = ['instagram_basic', 'instagram_content_publish']
export const ESCOPOS_FB = ['pages_show_list', 'pages_manage_posts', 'pages_read_engagement']

// Instagram API with Unified Login (Facebook Login for Business with a
// system-user configuration): connects an Instagram professional account
// without a Facebook Page. override_default_response_type is required for
// system-user (BISU) configurations.
export function urlLoginInstagram({ appId, configId, redirectUri, state }) {
  const p = new URLSearchParams({
    client_id: appId, config_id: configId, redirect_uri: redirectUri,
    response_type: 'code', override_default_response_type: 'true', state,
  })
  return `https://www.facebook.com/dialog/oauth?${p}`
}

// Facebook Login for Business: with a configuration (config_id) when there
// is one; otherwise the classic scope list.
export function urlLoginFacebook({ appId, redirectUri, state, configId = '', versao = VERSAO_PADRAO }) {
  const p = new URLSearchParams({ client_id: appId, redirect_uri: redirectUri, state, response_type: 'code' })
  if (configId) p.set('config_id', configId)
  else p.set('scope', ESCOPOS_FB.join(','))
  return `https://www.facebook.com/${versao}/dialog/oauth?${p}`
}

async function json(res) {
  const d = await res.json().catch(() => ({}))
  if (!res.ok || d.error || d.error_message) {
    const e = d.error || { message: d.error_message || `HTTP ${res.status}`, code: d.code }
    throw classificarErro(typeof e === 'string' ? { message: e } : e)
  }
  return d
}

// When the token stops working (null = never). Uses the app token
// ("appId|appSecret"); if Meta doesn't answer, assumes it doesn't expire.
export async function validadeToken({ token, appId, appSecret, fetchFn = fetch, versao = VERSAO_PADRAO }) {
  try {
    const d = await json(await fetchFn(`${FB(versao)}/debug_token?${new URLSearchParams({ input_token: token, access_token: `${appId}|${appSecret}` })}`))
    const exp = Number(d.data?.expires_at || 0)
    return exp > 0 ? new Date(exp * 1000).toISOString() : null
  } catch {
    return null
  }
}

// Unified Login: code → Business Integration System User token (by default
// it never expires) → the Instagram accounts shared in the login.
// Everything on graph.facebook.com.
export async function trocarCodigoInstagram({ code, appId, appSecret, redirectUri, fetchFn = fetch, versao = VERSAO_PADRAO }) {
  const base = FB(versao)
  const t = await json(await fetchFn(`${base}/oauth/access_token?${new URLSearchParams({ client_id: appId, client_secret: appSecret, redirect_uri: redirectUri, code })}`))
  const token = t.access_token
  if (!token) throw new ErroMeta('A Meta não devolveu o acesso.', { tipo: 'token' })
  const expiraEm = await validadeToken({ token, appId, appSecret, fetchFn, versao })

  const contas = []
  let url = `${base}/me/assigned_instagram_accounts?${new URLSearchParams({ fields: 'id,username', limit: '100', access_token: token })}`
  for (let i = 0; url && i < 10; i++) {
    const d = await json(await fetchFn(url))
    for (const a of d.data || []) {
      let perfil = {}
      try { perfil = await chamar(fetchFn, base, a.id, { params: { fields: 'username,name,profile_picture_url' }, token }) } catch { /* the id is enough */ }
      contas.push({
        ext_id: String(a.id),
        username: perfil.username || a.username || '', nome: perfil.name || '',
        foto_url: perfil.profile_picture_url || '', tipo_conta: '',
      })
    }
    url = d.paging?.next || ''
  }
  return { token, expiraEm, contas }
}

// Checks an Instagram account still answers with the saved token.
export async function checarInstagram({ conta, token, fetchFn = fetch, versao = VERSAO_PADRAO }) {
  return chamar(fetchFn, igBase(versao, token), conta.ext_id, { params: { fields: 'id,username' }, token })
}

// Renews a long-lived Instagram token (it must be at least 24 h old).
export async function renovarTokenInstagram({ token, fetchFn = fetch }) {
  const d = await json(await fetchFn(`https://graph.instagram.com/refresh_access_token?${new URLSearchParams({ grant_type: 'ig_refresh_token', access_token: token })}`))
  return { token: d.access_token, expiraEm: new Date(Date.now() + (Number(d.expires_in) || 5184000) * 1000).toISOString() }
}

// code → long-lived user token → the pages I manage (page tokens made from a
// long-lived user token don't expire).
export async function paginasFacebook({ code, appId, appSecret, redirectUri, fetchFn = fetch, versao = VERSAO_PADRAO }) {
  const base = FB(versao)
  const curto = await json(await fetchFn(`${base}/oauth/access_token?${new URLSearchParams({ client_id: appId, client_secret: appSecret, redirect_uri: redirectUri, code })}`))
  const longo = await json(await fetchFn(`${base}/oauth/access_token?${new URLSearchParams({ grant_type: 'fb_exchange_token', client_id: appId, client_secret: appSecret, fb_exchange_token: curto.access_token })}`))
  const paginas = []
  let url = `${base}/me/accounts?${new URLSearchParams({ fields: 'id,name,access_token,picture{url},tasks', limit: '100', access_token: longo.access_token })}`
  for (let i = 0; url && i < 10; i++) {
    const d = await json(await fetchFn(url))
    for (const p of d.data || []) {
      paginas.push({ id: String(p.id), nome: p.name || '', foto: p.picture?.data?.url || '', token: p.access_token, podePublicar: !p.tasks || p.tasks.includes('CREATE_CONTENT') || p.tasks.includes('MANAGE') })
    }
    url = d.paging?.next || ''
  }
  return paginas
}

// Checks a page token still works.
export async function checarPagina({ conta, token, fetchFn = fetch, versao = VERSAO_PADRAO }) {
  return chamar(fetchFn, FB(versao), conta.ext_id, { params: { fields: 'id,name' }, token })
}

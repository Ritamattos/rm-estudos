// Meta Ad Library search, without login. The page loads the ads as JSON
// (first batch inside the HTML, the rest through /api/graphql/ while you
// scroll), so the ads are read from that JSON, not from the screen.
import { sleep, pausa } from './chrome.js'
import { dataSP, hojeSP, diasEntre } from './util.js'

export function urlBusca(palavra, pais) {
  const p = new URLSearchParams({
    active_status: 'active', ad_type: 'all', country: pais, is_targeted_country: 'false',
    media_type: 'all', q: palavra, search_type: 'keyword_unordered',
  })
  return `https://www.facebook.com/ads/library/?${p}`
}

// Every ad object inside any JSON (they always have ad_archive_id + snapshot).
export function acharAnuncios(json, out = []) {
  if (!json || typeof json !== 'object') return out
  if (Array.isArray(json)) { for (const x of json) acharAnuncios(x, out); return out }
  if (json.ad_archive_id && json.snapshot) { out.push(json); return out }
  for (const v of Object.values(json)) if (v && typeof v === 'object') acharAnuncios(v, out)
  return out
}

// has_next_page of the last page_info seen (null when absent).
function temProxima(json) {
  let r = null
  const walk = o => {
    if (!o || typeof o !== 'object') return
    if (o.search_results_connection?.page_info) r = !!o.search_results_connection.page_info.has_next_page
    for (const v of Object.values(o)) if (v && typeof v === 'object') walk(v)
  }
  walk(json)
  return r
}

// GraphQL bodies can carry several JSON documents, one per line.
export function lerJsons(texto) {
  const out = []
  for (const linha of String(texto).split('\n')) {
    const t = linha.trim()
    if (!t.startsWith('{')) continue
    try { out.push(JSON.parse(t)) } catch { /* not JSON */ }
  }
  return out
}

const txt = v => (v == null ? '' : typeof v === 'object' ? String(v.text ?? '') : String(v)).trim()
// Dynamic ads keep placeholders such as {{product.name}}: useless as copy.
const semModelo = s => (/\{\{[\w.]+\}\}/.test(s) ? '' : s)

export function dominioDe(url) {
  try { return new URL(url).hostname.toLowerCase().replace(/^www\./, '') } catch { return '' }
}

// Facebook wraps outbound links in l.facebook.com/l.php?u=...
export function linkReal(url) {
  if (!url) return ''
  try {
    const u = new URL(url)
    if (/(^|\.)facebook\.com$/.test(u.hostname) && u.pathname.startsWith('/l.php')) return u.searchParams.get('u') || url
    return url
  } catch { return url }
}

// Ad Library object → row of anuncios_minerados (without user/dates of collection).
export function normalizar(r, { palavra, pais, hoje = hojeSP() }) {
  const s = r.snapshot || {}
  const cards = (s.cards || []).filter(Boolean)
  const c0 = cards[0] || {}
  const videos = [...(s.videos || []), ...(s.extra_videos || [])]
  const imagens = [...(s.images || []), ...(s.extra_images || [])]
  const midias = [
    ...videos.map(v => ({ tipo: 'video', url: v.video_hd_url || v.video_sd_url || '', thumb: v.video_preview_image_url || '' })),
    ...cards.filter(c => c.video_hd_url || c.video_sd_url).map(c => ({ tipo: 'video', url: c.video_hd_url || c.video_sd_url, thumb: c.video_preview_image_url || '' })),
    ...imagens.map(i => ({ tipo: 'imagem', url: i.original_image_url || i.resized_image_url || '', thumb: i.resized_image_url || '' })),
    ...cards.filter(c => !(c.video_hd_url || c.video_sd_url) && (c.original_image_url || c.resized_image_url)).map(c => ({ tipo: 'imagem', url: c.original_image_url || c.resized_image_url, thumb: c.resized_image_url || '' })),
  ].filter(m => m.url)
  const video = midias.find(m => m.tipo === 'video')
  const formato = s.display_format === 'DCO' || s.display_format === 'DPA' ? 'dinamico'
    : cards.length > 1 ? 'carrossel' : video ? 'video' : midias.length ? 'imagem' : (s.display_format || '').toLowerCase()
  const link = linkReal(s.link_url || c0.link_url || '')
  const inicio = r.start_date ? dataSP(r.start_date) : null
  const vistoAte = r.end_date ? dataSP(r.end_date) : null
  return {
    ad_id: String(r.ad_archive_id),
    page_id: String(r.page_id || s.page_id || ''),
    page_nome: r.page_name || s.page_name || '',
    page_link: s.page_profile_uri || (r.page_id ? `https://www.facebook.com/${r.page_id}` : ''),
    texto: semModelo(txt(s.body) || txt(c0.body)),
    titulo: semModelo(txt(s.title) || txt(c0.title)),
    cta: txt(s.cta_text) || txt(c0.cta_text),
    link_destino: link,
    dominio: dominioDe(link),
    formato,
    thumb_url: video?.thumb || midias[0]?.thumb || midias[0]?.url || '',
    video_url: video?.url || '',
    midias,
    plataformas: (r.publisher_platform || []).map(p => String(p).toLowerCase()),
    criativos_iguais: Number(r.collation_count) || 1,
    collation_id: r.collation_id ? String(r.collation_id) : '',
    data_inicio: inicio,
    visto_ativo_ate: vistoAte,
    dias_ativo: inicio ? diasEntre(inicio, hoje) + 1 : 0,
    ativo: r.is_active !== false,
    palavras: [palavra],
    paises: [pais],
  }
}

// One search (keyword × country). Scrolls slowly until the Meta has no
// more pages, the limit is reached, or nothing new shows up.
// onLote(rows) is called with each batch of new ads (to save as it goes).
// → { vistos, total_resultados, completa, motivo }
export async function buscar(aba, palavra, pais, { limite = 200, pausaMin = 3000, pausaMax = 8000, onLote = async () => {}, log = () => {} } = {}) {
  const rede = aba.capturarRede({ quero: u => u.includes('/api/graphql') })
  const vistos = new Map()
  let proxima = null
  let lidos = 0

  async function processar(jsons) {
    const novos = []
    for (const j of jsons) {
      const p = temProxima(j)
      if (p != null) proxima = p
      for (const a of acharAnuncios(j)) {
        const id = String(a.ad_archive_id)
        if (vistos.has(id) || vistos.size + novos.length >= limite) continue
        const row = normalizar(a, { palavra, pais })
        vistos.set(id, row)
        novos.push(row)
      }
    }
    if (novos.length) await onLote(novos)
    return novos.length
  }

  try {
    await aba.ir(urlBusca(palavra, pais), { espera: 'dom' })
    await sleep(5000)
    const estado = await aba.avaliar(`(() => {
      const t = document.body?.innerText || ''
      const m = t.match(/~?\\s?[\\d.,]+\\s*(mil\\s*)?resultados?/i)
      return { total: m ? m[0] : '', login: /Entre no Facebook|Log in to Facebook|Faça login/i.test(t) && !/resultados?/i.test(t), semResultado: /Nenhum anúncio|No ads match|não corresponde/i.test(t) }
    })()`)
    if (estado.semResultado) return { vistos: [], total_resultados: '0', completa: true, motivo: 'sem resultados' }
    if (estado.login) throw new Error('A Meta pediu login (bloqueio temporário). Espere alguns minutos ou rode com --visivel.')

    // First batch: JSON embedded in the HTML.
    const embutidos = await aba.avaliar(`[...document.querySelectorAll('script[type="application/json"]')].map(s => s.textContent).filter(t => t.includes('ad_archive_id'))`)
    await processar(embutidos.flatMap(lerJsons))
    log(`  ${vistos.size} anúncios na primeira tela (${estado.total || 'total não informado'})`)

    let parados = 0
    while (vistos.size < limite) {
      await aba.avaliar('window.scrollTo(0, document.documentElement.scrollHeight); true')
      await pausa(pausaMin, pausaMax)
      const corpos = rede.corpos.slice(lidos)
      lidos = rede.corpos.length
      const n = await processar(corpos.flatMap(c => lerJsons(c.corpo)))
      if (n) log(`  +${n} (total ${vistos.size})`)
      parados = n ? 0 : parados + 1
      if (proxima === false) return { vistos: [...vistos.values()], total_resultados: estado.total, completa: true, motivo: 'fim da lista' }
      if (parados >= 4) return { vistos: [...vistos.values()], total_resultados: estado.total, completa: proxima !== true, motivo: 'nada novo ao rolar' }
    }
    return { vistos: [...vistos.values()], total_resultados: estado.total, completa: false, motivo: 'limite' }
  } finally {
    rede.parar()
  }
}

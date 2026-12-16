// Groups the collected ads into offers (same destination = same offer) and
// scores them. Runs over every ad saved, so totals always come from the sums.
import { unicos } from './util.js'

// Links that are a profile, not a sales page: grouped by the ad's page.
const PERFIL = /(^|\.)(wa\.me|whatsapp\.com|instagram\.com|facebook\.com|fb\.me|m\.me|messenger\.com|threads\.net|tiktok\.com)$/

export function chaveOferta(anuncio, cfg) {
  const dom = anuncio.dominio
  if (!dom || PERFIL.test(dom)) return { chave: `perfil:${anuncio.page_id}`, perfil: true }
  // Shared hosts (hotmart, kiwify, linktree…): each path is another offer.
  const compartilhado = (cfg.dominiosCompartilhados || []).some(d => dom === d || dom.endsWith(`.${d}`))
  if (compartilhado) {
    try {
      const seg = new URL(anuncio.link_destino).pathname.split('/').filter(Boolean).slice(0, 2).join('/')
      return { chave: seg ? `${dom}/${seg}` : dom, perfil: false }
    } catch { /* bad link */ }
  }
  return { chave: dom, perfil: false }
}

const semRastreio = url => {
  try {
    const u = new URL(url)
    for (const k of [...u.searchParams.keys()]) if (/^(utm_|fbclid|gclid|xcod|sck|src$)/i.test(k) || /\{\{/.test(u.searchParams.get(k))) u.searchParams.delete(k)
    u.hash = ''
    return u.toString()
  } catch { return url }
}

const maisComum = arr => {
  const c = new Map()
  for (const x of arr.filter(Boolean)) c.set(x, (c.get(x) || 0) + 1)
  return [...c.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || ''
}

// 0–100: days running + "X ads use this creative" + pages + countries.
export function forca(o, p) {
  const parte = (v, max, peso) => Math.min(1, (Number(v) || 0) / max) * peso
  return Math.round(
    parte(o.max_dias_ativo, p.diasAtivoMax, p.pesoDias)
    + parte(Math.max(o.max_criativos_iguais, o.anuncios_ativos), p.criativosIguaisMax, p.pesoCriativos)
    + parte(o.paginas, p.paginasMax, p.pesoPaginas)
    + parte(o.paises.length, p.paisesMax, p.pesoPaises),
  )
}

async function todosAnuncios({ sb, userId }) {
  const out = []
  for (let de = 0; ; de += 1000) {
    const { data, error } = await sb.from('anuncios_minerados')
      .select('id, ad_id, page_id, page_nome, link_destino, dominio, thumb_url, criativos_iguais, data_inicio, dias_ativo, ativo, palavras, paises, primeira_coleta, ultima_coleta, sumiu_em, oferta_id')
      .eq('user_id', userId).order('ad_id').range(de, de + 999)
    if (error) throw new Error(`Ler anúncios: ${error.message}`)
    out.push(...data)
    if (data.length < 1000) return out
  }
}

// → { ofertas, perfis } counts. `nicho` (optional) goes to the offers found
// by `palavras` that don't have a niche yet.
export async function agruparOfertas(db, cfg, { nicho = '', palavras = [], log = () => {} } = {}) {
  const { sb, userId } = db
  const anuncios = await todosAnuncios(db)
  const grupos = new Map()
  for (const a of anuncios) {
    const { chave, perfil } = chaveOferta(a, cfg)
    if (!grupos.has(chave)) grupos.set(chave, { chave, perfil, ads: [] })
    grupos.get(chave).ads.push(a)
  }

  const linhas = []
  for (const g of grupos.values()) {
    const ads = g.ads
    const ativos = ads.filter(a => a.ativo)
    const porPagina = new Map()
    ads.forEach(a => porPagina.set(a.page_id, (porPagina.get(a.page_id) || 0) + 1))
    const [paginaId] = [...porPagina.entries()].sort((a, b) => b[1] - a[1])[0] || ['']
    const maisAntigo = [...ads].sort((a, b) => (b.dias_ativo || 0) - (a.dias_ativo || 0))[0]
    const o = {
      user_id: userId,
      chave: g.chave,
      dominio: g.perfil ? '' : ads[0].dominio,
      link_destino: g.perfil ? '' : semRastreio(maisComum(ads.map(a => semRastreio(a.link_destino)))),
      palavras: unicos(ads.flatMap(a => a.palavras)),
      paises: unicos(ads.flatMap(a => a.paises)),
      total_anuncios: ads.length,
      anuncios_ativos: ativos.length,
      paginas: porPagina.size,
      pagina_id: paginaId,
      pagina_nome: ads.find(a => a.page_id === paginaId)?.page_nome || '',
      data_inicio: ads.map(a => a.data_inicio).filter(Boolean).sort()[0] || null,
      max_dias_ativo: Math.max(0, ...ads.map(a => a.dias_ativo || 0)),
      max_criativos_iguais: Math.max(1, ...ads.map(a => a.criativos_iguais || 1)),
      thumb_url: maisAntigo?.thumb_url || '',
      primeira_coleta: ads.map(a => a.primeira_coleta).sort()[0],
      ultima_coleta: ads.map(a => a.ultima_coleta).sort().at(-1),
      sumiu_em: ativos.length ? null : (ads.map(a => a.sumiu_em).filter(Boolean).sort().at(-1) || new Date().toISOString()),
    }
    o.forca = forca(o, cfg.pontuacao)
    o.validada = o.max_dias_ativo >= cfg.validada.diasAtivoMin
      && Math.max(o.anuncios_ativos, o.max_criativos_iguais) >= cfg.validada.anunciosMin
    linhas.push(o)
  }

  // Every row has the same columns (upsert sets only these), so the page
  // analysis, the niche and your status are kept.
  const ids = new Map()
  for (let i = 0; i < linhas.length; i += 200) {
    const { data, error } = await sb.from('ofertas_mineradas').upsert(linhas.slice(i, i + 200), { onConflict: 'user_id,chave' }).select('id, chave')
    if (error) throw new Error(`Salvar ofertas: ${error.message}`)
    data.forEach(d => ids.set(d.chave, d.id))
  }
  // Link each ad to its offer (only those that changed).
  for (const g of grupos.values()) {
    const id = ids.get(g.chave)
    const mudar = g.ads.filter(a => a.oferta_id !== id).map(a => a.id)
    for (let i = 0; i < mudar.length; i += 200) {
      const { error } = await sb.from('anuncios_minerados').update({ oferta_id: id }).in('id', mudar.slice(i, i + 200))
      if (error) throw new Error(`Ligar anúncios à oferta: ${error.message}`)
    }
  }
  if (nicho && palavras.length) {
    await sb.from('ofertas_mineradas').update({ nicho }).eq('user_id', userId).eq('nicho', '').overlaps('palavras', palavras)
  }
  const perfis = [...grupos.values()].filter(g => g.perfil).length
  log(`Ofertas: ${grupos.size - perfis} páginas de destino + ${perfis} perfis (WhatsApp, Instagram…).`)
  return { ofertas: grupos.size - perfis, perfis }
}

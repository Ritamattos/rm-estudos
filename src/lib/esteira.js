// Aba "Esteira": biblioteca de ofertas de concorrentes. Só funções puras.
// Nada aqui busca dados de fora: tudo entra por link, upload ou digitação.
// Datas são texto local "AAAA-MM-DD" (America/Sao_Paulo), via lib/periodo.
import { hojeSP, diffDays } from './periodo'

export const NICHOS_PADRAO = [
  'Relacionamento', 'Renda extra', 'Saúde e emagrecimento', 'Beleza e estética', 'Finanças',
  'Espiritualidade', 'Educação e idiomas', 'Pets', 'Maternidade', 'Culinária',
  'Hobbies e artesanato', 'Desenvolvimento pessoal', 'Tecnologia e IA', 'Casa e jardim', 'Outro',
]

// All niches of an offer: the main one (nicho_id) first, then the extra ones
// (migration 028), without repeats.
export function nichosDaOferta(o) {
  return [...new Set([o?.nicho_id, ...(o?.nichos_extra || [])].filter(Boolean))]
}

// Niche ids chosen in a form → the two columns. Without migration 028 only
// the first niche is saved.
export function camposNichos(ids, comExtra = true) {
  const [principal = null, ...resto] = ids
  return comExtra ? { nicho_id: principal, nichos_extra: resto } : { nicho_id: principal }
}

// Colors live in Esteira.module.css (status_<id>), one shade per theme.
export const STATUS = [
  { id: 'para_analisar', label: 'Para analisar' },
  { id: 'monitorando',   label: 'Monitorando' },
  { id: 'escalando',     label: 'Escalando' },
  { id: 'em_queda',      label: 'Em queda' },
  { id: 'morta',         label: 'Morta' },
  { id: 'descartada',    label: 'Descartada' },
  { id: 'modelando',     label: 'Modelando' },
]
export const STATUS_LABEL = Object.fromEntries(STATUS.map(s => [s.id, s.label]))
// Statuses that should be checked regularly (stale warning after 14 days).
export const STATUS_ACOMPANHAR = new Set(['monitorando', 'escalando'])
export const DIAS_SEM_VERIFICAR = 14

export const TIPOS_PAGINA = [
  { id: 'vendas', label: 'Página de vendas' },
  { id: 'vsl', label: 'VSL' },
  { id: 'quiz', label: 'Quiz' },
  { id: 'advertorial', label: 'Advertorial' },
  { id: 'whatsapp', label: 'WhatsApp' },
  { id: 'outro', label: 'Outro' },
]
export const TIPO_PAGINA_LABEL = Object.fromEntries(TIPOS_PAGINA.map(t => [t.id, t.label]))

export const ETAPAS_FUNIL = [
  { id: 'front', label: 'Front' },
  { id: 'order_bump', label: 'Order bump' },
  { id: 'upsell', label: 'Upsell' },
  { id: 'downsell', label: 'Downsell' },
]
export const ETAPA_LABEL = Object.fromEntries(ETAPAS_FUNIL.map(e => [e.id, e.label]))

export const MOEDAS = ['BRL', 'USD', 'EUR']

// Upload limits: warning above 10 MB, refused above 50 MB (Supabase's
// default per-file limit on the free plan).
export const AVISO_BYTES = 10 * 1024 * 1024
export const MAX_BYTES = 50 * 1024 * 1024

export function tamanhoTxt(bytes) {
  const b = Number(bytes) || 0
  if (b < 1024) return `${b} B`
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(0)} KB`
  return `${(b / 1024 / 1024).toFixed(1).replace('.', ',')} MB`
}

// ── Links ──────────────────────────────────────────────────────────────────
export function linkCompleto(url) {
  const t = String(url || '').trim()
  if (!t) return ''
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(t) ? t : `https://${t}`
}

// Same page, written differently, gives the same key: no protocol, no
// "www.", lowercase host, no trailing slash, no #hash and no tracking
// parameters (utm_*, fbclid, gclid…). Other query parameters stay.
const RASTREIO = /^(utm_|fbclid$|gclid$|ttclid$|mc_|_hs|ref$|src$|xcod$|sck$)/i
export function normalizarLink(url) {
  const t = linkCompleto(url)
  if (!t) return ''
  try {
    const u = new URL(t)
    const host = u.hostname.toLowerCase().replace(/^www\./, '')
    const params = [...u.searchParams.entries()].filter(([k]) => !RASTREIO.test(k)).sort(([a], [b]) => a.localeCompare(b))
    const q = params.length ? `?${params.map(([k, v]) => `${k}=${v}`).join('&')}` : ''
    const path = u.pathname.replace(/\/+$/, '')
    return `${host}${path}${q}`
  } catch {
    return t.toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/[#?].*$/, '').replace(/\/+$/, '')
  }
}

// Meta Ad Library of a Facebook page. view_all_page_id is still the
// format the Ad Library uses (search_type=page and media_type=all are added
// so it opens on the page's ads with every media type).
export function linkBibliotecaAnuncios(pageId) {
  const id = String(pageId || '').replace(/\D/g, '')
  if (!id) return ''
  return `https://www.facebook.com/ads/library/?active_status=all&ad_type=all&country=ALL&is_targeted_country=false&media_type=all&search_type=page&view_all_page_id=${id}`
}

export const linkSalvarArquivo = url => `https://web.archive.org/save/${linkCompleto(url)}`
export const linkCopiasArquivo = url => `https://web.archive.org/web/*/${linkCompleto(url)}`

// ── Tempo ativa ─────────────────────────────────────────────────────────────
// "AAAA-MM" counts from the 1st of the month.
export const dataDe = v => (!v ? '' : /^\d{4}-\d{2}$/.test(v) ? `${v}-01` : v)

export function mesesEntre(inicio, fim) {
  const [y1, m1, d1] = inicio.split('-').map(Number)
  const [y2, m2, d2] = fim.split('-').map(Number)
  let m = (y2 - y1) * 12 + (m2 - m1)
  if (d2 < d1) m -= 1
  return Math.max(0, m)
}

// Months active (to today, or to the stop date), or null without a start.
export function mesesAtiva(oferta, hoje = hojeSP()) {
  const ini = dataDe(oferta.ativa_desde)
  if (!ini) return null
  const fim = dataDe(oferta.parou_em) || hoje
  return fim < ini ? 0 : mesesEntre(ini, fim)
}

export function ativaTxt(oferta, hoje = hojeSP()) {
  const ini = dataDe(oferta.ativa_desde)
  if (!ini) return ''
  const fim = dataDe(oferta.parou_em) || hoje
  const m = mesesAtiva(oferta, hoje)
  let dur
  if (m >= 1) dur = `${m} ${m === 1 ? 'mês' : 'meses'}`
  else { const d = Math.max(0, diffDays(ini, fim)); dur = `${d} ${d === 1 ? 'dia' : 'dias'}` }
  return oferta.parou_em ? `ficou ativa ${dur}` : `ativa há ${dur}`
}

// Badge of the time active (green shades by age; gray when it stopped).
//   n1: < 1 month (in days) · n2: 1–3 months · n3: 3–6 months (probably
//   validated) · n4: 6+ months (extra highlight) · parada: stopped.
// null when there's no "Ativa desde".
export function ativaInfo(oferta, hoje = hojeSP()) {
  const ini = dataDe(oferta.ativa_desde)
  if (!ini) return null
  const parada = !!oferta.parou_em
  const fim = dataDe(oferta.parou_em) || hoje
  const meses = fim < ini ? 0 : mesesEntre(ini, fim)
  const dias = Math.max(0, diffDays(ini, fim))
  // Always shows the number of days; from 1 month on, months first.
  const diasTxt = `${dias} ${dias === 1 ? 'dia' : 'dias'}`
  const dur = meses >= 1 ? `${meses} ${meses === 1 ? 'mês' : 'meses'} · ${diasTxt}` : diasTxt
  const texto = parada ? `rodou por ${dur}` : meses < 1 && dias === 0 ? 'ativa desde hoje' : `ativa há ${dur}`
  const nivel = parada ? 'parada' : meses < 1 ? 'n1' : meses < 3 ? 'n2' : meses < 6 ? 'n3' : 'n4'
  return { texto, nivel, meses, dias, parada }
}

// "AAAA-MM" or "AAAA-MM-DD" → "mm/aaaa" or "dd/mm/aaaa".
export const dataBR = v => (!v ? '' : v.split('-').reverse().join('/'))

// ── Verificações ────────────────────────────────────────────────────────────
// Sorted oldest → newest.
export const ordenarVerif = vs => [...vs].sort((a, b) => a.data.localeCompare(b.data) || String(a.created_at).localeCompare(String(b.created_at)))

// Last check vs the one before: subindo / estável (±10%) / caindo.
export function tendencia(verifs) {
  const v = ordenarVerif(verifs)
  if (v.length < 2) return null
  const a = v[v.length - 2].anuncios_ativos, b = v[v.length - 1].anuncios_ativos
  if (a === b || (a > 0 && Math.abs(b - a) / a <= 0.1)) return 'estavel'
  return b > a ? 'subindo' : 'caindo'
}

// Monitoring/scaling offers not checked for more than 14 days.
export function semVerificar(oferta, verifs, hoje = hojeSP()) {
  if (!STATUS_ACOMPANHAR.has(oferta.status)) return null
  const ult = ordenarVerif(verifs).at(-1)
  const desde = ult ? ult.data : String(oferta.created_at || '').slice(0, 10)
  if (!desde) return null
  const dias = diffDays(desde, hoje)
  return dias > DIAS_SEM_VERIFICAR ? dias : null
}

// ── Filtros e ordenação ─────────────────────────────────────────────────────
export const FILTRO_TEMPO = [
  { id: '', label: 'Qualquer tempo ativa' },
  { id: '1', label: 'Ativa há mais de 1 mês' },
  { id: '3', label: 'Ativa há mais de 3 meses' },
  { id: '6', label: 'Ativa há mais de 6 meses' },
  { id: '12', label: 'Ativa há mais de 1 ano' },
]
export const ORDENS = [
  { id: 'antiga', label: 'Mais antiga ativa' },
  { id: 'anuncios', label: 'Mais anúncios ativos' },
  { id: 'recente', label: 'Mais recente adicionada' },
  { id: 'nota', label: 'Maior nota' },
]

const semAcento = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

export function filtrarOfertas(ofertas, f, ctx) {
  const busca = semAcento(f.busca).trim()
  return ofertas.filter(o => {
    if (f.nicho && !nichosDaOferta(o).includes(f.nicho)) return false
    if (busca && !semAcento(o.nome).includes(busca) && !semAcento(o.link_vendas).includes(busca)) return false
    if (f.status && o.status !== f.status) return false
    if (f.pais && o.pais !== f.pais) return false
    if (f.tipo && o.tipo_pagina !== f.tipo) return false
    if (f.tag && !(o.tags || []).includes(f.tag)) return false
    if (f.tempo) { const m = mesesAtiva(o, ctx.hoje); if (m == null || m < Number(f.tempo)) return false }
    return true
  })
}

export function ordenarOfertas(ofertas, ordem, ultimaVerif) {
  const lista = [...ofertas]
  const nulos = (a, b, fn) => (a == null && b == null ? 0 : a == null ? 1 : b == null ? -1 : fn(a, b))
  const recente = (a, b) => String(b.created_at).localeCompare(String(a.created_at))
  if (ordem === 'antiga') lista.sort((a, b) => nulos(dataDe(a.ativa_desde) || null, dataDe(b.ativa_desde) || null, (x, y) => x.localeCompare(y)) || recente(a, b))
  else if (ordem === 'anuncios') lista.sort((a, b) => nulos(ultimaVerif(a.id)?.anuncios_ativos ?? null, ultimaVerif(b.id)?.anuncios_ativos ?? null, (x, y) => y - x) || recente(a, b))
  else if (ordem === 'nota') lista.sort((a, b) => nulos(a.nota, b.nota, (x, y) => y - x) || recente(a, b))
  else lista.sort(recente)
  return lista
}

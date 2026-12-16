// Helpers of the "Minerador" tab: labels, filters and sorting of the offers
// that the local scraper (minerador/) saved in ofertas_mineradas.

export const TIPO_LABEL = { vsl: 'VSL', texto: 'Página de texto', outra: 'Outra' }

export const ORDENS_MIN = [
  { id: 'forca', label: 'Pontuação' },
  { id: 'dias', label: 'Dias ativo' },
  { id: 'anuncios', label: 'Nº de anúncios' },
  { id: 'recente', label: 'Coleta mais recente' },
]

export const FILTRO_VAZIO = { busca: '', palavra: '', pais: '', nicho: '', vsl: false, low: false, validada: false, diasMin: '', status: 'nova', perfis: false }

export const ehPerfil = o => String(o.chave || '').startsWith('perfil:')

export function nomeOferta(o) {
  return o.titulo_pagina || o.pagina_nome || o.dominio || 'Oferta'
}

export function filtrarMinerador(ofertas, f) {
  const busca = f.busca.trim().toLowerCase()
  const dias = Number(f.diasMin) || 0
  return ofertas.filter(o => {
    if (f.status === 'nova' && o.status !== 'nova') return false
    if (f.status && f.status !== 'nova' && o.status !== f.status) return false
    if (!f.perfis && ehPerfil(o)) return false
    if (f.palavra && !(o.palavras || []).includes(f.palavra)) return false
    if (f.pais && !(o.paises || []).includes(f.pais)) return false
    if (f.nicho && o.nicho !== f.nicho) return false
    if (f.vsl && o.tipo_pagina !== 'vsl') return false
    if (f.low && !o.low_ticket) return false
    if (f.validada && !o.validada) return false
    if (dias && (o.max_dias_ativo || 0) < dias) return false
    if (busca && ![o.titulo_pagina, o.pagina_nome, o.dominio, o.link_destino].some(t => String(t || '').toLowerCase().includes(busca))) return false
    return true
  })
}

export function ordenarMinerador(lista, ordem) {
  const chave = {
    forca: o => o.forca || 0,
    dias: o => o.max_dias_ativo || 0,
    anuncios: o => o.total_anuncios || 0,
    recente: o => String(o.ultima_coleta || ''),
  }[ordem] || (o => o.forca || 0)
  return [...lista].sort((a, b) => {
    const x = chave(a), y = chave(b)
    return x < y ? 1 : x > y ? -1 : (b.forca || 0) - (a.forca || 0)
  })
}

export const unicosDe = (ofertas, campo) =>
  [...new Set(ofertas.flatMap(o => (Array.isArray(o[campo]) ? o[campo] : [o[campo]])).filter(Boolean))].sort((a, b) => a.localeCompare(b))

export const brl = v => (v == null || !Number.isFinite(Number(v)) ? '–' : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }))

// "2026-12-16" → "16/12/2026" (calendar date, no time zone conversion).
export const dataBR = v => (!v ? '' : String(v).slice(0, 10).split('-').reverse().join('/'))

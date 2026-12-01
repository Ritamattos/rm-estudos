// Week-by-week numbers of an offer for the "Pré-escala" section. The
// spreadsheet is monthly, so the weeks come from the daily entries of the
// Criativos tab (read-only): the Criativos offer whose name matches the
// spreadsheet offer ("Casal" ↔ "Casal Arte").
import { supabase } from './supabase'
import { offerKey } from './offers'
import { summarize } from './criativosMetrics'
import { hojeSP, addDays, weekday } from './periodo'

let cache = null // { userId, promise }

function carregar(userId) {
  if (cache?.userId === userId) return cache.promise
  const promise = Promise.all([
    supabase.from('criativos_ofertas').select('id, nome, ticket_medio').eq('user_id', userId),
    supabase.from('criativos').select('id, oferta_id').eq('user_id', userId),
    supabase.from('criativos_metricas').select('*').eq('user_id', userId),
  ]).then(([o, c, m]) => ({ ofertas: o.data || [], criativos: c.data || [], metricas: m.data || [] }))
  cache = { userId, promise }
  return promise
}

// Matching Criativos offers: same name, or one name contains the other.
export function ofertasCorrespondentes(key, ofertas) {
  const iguais = ofertas.filter(o => offerKey(o.nome) === key)
  if (iguais.length) return iguais
  return ofertas.filter(o => { const k = offerKey(o.nome); return k && (k.includes(key) || key.includes(k)) })
}

// Last `n` weeks (Monday–Sunday), most recent last.
export function semanasDe(key, dados, n = 6) {
  const ofs = ofertasCorrespondentes(key, dados.ofertas)
  if (!ofs.length) return null
  const ids = new Set(ofs.map(o => o.id))
  const crIds = new Set(dados.criativos.filter(c => ids.has(c.oferta_id)).map(c => c.id))
  const rows = dados.metricas.filter(r => crIds.has(r.criativo_id))
  const ticket = ofs[0].ticket_medio
  const hoje = hojeSP()
  const segunda = addDays(hoje, -((weekday(hoje) + 6) % 7))
  const semanas = []
  for (let k = n - 1; k >= 0; k--) {
    const inicio = addDays(segunda, -7 * k), fim = addDays(inicio, 6)
    const t = summarize(rows.filter(r => r.data >= inicio && r.data <= fim), ticket)
    semanas.push({ inicio, fim, gasto: t.gasto, faturamento: t.faturamento, vendas: t.vendas, lucro: t.lucro, roas: t.roas, dias: t.dias })
  }
  return { nomes: ofs.map(o => o.nome), semanas }
}

export async function semanasDaOferta(userId, key) {
  return semanasDe(key, await carregar(userId))
}

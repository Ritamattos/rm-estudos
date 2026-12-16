// Dados da aba "Fábrica" (migration 035). As ofertas chegam pelo script
// local da Fábrica de Ofertas; aqui só lemos, e gravamos o nome_planilha.
// Os números reais vêm de rm_financial_offers (mesma planilha da aba Dados),
// lidos sem disparar a sincronização da planilha.
import { useState, useEffect, useCallback } from 'react'
import { supabase } from '../lib/supabase'

export function useFabricaStore(user) {
  const [ofertas, setOfertas] = useState([])
  const [planilha, setPlanilha] = useState([])
  const [meses, setMeses] = useState([])
  const [loading, setLoading] = useState(true)
  const [semTabela, setSemTabela] = useState(false)
  const [erro, setErro] = useState(null)

  const load = useCallback(async () => {
    const [o, f, m] = await Promise.all([
      supabase.from('fabrica_ofertas').select('*').eq('user_id', user.id).order('atualizado_em', { ascending: false }),
      supabase.from('rm_financial_offers').select('offer_name, month_number, investido, vendas, receita_total, lucro_bruto').eq('user_id', user.id),
      supabase.from('rm_financial_data').select('month_number, month_name, receita_total, investido_ads, lucro_bruto, lucro_liquido, synced_at').eq('user_id', user.id).order('month_number'),
    ])
    if (o.error) console.warn('[fabrica]', o.error.message)
    setSemTabela(!!o.error)
    setOfertas(o.data || [])
    setPlanilha(f.data || [])
    setMeses(m.data || [])
  }, [user])

  useEffect(() => {
    if (!user) return
    ;(async () => { setLoading(true); await load(); setLoading(false) })()
  }, [user, load])

  const ligarPlanilha = useCallback(async (id, nome) => {
    setErro(null)
    setOfertas(lista => lista.map(o => (o.id === id ? { ...o, nome_planilha: nome } : o)))
    const { error } = await supabase.from('fabrica_ofertas').update({ nome_planilha: nome }).eq('id', id).eq('user_id', user.id)
    if (error) { setErro(`Não deu para salvar: ${error.message}`); await load() }
  }, [user, load])

  return { ofertas, planilha, meses, loading, semTabela, erro, reload: load, ligarPlanilha }
}

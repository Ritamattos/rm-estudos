// Data of the "Gestão" tab that isn't in the spreadsheet: config, partner
// withdrawals, vault movements and offer phases (Supabase, migration 024).
// The spreadsheet numbers come from useFinancialStore, read-only.
import { useState, useEffect, useCallback } from 'react'
import { supabase } from '../lib/supabase'

const byData = list => [...list].sort((a, b) => b.data.localeCompare(a.data) || String(b.created_at).localeCompare(String(a.created_at)))

export function useGestaoStore(user) {
  const [config, setConfig] = useState(null)
  const [retiradas, setRetiradas] = useState([])
  const [cofres, setCofres] = useState([])
  const [fases, setFases] = useState({}) // offer_key → fase
  const [fasesHist, setFasesHist] = useState([])
  const [loading, setLoading] = useState(true)
  const [semTabelas, setSemTabelas] = useState(false) // migration 024 missing

  const load = useCallback(async () => {
    const [cfg, ret, cof, fs, fh] = await Promise.all([
      supabase.from('gestao_config').select('*').eq('user_id', user.id).maybeSingle(),
      supabase.from('gestao_retiradas').select('*').eq('user_id', user.id),
      supabase.from('gestao_cofres').select('*').eq('user_id', user.id),
      supabase.from('gestao_fases').select('*').eq('user_id', user.id),
      supabase.from('gestao_fases_hist').select('*').eq('user_id', user.id).order('created_at', { ascending: false }),
    ])
    const erro = [cfg, ret, cof, fs, fh].find(r => r.error)
    if (erro) console.warn('[gestao]', erro.error.message)
    setSemTabelas(!!erro)
    setConfig(cfg.data || null)
    setRetiradas(byData(ret.data || []))
    setCofres(byData(cof.data || []))
    setFases(Object.fromEntries((fs.data || []).map(f => [f.offer_key, f.fase])))
    setFasesHist(fh.data || [])
  }, [user])

  useEffect(() => {
    if (!user) return
    ;(async () => { setLoading(true); await load(); setLoading(false) })()
  }, [user, load])

  const saveConfig = useCallback(async fields => {
    const { data, error } = await supabase.from('gestao_config')
      .upsert({ ...fields, user_id: user.id, updated_at: new Date().toISOString() }, { onConflict: 'user_id' })
      .select().single()
    if (error) return { error }
    setConfig(data)
    return { data }
  }, [user])

  const addRetirada = useCallback(async fields => {
    const { data, error } = await supabase.from('gestao_retiradas').insert({ ...fields, user_id: user.id }).select().single()
    if (error) return { error }
    setRetiradas(prev => byData([...prev, data]))
    return { data }
  }, [user])

  const updateRetirada = useCallback(async (id, fields) => {
    const { data, error } = await supabase.from('gestao_retiradas').update(fields).eq('id', id).select().single()
    if (error) return { error }
    setRetiradas(prev => byData(prev.map(r => (r.id === id ? data : r))))
    return { data }
  }, [])

  const deleteRetirada = useCallback(async id => {
    const { error } = await supabase.from('gestao_retiradas').delete().eq('id', id)
    if (error) return { error }
    setRetiradas(prev => prev.filter(r => r.id !== id))
    return {}
  }, [])

  const addMov = useCallback(async fields => {
    const { data, error } = await supabase.from('gestao_cofres').insert({ ...fields, user_id: user.id }).select().single()
    if (error) return { error }
    setCofres(prev => byData([...prev, data]))
    return { data }
  }, [user])

  const deleteMov = useCallback(async id => {
    const { error } = await supabase.from('gestao_cofres').delete().eq('id', id)
    if (error) return { error }
    setCofres(prev => prev.filter(m => m.id !== id))
    return {}
  }, [])

  // Changes an offer's phase and records the previous one in the history.
  const setFase = useCallback(async (offerKey, faseNova, faseAnterior) => {
    if (faseNova === faseAnterior) return {}
    const { error } = await supabase.from('gestao_fases')
      .upsert({ user_id: user.id, offer_key: offerKey, fase: faseNova, updated_at: new Date().toISOString() }, { onConflict: 'user_id,offer_key' })
    if (error) return { error }
    setFases(prev => ({ ...prev, [offerKey]: faseNova }))
    const { data } = await supabase.from('gestao_fases_hist')
      .insert({ user_id: user.id, offer_key: offerKey, fase_anterior: faseAnterior, fase_nova: faseNova }).select().single()
    if (data) setFasesHist(prev => [data, ...prev])
    return {}
  }, [user])

  return {
    config, retiradas, cofres, fases, fasesHist, loading, semTabelas,
    saveConfig, addRetirada, updateRetirada, deleteRetirada, addMov, deleteMov, setFase,
  }
}

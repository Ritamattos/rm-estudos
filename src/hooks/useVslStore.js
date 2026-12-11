// Aba VSL: lê o Supabase (só a dona do painel enxerga, pela RLS) e salva a
// configuração dos vídeos. As métricas vêm das funções vsl_metricas / vsl_curva.
import { useState, useEffect, useCallback } from 'react'
import { supabase } from '../lib/supabase'
import { WORKER_URL } from '../components/vsl/vsl'

export function useVslStore(user) {
  const [videos, setVideos] = useState([])
  const [criativos, setCriativos] = useState([])
  const [loading, setLoading] = useState(true)
  const [semAcesso, setSemAcesso] = useState(false)

  const carregar = useCallback(async () => {
    if (!user) return
    setLoading(true)
    const [{ data: dono }, { data: vs, error }, { data: cs }] = await Promise.all([
      supabase.rpc('vsl_eh_dono'),
      supabase.from('vsl_videos').select('*').order('criado_em', { ascending: false }),
      supabase.from('criativos').select('id, nome, numero, oferta_id').eq('user_id', user.id),
    ])
    if (error) console.warn('[vsl_videos]', error.message)
    setSemAcesso(dono !== true)
    setVideos(vs || [])
    setCriativos(cs || [])
    setLoading(false)
  }, [user])

  useEffect(() => { carregar() }, [carregar])

  const salvarVideo = useCallback(async (id, campos) => {
    const { data, error } = await supabase.from('vsl_videos').update(campos).eq('id', id).select().single()
    if (error) { console.error('[salvarVideo]', error); return { error } }
    setVideos(vs => vs.map(v => (v.id === id ? data : v)))
    return { data }
  }, [])

  // Envia a capa ao R2 pelo Worker (que confere o seu login) e grava a URL.
  const enviarCapa = useCallback(async (id, blob) => {
    const { data: { session } } = await supabase.auth.getSession()
    if (!session) return { error: { message: 'Sessão expirada. Entre de novo no RM.' } }
    const r = await fetch(`${WORKER_URL}/_admin/capa/${id}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': blob.type || 'image/jpeg' },
      body: blob,
    })
    const j = await r.json().catch(() => ({}))
    if (!r.ok || !j.url) return { error: { message: j.erro || `Falha no envio (HTTP ${r.status}).` } }
    return salvarVideo(id, { capa_url: j.url })
  }, [salvarVideo])

  return { videos, criativos, loading, semAcesso, recarregar: carregar, salvarVideo, enviarCapa }
}

// Consulta as métricas com os filtros atuais.
export async function buscarMetricas(filtros, agrupar = 'nenhum') {
  const { data, error } = await supabase.rpc('vsl_metricas', { ...filtros, p_agrupar: agrupar })
  if (error) { console.warn('[vsl_metricas]', error.message); return [] }
  return data || []
}

export async function buscarCurva(filtros, passo = 5) {
  const { p_video, p_inicio, p_fim, p_source, p_campaign, p_content } = filtros
  const { data, error } = await supabase.rpc('vsl_curva', { p_video, p_inicio, p_fim, p_source, p_campaign, p_content, p_passo: passo })
  if (error) { console.warn('[vsl_curva]', error.message); return [] }
  return data || []
}

export async function buscarUso() {
  const { data, error } = await supabase.functions.invoke('vsl-uso', { body: {} })
  if (error) return { erro: error.message }
  return data
}

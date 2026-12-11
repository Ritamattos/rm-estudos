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

  // Recarrega só a lista de vídeos (para acompanhar a conversão).
  const atualizarVideos = useCallback(async () => {
    const { data } = await supabase.from('vsl_videos').select('*').order('criado_em', { ascending: false })
    if (data) setVideos(data)
  }, [])

  // Nova VSL: cria a linha, sobe o arquivo em pedaços pelo Worker e chama o robô.
  const enviarVideo = useCallback(async ({ id, nome, arquivo, capa, onProgresso }) => {
    const { error: e1 } = await supabase.from('vsl_videos').insert({ id, nome, status: 'enviando' })
    if (e1) return { error: { message: e1.code === '23505' ? 'Já existe uma VSL com esse nome curto. Escolha outro.' : e1.message } }
    await atualizarVideos()
    if (capa) await enviarCapa(id, capa)

    const falhar = async message => {
      await supabase.from('vsl_videos').update({ status: 'erro', erro: message.slice(0, 300) }).eq('id', id)
      await atualizarVideos()
      return { error: { message } }
    }
    try {
      const ini = await admin('/_admin/upload/iniciar', { id, nome_arquivo: arquivo.name })
      await supabase.from('vsl_videos').update({ original: ini.chave }).eq('id', id)
      const total = Math.ceil(arquivo.size / PEDACO) || 1
      const partes = []
      for (let n = 1; n <= total; n++) {
        const pedaco = arquivo.slice((n - 1) * PEDACO, Math.min(n * PEDACO, arquivo.size))
        const base = (n - 1) * PEDACO
        const parte = await enviarPedaco(ini.chave, ini.uploadId, n, pedaco,
          enviados => onProgresso?.((base + enviados) / arquivo.size))
        partes.push(parte)
      }
      const fim = await admin('/_admin/upload/concluir', { id, chave: ini.chave, uploadId: ini.uploadId, partes })
      if (!fim.ok) return falhar(fim.erro || 'O robô de conversão não respondeu.')
      await supabase.from('vsl_videos').update({ status: 'convertendo', erro: '' }).eq('id', id)
      await atualizarVideos()
      return {}
    } catch (e) {
      return falhar(e.message || 'Falha no envio.')
    }
  }, [atualizarVideos, enviarCapa])

  const reconverter = useCallback(async video => {
    try {
      const r = await admin('/_admin/converter', { id: video.id, chave: video.original })
      if (!r.ok) return { error: { message: r.erro } }
      await supabase.from('vsl_videos').update({ status: 'convertendo', erro: '' }).eq('id', video.id)
      await atualizarVideos()
      return {}
    } catch (e) { return { error: { message: e.message } } }
  }, [atualizarVideos])

  // Só para VSL que não ficou pronta (sem visitas para perder).
  const excluirVideo = useCallback(async id => {
    const { error } = await supabase.from('vsl_videos').delete().eq('id', id)
    if (!error) setVideos(vs => vs.filter(v => v.id !== id))
    return { error }
  }, [])

  return {
    videos, criativos, loading, semAcesso, recarregar: carregar, atualizarVideos,
    salvarVideo, enviarCapa, enviarVideo, reconverter, excluirVideo,
  }
}

// ── Envio pelo Worker (ele confere o login) ─────────────────────────────────
const PEDACO = 50 * 1024 * 1024   // 50 MB por pedaço (limite do Worker grátis: 100 MB)

async function token() {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session) throw new Error('Sessão expirada. Entre de novo no RM.')
  return session.access_token
}

async function admin(caminho, corpo) {
  const r = await fetch(WORKER_URL + caminho, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(corpo),
  })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.erro || `Falha (HTTP ${r.status}).`)
  return j
}

// XMLHttpRequest para ter a barra de progresso; tenta 3 vezes.
async function enviarPedaco(chave, uploadId, n, blob, progresso) {
  const url = `${WORKER_URL}/_admin/upload/parte?chave=${encodeURIComponent(chave)}&uploadId=${encodeURIComponent(uploadId)}&n=${n}`
  for (let tentativa = 1; ; tentativa++) {
    try {
      const tk = await token()
      return await new Promise((ok, erro) => {
        const x = new XMLHttpRequest()
        x.open('PUT', url)
        x.setRequestHeader('Authorization', `Bearer ${tk}`)
        x.setRequestHeader('Content-Type', 'application/octet-stream')
        x.upload.onprogress = e => progresso(e.loaded)
        x.onload = () => {
          let j = {}
          try { j = JSON.parse(x.responseText) } catch {}
          if (x.status === 200 && j.etag) ok({ partNumber: j.partNumber, etag: j.etag })
          else erro(new Error(j.erro || `Falha no pedaço ${n} (HTTP ${x.status}).`))
        }
        x.onerror = () => erro(new Error(`Falha de conexão no pedaço ${n}.`))
        x.send(blob)
      })
    } catch (e) {
      if (tentativa >= 3) throw e
      await new Promise(r => setTimeout(r, 2000 * tentativa))
    }
  }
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

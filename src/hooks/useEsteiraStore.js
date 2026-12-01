// Data of the "Esteira" tab (migration 025): niches, competitor offers,
// their files/creatives and the ad-count checks. Files go to the existing
// rm-files bucket under <user id>/esteira/<offer id>/.
import { useState, useEffect, useCallback, useRef } from 'react'
import { supabase } from '../lib/supabase'
import { NICHOS_PADRAO, normalizarLink, linkCompleto } from '../lib/esteira'
import { miniatura, capaDoHtml, capaRemota } from '../lib/esteiraCapa'
import { lerHtml, ehHtml } from '../lib/esteiraArquivos'

const BUCKET = 'rm-files'
const porData = list => [...list].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))

// Safe file name for the storage path (keeps the extension).
function nomeSeguro(nome) {
  const limpo = String(nome || 'arquivo').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w.-]+/g, '-').replace(/-+/g, '-')
  return limpo.slice(-80) || 'arquivo'
}

export function useEsteiraStore(user) {
  const [nichos, setNichos] = useState([])
  const [ofertas, setOfertas] = useState([])
  const [arquivos, setArquivos] = useState([])
  const [verificacoes, setVerificacoes] = useState([])
  const [loading, setLoading] = useState(true)
  const [semTabelas, setSemTabelas] = useState(false)
  const [semCapa, setSemCapa] = useState(false) // migration 026 missing (cover_path / cover_source)
  const ofertasRef = useRef([])
  const semeando = useRef(false)

  const load = useCallback(async () => {
    const [n, o, a, v, probe] = await Promise.all([
      supabase.from('rm_esteira_nichos').select('*').eq('user_id', user.id).order('ordem').order('created_at'),
      supabase.from('rm_esteira_ofertas').select('*').eq('user_id', user.id),
      supabase.from('rm_esteira_arquivos').select('*').eq('user_id', user.id),
      supabase.from('rm_esteira_verificacoes').select('*').eq('user_id', user.id),
      supabase.from('rm_esteira_ofertas').select('id, cover_path, cover_source').limit(1),
    ])
    const erro = [n, o, a, v].find(r => r.error)
    if (erro) console.warn('[esteira]', erro.error.message)
    setSemTabelas(!!erro)
    setSemCapa(!erro && !!probe.error)
    let lista = n.data || []
    // First visit: create the default niches once.
    if (!n.error && lista.length === 0 && !semeando.current) {
      semeando.current = true
      const { data } = await supabase.from('rm_esteira_nichos')
        .insert(NICHOS_PADRAO.map((nome, i) => ({ user_id: user.id, nome, ordem: i }))).select()
      lista = (data || []).sort((x, y) => x.ordem - y.ordem)
    }
    setNichos(lista)
    setOfertas(porData(o.data || []))
    ofertasRef.current = o.data || []
    setArquivos(porData(a.data || []))
    setVerificacoes(v.data || [])
  }, [user])

  useEffect(() => {
    if (!user) return
    ;(async () => { setLoading(true); await load(); setLoading(false) })()
  }, [user, load])

  // ── Nichos ────────────────────────────────────────────────────────────────
  const addNicho = useCallback(async nome => {
    const { data, error } = await supabase.from('rm_esteira_nichos')
      .insert({ user_id: user.id, nome, ordem: nichos.length }).select().single()
    if (error) return { error }
    setNichos(prev => [...prev, data])
    return { data }
  }, [user, nichos.length])

  const renameNicho = useCallback(async (id, nome) => {
    const { error } = await supabase.from('rm_esteira_nichos').update({ nome }).eq('id', id)
    if (error) return { error }
    setNichos(prev => prev.map(n => (n.id === id ? { ...n, nome } : n)))
    return {}
  }, [])

  // Offers of a deleted niche stay, without niche ("on delete set null").
  const deleteNicho = useCallback(async id => {
    const { error } = await supabase.from('rm_esteira_nichos').delete().eq('id', id)
    if (error) return { error }
    setNichos(prev => prev.filter(n => n.id !== id))
    setOfertas(prev => prev.map(o => (o.nicho_id === id ? { ...o, nicho_id: null } : o)))
    return {}
  }, [])

  const reorderNichos = useCallback(async ids => {
    setNichos(prev => ids.map((id, i) => ({ ...prev.find(n => n.id === id), ordem: i })))
    await Promise.all(ids.map((id, i) => supabase.from('rm_esteira_nichos').update({ ordem: i }).eq('id', id)))
  }, [])

  // ── Ofertas ───────────────────────────────────────────────────────────────
  const ofertaPorLink = useCallback(link => {
    const k = normalizarLink(link)
    return k ? ofertas.find(o => o.link_norm === k) : null
  }, [ofertas])

  const addOferta = useCallback(async fields => {
    const link_vendas = linkCompleto(fields.link_vendas)
    const link_norm = normalizarLink(link_vendas)
    const existente = ofertas.find(o => o.link_norm === link_norm)
    if (existente) return { duplicada: existente }
    const { data, error } = await supabase.from('rm_esteira_ofertas')
      .insert({ ...fields, link_vendas, link_norm, user_id: user.id }).select().single()
    if (error) {
      // Saved from another device in the meantime.
      if (error.code === '23505') {
        const { data: d } = await supabase.from('rm_esteira_ofertas').select('*').eq('user_id', user.id).eq('link_norm', link_norm).maybeSingle()
        if (d) { setOfertas(prev => (prev.some(o => o.id === d.id) ? prev : porData([...prev, d]))); return { duplicada: d } }
      }
      return { error }
    }
    setOfertas(prev => porData([...prev, data]))
    ofertasRef.current = [...ofertasRef.current.filter(x => x.id !== data.id), data] // cover can be made right away
    return { data }
  }, [user, ofertas])

  const updateOferta = useCallback(async (id, fields) => {
    const patch = { ...fields, updated_at: new Date().toISOString() }
    if ('link_vendas' in fields) {
      patch.link_vendas = linkCompleto(fields.link_vendas)
      patch.link_norm = normalizarLink(patch.link_vendas)
      const outra = ofertas.find(o => o.id !== id && o.link_norm === patch.link_norm)
      if (outra) return { duplicada: outra }
    }
    const { data, error } = await supabase.from('rm_esteira_ofertas').update(patch).eq('id', id).select().single()
    if (error) return { error }
    setOfertas(prev => prev.map(o => (o.id === id ? data : o)))
    ofertasRef.current = ofertasRef.current.map(o => (o.id === id ? data : o))
    return { data }
  }, [ofertas])

  const deleteOferta = useCallback(async id => {
    const paths = arquivos.filter(a => a.oferta_id === id && a.path).map(a => a.path)
    const { error } = await supabase.from('rm_esteira_ofertas').delete().eq('id', id)
    if (error) return { error }
    if (paths.length) supabase.storage.from(BUCKET).remove(paths).catch(() => {})
    setOfertas(prev => prev.filter(o => o.id !== id))
    setArquivos(prev => prev.filter(a => a.oferta_id !== id))
    setVerificacoes(prev => prev.filter(v => v.oferta_id !== id))
    return {}
  }, [arquivos])

  // ── Arquivos e criativos ──────────────────────────────────────────────────
  const uploadArquivo = useCallback(async (ofertaId, file, categoria = 'arquivo', nota = '') => {
    const nome = file.name || `print-${Date.now()}.png`
    const path = `${user.id}/esteira/${ofertaId}/${Date.now()}-${nomeSeguro(nome)}`
    const { error: upErr } = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type || undefined })
    if (upErr) return { error: upErr }
    const url = supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl
    const { data, error } = await supabase.from('rm_esteira_arquivos')
      .insert({ user_id: user.id, oferta_id: ofertaId, categoria, nome, url, path, mime: file.type || '', tamanho: file.size || 0, nota }).select().single()
    if (error) { supabase.storage.from(BUCKET).remove([path]).catch(() => {}); return { error } }
    setArquivos(prev => porData([...prev, data]))
    return { data }
  }, [user])

  // A video/ad link (no file).
  const addLinkCriativo = useCallback(async (ofertaId, url, nota = '') => {
    const { data, error } = await supabase.from('rm_esteira_arquivos')
      .insert({ user_id: user.id, oferta_id: ofertaId, categoria: 'criativo', nome: '', url: linkCompleto(url), nota }).select().single()
    if (error) return { error }
    setArquivos(prev => porData([...prev, data]))
    return { data }
  }, [user])

  const updateArquivo = useCallback(async (id, fields) => {
    const { error } = await supabase.from('rm_esteira_arquivos').update(fields).eq('id', id)
    if (error) return { error }
    setArquivos(prev => prev.map(a => (a.id === id ? { ...a, ...fields } : a)))
    return {}
  }, [])

  // File content as a Blob (to open .html/.pdf with the right type, or to
  // download with the original name). Storage API first, public URL as a
  // fallback.
  const baixarArquivo = useCallback(async arq => {
    if (arq.path) {
      const { data, error } = await supabase.storage.from(BUCKET).download(arq.path)
      if (!error && data) return data
    }
    const r = await fetch(arq.url)
    if (!r.ok) throw new Error(`HTTP ${r.status}`)
    return r.blob()
  }, [])

  const deleteArquivo = useCallback(async arq => {
    const { error } = await supabase.from('rm_esteira_arquivos').delete().eq('id', arq.id)
    if (error) return { error }
    if (arq.path) supabase.storage.from(BUCKET).remove([arq.path]).catch(() => {})
    setArquivos(prev => prev.filter(a => a.id !== arq.id))
    return {}
  }, [])

  // ── Capa ──────────────────────────────────────────────────────────────────
  // cover_source: manual (your choice, never replaced automatically) ·
  // auto_html (from the saved .html) · auto_link (og:image of the link).
  const arquivosRef = useRef([])
  useEffect(() => { ofertasRef.current = ofertas }, [ofertas])
  useEffect(() => { arquivosRef.current = arquivos }, [arquivos])
  const atual = id => ofertasRef.current.find(o => o.id === id)

  const salvarCapa = useCallback(async (id, blob, source) => {
    const o = atual(id)
    if (!o) return { erro: 'oferta não encontrada' }
    const thumb = await miniatura(blob)
    const path = `${user.id}/esteira/${id}/capa-${Date.now()}.jpg`
    const { error: upErr } = await supabase.storage.from(BUCKET).upload(path, thumb, { contentType: 'image/jpeg' })
    if (upErr) return { erro: upErr.message || 'falha no upload' }
    const capa_url = supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl
    const patch = semCapa ? { capa_url } : { capa_url, cover_path: path, cover_source: source }
    const { data, error } = await supabase.from('rm_esteira_ofertas').update(patch).eq('id', id).select().single()
    if (error) { supabase.storage.from(BUCKET).remove([path]).catch(() => {}); return { erro: error.message } }
    if (o.cover_path && o.cover_path !== path) supabase.storage.from(BUCKET).remove([o.cover_path]).catch(() => {})
    setOfertas(prev => prev.map(x => (x.id === id ? data : x)))
    ofertasRef.current = ofertasRef.current.map(x => (x.id === id ? data : x))
    return { data }
  }, [user, semCapa])

  const removerCapa = useCallback(async id => {
    const o = atual(id)
    const patch = semCapa ? { capa_url: '' } : { capa_url: '', cover_path: '', cover_source: '' }
    const { data, error } = await supabase.from('rm_esteira_ofertas').update(patch).eq('id', id).select().single()
    if (error) return { erro: error.message }
    if (o?.cover_path) supabase.storage.from(BUCKET).remove([o.cover_path]).catch(() => {})
    setOfertas(prev => prev.map(x => (x.id === id ? data : x)))
    ofertasRef.current = ofertasRef.current.map(x => (x.id === id ? data : x))
    return { data }
  }, [semCapa])

  // Automatic cover. { html } = a .html File/Blob just uploaded; without it,
  // the newest .html of the offer, else the sales-page link (one call to
  // fetch-page-cover). Never replaces a manual cover unless `forcar`.
  // Returns { data } | { pulou } | { erro } and never throws.
  const gerarCapaAuto = useCallback(async (id, { html, forcar = false, so } = {}) => {
    try {
      const o = atual(id)
      if (!o) return { erro: 'oferta não encontrada' }
      const manual = o.cover_source === 'manual' || (semCapa && o.capa_url)
      if (manual && !forcar) return { pulou: 'capa manual' }
      let arquivoHtml = html
      if (!arquivoHtml && so !== 'link') {
        const arq = arquivosRef.current.find(a => a.oferta_id === id && a.path && ehHtml(a))
        if (arq) arquivoHtml = await baixarArquivo(arq)
      }
      if (arquivoHtml) {
        const achada = await capaDoHtml(await lerHtml(arquivoHtml))
        if (achada) {
          const blob = achada.blob || await capaRemota({ imageUrl: achada.imageUrl })
          return await salvarCapa(id, blob, 'auto_html')
        }
        if (so === 'html') return { erro: 'o .html não tem imagem de capa' }
      }
      // From the link: an html-based cover is more faithful, keep it.
      if (o.cover_source === 'auto_html' && !forcar) return { pulou: 'capa do .html' }
      if (!o.link_vendas) return { erro: 'sem link' }
      return await salvarCapa(id, await capaRemota({ url: o.link_vendas }), 'auto_link')
    } catch (e) {
      return { erro: e?.message || String(e) }
    }
  }, [salvarCapa, semCapa, baixarArquivo])

  // "Usar como capa" on any image of Arquivos or Criativos (manual).
  const capaDeArquivo = useCallback(async (id, arq) => {
    try { return await salvarCapa(id, await baixarArquivo(arq), 'manual') } catch (e) { return { erro: e?.message || String(e) } }
  }, [salvarCapa, baixarArquivo])

  // ── Verificações ──────────────────────────────────────────────────────────
  const addVerificacao = useCallback(async (ofertaId, fields) => {
    const { data, error } = await supabase.from('rm_esteira_verificacoes')
      .insert({ ...fields, oferta_id: ofertaId, user_id: user.id }).select().single()
    if (error) return { error }
    setVerificacoes(prev => [...prev, data])
    return { data }
  }, [user])

  const deleteVerificacao = useCallback(async id => {
    const { error } = await supabase.from('rm_esteira_verificacoes').delete().eq('id', id)
    if (error) return { error }
    setVerificacoes(prev => prev.filter(v => v.id !== id))
    return {}
  }, [])

  return {
    nichos, ofertas, arquivos, verificacoes, loading, semTabelas, semCapa,
    addNicho, renameNicho, deleteNicho, reorderNichos,
    ofertaPorLink, addOferta, updateOferta, deleteOferta,
    uploadArquivo, addLinkCriativo, updateArquivo, deleteArquivo, baixarArquivo,
    addVerificacao, deleteVerificacao,
    salvarCapa, removerCapa, gerarCapaAuto, capaDeArquivo,
  }
}

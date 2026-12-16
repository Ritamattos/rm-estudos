// Data of the "Minerador" tab (migration 034). The local scraper (minerador/)
// fills these tables; the app only reads them, discards/restores offers,
// handles unknown players and sends offers to the Esteira.
import { useState, useEffect, useCallback } from 'react'
import { supabase } from '../lib/supabase'
import { normalizarLink, linkCompleto, linkBibliotecaAnuncios } from '../lib/esteira'

const BUCKET = 'rm-files'

// Supabase returns at most 1000 rows per request.
async function todos(tabela, userId, select = '*') {
  const out = []
  for (let de = 0; ; de += 1000) {
    const { data, error } = await supabase.from(tabela).select(select).eq('user_id', userId).range(de, de + 999)
    if (error) return { error }
    out.push(...(data || []))
    if (!data || data.length < 1000) return { data: out }
  }
}

const TIPO_ESTEIRA = { vsl: 'vsl', texto: 'vendas', outra: 'outro' }

export function useMineradorStore(user) {
  const [ofertas, setOfertas] = useState([])
  const [players, setPlayers] = useState([])
  const [coletas, setColetas] = useState([])
  const [loading, setLoading] = useState(true)
  const [semTabelas, setSemTabelas] = useState(false)

  const load = useCallback(async () => {
    const [o, p, c] = await Promise.all([
      todos('ofertas_mineradas', user.id),
      supabase.from('players_desconhecidos').select('*').eq('user_id', user.id).order('vezes', { ascending: false }),
      supabase.from('minerador_coletas').select('*').eq('user_id', user.id).order('iniciada_em', { ascending: false }).limit(20),
    ])
    const erro = [o, p, c].find(r => r.error)
    if (erro) console.warn('[minerador]', erro.error.message)
    setSemTabelas(!!erro)
    setOfertas(o.data || [])
    setPlayers(p.data || [])
    setColetas(c.data || [])
  }, [user])

  useEffect(() => {
    if (!user) return
    load().finally(() => setLoading(false))
  }, [user, load])

  const anunciosDa = useCallback(async ofertaId => {
    const { data, error } = await supabase.from('anuncios_minerados').select('*')
      .eq('user_id', user.id).eq('oferta_id', ofertaId)
      .order('dias_ativo', { ascending: false }).limit(200)
    if (error) throw error
    return data || []
  }, [user])

  const atualizar = useCallback(async (id, fields) => {
    const { data, error } = await supabase.from('ofertas_mineradas').update(fields).eq('id', id).select().single()
    if (error) return { error }
    setOfertas(prev => prev.map(o => (o.id === id ? data : o)))
    return { data }
  }, [])

  const descartar = useCallback(id => atualizar(id, { status: 'descartada' }), [atualizar])
  const restaurar = useCallback(id => atualizar(id, { status: 'nova' }), [atualizar])

  const marcarPlayer = useCallback(async (id, status) => {
    const { error } = await supabase.from('players_desconhecidos').update({ status }).eq('id', id)
    if (!error) setPlayers(prev => prev.map(p => (p.id === id ? { ...p, status } : p)))
    return { error }
  }, [])

  // Creates the Esteira item already filled in, copies the saved page and the
  // print, and flags the offer so the local scraper downloads the creative.
  const enviarParaEsteira = useCallback(async (oferta, anuncios) => {
    const link_vendas = linkCompleto(oferta.link_destino)
    const link_norm = normalizarLink(link_vendas)
    if (!link_norm) return { error: { message: 'A oferta não tem link de página de vendas.' } }

    const { data: dup } = await supabase.from('rm_esteira_ofertas').select('id, nome')
      .eq('user_id', user.id).eq('link_norm', link_norm).maybeSingle()
    if (dup) {
      await atualizar(oferta.id, { status: 'enviada', esteira_oferta_id: dup.id })
      return { duplicada: dup }
    }

    // Niche: the one with the same name, or a new one.
    let nicho_id = null
    const nomeNicho = (oferta.nicho || '').trim()
    if (nomeNicho) {
      const { data: ns } = await supabase.from('rm_esteira_nichos').select('id, nome, ordem').eq('user_id', user.id)
      const achado = (ns || []).find(n => n.nome.trim().toLowerCase() === nomeNicho.toLowerCase())
      if (achado) nicho_id = achado.id
      else {
        const ordem = Math.max(-1, ...(ns || []).map(n => n.ordem || 0)) + 1
        const { data: novo } = await supabase.from('rm_esteira_nichos').insert({ user_id: user.id, nome: nomeNicho, ordem }).select().single()
        nicho_id = novo?.id || null
      }
    }

    const principal = anuncios?.[0]
    const pageId = oferta.pagina_id || principal?.page_id || ''
    const nome = (oferta.titulo_pagina || oferta.pagina_nome || oferta.dominio || 'Oferta minerada').slice(0, 120)
    const campos = {
      user_id: user.id, nome, link_vendas, link_norm, nicho_id,
      pais: (oferta.paises || []).join(', '),
      tipo_pagina: TIPO_ESTEIRA[oferta.tipo_pagina] || '',
      ticket: oferta.preco_brl ?? null, moeda: 'BRL',
      checkout_plataforma: oferta.checkout || '',
      link_checkout: oferta.link_checkout || '',
      origem: 'Minerador',
      fb_page_id: pageId,
      link_facebook: principal?.page_link || (pageId ? `https://www.facebook.com/${pageId}` : ''),
      link_ads_library: pageId ? linkBibliotecaAnuncios(pageId) : '',
      ativa_desde: oferta.data_inicio || '',
      capa_url: oferta.print_url || oferta.thumb_url || '',
      tags: ['minerador', ...(oferta.validada ? ['validada'] : []), ...(oferta.low_ticket ? ['low ticket'] : [])],
      anotacoes: `<p>Vinda do Minerador: ${oferta.total_anuncios} anúncio(s), ${oferta.paginas} página(s), ${oferta.max_dias_ativo} dias no ar${oferta.player ? `, player ${oferta.player}` : ''}. Força ${oferta.forca}/100.</p>`,
    }
    const { data: nova, error } = await supabase.from('rm_esteira_ofertas').insert(campos).select().single()
    if (error) return { error }

    // Saved page and print go to the Esteira's own folder (Arquivos).
    const base = `${user.id}/esteira/${nova.id}`
    const copias = [
      oferta.html_path && { de: oferta.html_path, para: `${base}/pagina-de-vendas.html`, nome: 'pagina-de-vendas.html', mime: 'text/html' },
      oferta.print_path && { de: oferta.print_path, para: `${base}/print-pagina.jpg`, nome: 'print-pagina.jpg', mime: 'image/jpeg' },
    ].filter(Boolean)
    for (const c of copias) {
      const { error: e } = await supabase.storage.from(BUCKET).copy(c.de, c.para)
      if (e) { console.warn('[minerador] cópia', e.message); continue }
      const url = supabase.storage.from(BUCKET).getPublicUrl(c.para).data.publicUrl
      await supabase.from('rm_esteira_arquivos').insert({
        user_id: user.id, oferta_id: nova.id, categoria: 'arquivo', nome: c.nome, url, path: c.para, mime: c.mime,
        nota: 'Salvo pelo Minerador',
      })
    }

    await atualizar(oferta.id, { status: 'enviada', esteira_oferta_id: nova.id, baixar_criativo: true })
    return { data: nova }
  }, [user, atualizar])

  return { ofertas, players, coletas, loading, semTabelas, reload: load, anunciosDa, descartar, restaurar, marcarPlayer, enviarParaEsteira }
}

// Downloads the creatives (video or image) of the offers sent to the Esteira
// in the app. Only those: never in bulk. The links saved at collection time
// expire, so each ad is opened again in the Ad Library for a fresh link.
import { sleep, pausa } from './chrome.js'
import { acharAnuncios, lerJsons, normalizar } from './biblioteca.js'

const BUCKET = 'rm-files'
const MAX_BYTES = 50 * 1024 * 1024
const POR_OFERTA = 3 // creatives per offer (the ones longest on air, different creatives)

// Fresh media of one ad (by its library id).
async function midiasFrescas(aba, adId) {
  const rede = aba.capturarRede({ quero: u => u.includes('/api/graphql') })
  try {
    await aba.ir(`https://www.facebook.com/ads/library/?id=${adId}`, { espera: 'dom' })
    await sleep(5000)
    const embutidos = await aba.avaliar(`[...document.querySelectorAll('script[type="application/json"]')].map(s => s.textContent).filter(t => t.includes('ad_archive_id'))`)
    const jsons = [...embutidos.flatMap(lerJsons), ...rede.corpos.flatMap(c => lerJsons(c.corpo))]
    const ad = jsons.flatMap(j => acharAnuncios(j)).find(a => String(a.ad_archive_id) === String(adId))
    return ad ? normalizar(ad, { palavra: '', pais: '' }).midias || [] : []
  } finally {
    rede.parar()
  }
}

async function baixarUrl(url) {
  const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } })
  if (!r.ok) throw new Error(`HTTP ${r.status}`)
  const tamanho = Number(r.headers.get('content-length') || 0)
  if (tamanho > MAX_BYTES) throw new Error('arquivo maior que 50 MB')
  const buf = Buffer.from(await r.arrayBuffer())
  if (buf.length > MAX_BYTES) throw new Error('arquivo maior que 50 MB')
  return { buf, mime: (r.headers.get('content-type') || '').split(';')[0] }
}

export async function baixarCriativos(chrome, { sb, userId }, { log = () => {} } = {}) {
  const { data: ofertas, error } = await sb.from('ofertas_mineradas')
    .select('id, esteira_oferta_id, titulo_pagina, pagina_nome, dominio')
    .eq('user_id', userId).eq('baixar_criativo', true).not('esteira_oferta_id', 'is', null)
  if (error) throw new Error(`Supabase: ${error.message}`)
  if (!ofertas?.length) return
  log(`\nBaixando criativos de ${ofertas.length} oferta(s) enviada(s) à Esteira…`)

  const aba = await chrome.novaAba()
  try {
    for (const o of ofertas) {
      log(`• ${o.titulo_pagina || o.pagina_nome || o.dominio}`)
      const { data: ads } = await sb.from('anuncios_minerados')
        .select('ad_id, collation_id, video_url, thumb_url, midias, dias_ativo')
        .eq('user_id', userId).eq('oferta_id', o.id).order('dias_ativo', { ascending: false }).limit(50)
      // Different creatives: one ad per collation (same creative = same collation).
      const escolhidos = []
      const vistos = new Set()
      for (const a of ads || []) {
        const k = a.collation_id || a.ad_id
        if (vistos.has(k)) continue
        vistos.add(k); escolhidos.push(a)
        if (escolhidos.length >= POR_OFERTA) break
      }

      let salvos = 0
      for (const a of escolhidos) {
        let midias = []
        try { midias = await midiasFrescas(aba, a.ad_id) } catch (e) { log(`  ! anúncio ${a.ad_id}: ${e.message}`) }
        if (!midias.length) midias = Array.isArray(a.midias) ? a.midias : []
        const m = midias.find(x => x.tipo === 'video') || midias.find(x => x.tipo === 'imagem')
        if (!m?.url) { log(`  - anúncio ${a.ad_id}: sem mídia`); continue }
        try {
          const { buf, mime } = await baixarUrl(m.url)
          const video = m.tipo === 'video'
          const ext = video ? 'mp4' : /png/.test(mime) ? 'png' : 'jpg'
          const nome = `criativo-${a.ad_id}.${ext}`
          const path = `${userId}/esteira/${o.esteira_oferta_id}/${nome}`
          const tipo = mime || (video ? 'video/mp4' : 'image/jpeg')
          await sb.storage.from(BUCKET).remove([path]).catch(() => {})
          const { error: e1 } = await sb.storage.from(BUCKET).upload(path, buf, { contentType: tipo })
          if (e1) throw new Error(e1.message)
          const url = sb.storage.from(BUCKET).getPublicUrl(path).data.publicUrl
          await sb.from('rm_esteira_arquivos').delete().eq('user_id', userId).eq('oferta_id', o.esteira_oferta_id).eq('path', path)
          const { error: e2 } = await sb.from('rm_esteira_arquivos').insert({
            user_id: userId, oferta_id: o.esteira_oferta_id, categoria: 'criativo', nome, url, path, mime: tipo,
            tamanho: buf.length, nota: `Anúncio ${a.ad_id} · ${a.dias_ativo} dias no ar (Minerador)`,
          })
          if (e2) throw new Error(e2.message)
          salvos++
          log(`  ✔ ${nome} (${(buf.length / 1048576).toFixed(1)} MB)`)
        } catch (e) {
          log(`  ! anúncio ${a.ad_id}: ${e.message}`)
        }
        await pausa(3000, 6000)
      }
      // Done (even with 0, so it doesn't retry forever; send again to retry).
      await sb.from('ofertas_mineradas').update({ baixar_criativo: false }).eq('id', o.id)
      if (!salvos) log('  Nenhum criativo baixado.')
    }
  } finally {
    await aba.fechar().catch(() => {})
  }
}

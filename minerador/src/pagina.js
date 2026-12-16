// Opens each offer's sales page, reads it (HTML, iframes, scripts and every
// network request, because players load late) and saves the analysis,
// the HTML and a print. Following the buy button only reads where it goes:
// nothing is filled in or bought.
import { sleep, pausa } from './chrome.js'
import {
  detectarPlayer, sinaisDeVideo, dominiosDesconhecidos, avaliarVsl, detectarCheckout,
  extrairPrecos, precoDaOferta, ehLowTicket, dominio,
} from './detectar.js'

const BUCKET = 'rm-files'
const COMPRA = /comprar|compre|quero|garant|adquir|buy now|order now|get (instant )?access|add to cart|s[ií],? quiero|lo quiero|acessar agora|começar agora|inscreva|checkout|pagar|finalizar|sim,? eu quero/i

// Runs in the page. `palavrasCheckout`: to spot hidden buy links.
const coletar = palavrasCheckout => `(() => {
  const ck = ${JSON.stringify(palavrasCheckout)}
  const compra = ${COMPRA}
  const vis = el => { const s = getComputedStyle(el); return s.display !== 'none' && s.visibility !== 'hidden' && parseFloat(s.opacity) > 0.05 && el.getClientRects().length > 0 }
  const links = [...document.querySelectorAll('a[href]')].slice(0, 800).map(a => ({ href: a.href, texto: (a.innerText || '').trim().slice(0, 80), visivel: vis(a) }))
  const ocultos = links.filter(l => !l.visivel && (ck.some(p => l.href.toLowerCase().includes(p)) || compra.test(l.texto)))
  const cand = [...document.querySelectorAll('video, iframe, vturb-smartplayer, [id*=player i], [class*=player i], [id*=vsl i]')]
  const tops = cand.map(e => e.getBoundingClientRect().top + scrollY).filter(t => t >= 0).sort((a, b) => a - b)
  const navLinks = document.querySelectorAll('nav a, [role=navigation] a, header a').length
  const texto = document.body ? document.body.innerText : ''
  return {
    titulo: document.title || '',
    iframes: [...document.querySelectorAll('iframe')].map(f => f.src || f.getAttribute('data-src') || '').filter(Boolean),
    scripts: [...document.querySelectorAll('script[src]')].map(s => s.src),
    inline: [...document.querySelectorAll('script:not([src])')].map(s => s.textContent.slice(0, 4000)).join('\\n').slice(0, 300000),
    tags: [...new Set([...document.querySelectorAll('*')].map(e => e.tagName.toLowerCase()).filter(t => t.includes('-')))].slice(0, 80),
    videos: document.querySelectorAll('video').length,
    videoSrcs: [...document.querySelectorAll('video, video source')].map(v => v.currentSrc || v.src || '').filter(x => x && !x.startsWith('blob:')),
    links, forms: [...document.querySelectorAll('form[action]')].map(f => f.action),
    ocultos: ocultos.length,
    temMenu: navLinks >= 4,
    videoNoTopo: tops.length > 0 && tops[0] < 900,
    texto: texto.slice(0, 300000),
    palavras: texto.split(/\\s+/).filter(Boolean).length,
  }
})()`

function juntar(a, b) {
  return {
    ...b,
    iframes: [...new Set([...a.iframes, ...b.iframes])],
    scripts: [...new Set([...a.scripts, ...b.scripts])],
    tags: [...new Set([...a.tags, ...b.tags])],
    videoSrcs: [...new Set([...a.videoSrcs, ...b.videoSrcs])],
    videos: Math.max(a.videos, b.videos),
    // Measured at the top, before the late button shows up.
    videoNoTopo: a.videoNoTopo,
    botaoOculto: a.ocultos > 0,
    temMenu: a.temMenu || b.temMenu,
  }
}

// Clicks the first visible buy button just to see where it leads.
async function seguirBotao(aba) {
  const antes = await aba.avaliar('location.href')
  const alvo = await aba.avaliar(`(() => {
    const compra = ${COMPRA}
    const vis = el => { const s = getComputedStyle(el); return s.display !== 'none' && s.visibility !== 'hidden' && el.getClientRects().length > 0 }
    const el = [...document.querySelectorAll('a, button, [role=button]')].find(e => vis(e) && compra.test(e.innerText || e.value || ''))
    if (!el) return null
    if (el.tagName === 'A' && el.href && !el.href.startsWith('javascript') && !el.href.includes('#')) return { href: el.href }
    window.open = u => { location.href = u; return null }
    el.removeAttribute('target')
    el.click()
    return { clicou: true }
  })()`)
  if (!alvo) return null
  if (alvo.href) return alvo.href
  await sleep(6000)
  const depois = await aba.avaliar('location.href').catch(() => null)
  return depois && depois !== antes ? depois : null
}

async function subir(sb, path, corpo, tipo) {
  // No upsert: the bucket policy doesn't allow overwriting, so remove the old file first.
  await sb.storage.from(BUCKET).remove([path]).catch(() => {})
  const { error } = await sb.storage.from(BUCKET).upload(path, corpo, { contentType: tipo })
  if (error) throw new Error(`Storage: ${error.message}`)
  return sb.storage.from(BUCKET).getPublicUrl(path).data.publicUrl
}

async function registrarDesconhecidos({ sb, userId }, lista, ofertaId) {
  for (const p of lista) {
    const { data } = await sb.from('players_desconhecidos').select('id, vezes, status').eq('user_id', userId).eq('dominio', p.dominio).maybeSingle()
    if (data) await sb.from('players_desconhecidos').update({ vezes: data.vezes + 1, ultima_vez: new Date().toISOString(), oferta_id: ofertaId }).eq('id', data.id)
    else await sb.from('players_desconhecidos').insert({ user_id: userId, dominio: p.dominio, exemplo_url: p.exemplo.slice(0, 500), oferta_id: ofertaId })
  }
}

export async function analisarOferta(chrome, db, oferta, { cfg, players, checkouts, log = () => {} }) {
  const aba = await chrome.novaAba()
  const rede = aba.capturarRede()
  const pais = oferta.paises?.[0] || ''
  const palavrasCheckout = Object.entries(checkouts).filter(([k]) => !k.startsWith('_')).flatMap(([, v]) => v.map(x => x.toLowerCase()))
  try {
    await aba.ir(oferta.link_destino, { timeout: 45000 })
    await sleep((cfg.analise.esperaPaginaSeg || 10) * 1000)
    const noTopo = await aba.avaliar(coletar(palavrasCheckout))
    await aba.rolarAteOFim({ passos: 40, intervalo: 600 })
    await sleep(2000)
    const c = juntar(noTopo, await aba.avaliar(coletar(palavrasCheckout)))
    // Print and HTML after scrolling, so lazy images are loaded.
    await aba.avaliar('window.scrollTo(0, 0); true')
    await sleep(1000)
    const html = await aba.avaliar('document.documentElement.outerHTML')
    const print = await aba.print({ paginaInteira: true }).catch(() => null)
    c.rede = rede.respostas.map(r => r.url)

    const fontes = [...c.iframes, ...c.scripts, ...c.rede, ...c.videoSrcs, c.tags.join(' '), c.inline]
    const achado = detectarPlayer(fontes, players)
    const { temVideo } = sinaisDeVideo(c)
    const player = achado?.player || (temVideo ? 'proprio' : '')
    const vsl = avaliarVsl(c, achado)
    const paginaDom = dominio(oferta.link_destino)
    const desconhecidos = !achado && temVideo ? dominiosDesconhecidos(c, paginaDom) : []

    let ck = detectarCheckout([...c.links.map(l => l.href), ...c.forms, ...c.rede], checkouts)
    let precos = extrairPrecos(c.texto, { pais, cotacoes: cfg.cotacoesBRL })
    if (!ck) {
      const destino = await seguirBotao(aba).catch(() => null)
      if (destino) {
        // Unknown checkout: only when the button leads to another site (same site = scroll/anchor).
        const raiz = d => { const p = String(d || '').split('.'); return p.slice(/^(com|net|org|co|gov|edu)$/.test(p.at(-2)) && p.at(-1).length === 2 ? -3 : -2).join('.') }
        ck = detectarCheckout([destino], checkouts) || (raiz(dominio(destino)) !== raiz(paginaDom) ? { checkout: dominio(destino), link: destino } : null)
        if (!destino.startsWith(oferta.link_destino)) {
          await sleep(3000)
          const textoCk = await aba.avaliar('document.body ? document.body.innerText.slice(0, 50000) : ""').catch(() => '')
          precos = [...precos, ...extrairPrecos(textoCk, { pais, cotacoes: cfg.cotacoesBRL, fonte: 'checkout' })]
        }
      }
    }
    const preco = precoDaOferta(precos, cfg)

    const base = `${db.userId}/minerador/${oferta.id}`
    const html_path = `${base}/pagina.html`
    await subir(db.sb, html_path, Buffer.from(html, 'utf8'), 'text/html')
    let print_path = ''
    let print_url = ''
    if (print) { print_path = `${base}/print.jpg`; print_url = await subir(db.sb, print_path, print, 'image/jpeg') }

    const campos = {
      titulo_pagina: (c.titulo || '').slice(0, 300),
      tipo_pagina: vsl.tipo,
      player,
      sinais_vsl: vsl.sinais,
      checkout: ck?.checkout || '',
      link_checkout: (ck?.link || '').slice(0, 1000),
      precos: precos.slice(0, 30),
      preco_brl: preco,
      low_ticket: ehLowTicket(preco, c.texto, cfg),
      html_path, print_path, print_url: print_url ? `${print_url}?v=${Date.now()}` : '',
      analisada_em: new Date().toISOString(),
      erro_analise: '',
    }
    const { error } = await db.sb.from('ofertas_mineradas').update(campos).eq('id', oferta.id)
    if (error) throw new Error(`Salvar análise: ${error.message}`)
    if (desconhecidos.length) await registrarDesconhecidos(db, desconhecidos, oferta.id)
    log(`  ${campos.tipo_pagina.toUpperCase()}${player ? ` · player ${player}` : ''}${campos.checkout ? ` · checkout ${campos.checkout}` : ''}${preco != null ? ` · R$ ${preco.toFixed(2)}` : ''}${campos.low_ticket ? ' · low ticket' : ''}${desconhecidos.length ? ` · player desconhecido: ${desconhecidos.map(d => d.dominio).join(', ')}` : ''}`)
    return campos
  } catch (e) {
    await db.sb.from('ofertas_mineradas').update({ analisada_em: new Date().toISOString(), erro_analise: String(e.message || e).slice(0, 500) }).eq('id', oferta.id)
    log(`  ✖ ${e.message || e}`)
    return null
  } finally {
    rede.parar()
    await aba.fechar()
  }
}

// Offers waiting for analysis: never analysed (or all, with reanalisar),
// not discarded, with a real page, still running. Strongest first.
export async function analisarPendentes(chrome, db, opts) {
  const { cfg, reanalisar = false, log = () => {} } = opts
  let q = db.sb.from('ofertas_mineradas').select('id, chave, link_destino, paises, forca')
    .eq('user_id', db.userId).neq('status', 'descartada').not('chave', 'like', 'perfil:%').neq('link_destino', '')
    .is('sumiu_em', null).order('forca', { ascending: false }).limit(cfg.analise.maxOfertasPorRodada)
  if (!reanalisar) q = q.is('analisada_em', null)
  const { data, error } = await q
  if (error) throw new Error(`Ler ofertas: ${error.message}`)
  if (!data.length) { log('Nenhuma página nova para analisar.'); return 0 }
  log(`\nAnalisando ${data.length} página(s) de vendas…`)
  for (const [i, o] of data.entries()) {
    log(`[${i + 1}/${data.length}] ${o.link_destino}`)
    await analisarOferta(chrome, db, o, opts)
    if (i < data.length - 1) await pausa(cfg.pausaMinSeg * 1000, cfg.pausaMaxSeg * 1000)
  }
  return data.length
}

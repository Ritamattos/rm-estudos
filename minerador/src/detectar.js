// Rules that read a sales page: video player, VSL signals, checkout, price.
// Pure functions over what the browser collected (see pagina.js).

const low = s => String(s || '').toLowerCase()

// players.json: { nome: [palavra | [palavras que precisam estar juntas]] }
export function detectarPlayer(textos, players) {
  const fontes = textos.map(low)
  for (const [nome, regras] of Object.entries(players)) {
    if (nome.startsWith('_')) continue
    for (const r of regras) {
      const palavras = Array.isArray(r) ? r.map(low) : [low(r)]
      const achou = fontes.find(f => palavras.every(p => f.includes(p)))
      if (achou) return { player: nome, onde: achou.slice(0, 200) }
    }
  }
  return null
}

const ehMidia = u => /\.(m3u8|mp4|webm|mpd)(\?|$)/i.test(u) || /\/(hls|manifest|playlist)\b/i.test(u)
const IGNORAR_DOMINIO = /(fbcdn\.net|facebook\.(com|net)|google|gstatic|doubleclick|googletagmanager|hotjar|clarity\.ms|tiktok|pinterest|cloudflareinsights|jsdelivr|cdnjs|unpkg|fonts\.|shopify|whatsapp|instagram|wa\.me|youtube\.com\/(?!embed))/i

export const dominio = u => { try { return new URL(u).hostname.toLowerCase().replace(/^www\./, '') } catch { return '' } }

// Video evidence that no known player explained: media files on the
// network, <video> tags and iframes that look like players.
export function sinaisDeVideo(c) {
  const midias = c.rede.filter(ehMidia)
  const iframesVideo = c.iframes.filter(s => /player|embed|video|vsl/i.test(s))
  return { midias, iframesVideo, temVideo: c.videos > 0 || midias.length > 0 || iframesVideo.length > 0 }
}

export function dominiosDesconhecidos(c, paginaDominio) {
  const { midias, iframesVideo } = sinaisDeVideo(c)
  const doms = new Map()
  for (const u of [...midias, ...iframesVideo, ...c.videoSrcs]) {
    const d = dominio(u)
    if (!d || d === paginaDominio || IGNORAR_DOMINIO.test(d)) continue
    if (!doms.has(d)) doms.set(d, u)
  }
  return [...doms.entries()].map(([d, exemplo]) => ({ dominio: d, exemplo }))
}

export const FRASES_VSL = [
  'assista até o final', 'assista ao vídeo', 'assista o vídeo', 'watch until the end', 'watch this video',
  'mira el video', 'ver el video completo', 'regardez la vidéo', 'guarda il video', 'schau dir das video an',
]

export function avaliarVsl(c, playerAchado) {
  const texto = low(c.texto)
  const frases = FRASES_VSL.filter(f => texto.includes(f))
  const { temVideo } = sinaisDeVideo(c)
  const sinais = []
  let pontos = 0
  if (playerAchado) { pontos += 3; sinais.push('player de VSL') } else if (temVideo) { pontos += 1; sinais.push('vídeo na página') }
  if (c.botaoOculto) { pontos += 2; sinais.push('botão de compra aparece depois') }
  if (c.videoNoTopo) { pontos += 1; sinais.push('vídeo no topo') }
  if (!c.temMenu) { pontos += 1; sinais.push('página sem menu') }
  if (frases.length) { pontos += 2; sinais.push(`frase “${frases[0]}”`) }
  const vsl = (playerAchado || temVideo) && (pontos >= 4 || c.videoNoTopo)
  const tipo = vsl ? 'vsl' : c.palavras >= 600 ? 'texto' : 'outra'
  return { tipo, sinais, pontos }
}

// checkouts.json: { grupo: [palavras] } → first platform found in the URLs.
export function detectarCheckout(urls, checkouts) {
  for (const u of urls) {
    const l = low(u)
    for (const [grupo, lista] of Object.entries(checkouts)) {
      if (grupo.startsWith('_')) continue
      const p = lista.find(x => l.includes(low(x)))
      if (p) return { checkout: p, link: u }
    }
  }
  return null
}

// ── Preço ──
const SIMBOLOS = [
  ['R$', 'BRL'], ['US$', 'USD'], ['USD', 'USD'], ['MX$', 'MXN'], ['MXN', 'MXN'], ['€', 'EUR'], ['EUR', 'EUR'], ['£', 'GBP'], ['$', null],
]
const RE_PRECO = /(\d+\s*x\s*(?:de\s*)?)?(R\$|US\$|MX\$|USD|MXN|EUR|€|£|\$)\s?(\d{1,3}(?:[.,\s]\d{3})*(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)/gi

export function numero(s) {
  let t = String(s).replace(/\s/g, '')
  const ultimo = Math.max(t.lastIndexOf(','), t.lastIndexOf('.'))
  if (ultimo >= 0 && t.length - ultimo - 1 <= 2) {
    t = t.slice(0, ultimo).replace(/[.,]/g, '') + '.' + t.slice(ultimo + 1)
  } else {
    t = t.replace(/[.,]/g, '')
  }
  return Number(t)
}

// Prices in a text, converted to BRL. "$" is MXN in Mexico, USD elsewhere.
// Installments ("12x de R$ 4,90") are skipped.
export function extrairPrecos(texto, { pais = '', cotacoes, fonte = 'pagina' } = {}) {
  const out = []
  for (const m of String(texto || '').matchAll(RE_PRECO)) {
    if (m[1]) continue
    const sim = m[2].toUpperCase()
    let moeda = SIMBOLOS.find(([s]) => s.toUpperCase() === sim)?.[1]
    if (!moeda) moeda = pais === 'MX' ? 'MXN' : 'USD'
    const valor = numero(m[3])
    if (!(valor > 0) || valor > 100000) continue
    const taxa = cotacoes[moeda]
    out.push({ texto: m[0].trim(), valor, moeda, brl: taxa ? Math.round(valor * taxa * 100) / 100 : null, fonte })
  }
  // Unique by text
  const vistos = new Set()
  return out.filter(p => (vistos.has(p.texto) ? false : vistos.add(p.texto)))
}

export const FRASES_LOW = [
  'por apenas', 'acesso imediato', 'pagamento único', 'pagamento unico', 'only', 'one-time payment', 'one time payment', 'solo', 'pago único', 'pago unico',
]

// Price of the offer: the lowest checkout price, else the lowest page price
// (pages often show "de R$ 197 por R$ 27"). Ignores tiny values (frete, cents).
export function precoDaOferta(precos, cfg) {
  const validos = p => p.brl != null && p.brl >= 5
  const doCheckout = precos.filter(p => p.fonte === 'checkout' && validos(p))
  const base = doCheckout.length ? doCheckout : precos.filter(validos)
  if (!base.length) return null
  return Math.min(...base.map(p => p.brl))
}

export function ehLowTicket(precoBrl, texto, cfg) {
  if (precoBrl != null) return precoBrl <= cfg.lowTicketAteBRL
  const t = ` ${low(texto)} `
  return FRASES_LOW.some(f => new RegExp(`[^\\p{L}]${f}[^\\p{L}]`, 'u').test(t))
}

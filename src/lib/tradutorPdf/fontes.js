// Fonts the translated text is written with (static TTFs in
// public/fonts/tradutor, Unicode with full accents). Loaded only when the
// PDF translator is used. The same bytes are used to measure text (fontkit),
// to show the preview (FontFace) and to embed in the PDF (pdf-lib), so what
// you see is what you download.

const BASE = '/fonts/tradutor/'

export const FONTES = [
  { id: 'anton', nome: 'Anton', regular: 'Anton-Regular.ttf' },
  { id: 'sansita', nome: 'Sansita', regular: 'Sansita-Regular.ttf', negrito: 'Sansita-Bold.ttf' },
  { id: 'bebas', nome: 'Bebas Neue', regular: 'BebasNeue-Regular.ttf' },
  { id: 'montserrat', nome: 'Montserrat', regular: 'Montserrat-Regular.ttf', negrito: 'Montserrat-Bold.ttf' },
  { id: 'poppins', nome: 'Poppins', regular: 'Poppins-Regular.ttf', negrito: 'Poppins-Bold.ttf' },
  { id: 'playfair', nome: 'Playfair Display', regular: 'PlayfairDisplay-Regular.ttf', negrito: 'PlayfairDisplay-Bold.ttf' },
  { id: 'lato', nome: 'Lato', regular: 'Lato-Regular.ttf', negrito: 'Lato-Bold.ttf' },
  { id: 'notosans', nome: 'Noto Sans (padrão)', regular: 'NotoSans-Regular.ttf', negrito: 'NotoSans-Bold.ttf' },
  { id: 'notoserif', nome: 'Noto Serif (com serifa)', regular: 'NotoSerif-Regular.ttf', negrito: 'NotoSerif-Bold.ttf' },
]
export const FONTE = Object.fromEntries(FONTES.map(f => [f.id, f]))

// Original font name in the PDF ("ABCDEF+Anton-Regular", "Impact", "Arial
// Bold"…) → closest font we have. Paid/unknown fonts get the most similar.
const MAPA = [
  [/anton|impact|oswald|league ?gothic|haettenschweiler/i, 'anton'],
  [/sansita/i, 'sansita'],
  [/bebas/i, 'bebas'],
  [/montserrat|gotham|proxima|avenir|futura|century ?gothic/i, 'montserrat'],
  [/poppins|helvetica ?rounded|nunito|quicksand|comfortaa/i, 'poppins'],
  [/playfair|didot|bodoni|garamond|baskerville|cormorant|libre ?baskerville/i, 'playfair'],
  [/lato|open ?sans|source ?sans|calibri|segoe/i, 'lato'],
  [/times|georgia|cambria|serif|minion|book ?antiqua|palatino|merriweather/i, 'notoserif'],
]

export function fonteParecida(nomeOriginal = '') {
  const nome = String(nomeOriginal).replace(/^[A-Z]{6}\+/, '')
  for (const [re, id] of MAPA) if (re.test(nome)) return id
  return 'notosans'
}

export const ehNegrito = (nome = '', flag = false) => flag || /bold|black|heavy|extrabold|semibold|[-_ ]bd\b/i.test(nome)

// ── Loading ────────────────────────────────────────────────────────────────
const cache = new Map() // arquivo → Promise<{ bytes, fk, familia }>
let fontkitMod = null

async function fontkit() {
  if (!fontkitMod) fontkitMod = (await import('@pdf-lib/fontkit')).default
  return fontkitMod
}

export function arquivoDa(id, negrito) {
  const f = FONTE[id] || FONTE.notosans
  return negrito && f.negrito ? f.negrito : f.regular
}
const familiaDo = arquivo => `tpdf-${arquivo.replace(/\.ttf$/, '')}`

// Bytes + metrics + a FontFace registered for the preview.
export function carregarFonte(id, negrito = false) {
  const arquivo = arquivoDa(id, negrito)
  if (!cache.has(arquivo)) {
    cache.set(arquivo, (async () => {
      const r = await fetch(BASE + arquivo)
      if (!r.ok) throw new Error(`fonte ${arquivo} não carregou`)
      const bytes = new Uint8Array(await r.arrayBuffer())
      const fk = (await fontkit()).create(bytes)
      const familia = familiaDo(arquivo)
      try {
        const face = new FontFace(familia, bytes.slice().buffer)
        await face.load()
        document.fonts.add(face)
      } catch { /* preview falls back to a system font; the PDF is still right */ }
      return { bytes, fk, familia, arquivo }
    })())
  }
  return cache.get(arquivo)
}

// Synchronous access once loaded (for layout during render).
const prontas = new Map()
export async function garantirFontes(pares) {
  await Promise.all(pares.map(async ([id, negrito]) => {
    const arquivo = arquivoDa(id, negrito)
    if (!prontas.has(arquivo)) prontas.set(arquivo, await carregarFonte(id, negrito))
  }))
}
export const fontePronta = (id, negrito) => prontas.get(arquivoDa(id, negrito)) || null

export function metricas(f) {
  const u = f.fk.unitsPerEm
  return { ascent: f.fk.ascent / u, descent: Math.abs(f.fk.descent) / u }
}

export function larguraTexto(f, texto, tamanho) {
  if (!texto) return 0
  const run = f.fk.layout(texto)
  return (run.advanceWidth / f.fk.unitsPerEm) * tamanho
}

// Characters the font can't draw (e.g. ß in a font without it).
export function faltamGlifos(f, texto) {
  for (const ch of texto) {
    const cp = ch.codePointAt(0)
    if (cp <= 32) continue
    if (!f.fk.hasGlyphForCodePoint(cp)) return true
  }
  return false
}

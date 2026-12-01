// Cover of an Esteira offer: only images YOU choose (paste, drop, "Usar como
// capa", or the print you upload). Nothing is pulled from the competitor page
// automatically. Every cover becomes a ~800px-wide JPEG thumbnail; without
// one, the card shows the default cover in the niche color.

// Covers made automatically by the previous version (cover_source auto_html
// / auto_link: og:image or "first big image" of the page) picked unrelated
// images, so they are no longer shown: the default cover appears instead
// (any image can be set again with "Usar como capa").
export const capaVisivel = o => !!o?.capa_url && !String(o.cover_source || '').startsWith('auto_')

export const LARGURA_CAPA = 800

// Image Blob → JPEG thumbnail up to LARGURA_CAPA wide (never upscaled).
export async function miniatura(blob, largura = LARGURA_CAPA) {
  const img = await carregarImagem(blob)
  const w = img.width || img.naturalWidth, h = img.height || img.naturalHeight
  if (!w || !h) throw new Error('imagem inválida')
  const escala = Math.min(1, largura / w)
  const cv = document.createElement('canvas')
  cv.width = Math.round(w * escala)
  cv.height = Math.round(h * escala)
  const g = cv.getContext('2d')
  g.fillStyle = '#fff' // transparent PNGs get a white background in the JPEG
  g.fillRect(0, 0, cv.width, cv.height)
  g.drawImage(img, 0, 0, cv.width, cv.height)
  img.close?.()
  const out = await new Promise(r => cv.toBlob(r, 'image/jpeg', 0.82))
  if (!out) throw new Error('não foi possível gerar a miniatura')
  return out
}

async function carregarImagem(blob) {
  if (window.createImageBitmap) {
    try { return await createImageBitmap(blob) } catch { /* fall back to <img> (e.g. some SVG/AVIF) */ }
  }
  const url = URL.createObjectURL(blob)
  try {
    const el = new Image()
    el.decoding = 'async'
    el.src = url
    await el.decode()
    return el
  } finally {
    URL.revokeObjectURL(url)
  }
}

// white text in every theme (saturated, mid-dark).
export function corDoNicho(nome) {
  let h = 0
  for (const ch of String(nome || 'Outro')) h = (h * 31 + ch.codePointAt(0)) % 360
  return h
}

export function iniciais(nome) {
  const palavras = String(nome || '?').replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(p => p.length > 2 || /\d/.test(p))
  const base = palavras.length ? palavras : String(nome || '?').split(/\s+/)
  return base.slice(0, 2).map(p => p[0]).join('').toUpperCase() || '?'
}

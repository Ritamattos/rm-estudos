// Automatic cover of an Esteira offer (no extra cost, all in the browser
// except the single link preview of fetch-page-cover).
//   - from a saved .html (SingleFile): og:image → twitter:image → first big
//     image of the page (SingleFile embeds images as base64 data: URLs);
//   - from the sales-page link: the fetch-page-cover Edge Function reads
//     og:image of that one page and returns the image.
// Every cover becomes a ~800px-wide JPEG thumbnail.
import { supabase } from './supabase'

export const LARGURA_CAPA = 800
const MIN_LARGURA = 300, MIN_ALTURA = 150 // "big" image of the page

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

const dataUrlParaBlob = async u => (await fetch(u)).blob()

async function tamanhoDe(blob) {
  try { const i = await carregarImagem(blob); const r = { w: i.width || i.naturalWidth, h: i.height || i.naturalHeight }; i.close?.(); return r } catch { return { w: 0, h: 0 } }
}

// Address the page was saved from: og:url, canonical, or the "url:" line
// SingleFile writes in its header comment.
function enderecoBase(doc, texto) {
  const og = doc.querySelector('meta[property="og:url"], meta[name="og:url"]')?.content
  const canon = doc.querySelector('link[rel="canonical"]')?.href
  const sf = texto.slice(0, 2000).match(/^\s*url:\s*(\S+)/m)?.[1]
  for (const u of [og, canon, sf]) { try { if (u && /^https?:/i.test(u)) return new URL(u).href } catch { /* next */ } }
  return null
}

// Looks for the cover in the HTML text. Returns { blob } (image already in
// the file), { imageUrl } (remote image, fetched via the Edge Function) or
// null when the page has no usable image.
export async function capaDoHtml(texto) {
  const doc = new DOMParser().parseFromString(texto, 'text/html')
  const base = enderecoBase(doc, texto)
  const meta = ['og:image:secure_url', 'og:image', 'og:image:url', 'twitter:image', 'twitter:image:src']
    .map(n => doc.querySelector(`meta[property="${n}"], meta[name="${n}"]`)?.getAttribute('content')?.trim())
    .find(Boolean)
  if (meta) {
    if (meta.startsWith('data:image/')) return { blob: await dataUrlParaBlob(meta), origem: 'og:image' }
    try { return { imageUrl: new URL(meta, base || undefined).href, origem: 'og:image' } } catch { /* relative without base: try the images */ }
  }
  // First big image embedded in the page (SingleFile: data: URLs).
  const imgs = [...doc.querySelectorAll('img[src^="data:image/"], img[srcset*="data:image/"]')].slice(0, 40)
  for (const el of imgs) {
    const src = el.getAttribute('src')?.startsWith('data:image/') ? el.getAttribute('src') : el.getAttribute('srcset')?.split(/\s+/)[0]
    if (!src || src.startsWith('data:image/svg')) continue
    const blob = await dataUrlParaBlob(src).catch(() => null)
    if (!blob || blob.size < 2000) continue
    const { w, h } = await tamanhoDe(blob)
    if (w >= MIN_LARGURA && h >= MIN_ALTURA) return { blob, origem: 'primeira imagem grande' }
  }
  return null
}

// fetch-page-cover: { url } (sales page) or { imageUrl } → image Blob.
export async function capaRemota(body) {
  const { data, error } = await supabase.functions.invoke('fetch-page-cover', { body })
  if (error) throw new Error(error.message?.includes('Failed to send') ? 'função fetch-page-cover não publicada' : (error.message || 'erro na função'))
  if (!data?.ok) throw new Error(data?.motivo || 'sem imagem')
  const bin = atob(data.base64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return new Blob([bytes], { type: data.contentType || 'image/jpeg' })
}

// Default cover color per niche: one hue per niche name, readable with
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

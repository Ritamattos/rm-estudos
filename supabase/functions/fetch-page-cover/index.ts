// fetch-page-cover: link preview for ONE sales page the logged-in user typed
// in the Esteira tab. Called only when the user saves/edits that link (or
// asks for a new cover). No crawling: it fetches that single page once,
// reads og:image / twitter:image and returns that one image, so the app can
// make a thumbnail (most sites block a direct download from the browser).
//
// POST { url }       → page → og:image → image
// POST { imageUrl }  → just that image (og:image found in a saved .html)
// Answer: { ok: true, imageUrl, contentType, base64 } or { ok: false, motivo }
// (handled failures answer 200 so the app never breaks the save).
import { createClient } from 'npm:@supabase/supabase-js@2'
import { corsHeaders } from '../_shared/cors.ts'

const TIMEOUT_MS = 8000
const MAX_HTML = 1_500_000      // bytes read from the page (meta tags are at the top)
const MAX_IMAGE = 6_000_000     // bytes
const UA = 'Mozilla/5.0 (compatible; RMEstudosLinkPreview/1.0; +preview of a link saved by the user)'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

// Only public http(s) addresses: no localhost, private ranges or metadata IPs.
function urlPublica(raw: string): URL | null {
  let u: URL
  try { u = new URL(raw) } catch { return null }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
  const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return null
  if (/^(127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h)) return null
  if (h === '::1' || h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80')) return null
  return u
}

async function buscar(url: URL, aceitar: string) {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS)
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: aceitar, 'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.8' }, redirect: 'follow', signal: ctrl.signal })
    // The redirect target must also be public.
    if (!urlPublica(r.url || url.href)) throw new Error('endereço não permitido')
    return r
  } finally {
    clearTimeout(t)
  }
}

async function lerAte(r: Response, max: number): Promise<Uint8Array> {
  const reader = r.body?.getReader()
  if (!reader) return new Uint8Array()
  const partes: Uint8Array[] = []
  let total = 0
  while (total < max) {
    const { done, value } = await reader.read()
    if (done || !value) break
    partes.push(value)
    total += value.length
  }
  reader.cancel().catch(() => {})
  const out = new Uint8Array(Math.min(total, max))
  let o = 0
  for (const p of partes) { const n = Math.min(p.length, out.length - o); out.set(p.subarray(0, n), o); o += n; if (o >= out.length) break }
  return out
}

// <meta property="og:image" content="..."> in any attribute order.
function metaImagem(html: string): string | null {
  const nomes = ['og:image:secure_url', 'og:image', 'og:image:url', 'twitter:image', 'twitter:image:src']
  const metas = html.match(/<meta\b[^>]*>/gi) || []
  for (const nome of nomes) {
    for (const m of metas) {
      const chave = m.match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/i)?.[1]?.toLowerCase()
      if (chave !== nome) continue
      const c = m.match(/\bcontent\s*=\s*["']([^"']+)["']/i)?.[1]
      if (c) return c.replace(/&amp;/g, '&').trim()
    }
  }
  return null
}

function base64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

async function baixarImagem(imgUrl: URL) {
  const r = await buscar(imgUrl, 'image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8')
  if (!r.ok) return { ok: false, motivo: `a imagem respondeu ${r.status}` }
  const tipo = (r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
  if (!tipo.startsWith('image/') || tipo.includes('svg')) return { ok: false, motivo: 'o endereço não é uma imagem' }
  const tam = Number(r.headers.get('content-length') || 0)
  if (tam > MAX_IMAGE) return { ok: false, motivo: 'imagem grande demais' }
  const bytes = await lerAte(r, MAX_IMAGE + 1)
  if (bytes.length > MAX_IMAGE) return { ok: false, motivo: 'imagem grande demais' }
  return { ok: true, imageUrl: r.url || imgUrl.href, contentType: tipo, base64: base64(bytes) }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ ok: false, motivo: 'use POST' }, 405)

  // Logged-in users only.
  const userClient = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
  })
  const { data: userData, error: userErr } = await userClient.auth.getUser()
  if (userErr || !userData?.user) return json({ error: 'unauthorized' }, 401)

  let body: { url?: string; imageUrl?: string }
  try { body = await req.json() } catch { return json({ ok: false, motivo: 'pedido inválido' }) }

  try {
    if (body.imageUrl) {
      const u = urlPublica(String(body.imageUrl))
      if (!u) return json({ ok: false, motivo: 'endereço de imagem não permitido' })
      return json(await baixarImagem(u))
    }
    const pagina = urlPublica(String(body.url || ''))
    if (!pagina) return json({ ok: false, motivo: 'link inválido ou não permitido' })
    const r = await buscar(pagina, 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5')
    if (!r.ok) return json({ ok: false, motivo: `a página respondeu ${r.status} (site bloqueado ou fora do ar)` })
    const html = new TextDecoder('utf-8', { fatal: false }).decode(await lerAte(r, MAX_HTML))
    const achada = metaImagem(html)
    if (!achada) return json({ ok: false, motivo: 'a página não tem imagem de pré-visualização (og:image)' })
    const img = urlPublica(new URL(achada, r.url || pagina.href).href)
    if (!img) return json({ ok: false, motivo: 'endereço da imagem não permitido' })
    return json(await baixarImagem(img))
  } catch (e) {
    const msg = e instanceof Error
      ? (e.name === 'AbortError' ? 'o site demorou demais para responder' : /fetch failed|dns|connect/i.test(e.message) ? 'não foi possível acessar o site' : e.message)
      : String(e)
    return json({ ok: false, motivo: msg })
  }
})

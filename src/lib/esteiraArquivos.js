// Opening the files saved in the Esteira (sales pages saved with SingleFile,
// PDFs, images) the right way.
//
// Supabase Storage serves .html as text/plain (on purpose, for security),
// so the direct URL shows source code with broken accents. Here the content
// is downloaded, decoded with the page's own charset and shown as HTML.
//
// Security: a blob: URL created by the app has the APP's origin. Opening a
// competitor's page directly in it would let its scripts read this app's
// localStorage (where the Supabase session lives). So the page is always
// shown inside an <iframe sandbox> WITHOUT allow-same-origin: its scripts
// run in an opaque origin and can't touch the app, the session or its data.

export const ehHtml = a => /html/i.test(a.mime || '') || /\.(x?html?|mhtml?)$/i.test(a.nome || '')
export const ehPdf = a => /pdf/i.test(a.mime || '') || /\.pdf$/i.test(a.nome || '')
export const ehImagem = a => (a.mime || '').startsWith('image/') || /\.(png|jpe?g|webp|gif|avif|svg)$/i.test(a.nome || a.url || '')

// Scripts may run (some saved pages need them to lay out), but in an opaque
// origin. Popups may open real sites (links with target=_blank).
export const SANDBOX = 'allow-scripts allow-popups allow-popups-to-escape-sandbox allow-forms'

// Text of an HTML file in the charset it declares (<meta charset> or
// http-equiv); UTF-8 when it doesn't say. A UTF-8 BOM always wins.
export async function lerHtml(blob) {
  const buf = await blob.arrayBuffer()
  const bytes = new Uint8Array(buf)
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return new TextDecoder('utf-8').decode(buf)
  const inicio = new TextDecoder('latin1').decode(bytes.slice(0, 4096))
  const m = inicio.match(/<meta[^>]+charset\s*=\s*["']?\s*([\w-]+)/i)
  const charset = (m?.[1] || 'utf-8').toLowerCase()
  try {
    return new TextDecoder(charset).decode(buf)
  } catch {
    return new TextDecoder('utf-8').decode(buf)
  }
}

const escAttr = s => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;')
const escTexto = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')

// Page for the new tab: no script of its own, just the sandboxed iframe
// filling the window with the saved page.
export function paginaSegura(html, titulo) {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">`
    + `<title>${escTexto(titulo || 'Página salva')}</title>`
    + `<style>html,body{margin:0;height:100%;background:#fff}iframe{display:block;border:0;width:100%;height:100%}</style></head>`
    + `<body><iframe sandbox="${SANDBOX}" referrerpolicy="no-referrer" title="${escAttr(titulo || 'Página salva')}" srcdoc="${escAttr(html)}"></iframe></body></html>`
}

// Downloads a Blob with the given file name, then frees the URL.
export function salvarBlob(blob, nome) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = nome || 'arquivo'
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}

// Opens a Blob in a tab opened beforehand (window.open must run right on
// the click, before any await, or the browser blocks it). The URL is freed
// once the tab had time to load it.
export function mostrarNaAba(aba, blob) {
  const url = URL.createObjectURL(blob)
  if (aba && !aba.closed) {
    aba.opener = null
    aba.location.href = url
  } else {
    window.open(url, '_blank', 'noopener')
  }
  setTimeout(() => URL.revokeObjectURL(url), 60000)
}

// Phone (or a small touch screen): previewing big pages can be heavy there.
export const telaPequena = () => window.matchMedia?.('(max-width: 768px), (pointer: coarse)').matches
export const PESADO_CELULAR = 2 * 1024 * 1024

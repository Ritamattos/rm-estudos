// Writes the translated PDF with pdf-lib + fontkit. Only the text is
// overlaid: the original page (images, backgrounds, vectors, links, page
// order) stays. For each block: a rectangle in the sampled background color
// covers the original text (soft edges when there's a drawing/watermark
// behind), then the new text is written in the same place, with the
// embedded Unicode font.
// "Achatar páginas" (or a rotated page / an encrypted file) turns the page
// into an image first, so the original text can't stay hidden underneath.
import { fontePronta, metricas } from './fontes'
import { renderizar } from './pdf'
import { rgb01 } from './cores'
import { criarRemendo } from './limpo'

const paraPng = canvas => new Promise((res, rej) => canvas.toBlob(b => (b ? b.arrayBuffer().then(a => res(new Uint8Array(a)), rej) : rej(new Error('PNG'))), 'image/png'))

const EXT_LINHA_UNICA = 1.3 // a one-line block may grow 30% sideways
const EXT_VARIAS = 1.05

// Where the new text goes (PDF points, top-left), shared with the preview.
// b.larguraMax: free width around a one-line block (nothing beside it on the
// page): a title may grow sideways into it instead of shrinking too much.
export function caixaTexto(b) {
  const ext = b.nLinhas > 1 ? EXT_VARIAS : EXT_LINHA_UNICA
  const lw = b.nLinhas > 1 || !b.larguraMax ? b.w * ext : Math.max(b.w, Math.min(b.larguraMax, b.w * 2.2))
  const lx = b.alinhamento === 'centro' ? b.x - (lw - b.w) / 2 : b.alinhamento === 'direita' ? b.x - (lw - b.w) : b.x
  return { x: lx + (b.dx || 0), y: b.y + (b.dy || 0), w: lw, h: b.h }
}

// Width each new line may use without leaving the background it sits on
// (b.livre: free span per row, measured on the page without text). Same
// vertical placement as linhasPosicionadas (lines centered in the box).
// Free span [x0, x1] of line i of n (size s), already with a small gap.
function faixaDaLinha(b, cx, i, n, s, entrelinha) {
  const L = b.livre
  if (!L?.linhas?.length) return null
  const alturaTotal = (n - 1) * s * entrelinha + s
  const topo = cx.y + (cx.h - alturaTotal) / 2 + i * s * entrelinha
  const a = Math.floor((topo - L.y0) / L.passo), z = Math.ceil((topo + s - L.y0) / L.passo)
  let x0 = -Infinity, x1 = Infinity, viu = false
  for (let k = Math.max(0, a); k <= Math.min(L.linhas.length - 1, z); k++) {
    const r = L.linhas[k]
    if (!r) continue
    viu = true; x0 = Math.max(x0, r[0]); x1 = Math.min(x1, r[1])
  }
  if (!viu) return null
  const folga = Math.max(0.8, s * 0.12)
  return [x0 + folga, x1 - folga]
}

export function limiteLinhas(b, cx, entrelinha = 1.2) {
  if (!b.livre?.linhas?.length) return null
  return (i, n, s) => {
    const f = faixaDaLinha(b, cx, i, n, s, entrelinha)
    if (!f) return null
    // Centered lines may slide sideways inside the span (tilted ellipse);
    // left/right aligned lines keep their edge.
    const w = b.alinhamento === 'centro' ? f[1] - f[0]
      : b.alinhamento === 'direita' ? cx.x + cx.w - f[0] : f[1] - cx.x
    return Math.max(cx.w * 0.3, w)
  }
}

// Lines of a block with their position: [{ texto, x, base, tamanho }].
export function linhasPosicionadas(b, layout) {
  const f = fontePronta(b.fonteEfetiva, b.negrito)
  const { ascent, descent } = metricas(f)
  const cx = caixaTexto(b)
  const s = layout.tamanho
  const topo = cx.y + (cx.h - layout.alturaTotal) / 2
  const ajuste = ascent / (ascent + descent) // baseline inside a line of height `s`
  const n = layout.linhas.length
  return layout.linhas.map((l, i) => {
    let x = b.alinhamento === 'centro' ? cx.x + (cx.w - l.largura) / 2 : b.alinhamento === 'direita' ? cx.x + cx.w - l.largura : cx.x
    if (b.alinhamento === 'centro') {
      // Keep the line inside its background (slides as little as possible).
      const f = faixaDaLinha(b, cx, i, n, s, layout.alturaLinha / s)
      if (f) x = l.largura <= f[1] - f[0] ? Math.min(Math.max(x, f[0]), f[1] - l.largura) : (f[0] + f[1] - l.largura) / 2
    }
    return { texto: l.texto, x, base: topo + i * layout.alturaLinha + s * ajuste, largura: l.largura, tamanho: s }
  })
}

// The block erases only its original letters (clean-plate patch) instead of
// covering them with a rectangle.
export const usaRemendo = b => !!b.remendo && b.cobertura !== 'retangulo'

// Cover rectangles: a solid one plus, with soft edges, a few fading rings.
// One cover per original line (b.linhasCaixa), each with the margin; the
// soft edge is a few thin fading rings (≤ ~5pt) so it blends into a drawing
// or watermark without spilling onto shapes around the text.
export function retangulosCobertura(b) {
  const m = b.margem ?? 1.5
  // OCR may miss a word (it would stay visible under the new text): OCR
  // blocks are covered whole; real-text blocks line by line.
  const caixas = !b.ocr && b.linhasCaixa?.length ? b.linhasCaixa : [b]
  const fora = [], dentro = []
  for (const c of caixas) {
    const base = { x: c.x - m, y: c.y - m, w: c.w + 2 * m, h: c.h + 2 * m }
    dentro.push({ ...base, opacidade: 1 })
    if (!b.suave) continue
    const passo = Math.max(0.5, Math.min(1.3, c.h * 0.06))
    ;[0.15, 0.35, 0.6, 0.85].forEach((op, i) => {
      const e = (4 - i) * passo
      fora.push({ x: base.x - e, y: base.y - e, w: base.w + 2 * e, h: base.h + 2 * e, opacidade: op })
    })
  }
  // Rings first, solid covers on top.
  return [...fora, ...dentro]
}

// paginas: [{ indice, view:[x0,y0,x1,y1], rotacao, blocos:[{…, layout}] }]
// pdfLimpo: pdf.js copy without text (see limpo.js) for the letter patches.
export async function exportarPdf({ bytes, paginas, achatar = false, pdfjsDoc, pdfLimpo, onProgresso, signal }) {
  const { PDFDocument, rgb, degrees } = await import('pdf-lib')
  const fontkit = (await import('@pdf-lib/fontkit')).default

  let orig, criptografado = false
  try { orig = await PDFDocument.load(bytes, { updateMetadata: false }) } catch (e) {
    if (/encrypt/i.test(e?.message || '')) { criptografado = true } else throw e
  }
  // Encrypted (edit-restricted) files can't be edited in place: rebuild
  // every page as an image.
  const tudoImagem = criptografado
  const doc = tudoImagem ? await PDFDocument.create() : orig
  doc.registerFontkit(fontkit)
  const embutidas = new Map()
  const fonte = async b => {
    const f = fontePronta(b.fonteEfetiva, b.negrito)
    // Whole font (no subset): pdf-lib's subsetting loses glyphs of some
    // fonts (Noto Sans came out with only a couple of letters).
    if (!embutidas.has(f.arquivo)) embutidas.set(f.arquivo, await doc.embedFont(f.bytes, { subset: false }))
    return embutidas.get(f.arquivo)
  }

  const porIndice = new Map(paginas.map(p => [p.indice, p]))
  const total = pdfjsDoc.numPages
  for (let i = 0; i < total; i++) {
    if (signal?.aborted) throw new DOMException('cancelado', 'AbortError')
    onProgresso?.(i + 1, total)
    const info = porIndice.get(i)
    const blocos = (info?.blocos || []).filter(b => b.layout && !b.manter && b.traducao != null)
    const virarImagem = tudoImagem || (blocos.length && (achatar || (info.rotacao % 360) !== 0))

    let page, ox = 0, oy = 0, alturaView
    if (virarImagem) {
      const pj = await pdfjsDoc.getPage(i + 1)
      const { canvas, viewport } = await renderizar(pj, 2, signal)
      const png = await doc.embedPng(await new Promise(r => canvas.toBlob(b => b.arrayBuffer().then(a => r(new Uint8Array(a))), 'image/png')))
      const w = viewport.width / 2, h = viewport.height / 2
      if (tudoImagem) page = doc.addPage([w, h])
      else { page = doc.insertPage(i, [w, h]); doc.removePage(i + 1) }
      page.drawImage(png, { x: 0, y: 0, width: w, height: h })
      alturaView = h
    } else {
      if (!blocos.length) continue
      page = doc.getPage(i)
      ox = info.view[0]; alturaView = info.view[3]; oy = 0
    }
    // viewport (top-left) → PDF user space
    const X = x => x + ox
    const Y = y => (virarImagem ? alturaView - y : alturaView - y + oy)

    // Letter patches, in high resolution (~300 dpi) so they're invisible in print.
    let hiOrig = null, hiLimpo = null, E = 1
    if (pdfLimpo && blocos.some(usaRemendo)) {
      try {
        const pj = await pdfjsDoc.getPage(i + 1)
        const vp1 = pj.getViewport({ scale: 1 })
        E = Math.min(300 / 72, 3200 / Math.max(vp1.width, vp1.height))
        hiOrig = (await renderizar(pj, E, signal)).canvas
        hiLimpo = (await renderizar(await pdfLimpo.getPage(i + 1), E, signal)).canvas
      } catch (e) {
        if (e?.name === 'AbortError' || signal?.aborted) throw e
        hiOrig = hiLimpo = null
      }
    }

    for (const b of blocos) {
      let remendo = null
      if (hiOrig && usaRemendo(b)) remendo = criarRemendo(hiOrig, hiLimpo, b, E)
      if (remendo) {
        const png = await doc.embedPng(await paraPng(remendo.canvas))
        page.drawImage(png, { x: X(remendo.x), y: Y(remendo.y + remendo.h), width: remendo.w, height: remendo.h })
      } else {
        const fundo = rgb(...rgb01(b.fundo))
        for (const r of retangulosCobertura(b)) {
          page.drawRectangle({ x: X(r.x), y: Y(r.y + r.h), width: r.w, height: r.h, color: fundo, opacity: r.opacidade, borderWidth: 0 })
        }
      }
    }
    // All covers first, then all texts: a neighbor's cover never cuts a
    // translated line that grew into its area.
    for (const b of blocos) {
      const f = await fonte(b)
      const cor = rgb(...rgb01(b.cor))
      for (const l of linhasPosicionadas(b, b.layout)) {
        if (!l.texto) continue
        page.drawText(l.texto, { x: X(l.x), y: Y(l.base), size: l.tamanho, font: f, color: cor, rotate: degrees(0) })
      }
    }
    if (hiOrig) { hiOrig.width = 0; hiLimpo.width = 0 }
  }
  // (encrypted source: every page, with or without blocks, was added above
  // as an image, in order)
  return doc.save({ useObjectStreams: true })
}

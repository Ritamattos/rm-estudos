// "Clean plate": a copy of the PDF with the text removed (everything between
// BT and ET in the page and form content streams), only used in the browser
// to see what is BEHIND each letter. The cover of a block is then a patch
// that swaps only the original letters' pixels for that background, so
// ellipse edges, gradients and drawings stay intact (no visible rectangle).
// When it can't be done (encrypted file, text drawn as an image or as
// outlines) the block keeps the rectangle cover.

const DELIM = new Set([0x28, 0x29, 0x3c, 0x3e, 0x5b, 0x5d, 0x7b, 0x7d, 0x2f, 0x25])
const BRANCO = new Set([0x00, 0x09, 0x0a, 0x0c, 0x0d, 0x20])

// Content stream bytes → the same bytes without text objects (BT … ET).
// Small tokenizer: skips strings, hex strings, comments and inline images so
// a "BT" inside them isn't taken for an operator.
export function semTexto(bytes) {
  const n = bytes.length
  const cortes = [] // [início, fim)
  let i = 0, inicioBT = -1
  while (i < n) {
    const c = bytes[i]
    if (BRANCO.has(c)) { i++; continue }
    if (c === 0x25) { while (i < n && bytes[i] !== 0x0a && bytes[i] !== 0x0d) i++; continue } // % comment
    if (c === 0x28) { // (literal string)
      let nivel = 1; i++
      while (i < n && nivel) { const d = bytes[i]; if (d === 0x5c) i += 2; else { if (d === 0x28) nivel++; else if (d === 0x29) nivel--; i++ } }
      continue
    }
    if (c === 0x3c) { // <hex> or <<
      if (bytes[i + 1] === 0x3c) { i += 2; continue }
      while (i < n && bytes[i] !== 0x3e) i++
      i++; continue
    }
    if (DELIM.has(c)) { i++; if (c === 0x2f) while (i < n && !BRANCO.has(bytes[i]) && !DELIM.has(bytes[i])) i++; continue }
    const ini = i
    while (i < n && !BRANCO.has(bytes[i]) && !DELIM.has(bytes[i])) i++
    const tam = i - ini
    if (tam === 2) {
      const a = bytes[ini], b = bytes[ini + 1]
      if (a === 0x42 && b === 0x54 && inicioBT < 0) inicioBT = ini // BT
      else if (a === 0x45 && b === 0x54 && inicioBT >= 0) { cortes.push([inicioBT, i]); inicioBT = -1 } // ET
      else if (a === 0x42 && b === 0x49) { // BI … ID <binary> EI
        while (i < n && !(bytes[i] === 0x49 && bytes[i + 1] === 0x44 && BRANCO.has(bytes[i + 2] ?? 0x20) && BRANCO.has(bytes[i - 1]))) i++
        i += 3
        while (i < n && !(BRANCO.has(bytes[i - 1]) && bytes[i] === 0x45 && bytes[i + 1] === 0x49 && (i + 2 >= n || BRANCO.has(bytes[i + 2]) || DELIM.has(bytes[i + 2])))) i++
        i += 2
      }
    }
  }
  if (!cortes.length) return null
  const out = new Uint8Array(n)
  let k = 0, pos = 0
  for (const [a, b] of cortes) { out.set(bytes.subarray(pos, a), k); k += a - pos; out[k++] = 0x20; pos = b }
  out.set(bytes.subarray(pos), k); k += n - pos
  return out.subarray(0, k)
}

// Whole PDF → bytes of a copy without text, or null (encrypted, broken…).
export async function pdfSemTexto(bytes) {
  try {
    const { PDFDocument, PDFArray, PDFName, PDFDict, PDFRawStream, decodePDFRawStream } = await import('pdf-lib')
    const doc = await PDFDocument.load(bytes, { updateMetadata: false })
    const ctx = doc.context
    const ler = s => (s instanceof PDFRawStream ? decodePDFRawStream(s).decode() : s.getContents?.())
    const vistos = new Set()
    let mudou = 0

    // Form XObjects (Canva and others put the text inside them).
    const limparRecursos = recursos => {
      const res = recursos && ctx.lookupMaybe(recursos, PDFDict)
      const xo = res && ctx.lookupMaybe(res.get(PDFName.of('XObject')), PDFDict)
      if (!xo) return
      for (const [, ref] of xo.entries()) {
        const chave = ref.toString()
        if (vistos.has(chave)) continue
        vistos.add(chave)
        const st = ctx.lookup(ref)
        if (!(st instanceof PDFRawStream) || st.dict.get(PDFName.of('Subtype'))?.toString() !== '/Form') continue
        try {
          const novo = semTexto(ler(st))
          if (novo) {
            const dict = st.dict.clone(ctx)
            dict.delete(PDFName.of('Filter')); dict.delete(PDFName.of('DecodeParms')); dict.delete(PDFName.of('Length'))
            ctx.assign(ref, ctx.flateStream(novo, Object.fromEntries([...dict.entries()].map(([k, v]) => [k.asString().slice(1), v]))))
            mudou++
          }
        } catch { /* unreadable stream: leave it */ }
        limparRecursos(st.dict.get(PDFName.of('Resources')))
      }
    }

    for (const page of doc.getPages()) {
      const c = page.node.Contents()
      const partes = c instanceof PDFArray ? c.asArray().map(r => ctx.lookup(r)) : c ? [c] : []
      try {
        // Streams joined (a BT may start in one and end in the next).
        const bufs = partes.map(ler)
        const total = bufs.reduce((s, b) => s + b.length + 1, 0)
        const junto = new Uint8Array(total)
        let k = 0
        for (const b of bufs) { junto.set(b, k); k += b.length; junto[k++] = 0x0a }
        const novo = semTexto(junto)
        if (novo) { page.node.set(PDFName.of('Contents'), ctx.register(ctx.flateStream(novo))); mudou++ }
      } catch { /* leave the page as it is */ }
      limparRecursos(page.node.get(PDFName.of('Resources')))
    }
    if (!mudou) return null
    return await doc.save({ useObjectStreams: false })
  } catch {
    return null
  }
}

// Free horizontal span of each row (every `passo` pt) around a block, on the
// page without text: how far the block's background (white ellipse, card
// color…) goes left and right of its center. Lines of the new text are kept
// inside it, so they don't run onto a darker area where they can't be read.
// Rows whose center isn't the background (a photo behind) have no limit.
export function faixaLivre(limpo, b, escala) {
  const W = limpo.width, H = limpo.height
  const passo = 1
  const y0 = b.y - 2, y1 = b.y + b.h * (b.ocr ? 1.5 : 1) + 2
  const cxp = Math.round((b.x + b.w / 2) * escala)
  const alcance = Math.max(b.w * 1.6, 40) * escala
  const xa = Math.max(0, Math.floor(cxp - alcance)), xb = Math.min(W - 1, Math.ceil(cxp + alcance))
  const ctx = limpo.getContext('2d', { willReadFrequently: true })
  const fundo = b.fundo || [255, 255, 255]
  const igual = (d, i) => (d[i] - fundo[0]) ** 2 + (d[i + 1] - fundo[1]) ** 2 + (d[i + 2] - fundo[2]) ** 2 < 55 ** 2
  const menor = Math.min(...(b.linhasCaixa?.length ? b.linhasCaixa : [b]).map(c => c.w))
  const linhas = []
  for (let y = y0; y <= y1; y += passo) {
    const py = Math.round(y * escala)
    if (py < 0 || py >= H || cxp < xa || cxp > xb) { linhas.push(null); continue }
    const d = ctx.getImageData(xa, py, xb - xa + 1, 1).data
    // Start at the center, or at the nearest background pixel within the
    // block (tilted shapes); none → a photo behind: no limit for this row.
    let ini = -1
    const meia = Math.round((b.w / 2) * escala)
    for (let t = 0; t <= meia && ini < 0; t++) {
      for (const xx of [cxp - xa - t, cxp - xa + t]) if (ini < 0 && xx >= 0 && xx <= xb - xa && igual(d, xx * 4)) ini = xx
    }
    if (ini < 0) { linhas.push(null); continue }
    // Two different pixels in a row = the background ended (antialiasing tolerated).
    let e = ini
    while (e > 1 && (igual(d, (e - 1) * 4) || igual(d, (e - 2) * 4))) e--
    let r = ini
    const ult = xb - xa
    while (r < ult - 1 && (igual(d, (r + 1) * 4) || igual(d, (r + 2) * 4))) r++
    const x0 = (xa + e) / escala, x1 = (xa + r + 1) / escala
    // Narrower than the shortest original line: the background here isn't a
    // solid area (a photo…), the measure means nothing.
    linhas.push(x1 - x0 < menor * 0.9 ? null : [x0, x1])
  }
  return { y0, passo, linhas }
}

// Patch for one block. orig / limpo: the same page rendered at `escala` with
// and without text. Only pixels that changed when the text was removed AND
// that lean to the text color are replaced (another removed text nearby, like
// a white corner number, stays). Returns null when the block's letters aren't
// real text (nothing changed) — the caller then uses the rectangle cover.
export function criarRemendo(orig, limpo, b, escala) {
  const caixas = (!b.ocr && b.linhasCaixa?.length ? b.linhasCaixa : [b])
  const m = Math.max(1.5, (b.h / Math.max(1, b.nLinhas || 1)) * 0.18)
  const W = orig.width, H = orig.height
  const px = caixas.map(c => ({
    x0: Math.max(0, Math.floor((c.x - m) * escala)), y0: Math.max(0, Math.floor((c.y - m) * escala)),
    x1: Math.min(W, Math.ceil((c.x + c.w + m) * escala)), y1: Math.min(H, Math.ceil((c.y + c.h + m) * escala)),
  }))
  const X0 = Math.min(...px.map(p => p.x0)), Y0 = Math.min(...px.map(p => p.y0))
  const X1 = Math.max(...px.map(p => p.x1)), Y1 = Math.max(...px.map(p => p.y1))
  const w = X1 - X0, h = Y1 - Y0
  if (w < 2 || h < 2) return null
  const o = orig.getContext('2d', { willReadFrequently: true }).getImageData(X0, Y0, w, h).data
  const l = limpo.getContext('2d', { willReadFrequently: true }).getImageData(X0, Y0, w, h).data
  // dentro[k] = 1 + index of the line box the pixel belongs to (0 = outside)
  const dentro = new Uint8Array(w * h)
  px.forEach((p, n) => { for (let y = p.y0; y < p.y1; y++) dentro.fill(Math.min(255, n + 1), (y - Y0) * w + (p.x0 - X0), (y - Y0) * w + (p.x1 - X0)) })
  const corBloco = b.corOriginal || b.cor || [0, 0, 0]
  const d2 = (a, i, c) => (a[i] - c[0]) ** 2 + (a[i + 1] - c[1]) ** 2 + (a[i + 2] - c[2]) ** 2
  // Each line's own letter color (a red "Have fun" under a black paragraph):
  // median of the pixels that changed when the text was removed.
  const mediana = v => { v.sort((a, b) => a - b); return v[v.length >> 1] }
  const coresLinha = px.map((p, n) => {
    const pts = []
    for (let y = p.y0; y < p.y1; y += 1) for (let x = p.x0; x < p.x1; x += 1) {
      const k = (y - Y0) * w + (x - X0)
      if (dentro[k] !== Math.min(255, n + 1)) continue
      const i = k * 4
      if (Math.abs(o[i] - l[i]) + Math.abs(o[i + 1] - l[i + 1]) + Math.abs(o[i + 2] - l[i + 2]) < 120) continue
      pts.push(i)
    }
    const med = lista => [0, 1, 2].map(c => mediana(lista.map(i => o[i + c])))
    if (pts.length <= 20) return []
    const c1 = med(pts)
    // A second color in the same line (a red word among black ones)
    const resto = pts.filter(i => d2(o, i, c1) > 100 ** 2)
    return resto.length > 20 ? [c1, med(resto)] : [c1]
  })
  // Core of the letters: changed when the text was removed AND really close
  // to the text color (a hair of difference at a shape's edge isn't a letter).
  const mascara = new Uint8Array(w * h)
  let marcados = 0, area = 0
  for (let k = 0; k < w * h; k++) {
    if (!dentro[k]) continue
    area++
    const i = k * 4
    const dif = Math.abs(o[i] - l[i]) + Math.abs(o[i + 1] - l[i + 1]) + Math.abs(o[i + 2] - l[i + 2])
    if (dif < 40) continue
    for (const cor of [...coresLinha[dentro[k] - 1], corBloco]) {
      const dO = d2(o, i, cor), dL = d2(l, i, cor)
      if (dO < 110 ** 2 && dO < 0.3 * dL) { mascara[k] = 1; marcados++; break }
    }
  }
  // Letters cover a good part of their line box; almost nothing changed →
  // the text isn't real text here.
  if (!area || marcados < area * 0.01) return null
  // Grow the mask ~1.2pt around the letters: the PDF/screen draws the page at
  // other resolutions, where the letter edges reach a little farther. Around
  // the letters the clean copy equals the original, so this is harmless.
  const raio = Math.max(2, Math.round(escala * 1.2))
  const final = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!mascara[y * w + x]) continue
    for (let dy = -raio; dy <= raio; dy++) for (let dx = -raio; dx <= raio; dx++) {
      const yy = y + dy, xx = x + dx
      if (yy < 0 || yy >= h || xx < 0 || xx >= w) continue
      const k = yy * w + xx
      if (dentro[k]) final[k] = 1
    }
  }
  const canvas = document.createElement('canvas')
  canvas.width = w; canvas.height = h
  const c2 = canvas.getContext('2d')
  const img = c2.createImageData(w, h)
  for (let k = 0; k < w * h; k++) {
    if (!final[k]) continue
    const i = k * 4
    img.data[i] = l[i]; img.data[i + 1] = l[i + 1]; img.data[i + 2] = l[i + 2]; img.data[i + 3] = 255
  }
  c2.putImageData(img, 0, 0)
  return { canvas, x: X0 / escala, y: Y0 / escala, w: w / escala, h: h / escala }
}

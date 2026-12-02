// Reading the PDF with pdf.js (loaded only when the translator is used):
// open it, render pages, and turn the real text of a page into blocks
// (lines of the same paragraph / card), with position, size, font and color.
// Coordinates: PDF points, top-left origin (pdf.js viewport at scale 1).
import { fonteParecida, ehNegrito } from './fontes'
import { amostrarCores } from './cores'

let pdfjs = null
export async function carregarPdfjs() {
  if (pdfjs) return pdfjs
  const [lib, worker] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ])
  lib.GlobalWorkerOptions.workerSrc = worker.default
  pdfjs = lib
  return lib
}

export class ErroPdf extends Error {
  constructor(msg, tipo) { super(msg); this.tipo = tipo }
}

export async function abrirPdf(bytes) {
  const lib = await carregarPdfjs()
  try {
    // A copy: pdf.js transfers the buffer to its worker, and the original
    // bytes are needed again to write the translated PDF.
    return await lib.getDocument({ data: bytes.slice(), isEvalSupported: false, enableXfa: false }).promise
  } catch (e) {
    if (e?.name === 'PasswordException') throw new ErroPdf('Este PDF tem senha. Abra-o, salve uma cópia sem senha e tente de novo.', 'senha')
    if (e?.name === 'InvalidPDFException') throw new ErroPdf('O arquivo não é um PDF válido ou está corrompido.', 'corrompido')
    throw new ErroPdf(`Não foi possível abrir o PDF (${e?.message || e}).`, 'erro')
  }
}

// Page → canvas at `escala` (1 = 72 dpi). Returns { canvas, viewport }.
export async function renderizar(pagina, escala, signal) {
  const viewport = pagina.getViewport({ scale: escala })
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(viewport.width)
  canvas.height = Math.ceil(viewport.height)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  const tarefa = pagina.render({ canvasContext: ctx, viewport })
  signal?.addEventListener('abort', () => tarefa.cancel(), { once: true })
  await tarefa.promise
  return { canvas, viewport }
}

const temLetra = s => /\p{L}/u.test(s)

// Real text of a page → items in viewport coordinates.
async function itensDaPagina(lib, pagina) {
  const vp = pagina.getViewport({ scale: 1 })
  const conteudo = await pagina.getTextContent()
  // Fonts are resolved once the operator list is loaded: gives the real
  // font name ("ABCDEF+Anton-Regular") and bold flags.
  await pagina.getOperatorList()
  const nomeFonte = id => {
    try { if (pagina.commonObjs.has(id)) { const f = pagina.commonObjs.get(id); return { nome: f?.name || '', negrito: !!(f?.bold || f?.black) } } } catch { /* unknown font */ }
    return { nome: conteudo.styles?.[id]?.fontFamily || '', negrito: false }
  }
  const itens = []
  for (const it of conteudo.items) {
    if (!it.str) continue
    const tx = lib.Util.transform(vp.transform, it.transform)
    const tamanho = Math.hypot(tx[2], tx[3])
    if (!tamanho || tamanho < 1) continue
    // Only upright horizontal text is rebuilt. Rotated, upside-down (the
    // corner number of a card) or mirrored text keeps the original.
    if (Math.abs(tx[1]) > 0.01 * tamanho || Math.abs(tx[2]) > 0.01 * tamanho) continue
    if (!(tx[0] > 0 && tx[3] < 0)) continue
    const estilo = conteudo.styles?.[it.fontName] || {}
    const ascent = estilo.ascent || 0.8
    const descent = Math.abs(estilo.descent ?? -0.2)
    const largura = it.width * (vp.scale || 1)
    const { nome, negrito } = nomeFonte(it.fontName)
    itens.push({
      str: it.str, x: tx[4], base: tx[5], top: tx[5] - tamanho * ascent, bottom: tx[5] + tamanho * descent,
      w: largura, tamanho, fonteNome: nome, negrito: ehNegrito(nome, negrito),
    })
  }
  return { itens, vp }
}

// Items → lines (same baseline, close together) → blocks (paragraphs/cards).
export function agrupar(itens) {
  const ord = [...itens].sort((a, b) => a.base - b.base || a.x - b.x)
  const linhas = []
  for (const it of ord) {
    // Same line: same baseline, close, and a similar size (a big number
    // beside a sentence is not part of it).
    const l = linhas.find(L => Math.abs(L.base - it.base) < 0.35 * Math.max(L.tamanho, it.tamanho)
      && Math.max(L.tamanho, it.tamanho) <= 1.6 * Math.min(L.tamanho, it.tamanho)
      && it.x - (L.x + L.w) < 1.2 * it.tamanho && it.x + it.w > L.x - 0.5 * it.tamanho)
    if (l) {
      const gap = it.x - (l.x + l.w)
      const espaco = gap > 0.12 * it.tamanho && !/\s$/.test(l.texto) && !/^\s/.test(it.str) ? ' ' : ''
      l.texto += espaco + it.str
      l.w = Math.max(l.x + l.w, it.x + it.w) - Math.min(l.x, it.x)
      l.x = Math.min(l.x, it.x)
      l.top = Math.min(l.top, it.top); l.bottom = Math.max(l.bottom, it.bottom)
      l.partes.push(it)
    } else {
      linhas.push({ texto: it.str, x: it.x, w: it.w, base: it.base, top: it.top, bottom: it.bottom, tamanho: it.tamanho, fonteNome: it.fonteNome, negrito: it.negrito, partes: [it] })
    }
  }
  const validas = linhas.map(l => ({ ...l, texto: l.texto.replace(/\s+/g, ' ').trim() })).filter(l => l.texto)
  validas.sort((a, b) => a.top - b.top || a.x - b.x)
  const blocos = []
  for (const l of validas) {
    const b = blocos.find(B => {
      const ult = B.linhas[B.linhas.length - 1]
      const mesmoTam = Math.abs(ult.tamanho - l.tamanho) <= 0.25 * Math.max(ult.tamanho, l.tamanho)
      const gapV = l.top - ult.bottom
      const sobrepoe = l.x < B.x + B.w + 0.5 * l.tamanho && l.x + l.w > B.x - 0.5 * l.tamanho
      return mesmoTam && gapV < 0.9 * l.tamanho && gapV > -0.5 * l.tamanho && sobrepoe
    })
    if (b) {
      b.linhas.push(l)
      const x2 = Math.max(b.x + b.w, l.x + l.w)
      b.x = Math.min(b.x, l.x); b.w = x2 - b.x
      b.h = Math.max(b.y + b.h, l.bottom) - b.y
    } else {
      blocos.push({ linhas: [l], x: l.x, y: l.top, w: l.w, h: l.bottom - l.top })
    }
  }
  return blocos.map(b => {
    const ls = b.linhas
    const tamanho = ls.reduce((s, l) => s + l.tamanho, 0) / ls.length
    let alinhamento = 'esquerda'
    if (ls.length > 1) {
      const desvio = vals => { const m = vals.reduce((a, v) => a + v, 0) / vals.length; return Math.sqrt(vals.reduce((a, v) => a + (v - m) ** 2, 0) / vals.length) }
      const esq = desvio(ls.map(l => l.x)), cen = desvio(ls.map(l => l.x + l.w / 2)), dir = desvio(ls.map(l => l.x + l.w))
      alinhamento = cen < esq * 0.8 && cen <= dir ? 'centro' : dir < esq * 0.8 ? 'direita' : 'esquerda'
    }
    const entrelinha = ls.length > 1 ? Math.min(2, Math.max(0.9, (ls[ls.length - 1].base - ls[0].base) / (ls.length - 1) / tamanho)) : 1.2
    const principal = ls.reduce((a, l) => (l.texto.length > a.texto.length ? l : a), ls[0])
    // Lines of one block are one sentence/paragraph: translate it whole
    // (line by line gives broken translations) and re-wrap afterwards.
    // "conti-" + "nuação" → "continuação". But a line that ended early (the
    // next word would have fit on it) or a bullet/number starting the next
    // line is a real break ("Objective:" / list items): kept as \n.
    const quebraReal = (ant, l) => {
      if (/^[•●▪■◦\-–*]|^\d+[.)]\s/.test(l.texto)) return true
      // A short heading line ("Silent") above a normal sentence ("Everyone
      // must remain…"): its own line, translated on its own. A title in
      // Title Case ("Your Inside / Out Uno Has") stays together.
      if (l.texto.split(/\s+/).length <= 3 && /:$/.test(l.texto) && alinhamento !== 'centro') return true // "Setup:"
      const palavrasAnt = ant.texto.split(/\s+/)
      const palavras = l.texto.split(/\s+/).filter(p => /\p{L}/u.test(p))
      const maiusculas = palavras.filter(p => /^["“'‘(]?\p{Lu}/u.test(p)).length
      if (palavrasAnt.length <= 3 && !/[.,:;!?…-]["”'’)]?$/.test(ant.texto) && /^["“'‘(]?\p{Lu}/u.test(l.texto)
        && palavras.length >= 3 && maiusculas / palavras.length < 0.5) return true
      // Centered text (cards) is broken by hand for looks: one paragraph.
      if (alinhamento === 'centro') return false
      // Mid-sentence breaks are often manual, just for looks: only a line
      // that ends a sentence/label may be a real break (never half a sentence).
      if (!/[.:!?;…]["”'’)]?$/.test(ant.texto)) return false
      const media = l.w / Math.max(1, l.texto.length)
      const palavra = (l.texto.split(' ')[0]?.length || 0) * media
      return b.w - ant.w > palavra + media * 2
    }
    const texto = ls.reduce((acc, l, i) => {
      if (!i) return l.texto
      if (/\p{L}-$/u.test(acc)) return acc.slice(0, -1) + l.texto
      return acc + (quebraReal(ls[i - 1], l) ? '\n' : ' ') + l.texto
    }, '')
    return {
      texto, x: b.x, y: b.y, w: b.w, h: b.h,
      // Each line's own box: the cover follows the text instead of a big
      // rectangle whose corners would stick out of a round shape.
      linhasCaixa: ls.map(l => ({ x: l.x, y: l.top, w: l.w, h: l.bottom - l.top })),
      tamanho, entrelinha, alinhamento, fonteNome: principal.fonteNome, negrito: principal.negrito,
      nLinhas: ls.length,
    }
  })
}

// Text blocks of a page (type A). Returns [] when the page has no real text
// (type B, goes to OCR). `canvas` = the page rendered at `escala` (colors).
export async function blocosDeTexto(pagina, canvas, escala) {
  const lib = await carregarPdfjs()
  const { itens, vp } = await itensDaPagina(lib, pagina)
  const comLetra = itens.filter(i => temLetra(i.str))
  if (comLetra.reduce((n, i) => n + i.str.trim().length, 0) < 3) return []
  return agrupar(itens).map(b => {
    // One line alone says nothing about alignment: centered on the page → center.
    if (b.nLinhas === 1 && Math.abs(b.x + b.w / 2 - vp.width / 2) < vp.width * 0.03) b = { ...b, alinhamento: 'centro' }
    const cores = amostrarCores(canvas, b, escala)
    return {
      ...b,
      fonteId: fonteParecida(b.fonteNome),
      cor: cores.texto, corOriginal: cores.textoOriginal, fundo: cores.fundo, suave: cores.variado,
      ocr: false,
    }
  })
}
